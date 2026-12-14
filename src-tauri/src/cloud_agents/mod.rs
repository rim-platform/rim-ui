//! Cloud agents: GitHub Copilot's cloud agent and Claude Code routines, started from the
//! desktop app.
//!
//! The GitHub token and the routines' trigger tokens live in the secret vault (`secret_store`)
//! as the app-wide records `cloud-agent:github` and `cloud-agent:claude-routines`. The
//! commands read them there on every call and make the requests themselves; no command returns
//! a token to the webview.

mod claude;
mod github;
#[cfg(test)]
mod tests;

use std::sync::{Arc, OnceLock};
use std::time::Duration;

use reqwest::header::{HeaderValue, AUTHORIZATION, RETRY_AFTER};
use reqwest::{Client, RequestBuilder};
use serde::{Deserialize, Serialize};
use tauri::State;
use zeroize::Zeroizing;

use crate::secret_store::{SecretVault, VaultError};

/// The longest prompt or routine text sent, in characters.
pub(crate) const TEXT_LIMIT: usize = 65_536;

/// The longest message kept from a service's error answer, in characters.
const MESSAGE_LIMIT: usize = 300;

/// The wall-clock cap on one request.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

/// The cap on opening a connection.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

/// The GitHub account a stored token belongs to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubAccount {
    pub login: String,
}

/// A task for Copilot's cloud agent, as the webview sends it.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubTaskRequest {
    pub owner: String,
    pub repo: String,
    pub prompt: String,
    /// The branch to start from; `None` starts from the repository's default branch.
    pub base_ref: Option<String>,
    pub create_pull_request: bool,
}

/// A Copilot task's state as GitHub reports it, or `Unknown` for any other value.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GithubTaskState {
    Queued,
    InProgress,
    Completed,
    Failed,
    Idle,
    WaitingForUser,
    TimedOut,
    Cancelled,
    #[default]
    #[serde(other)]
    Unknown,
}

/// What the app keeps of a Copilot task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudTaskInfo {
    pub id: String,
    /// The task's page on github.com, or `None` when GitHub gave none.
    pub html_url: Option<String>,
    pub state: GithubTaskState,
    /// Whether the task has opened a pull request.
    pub pull_request_opened: bool,
    /// The last error GitHub reported for the task.
    pub error_message: Option<String>,
}

/// A saved Claude Code routine, without its URL or token.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeRoutine {
    /// The routine's trigger id, `trig_…`.
    pub id: String,
    pub name: String,
    /// The repositories noted for it.
    pub repos: String,
}

/// A routine to add, or to change when `id` names a saved one. No `Debug`: it carries a token.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeRoutineInput {
    pub id: Option<String>,
    pub name: String,
    pub repos: String,
    /// The trigger URL; `None` keeps the saved one.
    pub url: Option<String>,
    /// The trigger token; `None` keeps the saved one.
    pub token: Option<Zeroizing<String>>,
}

/// The Claude Code session a routine started.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeSession {
    pub session_id: String,
    pub session_url: String,
}

/// Why a cloud agent call failed, serialized for the webview as an object tagged by `kind`.
#[derive(Debug, thiserror::Error, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum CloudAgentError {
    #[error("no token is stored for this cloud agent")]
    NotConfigured,
    #[error("the token was refused")]
    TokenRejected,
    #[error("not allowed: {message}")]
    Forbidden { message: String },
    #[error("not found")]
    NotFound,
    #[error("the request was refused: {message}")]
    Invalid { message: String },
    #[error("too many requests")]
    RateLimited { retry_after_secs: Option<u64> },
    #[error("network error: {message}")]
    Network { message: String },
    #[error("the service answered {status}: {message}")]
    Provider { status: u16, message: String },
    #[error("the text is longer than {limit} characters")]
    TooLong { limit: usize },
    #[error("{message}")]
    BadInput { message: String },
    #[error("secret storage error: {message}")]
    Vault { message: String },
}

impl CloudAgentError {
    /// A [`CloudAgentError::BadInput`] saying `message`.
    fn bad_input(message: &str) -> Self {
        Self::BadInput {
            message: message.to_string(),
        }
    }

    /// The error for a 2xx answer whose body is not what the service documents.
    fn unexpected_answer(status: u16) -> Self {
        Self::Provider {
            status,
            message: "unexpected answer".to_string(),
        }
    }
}

impl From<VaultError> for CloudAgentError {
    fn from(e: VaultError) -> Self {
        Self::Vault {
            message: e.to_string(),
        }
    }
}

/// The service a request goes to, which decides where its error answers keep their message.
#[derive(Debug, Clone, Copy)]
enum Service {
    Github,
    Anthropic,
}

impl Service {
    /// The JSON pointer of the message in the service's error answers.
    fn message_pointer(self) -> &'static str {
        match self {
            Service::Github => "/message",
            Service::Anthropic => "/error/message",
        }
    }
}

/// Returns the shared client for every cloud agent request: one connection pool, no
/// redirects, a 30 s timeout and a `RIM/<version>` user agent.
///
/// # Panics
///
/// Panics when the client cannot be built.
fn http_client() -> &'static Client {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .timeout(REQUEST_TIMEOUT)
            .connect_timeout(CONNECT_TIMEOUT)
            .redirect(reqwest::redirect::Policy::none())
            .user_agent(concat!("RIM/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("reqwest client init must succeed")
    })
}

/// Adds `Authorization: Bearer <token>` to `request`, marked sensitive so it is never logged.
///
/// # Errors
///
/// Returns [`CloudAgentError::BadInput`] when the token cannot be a header value.
fn with_bearer(request: RequestBuilder, token: &str) -> Result<RequestBuilder, CloudAgentError> {
    let value = Zeroizing::new(format!("Bearer {token}"));
    let mut header = HeaderValue::from_str(&value)
        .map_err(|_| CloudAgentError::bad_input("the token holds characters a header cannot"))?;
    header.set_sensitive(true);
    Ok(request.header(AUTHORIZATION, header))
}

/// Sends `request` and returns the status and body of a 2xx answer.
///
/// # Errors
///
/// Returns [`CloudAgentError::Network`] when the service is not reached or the body breaks
/// off, and the error [`status_error`] maps any other status to.
async fn send(
    request: RequestBuilder,
    service: Service,
) -> Result<(u16, Vec<u8>), CloudAgentError> {
    let response = request.send().await.map_err(network_error)?;
    let status = response.status().as_u16();
    let retry_after = response
        .headers()
        .get(RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let body = response.bytes().await.map_err(network_error)?.to_vec();
    if (200..300).contains(&status) {
        Ok((status, body))
    } else {
        Err(status_error(status, retry_after.as_deref(), &body, service))
    }
}

/// A transport failure as a [`CloudAgentError::Network`], without the request's URL.
fn network_error(e: reqwest::Error) -> CloudAgentError {
    CloudAgentError::Network {
        message: clean_message(&e.without_url().to_string()),
    }
}

/// Maps a service's non-2xx answer to the error the webview shows.
fn status_error(
    status: u16,
    retry_after: Option<&str>,
    body: &[u8],
    service: Service,
) -> CloudAgentError {
    let message = || {
        serde_json::from_slice::<serde_json::Value>(body)
            .ok()
            .and_then(|v| {
                v.pointer(service.message_pointer())
                    .and_then(|m| m.as_str())
                    .map(clean_message)
            })
            .unwrap_or_default()
    };
    match status {
        401 => CloudAgentError::TokenRejected,
        403 => CloudAgentError::Forbidden { message: message() },
        404 => CloudAgentError::NotFound,
        400 | 422 => CloudAgentError::Invalid { message: message() },
        429 | 503 => CloudAgentError::RateLimited {
            retry_after_secs: retry_after.and_then(|v| v.trim().parse().ok()),
        },
        _ => CloudAgentError::Provider {
            status,
            message: message(),
        },
    }
}

/// `text` without control characters, cut to [`MESSAGE_LIMIT`] characters.
fn clean_message(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control())
        .take(MESSAGE_LIMIT)
        .collect()
}

// ─── Input checks ───────────────────────────────────────────────────────────

/// Checks a GitHub owner: an ASCII letter or digit, then up to 38 letters, digits or `-`.
fn check_owner(owner: &str) -> Result<(), CloudAgentError> {
    let mut chars = owner.chars();
    let first_ok = chars.next().is_some_and(|c| c.is_ascii_alphanumeric());
    let rest_ok = chars.all(|c| c.is_ascii_alphanumeric() || c == '-');
    if first_ok && rest_ok && owner.len() <= 39 {
        Ok(())
    } else {
        Err(CloudAgentError::bad_input("not a GitHub owner name"))
    }
}

/// Checks a GitHub repository name: 1-100 ASCII letters, digits, `.`, `_` or `-`, and not
/// `.` or `..`.
fn check_repo(repo: &str) -> Result<(), CloudAgentError> {
    let chars_ok = repo
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if chars_ok && (1..=100).contains(&repo.len()) && repo != "." && repo != ".." {
        Ok(())
    } else {
        Err(CloudAgentError::bad_input("not a GitHub repository name"))
    }
}

/// Checks a branch to start from: 1-255 characters, no whitespace or control characters, no
/// `..`, not starting with `-`.
fn check_base_ref(base_ref: &str) -> Result<(), CloudAgentError> {
    let count = base_ref.chars().count();
    let ok = (1..=255).contains(&count)
        && !base_ref
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
        && !base_ref.contains("..")
        && !base_ref.starts_with('-');
    if ok {
        Ok(())
    } else {
        Err(CloudAgentError::bad_input("not a branch name"))
    }
}

/// Checks a Copilot task id: 1-100 ASCII letters, digits, `_` or `-`.
fn check_task_id(task_id: &str) -> Result<(), CloudAgentError> {
    let ok = (1..=100).contains(&task_id.len())
        && task_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'));
    if ok {
        Ok(())
    } else {
        Err(CloudAgentError::bad_input("not a task id"))
    }
}

/// Checks a prompt or routine text: not blank and at most [`TEXT_LIMIT`] characters.
fn check_text(text: &str) -> Result<(), CloudAgentError> {
    if text.trim().is_empty() {
        return Err(CloudAgentError::bad_input("the text is empty"));
    }
    if text.chars().count() > TEXT_LIMIT {
        return Err(CloudAgentError::TooLong { limit: TEXT_LIMIT });
    }
    Ok(())
}

/// Whether `token` is `min..=max` characters of printable ASCII, so no whitespace.
fn token_shape_ok(token: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&token.chars().count()) && token.chars().all(|c| c.is_ascii_graphic())
}

/// Checks a GitHub token: 20-255 characters, no whitespace.
fn check_github_token(token: &str) -> Result<(), CloudAgentError> {
    if token_shape_ok(token, 20, 255) {
        Ok(())
    } else {
        Err(CloudAgentError::bad_input("not a GitHub token"))
    }
}

/// Checks a routine trigger token: starts with `sk-ant-`, 20-500 characters, no whitespace.
fn check_routine_token(token: &str) -> Result<(), CloudAgentError> {
    if token.starts_with("sk-ant-") && token_shape_ok(token, 20, 500) {
        Ok(())
    } else {
        Err(CloudAgentError::bad_input("not a routine token"))
    }
}

/// Checks a routine id: `trig_` and 1-100 ASCII letters or digits.
fn check_routine_id(id: &str) -> Result<(), CloudAgentError> {
    let ok = id.strip_prefix("trig_").is_some_and(|rest| {
        (1..=100).contains(&rest.len()) && rest.chars().all(|c| c.is_ascii_alphanumeric())
    });
    if ok {
        Ok(())
    } else {
        Err(CloudAgentError::bad_input("not a routine id"))
    }
}

/// The routine id of a trigger URL, which must be exactly
/// `https://api.anthropic.com/v1/claude_code/routines/{id}/fire`.
///
/// # Errors
///
/// Returns [`CloudAgentError::BadInput`] for any other URL.
fn routine_id_from_url(url: &str) -> Result<String, CloudAgentError> {
    let id = url
        .strip_prefix("https://api.anthropic.com/v1/claude_code/routines/")
        .and_then(|rest| rest.strip_suffix("/fire"))
        .ok_or_else(|| CloudAgentError::bad_input("not a routine trigger URL"))?;
    check_routine_id(id).map_err(|_| CloudAgentError::bad_input("not a routine trigger URL"))?;
    Ok(id.to_string())
}

/// Checks a routine name (1-80 characters after trimming) and its repositories note (up to
/// 200 characters), and returns both trimmed.
fn check_routine_labels(name: &str, repos: &str) -> Result<(String, String), CloudAgentError> {
    let name = name.trim();
    if !(1..=80).contains(&name.chars().count()) {
        return Err(CloudAgentError::bad_input(
            "the name must be 1 to 80 characters",
        ));
    }
    let repos = repos.trim();
    if repos.chars().count() > 200 {
        return Err(CloudAgentError::bad_input(
            "the repositories note must be at most 200 characters",
        ));
    }
    Ok((name.to_string(), repos.to_string()))
}

// ─── Commands ───────────────────────────────────────────────────────────────

/// The connected GitHub account, read from the vault without a request.
///
/// # Errors
///
/// Returns [`CloudAgentError::Vault`] when the vault cannot be read.
#[tauri::command(async)]
pub fn cloud_agent_github_status(
    vault: State<'_, Arc<SecretVault>>,
) -> Result<Option<GithubAccount>, CloudAgentError> {
    github::status(&vault)
}

/// Checks `token` with GitHub and stores it with its account's login.
///
/// # Errors
///
/// Returns [`CloudAgentError::BadInput`] for a token of the wrong shape, the request's error
/// when GitHub does not accept it, and [`CloudAgentError::Vault`] when it cannot be stored.
#[tauri::command(async)]
pub async fn cloud_agent_github_connect(
    vault: State<'_, Arc<SecretVault>>,
    token: Zeroizing<String>,
) -> Result<GithubAccount, CloudAgentError> {
    github::connect(&vault, github::API_BASE, &token).await
}

/// Checks the stored token with GitHub again, updating the stored login.
///
/// # Errors
///
/// Returns [`CloudAgentError::NotConfigured`] when no token is stored and the request's error
/// when GitHub does not accept it.
#[tauri::command(async)]
pub async fn cloud_agent_github_check(
    vault: State<'_, Arc<SecretVault>>,
) -> Result<GithubAccount, CloudAgentError> {
    github::check(&vault, github::API_BASE).await
}

/// Forgets the stored GitHub token. Forgetting none is not an error.
///
/// # Errors
///
/// Returns [`CloudAgentError::Vault`] when the vault cannot be written.
#[tauri::command(async)]
pub fn cloud_agent_github_disconnect(
    vault: State<'_, Arc<SecretVault>>,
) -> Result<(), CloudAgentError> {
    github::disconnect(&vault)
}

/// Starts a task for Copilot's cloud agent.
///
/// # Errors
///
/// Returns [`CloudAgentError::BadInput`] or [`CloudAgentError::TooLong`] for a request that
/// fails its checks, [`CloudAgentError::NotConfigured`] when no token is stored, and the
/// request's error when GitHub refuses it.
#[tauri::command(async)]
pub async fn cloud_agent_github_start(
    vault: State<'_, Arc<SecretVault>>,
    request: GithubTaskRequest,
) -> Result<CloudTaskInfo, CloudAgentError> {
    github::start(&vault, github::API_BASE, &request).await
}

/// Reads a Copilot task's state.
///
/// # Errors
///
/// Returns [`CloudAgentError::BadInput`] for names or an id of the wrong shape,
/// [`CloudAgentError::NotConfigured`] when no token is stored, and the request's error.
#[tauri::command(async)]
pub async fn cloud_agent_github_task(
    vault: State<'_, Arc<SecretVault>>,
    owner: String,
    repo: String,
    task_id: String,
) -> Result<CloudTaskInfo, CloudAgentError> {
    github::task(&vault, github::API_BASE, &owner, &repo, &task_id).await
}

/// The saved Claude Code routines, without their URLs and tokens.
///
/// # Errors
///
/// Returns [`CloudAgentError::Vault`] when the vault cannot be read.
#[tauri::command(async)]
pub fn cloud_agent_claude_routines(
    vault: State<'_, Arc<SecretVault>>,
) -> Result<Vec<ClaudeRoutine>, CloudAgentError> {
    claude::list(&vault)
}

/// Adds a routine, or changes a saved one.
///
/// # Errors
///
/// Returns [`CloudAgentError::BadInput`] for input that fails its checks,
/// [`CloudAgentError::NotFound`] when `id` names no saved routine, and
/// [`CloudAgentError::Vault`] when the vault cannot be read or written.
#[tauri::command(async)]
pub fn cloud_agent_claude_save_routine(
    vault: State<'_, Arc<SecretVault>>,
    routine: ClaudeRoutineInput,
) -> Result<ClaudeRoutine, CloudAgentError> {
    claude::save(&vault, routine)
}

/// Forgets a routine. Forgetting one that is not saved is not an error.
///
/// # Errors
///
/// Returns [`CloudAgentError::BadInput`] for an id of the wrong shape and
/// [`CloudAgentError::Vault`] when the vault cannot be read or written.
#[tauri::command(async)]
pub fn cloud_agent_claude_remove_routine(
    vault: State<'_, Arc<SecretVault>>,
    id: String,
) -> Result<(), CloudAgentError> {
    claude::remove(&vault, &id)
}

/// Starts a saved routine with `text` as this run's context.
///
/// # Errors
///
/// Returns [`CloudAgentError::BadInput`] or [`CloudAgentError::TooLong`] for input that fails
/// its checks, [`CloudAgentError::NotConfigured`] when no routine of that id is saved, and the
/// request's error.
#[tauri::command(async)]
pub async fn cloud_agent_claude_fire(
    vault: State<'_, Arc<SecretVault>>,
    id: String,
    text: String,
) -> Result<ClaudeSession, CloudAgentError> {
    claude::fire(&vault, &id, &text).await
}
