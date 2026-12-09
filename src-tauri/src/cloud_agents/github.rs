//! GitHub's side of cloud agents: the stored token and the Copilot agent tasks API. Every
//! request takes the API's base URL.

use reqwest::Method;
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use super::{
    check_base_ref, check_github_token, check_owner, check_repo, check_task_id, check_text,
    clean_message, http_client, send, with_bearer, CloudAgentError, CloudTaskInfo, GithubAccount,
    GithubTaskRequest, GithubTaskState, Service,
};
use crate::secret_store::SecretVault;

/// GitHub's REST API.
pub(crate) const API_BASE: &str = "https://api.github.com";

/// The REST API version every request asks for.
const API_VERSION: &str = "2026-03-10";

/// The vault record holding the token and its login.
pub(crate) const RECORD: &str = "cloud-agent:github";

/// The vault record: the token and the login it belongs to.
#[derive(Serialize, Deserialize)]
struct GithubRecord {
    token: Zeroizing<String>,
    login: String,
}

/// A Copilot task as GitHub answers it, keeping only what [`CloudTaskInfo`] needs.
#[derive(Deserialize)]
struct Task {
    id: serde_json::Value,
    #[serde(default)]
    html_url: Option<String>,
    #[serde(default)]
    state: Option<GithubTaskState>,
    #[serde(default)]
    artifacts: Option<Vec<Artifact>>,
    #[serde(default)]
    sessions: Option<Vec<Session>>,
}

#[derive(Deserialize)]
struct Artifact {
    #[serde(default, rename = "type")]
    kind: Option<String>,
}

#[derive(Deserialize)]
struct Session {
    #[serde(default)]
    error: Option<SessionError>,
}

#[derive(Deserialize)]
struct SessionError {
    #[serde(default)]
    message: Option<String>,
}

/// The stored record, if any.
///
/// # Errors
///
/// Returns [`CloudAgentError::Vault`] when the vault cannot be read or the record does not
/// parse.
fn load(vault: &SecretVault) -> Result<Option<GithubRecord>, CloudAgentError> {
    let Some(stored) = vault.read(RECORD)? else {
        return Ok(None);
    };
    serde_json::from_str(&stored)
        .map(Some)
        .map_err(|_| CloudAgentError::Vault {
            message: "the stored GitHub token could not be read".to_string(),
        })
}

/// Writes `record` to the vault.
///
/// # Errors
///
/// Returns [`CloudAgentError::Vault`] when the vault cannot be written.
fn store(vault: &SecretVault, record: &GithubRecord) -> Result<(), CloudAgentError> {
    let json =
        Zeroizing::new(
            serde_json::to_string(record).map_err(|e| CloudAgentError::Vault {
                message: e.to_string(),
            })?,
        );
    vault.write(RECORD, &json)?;
    Ok(())
}

/// The stored record, or [`CloudAgentError::NotConfigured`] when there is none.
fn require(vault: &SecretVault) -> Result<GithubRecord, CloudAgentError> {
    load(vault)?.ok_or(CloudAgentError::NotConfigured)
}

/// A request to `{base}{path}` with the token and GitHub's headers.
fn request(
    method: Method,
    base: &str,
    path: &str,
    token: &str,
) -> Result<reqwest::RequestBuilder, CloudAgentError> {
    let builder = http_client()
        .request(method, format!("{base}{path}"))
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION);
    with_bearer(builder, token)
}

/// The login of the account `token` belongs to, from `GET /user`.
async fn user_login(base: &str, token: &str) -> Result<String, CloudAgentError> {
    let (status, body) = send(request(Method::GET, base, "/user", token)?, Service::Github).await?;
    serde_json::from_slice::<serde_json::Value>(&body)
        .ok()
        .and_then(|v| v.get("login").and_then(|l| l.as_str()).map(str::to_string))
        .filter(|login| !login.is_empty())
        .ok_or_else(|| CloudAgentError::unexpected_answer(status))
}

/// Parses a task answer into a [`CloudTaskInfo`].
fn task_info(status: u16, body: &[u8]) -> Result<CloudTaskInfo, CloudAgentError> {
    let task: Task =
        serde_json::from_slice(body).map_err(|_| CloudAgentError::unexpected_answer(status))?;
    let id = match task.id {
        serde_json::Value::String(id) if !id.is_empty() => id,
        serde_json::Value::Number(id) => id.to_string(),
        _ => return Err(CloudAgentError::unexpected_answer(status)),
    };
    let html_url = task
        .html_url
        .filter(|url| url.starts_with("https://github.com/"));
    let pull_request_opened = task
        .artifacts
        .unwrap_or_default()
        .iter()
        .any(|a| a.kind.as_deref() == Some("pull"));
    let error_message = task
        .sessions
        .unwrap_or_default()
        .into_iter()
        .last()
        .and_then(|s| s.error)
        .and_then(|e| e.message)
        .map(|m| clean_message(&m));
    Ok(CloudTaskInfo {
        id,
        html_url,
        state: task.state.unwrap_or_default(),
        pull_request_opened,
        error_message,
    })
}

/// The connected account, from the vault.
pub(super) fn status(vault: &SecretVault) -> Result<Option<GithubAccount>, CloudAgentError> {
    Ok(load(vault)?.map(|record| GithubAccount {
        login: record.login,
    }))
}

/// Checks `token` against `GET /user` and, once GitHub accepts it, stores it with its login.
pub(super) async fn connect(
    vault: &SecretVault,
    base: &str,
    token: &str,
) -> Result<GithubAccount, CloudAgentError> {
    check_github_token(token)?;
    let login = user_login(base, token).await?;
    store(
        vault,
        &GithubRecord {
            token: Zeroizing::new(token.to_string()),
            login: login.clone(),
        },
    )?;
    log::warn!(target: "audit", "event=cloud_agent_github_connected");
    Ok(GithubAccount { login })
}

/// Checks the stored token against `GET /user`, storing the login when it changed.
pub(super) async fn check(
    vault: &SecretVault,
    base: &str,
) -> Result<GithubAccount, CloudAgentError> {
    let mut record = require(vault)?;
    let login = user_login(base, &record.token).await?;
    if login != record.login {
        record.login = login.clone();
        store(vault, &record)?;
    }
    Ok(GithubAccount { login })
}

/// Deletes the stored token.
pub(super) fn disconnect(vault: &SecretVault) -> Result<(), CloudAgentError> {
    vault.delete(RECORD)?;
    log::warn!(target: "audit", "event=cloud_agent_github_removed");
    Ok(())
}

/// Starts a Copilot task with `POST /agents/repos/{owner}/{repo}/tasks`.
pub(super) async fn start(
    vault: &SecretVault,
    base: &str,
    task: &GithubTaskRequest,
) -> Result<CloudTaskInfo, CloudAgentError> {
    check_owner(&task.owner)?;
    check_repo(&task.repo)?;
    check_text(&task.prompt)?;
    if let Some(base_ref) = &task.base_ref {
        check_base_ref(base_ref)?;
    }
    let record = require(vault)?;
    let mut body = serde_json::json!({
        "prompt": task.prompt,
        "create_pull_request": task.create_pull_request,
    });
    if let Some(base_ref) = &task.base_ref {
        body["base_ref"] = serde_json::Value::String(base_ref.clone());
    }
    let path = format!("/agents/repos/{}/{}/tasks", task.owner, task.repo);
    let (status, answer) = send(
        request(Method::POST, base, &path, &record.token)?.json(&body),
        Service::Github,
    )
    .await?;
    let info = task_info(status, &answer)?;
    log::warn!(target: "audit", "event=cloud_agent_github_task_started");
    Ok(info)
}

/// Reads a Copilot task with `GET /agents/repos/{owner}/{repo}/tasks/{task_id}`.
pub(super) async fn task(
    vault: &SecretVault,
    base: &str,
    owner: &str,
    repo: &str,
    task_id: &str,
) -> Result<CloudTaskInfo, CloudAgentError> {
    check_owner(owner)?;
    check_repo(repo)?;
    check_task_id(task_id)?;
    let record = require(vault)?;
    let path = format!("/agents/repos/{owner}/{repo}/tasks/{task_id}");
    let (status, answer) = send(
        request(Method::GET, base, &path, &record.token)?,
        Service::Github,
    )
    .await?;
    task_info(status, &answer)
}
