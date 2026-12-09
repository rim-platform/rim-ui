//! Tests of the cloud agent commands' logic against a local HTTP server.

use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

use serde_json::{json, Value};
use zeroize::Zeroizing;

use super::claude::{self, RoutineRecord};
use super::github;
use super::*;

const GITHUB_TOKEN: &str = "ghp_abcdefghijklmnopqrstuvwxyz0123";
const ROUTINE_TOKEN: &str = "sk-ant-oat01-abcdefghijklmnopqrstuvwxyz";
const ROUTINE_URL: &str = "https://api.anthropic.com/v1/claude_code/routines/trig_01abc/fire";

/// One request the server received.
struct Seen {
    method: String,
    path: String,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl Seen {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap()
    }
}

/// A local HTTP server answering every request with one fixed response, recording what it
/// receives, until dropped.
struct Server {
    url: String,
    seen: Arc<Mutex<Vec<Seen>>>,
    server: Arc<tiny_http::Server>,
    thread: Option<JoinHandle<()>>,
}

impl Server {
    fn start(status: u16, headers: &[(&str, &str)], body: &str) -> Self {
        let server = Arc::new(tiny_http::Server::http("127.0.0.1:0").unwrap());
        let url = format!("http://{}", server.server_addr().to_ip().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let headers: Vec<(String, String)> = headers
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        let body = body.to_string();
        let (serving, recording) = (server.clone(), seen.clone());
        let thread = thread::spawn(move || {
            for mut request in serving.incoming_requests() {
                let mut received = Vec::new();
                let _ = request.as_reader().read_to_end(&mut received);
                recording.lock().unwrap().push(Seen {
                    method: request.method().as_str().to_string(),
                    path: request.url().to_string(),
                    headers: request
                        .headers()
                        .iter()
                        .map(|h| (h.field.to_string(), h.value.to_string()))
                        .collect(),
                    body: received,
                });
                let mut reply = tiny_http::Response::from_data(body.clone().into_bytes())
                    .with_status_code(status);
                for (k, v) in &headers {
                    reply.add_header(
                        tiny_http::Header::from_bytes(k.as_bytes(), v.as_bytes()).unwrap(),
                    );
                }
                let _ = request.respond(reply);
            }
        });
        Self {
            url,
            seen,
            server,
            thread: Some(thread),
        }
    }

    fn json(status: u16, body: Value) -> Self {
        Self::start(
            status,
            &[("Content-Type", "application/json")],
            &body.to_string(),
        )
    }

    fn seen(&self) -> std::sync::MutexGuard<'_, Vec<Seen>> {
        self.seen.lock().unwrap()
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.server.unblock();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

/// A vault in a fresh temporary directory, kept alive by the returned guard.
fn vault() -> (tempfile::TempDir, SecretVault) {
    let dir = tempfile::tempdir().unwrap();
    let vault = SecretVault::for_tests(dir.path());
    (dir, vault)
}

/// A vault already holding the GitHub token for `octocat`.
fn connected_vault() -> (tempfile::TempDir, SecretVault) {
    let (dir, vault) = vault();
    vault
        .write(
            github::RECORD,
            &json!({"token": GITHUB_TOKEN, "login": "octocat"}).to_string(),
        )
        .unwrap();
    (dir, vault)
}

fn task_request(base_ref: Option<&str>) -> GithubTaskRequest {
    GithubTaskRequest {
        owner: "rim-platform".into(),
        repo: "rim-ui".into(),
        prompt: "Fix the flaky test".into(),
        base_ref: base_ref.map(str::to_string),
        create_pull_request: true,
    }
}

fn routine_input(
    id: Option<&str>,
    name: &str,
    url: Option<&str>,
    token: Option<&str>,
) -> ClaudeRoutineInput {
    ClaudeRoutineInput {
        id: id.map(str::to_string),
        name: name.into(),
        repos: "rim-platform/rim-ui".into(),
        url: url.map(str::to_string),
        token: token.map(|t| Zeroizing::new(t.to_string())),
    }
}

fn is_bad_input<T>(result: Result<T, CloudAgentError>) -> bool {
    matches!(result, Err(CloudAgentError::BadInput { .. }))
}

fn stored(vault: &SecretVault, name: &str) -> Option<Value> {
    vault
        .read(name)
        .unwrap()
        .map(|s| serde_json::from_str(&s).unwrap())
}

// ─── Input checks ───────────────────────────────────────────────────────────

#[test]
fn owner_check() {
    for ok in ["a", "rim-platform", "A1-b2", &"a".repeat(39)] {
        assert!(check_owner(ok).is_ok(), "{ok} is accepted");
    }
    for bad in [
        "",
        "-rim",
        "rim_platform",
        "rim.platform",
        "rim/x",
        &"a".repeat(40),
        "é",
    ] {
        assert!(is_bad_input(check_owner(bad)), "{bad} is refused");
    }
}

#[test]
fn repo_check() {
    for ok in ["rim-ui", "a", "x.y_z-1", "...", &"a".repeat(100)] {
        assert!(check_repo(ok).is_ok(), "{ok} is accepted");
    }
    for bad in ["", ".", "..", "a/b", "a b", "a?b", &"a".repeat(101)] {
        assert!(is_bad_input(check_repo(bad)), "{bad} is refused");
    }
}

#[test]
fn base_ref_check() {
    for ok in ["main", "feature/x-1", "v1.2", "é", &"a".repeat(255)] {
        assert!(check_base_ref(ok).is_ok(), "{ok} is accepted");
    }
    for bad in [
        "",
        "a b",
        "a\tb",
        "a\u{7}b",
        "a..b",
        "-main",
        &"a".repeat(256),
    ] {
        assert!(is_bad_input(check_base_ref(bad)), "{bad:?} is refused");
    }
}

#[test]
fn task_id_check() {
    for ok in ["1", "abc_DEF-123", &"a".repeat(100)] {
        assert!(check_task_id(ok).is_ok(), "{ok} is accepted");
    }
    for bad in ["", "a.b", "a/b", "../x", &"a".repeat(101)] {
        assert!(is_bad_input(check_task_id(bad)), "{bad} is refused");
    }
}

#[test]
fn text_check() {
    assert!(check_text("x").is_ok());
    assert!(check_text(&"é".repeat(TEXT_LIMIT)).is_ok());
    assert!(is_bad_input(check_text("")));
    assert!(is_bad_input(check_text(" \n\t ")));
    assert!(matches!(
        check_text(&"a".repeat(65_537)),
        Err(CloudAgentError::TooLong { limit: 65_536 })
    ));
}

#[test]
fn github_token_check() {
    assert!(check_github_token(GITHUB_TOKEN).is_ok());
    assert!(check_github_token(&"a".repeat(20)).is_ok());
    assert!(check_github_token(&"a".repeat(255)).is_ok());
    for bad in [
        "a".repeat(19),
        "a".repeat(256),
        format!("{GITHUB_TOKEN} x"),
        format!("{GITHUB_TOKEN}\n"),
    ] {
        assert!(is_bad_input(check_github_token(&bad)), "{bad:?} is refused");
    }
}

#[test]
fn routine_token_check() {
    assert!(check_routine_token(ROUTINE_TOKEN).is_ok());
    assert!(check_routine_token(&format!("sk-ant-{}", "a".repeat(493))).is_ok());
    for bad in [
        "sk-ant-short".to_string(),
        format!("sk-ant-{}", "a".repeat(494)),
        "sk-xyz-abcdefghijklmnopqrstuvwxyz".to_string(),
        format!("{ROUTINE_TOKEN} x"),
    ] {
        assert!(
            is_bad_input(check_routine_token(&bad)),
            "{bad:?} is refused"
        );
    }
}

#[test]
fn routine_url_check() {
    assert_eq!(routine_id_from_url(ROUTINE_URL).unwrap(), "trig_01abc");
    let long = format!(
        "https://api.anthropic.com/v1/claude_code/routines/trig_{}/fire",
        "a".repeat(100)
    );
    assert!(routine_id_from_url(&long).is_ok());
    for bad in [
        "http://api.anthropic.com/v1/claude_code/routines/trig_01abc/fire".to_string(),
        "https://api.anthropic.com.evil.example/v1/claude_code/routines/trig_01abc/fire"
            .to_string(),
        "https://api.anthropic.com/v1/claude_code/routines/trig_01abc/fire/".to_string(),
        "https://api.anthropic.com/v1/claude_code/routines/trig_01abc/fire?x=1".to_string(),
        "https://api.anthropic.com/v1/claude_code/routines/trig_/fire".to_string(),
        "https://api.anthropic.com/v1/claude_code/routines/trig_a-b/fire".to_string(),
        "https://api.anthropic.com/v1/claude_code/routines/trig_a/b/fire".to_string(),
        "https://api.anthropic.com/v1/claude_code/routines/abc/fire".to_string(),
        format!(
            "https://api.anthropic.com/v1/claude_code/routines/trig_{}/fire",
            "a".repeat(101)
        ),
    ] {
        assert!(is_bad_input(routine_id_from_url(&bad)), "{bad} is refused");
    }
}

#[test]
fn routine_label_checks() {
    assert_eq!(
        check_routine_labels("  Nightly  ", " a/b ").unwrap(),
        ("Nightly".to_string(), "a/b".to_string())
    );
    assert!(check_routine_labels(&"n".repeat(80), &"r".repeat(200)).is_ok());
    assert!(check_routine_labels("n", "").is_ok());
    assert!(is_bad_input(check_routine_labels("   ", "")));
    assert!(is_bad_input(check_routine_labels(&"n".repeat(81), "")));
    assert!(is_bad_input(check_routine_labels("n", &"r".repeat(201))));
}

// ─── Error mapping and serialization ────────────────────────────────────────

#[test]
fn status_errors_map_to_kinds() {
    let body = br#"{"message":"nope\u0007 here","error":{"message":"anthropic says no"}}"#;
    let gh = |status, retry| status_error(status, retry, body, Service::Github);
    assert!(matches!(gh(401, None), CloudAgentError::TokenRejected));
    assert!(
        matches!(gh(403, None), CloudAgentError::Forbidden { message } if message == "nope here")
    );
    assert!(matches!(gh(404, None), CloudAgentError::NotFound));
    assert!(matches!(gh(400, None), CloudAgentError::Invalid { .. }));
    assert!(matches!(gh(422, None), CloudAgentError::Invalid { .. }));
    assert!(matches!(
        gh(429, Some("30")),
        CloudAgentError::RateLimited {
            retry_after_secs: Some(30)
        }
    ));
    assert!(matches!(
        gh(503, Some("Wed, 21 Oct 2026 07:28:00 GMT")),
        CloudAgentError::RateLimited {
            retry_after_secs: None
        }
    ));
    assert!(matches!(
        gh(500, None),
        CloudAgentError::Provider { status: 500, message } if message == "nope here"
    ));
    assert!(matches!(
        status_error(500, None, body, Service::Anthropic),
        CloudAgentError::Provider { message, .. } if message == "anthropic says no"
    ));
    assert!(matches!(
        status_error(502, None, b"<html>bad gateway</html>", Service::Github),
        CloudAgentError::Provider { status: 502, message } if message.is_empty()
    ));
    let long = json!({ "message": "x".repeat(1000) }).to_string();
    match status_error(403, None, long.as_bytes(), Service::Github) {
        CloudAgentError::Forbidden { message } => assert_eq!(message.chars().count(), 300),
        other => panic!("unexpected {other:?}"),
    }
}

#[test]
fn errors_serialize_tagged_by_kind() {
    let cases = [
        (
            CloudAgentError::RateLimited {
                retry_after_secs: Some(30),
            },
            r#"{"kind":"rate_limited","retryAfterSecs":30}"#,
        ),
        (
            CloudAgentError::RateLimited {
                retry_after_secs: None,
            },
            r#"{"kind":"rate_limited","retryAfterSecs":null}"#,
        ),
        (
            CloudAgentError::NotConfigured,
            r#"{"kind":"not_configured"}"#,
        ),
        (
            CloudAgentError::TokenRejected,
            r#"{"kind":"token_rejected"}"#,
        ),
        (
            CloudAgentError::Provider {
                status: 500,
                message: "boom".into(),
            },
            r#"{"kind":"provider","status":500,"message":"boom"}"#,
        ),
        (
            CloudAgentError::TooLong { limit: 65_536 },
            r#"{"kind":"too_long","limit":65536}"#,
        ),
        (
            CloudAgentError::BadInput {
                message: "x".into(),
            },
            r#"{"kind":"bad_input","message":"x"}"#,
        ),
    ];
    for (error, expected) in cases {
        assert_eq!(serde_json::to_string(&error).unwrap(), expected);
    }
}

#[test]
fn task_info_serializes_in_camel_case() {
    let info = CloudTaskInfo {
        id: "t1".into(),
        html_url: Some("https://github.com/o/r/tasks/t1".into()),
        state: GithubTaskState::WaitingForUser,
        pull_request_opened: true,
        error_message: None,
    };
    assert_eq!(
        serde_json::to_value(&info).unwrap(),
        json!({
            "id": "t1",
            "htmlUrl": "https://github.com/o/r/tasks/t1",
            "state": "waiting_for_user",
            "pullRequestOpened": true,
            "errorMessage": null,
        })
    );
    let session = ClaudeSession {
        session_id: "s".into(),
        session_url: "https://claude.ai/code/s".into(),
    };
    assert_eq!(
        serde_json::to_value(&session).unwrap(),
        json!({"sessionId": "s", "sessionUrl": "https://claude.ai/code/s"})
    );
}

#[test]
fn task_request_and_routine_input_read_camel_case() {
    let request: GithubTaskRequest = serde_json::from_value(json!({
        "owner": "o", "repo": "r", "prompt": "p", "baseRef": null, "createPullRequest": false
    }))
    .unwrap();
    assert_eq!(request.base_ref, None);
    assert!(!request.create_pull_request);
    let input: ClaudeRoutineInput = serde_json::from_value(json!({
        "id": null, "name": "n", "repos": "", "url": ROUTINE_URL, "token": ROUTINE_TOKEN
    }))
    .unwrap();
    assert_eq!(
        input.token.as_deref().map(String::as_str),
        Some(ROUTINE_TOKEN)
    );
}

// ─── GitHub ─────────────────────────────────────────────────────────────────

#[tokio::test]
async fn connect_stores_the_token_after_github_accepts_it() {
    let server = Server::json(200, json!({"login": "octocat", "id": 1}));
    let (_dir, vault) = vault();
    let account = github::connect(&vault, &server.url, GITHUB_TOKEN)
        .await
        .unwrap();
    assert_eq!(account.login, "octocat");
    assert_eq!(
        stored(&vault, github::RECORD).unwrap(),
        json!({"token": GITHUB_TOKEN, "login": "octocat"})
    );
    let seen = server.seen();
    assert_eq!(seen[0].method, "GET");
    assert_eq!(seen[0].path, "/user");
    assert_eq!(
        seen[0].header("Authorization"),
        Some(format!("Bearer {GITHUB_TOKEN}").as_str())
    );
    drop(seen);
    assert_eq!(
        github::status(&vault).unwrap(),
        Some(GithubAccount {
            login: "octocat".into()
        })
    );
    let serialized = serde_json::to_string(&account).unwrap()
        + &serde_json::to_string(&github::status(&vault).unwrap()).unwrap();
    assert!(!serialized.contains(GITHUB_TOKEN));
}

#[tokio::test]
async fn connect_with_a_refused_token_stores_nothing() {
    let server = Server::json(401, json!({"message": "Bad credentials"}));
    let (_dir, vault) = vault();
    let result = github::connect(&vault, &server.url, GITHUB_TOKEN).await;
    assert!(matches!(result, Err(CloudAgentError::TokenRejected)));
    assert!(vault.read(github::RECORD).unwrap().is_none());
    assert_eq!(github::status(&vault).unwrap(), None);
}

#[tokio::test]
async fn connect_refuses_a_malformed_token_before_any_request() {
    let server = Server::json(200, json!({"login": "octocat"}));
    let (_dir, vault) = vault();
    assert!(is_bad_input(
        github::connect(&vault, &server.url, "short").await
    ));
    assert!(server.seen().is_empty());
}

#[tokio::test]
async fn check_updates_the_login_and_disconnect_forgets_the_token() {
    let server = Server::json(200, json!({"login": "renamed"}));
    let (_dir, vault) = connected_vault();
    let account = github::check(&vault, &server.url).await.unwrap();
    assert_eq!(account.login, "renamed");
    assert_eq!(
        stored(&vault, github::RECORD).unwrap(),
        json!({"token": GITHUB_TOKEN, "login": "renamed"})
    );
    github::disconnect(&vault).unwrap();
    github::disconnect(&vault).unwrap();
    assert_eq!(github::status(&vault).unwrap(), None);
    assert!(matches!(
        github::check(&vault, &server.url).await,
        Err(CloudAgentError::NotConfigured)
    ));
}

#[tokio::test]
async fn start_sends_githubs_headers_and_body() {
    let server = Server::json(
        201,
        json!({
            "id": "task_1",
            "html_url": "https://github.com/rim-platform/rim-ui/tasks/task_1",
            "state": "queued",
            "artifacts": [],
            "sessions": [],
        }),
    );
    let (_dir, vault) = connected_vault();
    let info = github::start(&vault, &server.url, &task_request(None))
        .await
        .unwrap();
    assert_eq!(
        info,
        CloudTaskInfo {
            id: "task_1".into(),
            html_url: Some("https://github.com/rim-platform/rim-ui/tasks/task_1".into()),
            state: GithubTaskState::Queued,
            pull_request_opened: false,
            error_message: None,
        }
    );
    assert!(!serde_json::to_string(&info).unwrap().contains(GITHUB_TOKEN));

    let seen = server.seen();
    let request = &seen[0];
    assert_eq!(request.method, "POST");
    assert_eq!(request.path, "/agents/repos/rim-platform/rim-ui/tasks");
    assert_eq!(
        request.header("Authorization"),
        Some(format!("Bearer {GITHUB_TOKEN}").as_str())
    );
    assert_eq!(
        request.header("Accept"),
        Some("application/vnd.github+json")
    );
    assert_eq!(request.header("X-GitHub-Api-Version"), Some("2026-03-10"));
    assert!(request.header("User-Agent").unwrap().starts_with("RIM/"));
    assert_eq!(
        request.json(),
        json!({"prompt": "Fix the flaky test", "create_pull_request": true})
    );
}

#[tokio::test]
async fn start_sends_the_base_ref_when_given() {
    let server = Server::json(201, json!({"id": "task_2", "state": "queued"}));
    let (_dir, vault) = connected_vault();
    github::start(&vault, &server.url, &task_request(Some("develop")))
        .await
        .unwrap();
    assert_eq!(
        server.seen()[0].json(),
        json!({"prompt": "Fix the flaky test", "create_pull_request": true, "base_ref": "develop"})
    );
}

#[tokio::test]
async fn start_without_a_token_is_not_configured() {
    let server = Server::json(201, json!({"id": "x"}));
    let (_dir, vault) = vault();
    assert!(matches!(
        github::start(&vault, &server.url, &task_request(None)).await,
        Err(CloudAgentError::NotConfigured)
    ));
    assert!(server.seen().is_empty());
}

#[tokio::test]
async fn start_checks_its_input_before_any_request() {
    let server = Server::json(201, json!({"id": "x"}));
    let (_dir, vault) = connected_vault();
    let mut request = task_request(Some("-x"));
    assert!(is_bad_input(
        github::start(&vault, &server.url, &request).await
    ));
    request.base_ref = None;
    request.owner = "-bad".into();
    assert!(is_bad_input(
        github::start(&vault, &server.url, &request).await
    ));
    request.owner = "ok".into();
    request.prompt = "a".repeat(65_537);
    assert!(matches!(
        github::start(&vault, &server.url, &request).await,
        Err(CloudAgentError::TooLong { limit: 65_536 })
    ));
    assert!(server.seen().is_empty());
}

#[tokio::test]
async fn task_maps_githubs_answer() {
    let server = Server::json(
        200,
        json!({
            "id": 42,
            "html_url": "https://evil.example/tasks/42",
            "state": "something_new",
            "artifacts": [{"type": "branch"}, {"type": "pull", "data": {}}],
            "sessions": [
                {"error": {"message": "first"}},
                {"error": {"message": format!("bad\u{1b}[31m {}", "e".repeat(400))}},
            ],
        }),
    );
    let (_dir, vault) = connected_vault();
    let info = github::task(&vault, &server.url, "rim-platform", "rim-ui", "task_1")
        .await
        .unwrap();
    assert_eq!(info.id, "42");
    assert_eq!(info.html_url, None);
    assert_eq!(info.state, GithubTaskState::Unknown);
    assert!(info.pull_request_opened);
    let message = info.error_message.unwrap();
    assert_eq!(message.chars().count(), 300);
    assert!(message.starts_with("bad[31m "));
    assert_eq!(
        server.seen()[0].path,
        "/agents/repos/rim-platform/rim-ui/tasks/task_1"
    );
    assert_eq!(server.seen()[0].method, "GET");

    assert!(is_bad_input(
        github::task(&vault, &server.url, "o", "r", "../x").await
    ));
}

/// Whether an error is the one a case expects.
type ErrorCheck = fn(&CloudAgentError) -> bool;

#[tokio::test]
async fn github_error_statuses_map_to_kinds() {
    let (_dir, vault) = connected_vault();
    let message = json!({"message": "no access"});
    let cases: Vec<(Server, ErrorCheck)> = vec![
        (
            Server::json(403, message.clone()),
            |e| matches!(e, CloudAgentError::Forbidden { message } if message == "no access"),
        ),
        (Server::json(404, message.clone()), |e| {
            matches!(e, CloudAgentError::NotFound)
        }),
        (
            Server::json(422, message.clone()),
            |e| matches!(e, CloudAgentError::Invalid { message } if message == "no access"),
        ),
        (Server::start(429, &[("Retry-After", "17")], "{}"), |e| {
            matches!(
                e,
                CloudAgentError::RateLimited {
                    retry_after_secs: Some(17)
                }
            )
        }),
        (
            Server::json(500, message.clone()),
            |e| matches!(e, CloudAgentError::Provider { status: 500, message } if message == "no access"),
        ),
        (Server::json(401, message.clone()), |e| {
            matches!(e, CloudAgentError::TokenRejected)
        }),
        (
            Server::start(302, &[("Location", "https://example.com/")], ""),
            |e| matches!(e, CloudAgentError::Provider { status: 302, .. }),
        ),
    ];
    for (server, expected) in cases {
        let error = github::start(&vault, &server.url, &task_request(None))
            .await
            .unwrap_err();
        assert!(expected(&error), "unexpected {error:?}");
    }
}

#[tokio::test]
async fn an_unreachable_service_is_a_network_error() {
    let url = {
        let server = Server::json(200, json!({}));
        server.url.clone()
    };
    let (_dir, vault) = vault();
    assert!(matches!(
        github::connect(&vault, &url, GITHUB_TOKEN).await,
        Err(CloudAgentError::Network { .. })
    ));
}

// ─── Claude routines ────────────────────────────────────────────────────────

#[test]
fn save_validates_and_stores_without_returning_secrets() {
    let (_dir, vault) = vault();
    let saved = claude::save(
        &vault,
        routine_input(None, " Nightly ", Some(ROUTINE_URL), Some(ROUTINE_TOKEN)),
    )
    .unwrap();
    assert_eq!(
        saved,
        ClaudeRoutine {
            id: "trig_01abc".into(),
            name: "Nightly".into(),
            repos: "rim-platform/rim-ui".into(),
        }
    );
    assert_eq!(
        stored(&vault, claude::RECORD).unwrap(),
        json!([{
            "id": "trig_01abc",
            "name": "Nightly",
            "repos": "rim-platform/rim-ui",
            "url": ROUTINE_URL,
            "token": ROUTINE_TOKEN,
        }])
    );
    let listed = claude::list(&vault).unwrap();
    assert_eq!(listed, vec![saved.clone()]);
    let serialized =
        serde_json::to_string(&listed).unwrap() + &serde_json::to_string(&saved).unwrap();
    assert!(!serialized.contains(ROUTINE_TOKEN));
    assert!(!serialized.contains("api.anthropic.com"));
    assert!(!serialized.contains("\"url\""));
    assert!(!serialized.contains("\"token\""));
}

#[test]
fn save_refuses_bad_input_and_incomplete_new_routines() {
    let (_dir, vault) = vault();
    let bad_url = "https://api.anthropic.com/v1/claude_code/routines/trig_1/fire?x";
    assert!(is_bad_input(claude::save(
        &vault,
        routine_input(None, "n", Some(bad_url), Some(ROUTINE_TOKEN))
    )));
    assert!(is_bad_input(claude::save(
        &vault,
        routine_input(
            None,
            "n",
            Some(ROUTINE_URL),
            Some("sk-other-abcdefghijklmnopq")
        )
    )));
    assert!(is_bad_input(claude::save(
        &vault,
        routine_input(None, "  ", Some(ROUTINE_URL), Some(ROUTINE_TOKEN))
    )));
    assert!(is_bad_input(claude::save(
        &vault,
        routine_input(None, "n", Some(ROUTINE_URL), None)
    )));
    assert!(is_bad_input(claude::save(
        &vault,
        routine_input(None, "n", None, Some(ROUTINE_TOKEN))
    )));
    assert!(matches!(
        claude::save(&vault, routine_input(Some("trig_none"), "n", None, None)),
        Err(CloudAgentError::NotFound)
    ));
    assert!(claude::list(&vault).unwrap().is_empty());
}

#[test]
fn saving_the_same_trigger_updates_it() {
    let (_dir, vault) = vault();
    claude::save(
        &vault,
        routine_input(None, "First", Some(ROUTINE_URL), Some(ROUTINE_TOKEN)),
    )
    .unwrap();
    let other_token = "sk-ant-oat01-ZYXWVUTSRQPONMLKJIHGF";
    claude::save(
        &vault,
        routine_input(None, "Second", Some(ROUTINE_URL), Some(other_token)),
    )
    .unwrap();
    let stored = stored(&vault, claude::RECORD).unwrap();
    assert_eq!(stored.as_array().unwrap().len(), 1);
    assert_eq!(stored[0]["name"], "Second");
    assert_eq!(stored[0]["token"], other_token);
}

#[test]
fn editing_with_null_url_and_token_keeps_them() {
    let (_dir, vault) = vault();
    claude::save(
        &vault,
        routine_input(None, "First", Some(ROUTINE_URL), Some(ROUTINE_TOKEN)),
    )
    .unwrap();
    let saved = claude::save(
        &vault,
        routine_input(Some("trig_01abc"), "Renamed", None, None),
    )
    .unwrap();
    assert_eq!(saved.name, "Renamed");
    let stored = stored(&vault, claude::RECORD).unwrap();
    assert_eq!(stored[0]["url"], ROUTINE_URL);
    assert_eq!(stored[0]["token"], ROUTINE_TOKEN);
    assert_eq!(stored[0]["name"], "Renamed");
}

#[test]
fn remove_is_idempotent() {
    let (_dir, vault) = vault();
    claude::save(
        &vault,
        routine_input(None, "First", Some(ROUTINE_URL), Some(ROUTINE_TOKEN)),
    )
    .unwrap();
    claude::remove(&vault, "trig_01abc").unwrap();
    claude::remove(&vault, "trig_01abc").unwrap();
    assert!(claude::list(&vault).unwrap().is_empty());
    assert!(is_bad_input(claude::remove(&vault, "nope")));
}

/// Saves a routine whose trigger URL is `url`, past the URL check.
fn store_routine(vault: &SecretVault, url: String) {
    claude::store(
        vault,
        &[RoutineRecord {
            id: "trig_01abc".into(),
            name: "Nightly".into(),
            repos: String::new(),
            url,
            token: Zeroizing::new(ROUTINE_TOKEN.into()),
        }],
    )
    .unwrap();
}

#[tokio::test]
async fn fire_sends_the_text_and_returns_the_session() {
    let server = Server::json(
        200,
        json!({
            "type": "routine_fire",
            "claude_code_session_id": "session_01",
            "claude_code_session_url": "https://claude.ai/code/session_01",
        }),
    );
    let (_dir, vault) = vault();
    store_routine(
        &vault,
        format!("{}/v1/claude_code/routines/trig_01abc/fire", server.url),
    );
    let session = claude::fire_any_url(&vault, "trig_01abc", "Look at #dev")
        .await
        .unwrap();
    assert_eq!(
        session,
        ClaudeSession {
            session_id: "session_01".into(),
            session_url: "https://claude.ai/code/session_01".into(),
        }
    );
    assert!(!serde_json::to_string(&session)
        .unwrap()
        .contains(ROUTINE_TOKEN));
    let seen = server.seen();
    assert_eq!(seen[0].method, "POST");
    assert_eq!(seen[0].path, "/v1/claude_code/routines/trig_01abc/fire");
    assert_eq!(
        seen[0].header("Authorization"),
        Some(format!("Bearer {ROUTINE_TOKEN}").as_str())
    );
    assert_eq!(seen[0].header("anthropic-version"), Some("2026-10-21"));
    assert_eq!(seen[0].header("Content-Type"), Some("application/json"));
    assert!(seen[0].header("User-Agent").unwrap().starts_with("RIM/"));
    assert_eq!(seen[0].json(), json!({"text": "Look at #dev"}));
}

#[tokio::test]
async fn fire_refuses_a_session_url_off_claude_ai() {
    let server = Server::json(
        200,
        json!({
            "claude_code_session_id": "session_01",
            "claude_code_session_url": "https://claude.ai.evil.example/code/session_01",
        }),
    );
    let (_dir, vault) = vault();
    store_routine(&vault, format!("{}/fire", server.url));
    assert!(matches!(
        claude::fire_any_url(&vault, "trig_01abc", "go").await,
        Err(CloudAgentError::Provider { status: 200, message }) if message == "unexpected answer"
    ));
}

#[tokio::test]
async fn fire_maps_anthropic_errors_and_checks_its_input() {
    let server = Server::json(
        400,
        json!({"type": "error", "error": {"type": "invalid_request_error", "message": "too much"}}),
    );
    let (_dir, vault) = vault();
    store_routine(&vault, format!("{}/fire", server.url));
    assert!(matches!(
        claude::fire_any_url(&vault, "trig_01abc", "go").await,
        Err(CloudAgentError::Invalid { message }) if message == "too much"
    ));
    assert!(matches!(
        claude::fire_any_url(&vault, "trig_01abc", &"a".repeat(65_537)).await,
        Err(CloudAgentError::TooLong { limit: 65_536 })
    ));
    assert!(is_bad_input(
        claude::fire_any_url(&vault, "trig_01abc", "  ").await
    ));
    assert!(matches!(
        claude::fire_any_url(&vault, "trig_other", "go").await,
        Err(CloudAgentError::NotConfigured)
    ));
    assert_eq!(server.seen().len(), 1);
}

#[tokio::test]
async fn fire_refuses_a_saved_url_that_is_not_the_trigger_url() {
    let server = Server::json(
        200,
        json!({
            "claude_code_session_id": "session_01",
            "claude_code_session_url": "https://claude.ai/code/session_01",
        }),
    );
    let (_dir, vault) = vault();
    store_routine(&vault, format!("{}/fire", server.url));
    assert!(matches!(
        claude::fire(&vault, "trig_01abc", "go").await,
        Err(CloudAgentError::Vault { .. })
    ));
    assert!(server.seen().is_empty());
}

#[tokio::test]
async fn fire_refuses_a_session_url_with_spaces() {
    let server = Server::json(
        200,
        json!({
            "claude_code_session_id": "session_01",
            "claude_code_session_url": "https://claude.ai/code/session 01",
        }),
    );
    let (_dir, vault) = vault();
    store_routine(&vault, format!("{}/fire", server.url));
    assert!(matches!(
        claude::fire_any_url(&vault, "trig_01abc", "go").await,
        Err(CloudAgentError::Provider { status: 200, .. })
    ));
}
