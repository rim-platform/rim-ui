//! Claude Code routines: the saved list in the vault and the call that starts one.

use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use super::{
    check_routine_id, check_routine_labels, check_routine_token, check_text, http_client,
    routine_id_from_url, send, with_bearer, ClaudeRoutine, ClaudeRoutineInput, ClaudeSession,
    CloudAgentError, Service,
};
use crate::secret_store::SecretVault;

/// The Anthropic API version the trigger call asks for.
const ANTHROPIC_VERSION: &str = "2026-10-21";

/// The vault record holding the saved routines.
pub(crate) const RECORD: &str = "cloud-agent:claude-routines";

/// One saved routine, as the vault keeps it.
#[derive(Serialize, Deserialize)]
pub(super) struct RoutineRecord {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) repos: String,
    pub(super) url: String,
    pub(super) token: Zeroizing<String>,
}

impl RoutineRecord {
    /// The routine without its URL and token.
    fn public(&self) -> ClaudeRoutine {
        ClaudeRoutine {
            id: self.id.clone(),
            name: self.name.clone(),
            repos: self.repos.clone(),
        }
    }
}

/// The routines' answer to a trigger call.
#[derive(Deserialize)]
struct FireAnswer {
    claude_code_session_id: String,
    claude_code_session_url: String,
}

/// The saved routines, empty when there are none.
///
/// # Errors
///
/// Returns [`CloudAgentError::Vault`] when the vault cannot be read or the record does not
/// parse.
fn load(vault: &SecretVault) -> Result<Vec<RoutineRecord>, CloudAgentError> {
    let Some(stored) = vault.read(RECORD)? else {
        return Ok(Vec::new());
    };
    serde_json::from_str(&stored).map_err(|_| CloudAgentError::Vault {
        message: "the saved routines could not be read".to_string(),
    })
}

/// Writes `routines` to the vault, deleting the record when the list is empty.
///
/// # Errors
///
/// Returns [`CloudAgentError::Vault`] when the vault cannot be written.
pub(super) fn store(
    vault: &SecretVault,
    routines: &[RoutineRecord],
) -> Result<(), CloudAgentError> {
    if routines.is_empty() {
        vault.delete(RECORD)?;
        return Ok(());
    }
    let json =
        Zeroizing::new(
            serde_json::to_string(routines).map_err(|e| CloudAgentError::Vault {
                message: e.to_string(),
            })?,
        );
    vault.write(RECORD, &json)?;
    Ok(())
}

/// The saved routines without their URLs and tokens.
pub(super) fn list(vault: &SecretVault) -> Result<Vec<ClaudeRoutine>, CloudAgentError> {
    Ok(load(vault)?.iter().map(RoutineRecord::public).collect())
}

/// Adds a routine or changes a saved one.
///
/// The routine changed is the one `input.id` names, or else the one whose id the URL carries;
/// adding one needs both its URL and its token. A new URL gives the routine that URL's id, and
/// another saved routine of that id is replaced.
pub(super) fn save(
    vault: &SecretVault,
    input: ClaudeRoutineInput,
) -> Result<ClaudeRoutine, CloudAgentError> {
    if let Some(id) = &input.id {
        check_routine_id(id)?;
    }
    let (name, repos) = check_routine_labels(&input.name, &input.repos)?;
    let url_id = input.url.as_deref().map(routine_id_from_url).transpose()?;
    if let Some(token) = &input.token {
        check_routine_token(token)?;
    }

    let mut routines = load(vault)?;
    let target = input.id.clone().or_else(|| url_id.clone());
    let index = target
        .as_deref()
        .and_then(|id| routines.iter().position(|r| r.id == id));
    if input.id.is_some() && index.is_none() {
        return Err(CloudAgentError::NotFound);
    }

    let saved = match index {
        Some(index) => {
            let mut record = routines.remove(index);
            record.name = name;
            record.repos = repos;
            if let (Some(url), Some(id)) = (input.url, url_id) {
                record.url = url;
                record.id = id;
            }
            if let Some(token) = input.token {
                record.token = token;
            }
            record
        }
        None => {
            let (Some(url), Some(id), Some(token)) = (input.url, url_id, input.token) else {
                return Err(CloudAgentError::bad_input(
                    "a new routine needs its URL and token",
                ));
            };
            RoutineRecord {
                id,
                name,
                repos,
                url,
                token,
            }
        }
    };
    routines.retain(|r| r.id != saved.id);
    let public = saved.public();
    let at = index.map_or(routines.len(), |i| i.min(routines.len()));
    routines.insert(at, saved);
    store(vault, &routines)?;
    log::warn!(target: "audit", "event=cloud_agent_claude_routine_saved id={}", public.id);
    Ok(public)
}

/// Deletes the routine `id`, if saved.
pub(super) fn remove(vault: &SecretVault, id: &str) -> Result<(), CloudAgentError> {
    check_routine_id(id)?;
    let mut routines = load(vault)?;
    let before = routines.len();
    routines.retain(|r| r.id != id);
    if routines.len() != before {
        store(vault, &routines)?;
    }
    log::warn!(target: "audit", "event=cloud_agent_claude_routine_removed id={id}");
    Ok(())
}

/// Starts the saved routine `id` with `text`, after checking its saved URL is its trigger URL.
pub(super) async fn fire(
    vault: &SecretVault,
    id: &str,
    text: &str,
) -> Result<ClaudeSession, CloudAgentError> {
    fire_saved(vault, id, text, true).await
}

/// Starts the saved routine `id` with `text`, whatever URL it was saved with.
#[cfg(test)]
pub(super) async fn fire_any_url(
    vault: &SecretVault,
    id: &str,
    text: &str,
) -> Result<ClaudeSession, CloudAgentError> {
    fire_saved(vault, id, text, false).await
}

/// Starts the saved routine `id` with `text`; with `check_url`, a saved URL that is not the
/// routine's trigger URL is refused.
async fn fire_saved(
    vault: &SecretVault,
    id: &str,
    text: &str,
    check_url: bool,
) -> Result<ClaudeSession, CloudAgentError> {
    check_routine_id(id)?;
    check_text(text)?;
    let routine = load(vault)?
        .into_iter()
        .find(|r| r.id == id)
        .ok_or(CloudAgentError::NotConfigured)?;
    if check_url && routine_id_from_url(&routine.url).ok().as_deref() != Some(id) {
        return Err(CloudAgentError::Vault {
            message: "the saved routine's URL is not its trigger URL".to_string(),
        });
    }
    let session = fire_at(&routine.url, &routine.token, text).await?;
    log::warn!(target: "audit", "event=cloud_agent_claude_routine_fired id={id}");
    Ok(session)
}

/// POSTs `text` to the trigger `url` with `token`, and returns the session it started, whose
/// URL must be on `https://claude.ai/`.
async fn fire_at(url: &str, token: &str, text: &str) -> Result<ClaudeSession, CloudAgentError> {
    let request = with_bearer(http_client().post(url), token)?
        .header("anthropic-version", ANTHROPIC_VERSION)
        .header("Content-Type", "application/json")
        .body(serde_json::json!({ "text": text }).to_string());
    let (status, body) = send(request, Service::Anthropic).await?;
    let answer: FireAnswer =
        serde_json::from_slice(&body).map_err(|_| CloudAgentError::unexpected_answer(status))?;
    if answer.claude_code_session_id.is_empty()
        || !answer
            .claude_code_session_url
            .starts_with("https://claude.ai/")
        || answer
            .claude_code_session_url
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(CloudAgentError::unexpected_answer(status));
    }
    Ok(ClaudeSession {
        session_id: answer.claude_code_session_id,
        session_url: answer.claude_code_session_url,
    })
}
