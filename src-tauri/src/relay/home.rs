//! Talking to the app's own server from the desktop: every request the webview makes to it
//! (GraphQL, uploads, downloads, media, the discovery document) and its WebSocket go through
//! here, with a cookie jar the Tauri side keeps. The page runs on its own origin and the server
//! on another site, and a webview may refuse such cross-site cookies (WKWebView on macOS does),
//! so the session cookie never lives in the webview.
//!
//! The jar follows a browser's rules: a cookie without `Max-Age` or `Expires` lives in memory
//! until the app quits; a persistent one is kept in the secret vault as
//! `home-session:<api base>`, and dropped once it expires. A base with no record there takes
//! the session cookies the webview still holds for it, once, and they are deleted from the
//! webview's store.
//!
//! Only the server's `/api` (and below) and its discovery document are reachable, through a
//! fixed set of request and response headers, without following redirects.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, COOKIE};
use reqwest::{redirect, Client, Method, Url};
use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tauri::{Runtime, State, Webview};

use super::direct::{
    cookie_header, read_capped, read_set_cookie, set_cookie_fields, unix_now, DirectError,
    SocketEvent, Sockets, CSRF_COOKIE, CSRF_HEADER,
};
use crate::secret_store::SecretVault;

type Result<T> = std::result::Result<T, DirectError>;

/// The largest request or response body: the server takes attachments up to 25 MiB and relays
/// a hosted space's answers up to 32 MiB; the rest is room for multipart framing.
const MAX_BODY_BYTES: usize = 40 * 1024 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const READ_TIMEOUT: Duration = Duration::from_secs(60);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10 * 60);
/// The header carrying a fetch's URL, method and headers: base64url of their JSON.
const ARGS_HEADER: &str = "x-rim-args";
const DISCOVERY_PATH: &str = "/.well-known/rim-server";
const RECORD_PREFIX: &str = "home-session:";
const RECORD_VERSION: u32 = 1;
const SESSION_COOKIE: &str = "rim_session";

/// Request headers passed on from the webview; any other is dropped.
const REQUEST_HEADERS: &[&str] = &[
    "content-type",
    "accept",
    "x-csrf-token",
    "x-rim-session-secret",
    "x-request-id",
    "range",
    "rim-device-request",
    "rim-device-signature",
];

/// Response headers handed back to the webview; any other is dropped.
const RESPONSE_HEADERS: &[&str] = &[
    "content-type",
    "content-disposition",
    "content-length",
    "retry-after",
    "cache-control",
    "etag",
    "last-modified",
    "rim-host-response",
    "rim-host-signature",
];

/// One cookie in the jar: its value and when it expires in Unix seconds (`None`: with the
/// session).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Cookie {
    value: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    expires_at: Option<i64>,
}

impl Cookie {
    fn live(&self, now: i64) -> bool {
        self.expires_at.is_none_or(|at| at > now)
    }
}

type Jar = BTreeMap<String, Cookie>;

/// The persistent cookies of a base as the vault keeps them.
#[derive(Debug, Serialize, Deserialize)]
struct Record {
    v: u32,
    cookies: Jar,
}

/// The cookies of `jar` that outlive the session.
fn persistent(jar: &Jar) -> Jar {
    jar.iter()
        .filter(|(_, cookie)| cookie.expires_at.is_some())
        .map(|(name, cookie)| (name.clone(), cookie.clone()))
        .collect()
}

/// The app's server: where it answers, and the cookies it set.
#[derive(Debug, Default)]
struct Home {
    base: Option<Base>,
    cookies: Jar,
}

/// An API base: `http(s)://host[:port][/prefix]`, the text without a trailing slash.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Base {
    text: String,
    url: Url,
}

impl Base {
    /// The path prefix, empty for a base at the origin's root.
    fn prefix(&self) -> &str {
        self.url.path().trim_end_matches('/')
    }

    fn same_origin(&self, url: &Url) -> bool {
        url.host_str() == self.url.host_str()
            && url.port_or_known_default() == self.url.port_or_known_default()
    }
}

/// The API base as the webview names it: `http(s)://host[:port][/prefix]`, no query, fragment
/// or credentials.
fn checked_base(text: &str) -> Result<Base> {
    let invalid = || DirectError::Invalid(format!("not an API base: {text}"));
    let url = Url::parse(text).map_err(|_| invalid())?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(invalid());
    }
    let trimmed = url.as_str().trim_end_matches('/').to_string();
    Ok(Base {
        url: Url::parse(&trimmed).map_err(|_| invalid())?,
        text: trimmed,
    })
}

/// Whether `path` carries an encoded dot, slash or backslash, which a server could read as
/// another path than the one checked.
fn has_encoded_separator(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    lower.contains("%2e") || lower.contains("%2f") || lower.contains("%5c") || path.contains('\\')
}

/// A URL a fetch may reach: `<base>/api`, a path below it, or `<base>/.well-known/rim-server`.
fn checked_fetch_url(base: &Base, url: &str) -> Result<Url> {
    let invalid = || DirectError::Invalid(format!("not a request to this app's server: {url}"));
    let parsed = Url::parse(url).map_err(|_| invalid())?;
    let path = parsed.path();
    let api = format!("{}/api", base.prefix());
    let allowed_path = path == api
        || path.starts_with(&format!("{api}/"))
        || path == format!("{}{DISCOVERY_PATH}", base.prefix());
    if parsed.scheme() != base.url.scheme()
        || !base.same_origin(&parsed)
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.fragment().is_some()
        || has_encoded_separator(path)
        || !allowed_path
    {
        return Err(invalid());
    }
    Ok(parsed)
}

/// The WebSocket URL a socket may open: `<base as ws(s)>/api/ws`, nothing after it.
fn checked_socket_url(base: &Base, url: &str) -> Result<Url> {
    let invalid = || DirectError::Invalid(format!("not this app's server's socket: {url}"));
    let parsed = Url::parse(url).map_err(|_| invalid())?;
    let scheme = match base.url.scheme() {
        "https" => "wss",
        _ => "ws",
    };
    if parsed.scheme() != scheme
        || !base.same_origin(&parsed)
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
        || parsed.path() != format!("{}/api/ws", base.prefix())
    {
        return Err(invalid());
    }
    Ok(parsed)
}

/// `headers` reduced to the request headers the server may see, names lowercased.
fn request_headers(headers: &[(String, String)]) -> Result<HeaderMap> {
    let mut map = HeaderMap::new();
    for (name, value) in headers {
        let name = name.to_ascii_lowercase();
        if !REQUEST_HEADERS.contains(&name.as_str()) {
            continue;
        }
        let name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| DirectError::Invalid("a header is malformed".into()))?;
        let value = HeaderValue::from_str(value)
            .map_err(|_| DirectError::Invalid("a header is malformed".into()))?;
        map.insert(name, value);
    }
    Ok(map)
}

/// The response headers handed back, names lowercased.
fn response_headers(headers: &HeaderMap) -> Vec<(String, String)> {
    RESPONSE_HEADERS
        .iter()
        .filter_map(|name| {
            let value = headers.get(*name)?.to_str().ok()?;
            Some(((*name).to_string(), value.to_string()))
        })
        .collect()
}

/// A request method the server serves.
fn checked_method(method: &str) -> Result<Method> {
    match method.to_ascii_uppercase().as_str() {
        "GET" => Ok(Method::GET),
        "HEAD" => Ok(Method::HEAD),
        "POST" => Ok(Method::POST),
        "PUT" => Ok(Method::PUT),
        "PATCH" => Ok(Method::PATCH),
        "DELETE" => Ok(Method::DELETE),
        _ => Err(DirectError::Invalid(format!(
            "not a request method: {method}"
        ))),
    }
}

fn client() -> &'static Client {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .read_timeout(READ_TIMEOUT)
            .timeout(REQUEST_TIMEOUT)
            .redirect(redirect::Policy::none())
            .build()
            .unwrap_or_default()
    })
}

fn record_name(base: &str) -> String {
    format!("{RECORD_PREFIX}{base}")
}

/// The live cookies the vault keeps for `base`, or `None` when it keeps no record. A record
/// whose cookies all expired is deleted and reads as an empty jar.
fn load_record(
    vault: &SecretVault,
    base: &str,
    now: i64,
) -> std::result::Result<Option<Jar>, String> {
    let Some(raw) = vault.read(&record_name(base)).map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let record = match serde_json::from_str::<Record>(&raw) {
        Ok(record) if record.v == RECORD_VERSION => record,
        Ok(_) | Err(_) => {
            log::warn!("[home] the kept session of {base} is not readable; it is dropped");
            let _ = vault.delete(&record_name(base));
            return Ok(Some(Jar::new()));
        }
    };
    let jar: Jar = record
        .cookies
        .into_iter()
        .filter(|(_, cookie)| cookie.expires_at.is_some() && cookie.live(now))
        .collect();
    if jar.is_empty() {
        vault
            .delete(&record_name(base))
            .map_err(|e| e.to_string())?;
    }
    Ok(Some(jar))
}

/// Keep the persistent cookies of `jar` as `base`'s record, or delete the record when it has
/// none.
fn save_record(vault: &SecretVault, base: &str, jar: &Jar) -> std::result::Result<(), String> {
    let cookies = persistent(jar);
    if cookies.is_empty() {
        return vault.delete(&record_name(base)).map_err(|e| e.to_string());
    }
    let raw = serde_json::to_string(&Record {
        v: RECORD_VERSION,
        cookies,
    })
    .map_err(|e| e.to_string())?;
    vault
        .write(&record_name(base), &raw)
        .map_err(|e| e.to_string())
}

/// Where a base's session cookies may still be from before the jar: the webview's own store.
trait CookieSource {
    /// The session cookies held for `url` (`rim_session` and `rim_csrf` only).
    fn read(&mut self, url: &Url) -> Vec<(String, Cookie)>;
    /// Delete what [`CookieSource::read`] returned from the store.
    fn forget(&mut self);
}

/// The webview's cookie store.
struct WebviewCookies<R: Runtime> {
    webview: Webview<R>,
    found: Vec<tauri::webview::Cookie<'static>>,
}

impl<R: Runtime> CookieSource for WebviewCookies<R> {
    fn read(&mut self, url: &Url) -> Vec<(String, Cookie)> {
        let cookies = match self.webview.cookies_for_url(url.clone()) {
            Ok(cookies) => cookies,
            Err(e) => {
                log::warn!("[home] the webview's cookies could not be read: {e}");
                return Vec::new();
            }
        };
        self.found = cookies
            .into_iter()
            .filter(|c| c.name() == SESSION_COOKIE || c.name() == CSRF_COOKIE)
            .collect();
        self.found
            .iter()
            .map(|c| {
                let expires_at = c
                    .max_age()
                    .map(|age| unix_now().saturating_add(age.whole_seconds()))
                    .or_else(|| c.expires_datetime().map(|at| at.unix_timestamp()));
                (
                    c.name().to_string(),
                    Cookie {
                        value: c.value().to_string(),
                        expires_at,
                    },
                )
            })
            .collect()
    }

    fn forget(&mut self) {
        for cookie in self.found.drain(..) {
            if let Err(e) = self.webview.delete_cookie(cookie) {
                log::warn!("[home] a cookie could not be deleted from the webview: {e}");
            }
        }
    }
}

/// The cookies `base` starts with: the vault's record, else what `source` holds (kept in the
/// vault and then deleted from `source`), else none. When the vault cannot be read, `source`'s
/// cookies are used for this run and stay where they are.
fn starting_cookies(
    vault: &SecretVault,
    base: &Base,
    now: i64,
    source: &mut dyn CookieSource,
) -> Jar {
    let forget = match load_record(vault, &base.text, now) {
        Ok(Some(jar)) => return jar,
        Ok(None) => true,
        Err(e) => {
            log::warn!(
                "[home] the kept session of {} could not be read: {e}",
                base.text
            );
            false
        }
    };
    let api = Url::parse(&format!("{}/api/", base.text)).unwrap_or_else(|_| base.url.clone());
    let jar: Jar = source
        .read(&api)
        .into_iter()
        .filter(|(_, cookie)| cookie.live(now) && !cookie.value.is_empty())
        .collect();
    if jar.is_empty() {
        return jar;
    }
    let saved = match save_record(vault, &base.text, &jar) {
        Ok(()) => true,
        Err(e) => {
            log::warn!("[home] the webview's session could not be kept: {e}");
            false
        }
    };
    if forget && saved {
        source.forget();
    }
    jar
}

/// The app's server and its cookie jar, its open sockets, and the vault that keeps its
/// persistent cookies; cheap to clone, every clone the same state.
#[derive(Clone)]
pub(crate) struct HomeState(Arc<Shared>);

struct Shared {
    vault: Arc<SecretVault>,
    home: Mutex<Home>,
    opening: tokio::sync::Mutex<()>,
    saving: Mutex<()>,
    sockets: Sockets,
}

/// A fetch's URL, method and headers.
#[derive(Debug, Deserialize)]
struct FetchArgs {
    url: String,
    method: String,
    #[serde(default)]
    headers: Vec<(String, String)>,
}

/// What the server answered, apart from the body.
#[derive(Debug, Serialize)]
struct FetchHead {
    status: u16,
    headers: Vec<(String, String)>,
}

impl HomeState {
    /// No server yet; its persistent cookies are kept in `vault`.
    pub(crate) fn new(vault: Arc<SecretVault>) -> Self {
        Self(Arc::new(Shared {
            vault,
            home: Mutex::new(Home::default()),
            opening: tokio::sync::Mutex::new(()),
            saving: Mutex::new(()),
            sockets: Sockets::default(),
        }))
    }

    /// Point the jar at `base`, unless it already is: with the vault's record for it, else the
    /// cookies `source` holds, else none.
    async fn open(&self, base: Base, source: impl CookieSource + Send + 'static) -> Result<()> {
        let _opening = self.0.opening.lock().await;
        if self.0.home()?.base.as_ref() == Some(&base) {
            return Ok(());
        }
        let vault = self.0.vault.clone();
        let start = base.clone();
        let cookies = tauri::async_runtime::spawn_blocking(move || {
            let mut source = source;
            starting_cookies(&vault, &start, unix_now(), &mut source)
        })
        .await
        .map_err(|e| DirectError::Invalid(format!("opening the app's server failed: {e}")))?;
        self.0.set_home(base, cookies)
    }

    /// Empty the jar and delete the current base's record.
    async fn clear(&self) -> Result<()> {
        self.0.home()?.cookies.clear();
        let shared = self.0.clone();
        tauri::async_runtime::spawn_blocking(move || shared.save())
            .await
            .map_err(|e| DirectError::Invalid(format!("clearing the session failed: {e}")))?
            .map_err(DirectError::Invalid)
    }

    /// Open a WebSocket to `url` with the jar's cookies.
    async fn socket_open(
        &self,
        url: &str,
        protocol: &str,
        on_event: impl Fn(SocketEvent) + Send + 'static,
    ) -> Result<u64> {
        let base = self.0.base()?;
        let url = checked_socket_url(&base, url)?;
        let (cookies, _) = self.0.cookies_for(&base, unix_now())?;
        self.0
            .sockets
            .open(url.as_str(), protocol, cookies, on_event)
            .await
    }
}

impl Shared {
    fn home(&self) -> Result<std::sync::MutexGuard<'_, Home>> {
        self.home
            .lock()
            .map_err(|_| DirectError::Invalid("the app's server is unavailable".into()))
    }

    fn base(&self) -> Result<Base> {
        self.home()?
            .base
            .clone()
            .ok_or_else(|| DirectError::NoSession("the app's server".into()))
    }

    /// The `Cookie` header and the `rim_csrf` value for a request to `base`, from live cookies.
    fn cookies_for(&self, base: &Base, now: i64) -> Result<(Option<String>, Option<String>)> {
        let home = self.home()?;
        if home.base.as_ref() != Some(base) {
            return Ok((None, None));
        }
        let live = || home.cookies.iter().filter(|(_, c)| c.live(now));
        let header = cookie_header(live().map(|(k, c)| (k.as_str(), c.value.as_str())));
        let csrf = live()
            .find(|(k, _)| k.as_str() == CSRF_COOKIE)
            .map(|(_, c)| c.value.clone());
        Ok((header, csrf))
    }

    /// Apply `fields` from an answer of `base`; answers whether the persistent cookies changed.
    fn take_cookies(&self, base: &Base, fields: &[String], now: i64) -> Result<bool> {
        let mut home = self.home()?;
        if home.base.as_ref() != Some(base) {
            return Ok(false);
        }
        let before = persistent(&home.cookies);
        for field in fields {
            let Some(set) = read_set_cookie(field, now) else {
                continue;
            };
            match set.value {
                Some(value) => {
                    home.cookies.insert(
                        set.name,
                        Cookie {
                            value,
                            expires_at: set.expires_at,
                        },
                    );
                }
                None => {
                    home.cookies.remove(&set.name);
                }
            }
        }
        Ok(persistent(&home.cookies) != before)
    }

    /// Write the current base's persistent cookies to the vault, blocking, or delete its record
    /// when there are none. One write at a time, each of the jar as it is when the write starts.
    fn save(&self) -> std::result::Result<(), String> {
        let _saving = self.saving.lock().unwrap_or_else(|e| e.into_inner());
        let (base, jar) = {
            let home = self.home().map_err(|e| e.to_string())?;
            (home.base.clone(), home.cookies.clone())
        };
        let Some(base) = base else {
            return Ok(());
        };
        save_record(&self.vault, &base.text, &jar)
            .map_err(|e| format!("the session of {} could not be kept: {e}", base.text))
    }

    /// Point the jar at `base` with `cookies`.
    fn set_home(&self, base: Base, cookies: Jar) -> Result<()> {
        let mut home = self.home()?;
        *home = Home {
            base: Some(base),
            cookies,
        };
        Ok(())
    }

    /// Send a request to the app's server with the jar's cookies, and take the cookies it sets.
    async fn fetch(
        self: Arc<Self>,
        args: FetchArgs,
        body: Vec<u8>,
    ) -> Result<(FetchHead, Vec<u8>)> {
        let base = self.base()?;
        let url = checked_fetch_url(&base, &args.url)?;
        let method = checked_method(&args.method)?;
        if body.len() > MAX_BODY_BYTES {
            return Err(DirectError::Invalid("the request is too large".into()));
        }
        let mut headers = request_headers(&args.headers)?;
        let (cookies, csrf) = self.cookies_for(&base, unix_now())?;
        if let Some(cookies) = cookies {
            let value = HeaderValue::from_str(&cookies)
                .map_err(|_| DirectError::Invalid("a cookie is malformed".into()))?;
            headers.insert(COOKIE, value);
        }
        if let Some(csrf) = csrf {
            if !headers.contains_key(CSRF_HEADER) {
                let value = HeaderValue::from_str(&csrf)
                    .map_err(|_| DirectError::Invalid("a cookie is malformed".into()))?;
                headers.insert(CSRF_HEADER, value);
            }
        }
        let mut request = client().request(method.clone(), url).headers(headers);
        if !body.is_empty() || !matches!(method, Method::GET | Method::HEAD) {
            request = request.body(body);
        }
        let response = request
            .send()
            .await
            .map_err(|e| DirectError::Unreachable(e.to_string()))?;
        let fields = set_cookie_fields(&response);
        if self.take_cookies(&base, &fields, unix_now())? {
            let state = self.clone();
            if let Ok(Err(e)) = tauri::async_runtime::spawn_blocking(move || state.save()).await {
                log::warn!("[home] {e}");
            }
        }
        let head = FetchHead {
            status: response.status().as_u16(),
            headers: response_headers(response.headers()),
        };
        let bytes = read_capped(response, MAX_BODY_BYTES).await?;
        Ok((head, bytes))
    }
}

/// The arguments in a raw request's [`ARGS_HEADER`].
fn fetch_args(request: &Request<'_>) -> Result<FetchArgs> {
    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
    let invalid = || DirectError::Invalid(format!("missing or malformed {ARGS_HEADER}"));
    let header = request
        .headers()
        .get(ARGS_HEADER)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(invalid)?;
    let json = URL_SAFE_NO_PAD.decode(header).map_err(|_| invalid())?;
    serde_json::from_slice(&json).map_err(|_| invalid())
}

/// An answer as the webview reads it: the head's JSON length (big-endian u32), the head's
/// JSON, then the body.
fn framed(head: &FetchHead, body: &[u8]) -> Result<Vec<u8>> {
    let json = serde_json::to_vec(head).map_err(|e| DirectError::Invalid(e.to_string()))?;
    let len = u32::try_from(json.len())
        .map_err(|_| DirectError::Invalid("the answer's head is too large".into()))?;
    let mut out = Vec::with_capacity(4 + json.len() + body.len());
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(&json);
    out.extend_from_slice(body);
    Ok(out)
}

/// Talk to the app's server at `api_base` (`http(s)://host[:port][/prefix]`) from now on. A
/// new base starts with its kept cookies, else the session cookies the webview holds for it
/// (moved out of the webview), else none; the same base keeps its jar.
///
/// # Errors
///
/// [`DirectError::Invalid`] for a base that is not `http(s)://host[:port][/prefix]`.
#[tauri::command]
pub async fn home_open<R: Runtime>(
    webview: Webview<R>,
    state: State<'_, HomeState>,
    api_base: String,
) -> Result<()> {
    let base = checked_base(&api_base)?;
    state
        .open(
            base,
            WebviewCookies {
                webview,
                found: Vec::new(),
            },
        )
        .await
}

/// Send a request to the app's server. The raw body is the request body; [`ARGS_HEADER`]
/// carries `{ url, method, headers }`. Answers the head's JSON length (big-endian u32), the
/// head's JSON (`{ status, headers }`), then the body.
///
/// # Errors
///
/// [`DirectError::Invalid`] for a URL outside the server's `/api` and discovery document, a
/// method it does not serve, a malformed header, or a body past 40 MiB;
/// [`DirectError::NoSession`] before [`home_open`]; [`DirectError::Unreachable`] when the
/// server does not answer.
#[tauri::command]
pub async fn home_fetch(request: Request<'_>, state: State<'_, HomeState>) -> Result<Response> {
    let args = fetch_args(&request)?;
    let body = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        InvokeBody::Json(serde_json::Value::Null) => Vec::new(),
        InvokeBody::Json(_) => return Err(DirectError::Invalid("expected raw bytes".into())),
    };
    let (head, bytes) = state.0.clone().fetch(args, body).await?;
    Ok(Response::new(framed(&head, &bytes)?))
}

/// Open the app's server's WebSocket (`<base as ws(s)>/api/ws`) with the jar's cookies, in
/// `protocol`. Events arrive on `on_event`; the id names the socket to send on and close.
///
/// # Errors
///
/// [`DirectError::Invalid`] for another URL, [`DirectError::NoSession`] before [`home_open`],
/// [`DirectError::Unreachable`] when the upgrade fails.
#[tauri::command]
pub async fn home_socket_open(
    state: State<'_, HomeState>,
    url: String,
    protocol: String,
    on_event: Channel<SocketEvent>,
) -> Result<u64> {
    state
        .socket_open(&url, &protocol, move |event| {
            let _ = on_event.send(event);
        })
        .await
}

/// Send a text frame on a socket to the app's server.
///
/// # Errors
///
/// [`DirectError::Invalid`] when the socket is closed.
#[tauri::command]
pub async fn home_socket_send(
    state: State<'_, HomeState>,
    socket_id: u64,
    data: String,
) -> Result<()> {
    state.0.sockets.send(socket_id, data)
}

/// Close a socket to the app's server.
///
/// # Errors
///
/// [`DirectError::Invalid`] when the socket table is unavailable.
#[tauri::command]
pub async fn home_socket_close(
    state: State<'_, HomeState>,
    socket_id: u64,
    code: Option<u16>,
    reason: Option<String>,
) -> Result<()> {
    state.0.sockets.close(socket_id, code, reason)
}

/// Forget the session with the app's server: the jar empties and its kept record is deleted.
///
/// # Errors
///
/// [`DirectError::Invalid`] when the vault cannot delete the record.
#[tauri::command]
pub async fn home_clear(state: State<'_, HomeState>) -> Result<()> {
    state.clear().await
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc as std_mpsc;

    use futures_util::{SinkExt, StreamExt};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;
    use tokio_tungstenite::tungstenite::handshake::server::{
        Request as WsRequest, Response as WsResponse,
    };
    use tokio_tungstenite::tungstenite::Message;

    use super::*;

    const NOW: i64 = 1_800_000_000;

    fn base(text: &str) -> Base {
        checked_base(text).unwrap()
    }

    fn cookie(value: &str, expires_at: Option<i64>) -> Cookie {
        Cookie {
            value: value.into(),
            expires_at,
        }
    }

    fn vault() -> (tempfile::TempDir, Arc<SecretVault>) {
        let dir = tempfile::tempdir().unwrap();
        let vault = Arc::new(SecretVault::for_tests(dir.path()));
        (dir, vault)
    }

    /// A cookie store holding `cookies`, which records whether they were deleted.
    struct FakeSource {
        cookies: Vec<(String, Cookie)>,
        forgotten: Arc<Mutex<bool>>,
    }

    impl FakeSource {
        fn new(cookies: Vec<(String, Cookie)>) -> (Self, Arc<Mutex<bool>>) {
            let forgotten = Arc::new(Mutex::new(false));
            (
                Self {
                    cookies,
                    forgotten: forgotten.clone(),
                },
                forgotten,
            )
        }
    }

    impl CookieSource for FakeSource {
        fn read(&mut self, _url: &Url) -> Vec<(String, Cookie)> {
            self.cookies.clone()
        }

        fn forget(&mut self) {
            *self.forgotten.lock().unwrap() = true;
        }
    }

    #[test]
    fn bases_are_http_origins_with_an_optional_prefix() {
        assert_eq!(base("https://relay.example").text, "https://relay.example");
        assert_eq!(
            base("https://api.example/rim/").text,
            "https://api.example/rim"
        );
        assert_eq!(base("http://localhost:8080").text, "http://localhost:8080");
        for bad in [
            "ftp://relay.example",
            "https://user:pw@relay.example",
            "https://relay.example?x=1",
            "https://relay.example#top",
            "relay.example",
            "tauri://localhost",
        ] {
            assert!(checked_base(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_fetch_reaches_only_the_api_and_the_discovery_document() {
        let prefixed = base("https://api.example/rim");
        let ok = |url: &str| checked_fetch_url(&prefixed, url).is_ok();
        assert!(ok("https://api.example/rim/api"));
        assert!(ok("https://api.example/rim/api/files/upload"));
        assert!(ok(
            "https://api.example/rim/api/attachments/a1/download?inline=1"
        ));
        assert!(ok("https://api.example/rim/.well-known/rim-server"));
        assert!(ok("https://api.example:443/rim/api"));
        for bad in [
            "https://api.example/api",
            "https://api.example/rim/apix",
            "https://api.example/rim/admin",
            "https://api.example/rim/api/../admin",
            "https://api.example/rim/api/%2e%2e/admin",
            "https://api.example/rim/api/..%2fadmin",
            "https://api.example/rim/api\\..\\..\\admin",
            "https://other.example/rim/api",
            "https://api.example:8443/rim/api",
            "http://api.example/rim/api",
            "https://user@api.example/rim/api",
            "https://api.example/rim/api#x",
            "https://api.example/rim/.well-known/rim-server/x",
            "not a url",
        ] {
            assert!(!ok(bad), "{bad}");
        }
        let root = base("http://localhost:8080");
        assert!(checked_fetch_url(&root, "http://localhost:8080/api").is_ok());
        assert!(checked_fetch_url(&root, "http://localhost:8080/").is_err());
    }

    #[test]
    fn a_socket_reaches_only_the_api_socket_in_the_matching_scheme() {
        let secure = base("https://api.example/rim");
        assert!(checked_socket_url(&secure, "wss://api.example/rim/api/ws").is_ok());
        for bad in [
            "ws://api.example/rim/api/ws",
            "https://api.example/rim/api/ws",
            "wss://api.example/api/ws",
            "wss://api.example/rim/api/ws?token=1",
            "wss://other.example/rim/api/ws",
            "wss://api.example/rim/api",
        ] {
            assert!(checked_socket_url(&secure, bad).is_err(), "{bad}");
        }
        let plain = base("http://localhost:8080");
        assert!(checked_socket_url(&plain, "ws://localhost:8080/api/ws").is_ok());
        assert!(checked_socket_url(&plain, "wss://localhost:8080/api/ws").is_err());
    }

    #[test]
    fn only_the_listed_request_headers_pass() {
        let headers = request_headers(&[
            ("Content-Type".into(), "application/json".into()),
            ("X-CSRF-Token".into(), "c1".into()),
            ("Cookie".into(), "rim_session=stolen".into()),
            ("Host".into(), "evil.example".into()),
            ("Authorization".into(), "Bearer x".into()),
            ("Rim-Device-Request".into(), "r".into()),
        ])
        .unwrap();
        assert_eq!(headers.len(), 3);
        assert_eq!(headers["content-type"], "application/json");
        assert_eq!(headers["x-csrf-token"], "c1");
        assert_eq!(headers["rim-device-request"], "r");
        assert!(!headers.contains_key(COOKIE));
        assert!(checked_method("CONNECT").is_err());
        assert_eq!(checked_method("post").unwrap(), Method::POST);
    }

    #[test]
    fn set_cookie_fields_say_whether_a_cookie_outlives_the_session() {
        let read = |field: &str| read_set_cookie(field, NOW).unwrap();
        let kept = read("rim_session=s1; Path=/; HttpOnly; Max-Age=2592000");
        assert_eq!(kept.value.as_deref(), Some("s1"));
        assert_eq!(kept.expires_at, Some(NOW + 2_592_000));
        let session = read("rim_session=s1; Path=/; HttpOnly; SameSite=Lax");
        assert_eq!(session.expires_at, None);
        let dated = read("rim_csrf=c1; Expires=Wed, 21 Oct 2037 07:28:00 GMT");
        assert_eq!(dated.expires_at, Some(2_139_722_880));
        let dashed = read("rim_csrf=c1; Expires=Wed, 21-Oct-2037 07:28:00 GMT");
        assert_eq!(dashed.expires_at, Some(2_139_722_880));
        assert_eq!(
            read("rim_csrf=c1; Expires=Thu, 01 Jan 1970 00:00:00 GMT").value,
            None
        );
        assert_eq!(read("rim_csrf=c1; Max-Age=0").value, None);
        assert_eq!(
            read("rim_csrf=c1; Max-Age=60; Expires=Thu, 01 Jan 1970 00:00:00 GMT").expires_at,
            Some(NOW + 60)
        );
    }

    #[test]
    fn the_jar_takes_and_removes_cookies_and_notes_persistent_changes() {
        let (_dir, vault) = vault();
        let state = HomeState::new(vault);
        let home = base("https://relay.example");
        state.0.set_home(home.clone(), Jar::new()).unwrap();

        let changed = state
            .0
            .take_cookies(&home, &["rim_session=s1; HttpOnly".into()], NOW)
            .unwrap();
        assert!(!changed, "a session cookie is not persistent");
        let changed = state
            .0
            .take_cookies(
                &home,
                &[
                    "rim_session=s2; Max-Age=60".into(),
                    "rim_csrf=c2; Max-Age=60".into(),
                ],
                NOW,
            )
            .unwrap();
        assert!(changed);
        let (header, csrf) = state.0.cookies_for(&home, NOW).unwrap();
        assert_eq!(header.as_deref(), Some("rim_csrf=c2; rim_session=s2"));
        assert_eq!(csrf.as_deref(), Some("c2"));
        assert_eq!(state.0.cookies_for(&home, NOW + 61).unwrap(), (None, None));

        let changed = state
            .0
            .take_cookies(&home, &["rim_session=; Max-Age=0".into()], NOW)
            .unwrap();
        assert!(changed);
        let (header, _) = state.0.cookies_for(&home, NOW).unwrap();
        assert_eq!(header.as_deref(), Some("rim_csrf=c2"));

        let other = base("https://other.example");
        assert!(!state
            .0
            .take_cookies(&other, &["rim_csrf=x; Max-Age=60".into()], NOW)
            .unwrap());
        assert_eq!(state.0.cookies_for(&other, NOW).unwrap(), (None, None));
    }

    #[test]
    fn persistent_cookies_round_trip_through_the_vault() {
        let (_dir, vault) = vault();
        let mut jar = Jar::new();
        jar.insert("rim_session".into(), cookie("s1", Some(NOW + 60)));
        jar.insert("rim_csrf".into(), cookie("c1", Some(NOW + 60)));
        jar.insert("other".into(), cookie("o1", None));
        save_record(&vault, "https://relay.example", &jar).unwrap();

        let raw = vault
            .read("home-session:https://relay.example")
            .unwrap()
            .unwrap();
        assert!(!raw.contains("o1"), "a session cookie is not written");
        let loaded = load_record(&vault, "https://relay.example", NOW)
            .unwrap()
            .unwrap();
        assert_eq!(loaded.len(), 2);
        assert_eq!(loaded["rim_session"], cookie("s1", Some(NOW + 60)));
        assert_eq!(
            load_record(&vault, "https://other.example", NOW).unwrap(),
            None
        );

        let expired = load_record(&vault, "https://relay.example", NOW + 61)
            .unwrap()
            .unwrap();
        assert!(expired.is_empty());
        assert!(vault
            .read("home-session:https://relay.example")
            .unwrap()
            .is_none());

        save_record(&vault, "https://relay.example", &jar).unwrap();
        let mut session_only = Jar::new();
        session_only.insert("rim_session".into(), cookie("s2", None));
        save_record(&vault, "https://relay.example", &session_only).unwrap();
        assert!(vault
            .read("home-session:https://relay.example")
            .unwrap()
            .is_none());
    }

    #[test]
    fn clearing_empties_the_jar_and_deletes_the_record() {
        let (_dir, vault) = vault();
        let state = HomeState::new(vault.clone());
        let home = base("https://relay.example");
        let mut jar = Jar::new();
        jar.insert("rim_session".into(), cookie("s1", Some(unix_now() + 60)));
        save_record(&vault, &home.text, &jar).unwrap();
        state.0.set_home(home.clone(), jar).unwrap();
        tauri::async_runtime::block_on(state.clear()).unwrap();
        assert_eq!(state.0.cookies_for(&home, NOW).unwrap(), (None, None));
        assert!(vault
            .read("home-session:https://relay.example")
            .unwrap()
            .is_none());
    }

    #[test]
    fn a_base_starts_with_its_record_before_the_webview_cookies() {
        let (_dir, vault) = vault();
        let home = base("https://relay.example");
        let mut kept = Jar::new();
        kept.insert("rim_session".into(), cookie("vault", Some(NOW + 60)));
        save_record(&vault, &home.text, &kept).unwrap();
        let (mut source, forgotten) = FakeSource::new(vec![(
            "rim_session".into(),
            cookie("webview", Some(NOW + 60)),
        )]);
        let jar = starting_cookies(&vault, &home, NOW, &mut source);
        assert_eq!(jar["rim_session"].value, "vault");
        assert!(!*forgotten.lock().unwrap());
    }

    #[test]
    fn the_webview_cookies_move_into_the_vault_once() {
        let (_dir, vault) = vault();
        let home = base("https://relay.example");
        let (mut source, forgotten) = FakeSource::new(vec![
            ("rim_session".into(), cookie("s1", Some(NOW + 60))),
            ("rim_csrf".into(), cookie("c1", Some(NOW + 60))),
            ("rim_csrf_old".into(), cookie("x", Some(NOW - 1))),
        ]);
        let jar = starting_cookies(&vault, &home, NOW, &mut source);
        assert_eq!(jar.len(), 2);
        assert!(*forgotten.lock().unwrap());
        let loaded = load_record(&vault, &home.text, NOW).unwrap().unwrap();
        assert_eq!(loaded, jar);

        let (_dir2, empty_vault) = self::vault();
        let (mut nothing, forgotten) = FakeSource::new(Vec::new());
        assert!(starting_cookies(&empty_vault, &home, NOW, &mut nothing).is_empty());
        assert!(!*forgotten.lock().unwrap());
    }

    /// One request as a test server read it: its head and body.
    struct Seen {
        head: String,
        body: Vec<u8>,
    }

    /// An HTTP server on a free local port that answers each connection with the next of
    /// `answers` and reports each request on the returned channel.
    async fn http_server(answers: Vec<String>) -> (u16, std_mpsc::Receiver<Seen>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let (tx, rx) = std_mpsc::channel();
        tauri::async_runtime::spawn(async move {
            for answer in answers {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buf = Vec::new();
                let mut chunk = [0u8; 4096];
                let head_end = loop {
                    let n = stream.read(&mut chunk).await.unwrap();
                    buf.extend_from_slice(&chunk[..n]);
                    if let Some(at) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        break at + 4;
                    }
                };
                let head = String::from_utf8_lossy(&buf[..head_end]).to_string();
                let length = head
                    .lines()
                    .find_map(|l| {
                        let (k, v) = l.split_once(':')?;
                        k.eq_ignore_ascii_case("content-length")
                            .then(|| v.trim().parse::<usize>().ok())?
                    })
                    .unwrap_or(0);
                while buf.len() < head_end + length {
                    let n = stream.read(&mut chunk).await.unwrap();
                    buf.extend_from_slice(&chunk[..n]);
                }
                let body = buf[head_end..head_end + length].to_vec();
                tx.send(Seen { head, body }).unwrap();
                stream.write_all(answer.as_bytes()).await.unwrap();
                stream.shutdown().await.unwrap();
            }
        });
        (port, rx)
    }

    fn args(url: String, method: &str, headers: &[(&str, &str)]) -> FetchArgs {
        FetchArgs {
            url,
            method: method.into(),
            headers: headers
                .iter()
                .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
                .collect(),
        }
    }

    fn header_line(head: &str, name: &str) -> Option<String> {
        head.lines().find_map(|l| {
            let (k, v) = l.split_once(':')?;
            k.eq_ignore_ascii_case(name).then(|| v.trim().to_string())
        })
    }

    #[test]
    fn a_fetch_carries_the_jar_and_keeps_what_the_server_sets() {
        tauri::async_runtime::block_on(async {
            let sign_in = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                Set-Cookie: rim_session=s1; Path=/; HttpOnly; Max-Age=2592000\r\n\
                Set-Cookie: rim_csrf=c1; Path=/; Max-Age=2592000\r\n\
                X-Internal: secret\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}";
            let moved = "HTTP/1.1 302 Found\r\nLocation: https://evil.example/\r\n\
                Content-Length: 0\r\nConnection: close\r\n\r\n";
            let (port, seen) = http_server(vec![sign_in.into(), moved.into()]).await;
            let (_dir, vault) = vault();
            let state = HomeState::new(vault.clone());
            let base_text = format!("http://127.0.0.1:{port}");
            let (source, _) = FakeSource::new(Vec::new());
            state.open(base(&base_text), source).await.unwrap();

            let (head, body) = state
                .0
                .clone()
                .fetch(
                    args(
                        format!("{base_text}/api"),
                        "POST",
                        &[("content-type", "application/json"), ("cookie", "a=b")],
                    ),
                    b"{\"query\":\"{me{id}}\"}".to_vec(),
                )
                .await
                .unwrap();
            let request = seen.recv().unwrap();
            assert!(request.head.starts_with("POST /api HTTP/1.1"));
            assert_eq!(header_line(&request.head, "cookie"), None);
            assert_eq!(request.body, b"{\"query\":\"{me{id}}\"}");
            assert_eq!(head.status, 200);
            assert_eq!(
                head.headers,
                vec![
                    ("content-type".to_string(), "application/json".to_string()),
                    ("content-length".to_string(), "2".to_string()),
                ]
            );
            assert_eq!(body, b"{}");
            let kept = load_record(&vault, &base_text, unix_now())
                .unwrap()
                .unwrap();
            assert_eq!(kept["rim_session"].value, "s1");

            let (head, _) = state
                .0
                .clone()
                .fetch(
                    args(format!("{base_text}/api/files/upload"), "POST", &[]),
                    vec![1, 2, 3],
                )
                .await
                .unwrap();
            let request = seen.recv().unwrap();
            assert_eq!(
                header_line(&request.head, "cookie").as_deref(),
                Some("rim_csrf=c1; rim_session=s1")
            );
            assert_eq!(
                header_line(&request.head, "x-csrf-token").as_deref(),
                Some("c1")
            );
            assert_eq!(head.status, 302, "a redirect is answered, not followed");
            assert!(state
                .0
                .clone()
                .fetch(args(format!("{base_text}/admin"), "GET", &[]), Vec::new())
                .await
                .is_err());

            let restarted = HomeState::new(vault.clone());
            let (source, _) = FakeSource::new(Vec::new());
            restarted.open(base(&base_text), source).await.unwrap();
            let (header, _) = restarted
                .0
                .cookies_for(&base(&base_text), unix_now())
                .unwrap();
            assert_eq!(header.as_deref(), Some("rim_csrf=c1; rim_session=s1"));
        });
    }

    #[test]
    fn a_fetch_before_open_has_no_session() {
        let (_dir, vault) = vault();
        let state = HomeState::new(vault);
        let result = tauri::async_runtime::block_on(state.0.clone().fetch(
            args("http://127.0.0.1:1/api".into(), "GET", &[]),
            Vec::new(),
        ));
        assert!(matches!(result, Err(DirectError::NoSession(_))));
    }

    #[test]
    fn the_socket_opens_with_the_jar_cookie_and_pumps_frames() {
        tauri::async_runtime::block_on(async {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let port = listener.local_addr().unwrap().port();
            let (cookie_tx, cookie_rx) = std_mpsc::channel();
            tauri::async_runtime::spawn(async move {
                let (stream, _) = listener.accept().await.unwrap();
                // The handshake callback's error type is tungstenite's own HTTP response.
                #[allow(clippy::result_large_err)]
                let callback = |request: &WsRequest, mut response: WsResponse| {
                    let cookie = request
                        .headers()
                        .get("cookie")
                        .and_then(|v| v.to_str().ok())
                        .map(str::to_string);
                    cookie_tx.send(cookie).unwrap();
                    response.headers_mut().insert(
                        "Sec-WebSocket-Protocol",
                        "graphql-transport-ws".parse().unwrap(),
                    );
                    Ok(response)
                };
                let mut socket = tokio_tungstenite::accept_hdr_async(stream, callback)
                    .await
                    .unwrap();
                while let Some(Ok(message)) = socket.next().await {
                    if let Message::Text(text) = message {
                        socket
                            .send(Message::text(format!("echo {text}")))
                            .await
                            .unwrap();
                    }
                }
            });

            let (_dir, vault) = vault();
            let state = HomeState::new(vault);
            let base_text = format!("http://127.0.0.1:{port}");
            let (source, _) = FakeSource::new(vec![(
                "rim_session".into(),
                cookie("s1", Some(unix_now() + 60)),
            )]);
            state.open(base(&base_text), source).await.unwrap();
            assert!(state
                .socket_open(&format!("ws://127.0.0.1:{port}/api"), "p", |_| {})
                .await
                .is_err());

            let (events_tx, events_rx) = std_mpsc::channel();
            let id = state
                .socket_open(
                    &format!("ws://127.0.0.1:{port}/api/ws"),
                    "graphql-transport-ws",
                    move |event| {
                        let _ = events_tx.send(event);
                    },
                )
                .await
                .unwrap();
            assert_eq!(cookie_rx.recv().unwrap().as_deref(), Some("rim_session=s1"));
            assert!(matches!(
                events_rx.recv().unwrap(),
                SocketEvent::Open { protocol } if protocol == "graphql-transport-ws"
            ));
            state.0.sockets.send(id, "hello".into()).unwrap();
            let echoed = tauri::async_runtime::spawn_blocking(move || {
                events_rx.recv_timeout(Duration::from_secs(5)).unwrap()
            })
            .await
            .unwrap();
            assert!(matches!(echoed, SocketEvent::Message { data } if data == "echo hello"));
            state.0.sockets.close(id, None, None).unwrap();
        });
    }
}
