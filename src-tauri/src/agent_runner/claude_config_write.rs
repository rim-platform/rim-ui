//! Adding RIM to Claude Code's global settings file: an MCP server called `rim` with the
//! bridge's address and an agent's token. Only `mcpServers.rim` changes; every other key and
//! server keeps its value. The old file is kept as `<file>.rim-backup`, and both files are
//! written to a temporary file in the same folder and renamed into place, readable only by
//! their owner. Neither the token nor the file's content is logged. Taking RIM out again removes
//! only a `rim` server whose token is the one of the agent being removed, the same way.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Serialize;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

use super::claude_settings::{config_dir_from_env, global_settings_path, is_bridge, MAX_FILE};

/// The name of the MCP server RIM adds.
const SERVER_NAME: &str = "rim";
/// What every agent token starts with.
const TOKEN_PREFIX: &str = "rimagent_";
/// The longest token accepted.
const MAX_TOKEN: usize = 256;
/// What the backup's name adds to the settings file's name.
const BACKUP_SUFFIX: &str = ".rim-backup";
/// The program Claude Code's command line runs as.
pub(crate) const CLI_NAME: &str = "claude";

/// What RIM found of Claude Code on this computer.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeCodeProbe {
    /// Whether the `claude` program is on the `PATH` agents are looked up in.
    cli_found: bool,
    /// The global settings file, `None` when the home folder is unknown.
    config_path: Option<String>,
    /// Whether that file is there.
    config_exists: bool,
    /// The `rim` server already in it, whatever kind of server it is.
    rim_entry: Option<RimEntry>,
    /// `false` when the file is there but could not be read or is not a JSON object.
    readable: bool,
}

/// The `rim` server in Claude Code's settings, as far as it is read: its address, `None` when it
/// has no string `url`, such as a server RIM's agent bridge did not write.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RimEntry {
    url: Option<String>,
}

/// Where the `rim` server was written, and the copy of the old file, when there was one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeCodeWrite {
    config_path: String,
    backup_path: Option<String>,
}

/// The global settings file for `home` and `config_dir`, `None` without a home folder.
fn config_path_in(home: Option<&Path>, config_dir: Option<&Path>) -> Option<PathBuf> {
    home.map(|home| global_settings_path(home, config_dir))
}

/// This person's Claude Code global settings file, honouring `CLAUDE_CONFIG_DIR`.
pub(crate) fn config_path() -> Option<PathBuf> {
    let home = dirs::home_dir();
    let config_dir = config_dir_from_env();
    config_path_in(home.as_deref(), config_dir.as_deref())
}

/// What the file at `path` holds, `None` when it is not there.
///
/// # Errors
///
/// A sentence when it is there but is not a regular file, cannot be read or is too large.
fn read_existing(path: &Path) -> Result<Option<Vec<u8>>, String> {
    let shown = path.display();
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            return Err(format!(
                "{shown} is a link to another file, so RIM won't replace it."
            ));
        }
        Ok(meta) if !meta.is_file() => {
            return Err(format!("{shown} isn't a file, so RIM won't change it."));
        }
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(format!("RIM can't read {shown}.")),
    }
    let file = File::open(path).map_err(|_| format!("RIM can't read {shown}."))?;
    let mut bytes = Vec::new();
    file.take(MAX_FILE + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| format!("RIM can't read {shown}."))?;
    if bytes.len() as u64 > MAX_FILE {
        return Err(format!("{shown} is too large for RIM to change."));
    }
    Ok(Some(bytes))
}

/// `bytes` as a JSON object, `None` when they are not one.
fn parse_object(bytes: &[u8]) -> Option<Map<String, Value>> {
    match serde_json::from_slice::<Value>(bytes) {
        Ok(Value::Object(object)) => Some(object),
        _ => None,
    }
}

/// The `rim` server in `settings`, when `mcpServers` has one, with its `url` when that is a
/// string.
fn rim_entry_of(settings: &Map<String, Value>) -> Option<RimEntry> {
    let entry = settings.get("mcpServers")?.as_object()?.get(SERVER_NAME)?;
    let url = entry.get("url").and_then(Value::as_str).map(str::to_owned);
    Some(RimEntry { url })
}

/// What RIM finds of Claude Code's settings for `home` and `config_dir`, with `cli_found` as the
/// program lookup said.
pub(crate) fn probe_in(
    home: Option<&Path>,
    config_dir: Option<&Path>,
    cli_found: bool,
) -> ClaudeCodeProbe {
    let Some(path) = config_path_in(home, config_dir) else {
        return ClaudeCodeProbe {
            cli_found,
            readable: true,
            ..ClaudeCodeProbe::default()
        };
    };
    let config_path = Some(path.display().to_string());
    match read_existing(&path) {
        Ok(None) => ClaudeCodeProbe {
            cli_found,
            config_path,
            config_exists: false,
            rim_entry: None,
            readable: true,
        },
        Ok(Some(bytes)) => {
            let settings = parse_object(&bytes);
            ClaudeCodeProbe {
                cli_found,
                config_path,
                config_exists: true,
                rim_entry: settings.as_ref().and_then(rim_entry_of),
                readable: settings.is_some(),
            }
        }
        Err(_) => ClaudeCodeProbe {
            cli_found,
            config_path,
            config_exists: true,
            rim_entry: None,
            readable: false,
        },
    }
}

/// Checks that `url` is the bridge's MCP endpoint, `http://127.0.0.1:<port>/mcp` with the port
/// the bridge listens on, `bridge_port`, and that `token` is an agent token: [`TOKEN_PREFIX`]
/// and URL-safe characters only.
///
/// # Errors
///
/// A sentence saying that the bridge is not listening, or which of the two is wrong.
pub(crate) fn check_entry(url: &str, token: &str, bridge_port: Option<u16>) -> Result<(), String> {
    let Some(port) = bridge_port else {
        return Err(
            "RIM's agent bridge isn't listening, so Claude Code couldn't reach it.".to_owned(),
        );
    };
    let exact = format!("http://127.0.0.1:{port}/mcp");
    if url != exact || !is_bridge(url, port) {
        return Err("That isn't the address of RIM's agent bridge on this computer.".to_owned());
    }
    let rest = token.strip_prefix(TOKEN_PREFIX).unwrap_or_default();
    let shaped = !rest.is_empty()
        && token.len() <= MAX_TOKEN
        && rest
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_');
    if !shaped {
        return Err("That isn't an agent token RIM made.".to_owned());
    }
    Ok(())
}

/// The backup of the settings file at `path`: the same name with [`BACKUP_SUFFIX`].
pub(crate) fn backup_path_of(path: &Path) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(BACKUP_SUFFIX);
    path.with_file_name(name)
}

/// The Unix permission bits a file written in place of one with `meta` gets: the original's,
/// never wider than owner read and write; owner read and write without an original.
#[cfg(unix)]
fn private_mode(meta: Option<&fs::Metadata>) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    meta.map_or(0o600, |meta| meta.permissions().mode() & 0o600)
}

/// Owner read and write; Windows files keep the folder's access rules.
#[cfg(not(unix))]
fn private_mode(_meta: Option<&fs::Metadata>) -> u32 {
    0o600
}

/// Writes `bytes` to `path` by way of a new temporary file in the same folder, created with the
/// permission bits `mode` on Unix and flushed to the disk, which is then renamed over `path`.
///
/// # Errors
///
/// The I/O error; the temporary file is removed and `path` is left as it was.
fn write_atomic(path: &Path, bytes: &[u8], mode: u32) -> std::io::Result<()> {
    #[cfg(not(unix))]
    let _ = mode;
    let folder = path.parent().unwrap_or_else(|| Path::new("."));
    let mut random = [0u8; 8];
    getrandom::fill(&mut random).map_err(std::io::Error::other)?;
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(format!(".rim-tmp-{}", hex::encode(random)));
    let temporary = folder.join(name);
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(mode);
    }
    let written = options.open(&temporary).and_then(|mut file| {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            file.set_permissions(fs::Permissions::from_mode(mode))?;
        }
        file.write_all(bytes)?;
        file.sync_all()
    });
    let renamed = written.and_then(|()| fs::rename(&temporary, path));
    if renamed.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    renamed?;
    #[cfg(unix)]
    if let Ok(dir) = File::open(folder) {
        let _ = dir.sync_all();
    }
    Ok(())
}

/// Creates `folder` and its missing parents, the new ones readable only by their owner on Unix.
fn create_folder(folder: &Path) -> std::io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(folder)
}

/// Sets `mcpServers.rim` in the settings file at `path` to an HTTP server at `url` that sends
/// `token`, keeping every other key and server. An existing file is first copied to its backup.
///
/// # Errors
///
/// A sentence for the page, and the file left as it was, when it cannot be read, is not a JSON
/// object, already has a `rim` server and `replace` is `false`, or cannot be written.
pub(crate) fn write_rim_entry(
    path: &Path,
    url: &str,
    token: &str,
    replace: bool,
) -> Result<ClaudeCodeWrite, String> {
    let shown = path.display();
    let original = read_existing(path)?;
    let mut settings = match &original {
        Some(bytes) => parse_object(bytes)
            .ok_or_else(|| format!("{shown} isn't valid JSON, so RIM won't change it."))?,
        None => Map::new(),
    };
    let servers = settings
        .entry("mcpServers")
        .or_insert_with(|| Value::Object(Map::new()));
    let Value::Object(servers) = servers else {
        return Err(format!(
            "The mcpServers part of {shown} isn't a list of servers, so RIM won't change it."
        ));
    };
    if servers.contains_key(SERVER_NAME) && !replace {
        return Err(format!(
            "{shown} already has a server called {SERVER_NAME}. Update it instead."
        ));
    }
    let mut headers = Map::new();
    headers.insert(
        "Authorization".to_owned(),
        Value::String(format!("Bearer {token}")),
    );
    let mut entry = Map::new();
    entry.insert("type".to_owned(), Value::String("http".to_owned()));
    entry.insert("url".to_owned(), Value::String(url.to_owned()));
    entry.insert("headers".to_owned(), Value::Object(headers));
    servers.insert(SERVER_NAME.to_owned(), Value::Object(entry));
    let updated =
        serde_json::to_vec_pretty(&settings).map_err(|_| format!("RIM couldn't write {shown}."))?;

    let meta = original.as_ref().and_then(|_| fs::metadata(path).ok());
    let mode = private_mode(meta.as_ref());

    let backup = match &original {
        Some(bytes) => {
            let backup = backup_path_of(path);
            write_atomic(&backup, bytes, mode).map_err(|_| {
                format!("RIM couldn't keep a copy of {shown}, so it didn't change it.")
            })?;
            Some(backup.display().to_string())
        }
        None => {
            if let Some(folder) = path.parent().filter(|folder| !folder.exists()) {
                create_folder(folder)
                    .map_err(|_| format!("RIM couldn't make the folder for {shown}."))?;
            }
            None
        }
    };
    write_atomic(path, &updated, mode)
        .map_err(|_| format!("RIM couldn't write {shown}. Nothing was changed."))?;
    Ok(ClaudeCodeWrite {
        config_path: shown.to_string(),
        backup_path: backup,
    })
}

/// The hash RIM keeps of an agent token: the SHA-256 of its UTF-8 bytes, in unpadded base64url.
pub(crate) fn hash_token(token: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(token.as_bytes()))
}

/// Whether `settings` has a `rim` server whose `Authorization` header sends a bearer token that
/// hashes to `token_hash`.
fn rim_entry_matches(settings: &Map<String, Value>, token_hash: &str) -> bool {
    settings
        .get("mcpServers")
        .and_then(Value::as_object)
        .and_then(|servers| servers.get(SERVER_NAME))
        .and_then(|entry| entry.get("headers"))
        .and_then(|headers| headers.get("Authorization"))
        .and_then(Value::as_str)
        .and_then(|header| header.strip_prefix("Bearer "))
        .is_some_and(|token| !token_hash.is_empty() && hash_token(token) == token_hash)
}

/// Whether the settings file at `path` has a `rim` server with the token that hashes to
/// `token_hash`. A file that is missing or can't be read as a JSON object has none.
pub(crate) fn rim_entry_is(path: &Path, token_hash: &str) -> bool {
    match read_existing(path) {
        Ok(Some(bytes)) => {
            parse_object(&bytes).is_some_and(|settings| rim_entry_matches(&settings, token_hash))
        }
        _ => false,
    }
}

/// Removes `mcpServers.rim` from the settings file at `path` when its token hashes to
/// `token_hash`, and `mcpServers` with it when no other server is left, keeping every other key.
/// The old file is first copied to its backup. Returns whether the server was removed: `false`,
/// with nothing changed, when the file or the server is missing or the server sends another
/// token.
///
/// # Errors
///
/// A sentence for the page, and the file left as it was, when it cannot be read, is not a JSON
/// object or cannot be written.
pub(crate) fn remove_rim_entry(path: &Path, token_hash: &str) -> Result<bool, String> {
    let shown = path.display();
    let Some(original) = read_existing(path)? else {
        return Ok(false);
    };
    let mut settings = parse_object(&original)
        .ok_or_else(|| format!("{shown} isn't valid JSON, so RIM won't change it."))?;
    if !rim_entry_matches(&settings, token_hash) {
        return Ok(false);
    }
    let Some(Value::Object(servers)) = settings.get_mut("mcpServers") else {
        return Ok(false);
    };
    servers.remove(SERVER_NAME);
    if servers.is_empty() {
        settings.remove("mcpServers");
    }
    let updated =
        serde_json::to_vec_pretty(&settings).map_err(|_| format!("RIM couldn't write {shown}."))?;
    let meta = fs::metadata(path).ok();
    let mode = private_mode(meta.as_ref());
    write_atomic(&backup_path_of(path), &original, mode)
        .map_err(|_| format!("RIM couldn't keep a copy of {shown}, so it didn't change it."))?;
    write_atomic(path, &updated, mode)
        .map_err(|_| format!("RIM couldn't write {shown}. Nothing was changed."))?;
    Ok(true)
}

/// The confirmation's title, message and button for adding or, with `replace`, updating the
/// `rim` server in the settings file at `path`.
pub(crate) fn confirm_text(path: &Path, replace: bool) -> (&'static str, String, &'static str) {
    let shown = path.display();
    let backup = backup_path_of(path);
    let backup = backup.display();
    if replace {
        (
            "Update RIM in Claude Code?",
            format!(
                "RIM will update the server called {SERVER_NAME} in {shown} with a new token, so Claude Code can reach RIM on this computer. A copy of the file is kept as {backup}."
            ),
            "Update",
        )
    } else {
        (
            "Add RIM to Claude Code?",
            format!(
                "RIM will add a server called {SERVER_NAME} to {shown}, so Claude Code can reach RIM on this computer. A copy of the file is kept as {backup}."
            ),
            "Add",
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const URL: &str = "http://127.0.0.1:47999/mcp";
    const TOKEN: &str = "rimagent_fake-token-for-tests_0123456789abcdefghijklmnop";
    const OTHER_TOKEN: &str = "rimagent_another-fake-token";

    fn read_json(path: &Path) -> Value {
        serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
    }

    fn rim_server(token: &str) -> Value {
        json!({ "type": "http", "url": URL, "headers": { "Authorization": format!("Bearer {token}") } })
    }

    #[cfg(unix)]
    fn mode_of(path: &Path) -> u32 {
        use std::os::unix::fs::PermissionsExt;
        fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    #[cfg(unix)]
    fn set_mode(path: &Path, mode: u32) {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
    }

    /// Names of the files in `folder`.
    fn names_in(folder: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn adds_only_the_rim_server_and_keeps_a_backup_of_the_old_file() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(".claude.json");
        let original = serde_json::to_vec_pretty(&json!({
            "userID": "abc",
            "firstStartTime": "2026-12-12T10:00:00.000Z",
            "numStartups": 12,
            "projects": { "/work": { "allowedTools": ["Bash"] } },
            "mcpServers": {
                "github": { "type": "http", "url": "https://example.com/mcp", "headers": { "Authorization": "Bearer other" } }
            }
        }))
        .unwrap();
        fs::write(&path, &original).unwrap();
        #[cfg(unix)]
        set_mode(&path, 0o644);

        let written = write_rim_entry(&path, URL, TOKEN, false).unwrap();
        let backup = backup_path_of(&path);
        assert_eq!(
            written,
            ClaudeCodeWrite {
                config_path: path.display().to_string(),
                backup_path: Some(backup.display().to_string()),
            }
        );
        assert_eq!(fs::read(&backup).unwrap(), original);
        let mut expected: Value = serde_json::from_slice(&original).unwrap();
        expected["mcpServers"]["rim"] = rim_server(TOKEN);
        assert_eq!(read_json(&path), expected);
        #[cfg(unix)]
        {
            assert_eq!(mode_of(&backup), 0o600);
            assert_eq!(mode_of(&path), 0o600);
        }
        assert_eq!(
            names_in(home.path()),
            vec![
                ".claude.json".to_owned(),
                ".claude.json.rim-backup".to_owned()
            ]
        );
    }

    #[cfg(unix)]
    #[test]
    fn keeps_narrower_permissions_of_the_original() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(".claude.json");
        fs::write(&path, "{}").unwrap();
        set_mode(&path, 0o400);
        write_rim_entry(&path, URL, TOKEN, false).unwrap();
        assert_eq!(mode_of(&backup_path_of(&path)), 0o400);
        assert_eq!(mode_of(&path), 0o400);
    }

    #[test]
    fn adds_mcp_servers_when_the_file_has_none() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(".claude.json");
        fs::write(&path, r#"{"userID":"abc"}"#).unwrap();
        write_rim_entry(&path, URL, TOKEN, false).unwrap();
        assert_eq!(
            read_json(&path),
            json!({ "userID": "abc", "mcpServers": { "rim": rim_server(TOKEN) } })
        );
    }

    #[test]
    fn refuses_a_file_that_is_not_a_json_object_and_leaves_it_alone() {
        for text in ["{\"userID\": ", "[1, 2]", "\"text\"", ""] {
            let home = tempfile::tempdir().unwrap();
            let path = home.path().join(".claude.json");
            fs::write(&path, text).unwrap();
            let error = write_rim_entry(&path, URL, TOKEN, false).unwrap_err();
            assert!(error.contains("isn't valid JSON"), "{error}");
            assert!(!error.contains(TOKEN));
            assert_eq!(fs::read_to_string(&path).unwrap(), text);
            assert_eq!(names_in(home.path()), vec![".claude.json".to_owned()]);
        }
    }

    #[test]
    fn refuses_mcp_servers_that_is_not_an_object() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(".claude.json");
        fs::write(&path, r#"{"mcpServers":[]}"#).unwrap();
        assert!(write_rim_entry(&path, URL, TOKEN, false).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), r#"{"mcpServers":[]}"#);
        assert_eq!(names_in(home.path()), vec![".claude.json".to_owned()]);
    }

    #[test]
    fn refuses_an_existing_rim_server_unless_replacing_it() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(".claude.json");
        let original = json!({
            "mcpServers": { "rim": rim_server(OTHER_TOKEN), "other": { "command": "x", "args": [] } }
        })
        .to_string();
        fs::write(&path, &original).unwrap();

        let error = write_rim_entry(&path, URL, TOKEN, false).unwrap_err();
        assert!(error.contains("already has a server called rim"), "{error}");
        assert_eq!(fs::read_to_string(&path).unwrap(), original);
        assert_eq!(names_in(home.path()), vec![".claude.json".to_owned()]);

        write_rim_entry(&path, URL, TOKEN, true).unwrap();
        assert_eq!(
            read_json(&path),
            json!({
                "mcpServers": { "rim": rim_server(TOKEN), "other": { "command": "x", "args": [] } }
            })
        );
        assert_eq!(fs::read_to_string(backup_path_of(&path)).unwrap(), original);
    }

    #[test]
    fn replaces_the_one_backup_on_the_next_write() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(".claude.json");
        fs::write(&path, "{}").unwrap();
        write_rim_entry(&path, URL, OTHER_TOKEN, false).unwrap();
        let between = fs::read(&path).unwrap();
        write_rim_entry(&path, URL, TOKEN, true).unwrap();
        assert_eq!(fs::read(backup_path_of(&path)).unwrap(), between);
        assert_eq!(
            names_in(home.path()),
            vec![
                ".claude.json".to_owned(),
                ".claude.json.rim-backup".to_owned()
            ]
        );
    }

    #[test]
    fn creates_a_missing_file_readable_only_by_its_owner() {
        let home = tempfile::tempdir().unwrap();
        let folder = home.path().join("config").join("claude");
        let path = folder.join(".claude.json");
        let written = write_rim_entry(&path, URL, TOKEN, false).unwrap();
        assert_eq!(written.backup_path, None);
        assert_eq!(
            read_json(&path),
            json!({ "mcpServers": { "rim": rim_server(TOKEN) } })
        );
        assert_eq!(names_in(&folder), vec![".claude.json".to_owned()]);
        #[cfg(unix)]
        {
            assert_eq!(mode_of(&path), 0o600);
            assert_eq!(mode_of(&folder), 0o700);
        }
    }

    #[cfg(unix)]
    #[test]
    fn refuses_a_settings_file_that_is_a_link() {
        let home = tempfile::tempdir().unwrap();
        let real = home.path().join("real.json");
        fs::write(&real, "{}").unwrap();
        let path = home.path().join(".claude.json");
        std::os::unix::fs::symlink(&real, &path).unwrap();
        assert!(write_rim_entry(&path, URL, TOKEN, false).is_err());
        assert_eq!(fs::read_to_string(&real).unwrap(), "{}");
        assert!(fs::symlink_metadata(&path)
            .unwrap()
            .file_type()
            .is_symlink());
    }

    #[test]
    fn honours_the_claude_config_folder() {
        let home = tempfile::tempdir().unwrap();
        let config = tempfile::tempdir().unwrap();
        let path = config_path_in(Some(home.path()), Some(config.path())).unwrap();
        assert_eq!(path, config.path().join(".claude.json"));
        assert_eq!(
            config_path_in(Some(home.path()), None).unwrap(),
            home.path().join(".claude.json")
        );
        assert_eq!(config_path_in(None, Some(config.path())), None);

        write_rim_entry(&path, URL, TOKEN, false).unwrap();
        assert!(path.is_file());
        assert!(!home.path().join(".claude.json").exists());
        let probe = probe_in(Some(home.path()), Some(config.path()), false);
        assert_eq!(
            probe.rim_entry,
            Some(RimEntry {
                url: Some(URL.to_owned())
            })
        );
    }

    #[test]
    fn probe_says_what_it_found() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(".claude.json");
        let shown = Some(path.display().to_string());

        assert_eq!(
            probe_in(Some(home.path()), None, true),
            ClaudeCodeProbe {
                cli_found: true,
                config_path: shown.clone(),
                config_exists: false,
                rim_entry: None,
                readable: true,
            }
        );

        fs::write(
            &path,
            r#"{"mcpServers":{"other":{"url":"https://example.com"}}}"#,
        )
        .unwrap();
        assert_eq!(
            probe_in(Some(home.path()), None, false),
            ClaudeCodeProbe {
                cli_found: false,
                config_path: shown.clone(),
                config_exists: true,
                rim_entry: None,
                readable: true,
            }
        );

        fs::write(
            &path,
            json!({ "mcpServers": { "rim": rim_server(TOKEN) } }).to_string(),
        )
        .unwrap();
        let probe = probe_in(Some(home.path()), None, true);
        assert_eq!(
            probe.rim_entry,
            Some(RimEntry {
                url: Some(URL.to_owned())
            })
        );
        let answer = serde_json::to_string(&probe).unwrap();
        assert!(!answer.contains(TOKEN));
        assert!(!answer.contains("Bearer"));

        for other in [
            r#"{"mcpServers":{"rim":{"command":"x"}}}"#,
            r#"{"mcpServers":{"rim":{"httpUrl":"http://127.0.0.1:47999/mcp"}}}"#,
            r#"{"mcpServers":{"rim":"x"}}"#,
        ] {
            fs::write(&path, other).unwrap();
            assert_eq!(
                probe_in(Some(home.path()), None, true).rim_entry,
                Some(RimEntry { url: None }),
                "{other}"
            );
        }

        fs::write(&path, "not json").unwrap();
        assert_eq!(
            probe_in(Some(home.path()), None, true),
            ClaudeCodeProbe {
                cli_found: true,
                config_path: shown,
                config_exists: true,
                rim_entry: None,
                readable: false,
            }
        );

        assert_eq!(
            probe_in(None, None, true),
            ClaudeCodeProbe {
                cli_found: true,
                readable: true,
                ..ClaudeCodeProbe::default()
            }
        );
    }

    #[test]
    fn accepts_only_the_bridge_address_and_an_agent_token() {
        const PORT: Option<u16> = Some(47999);
        assert!(check_entry(URL, TOKEN, PORT).is_ok());
        assert!(check_entry(URL, TOKEN, Some(47821)).is_err());
        assert!(check_entry("http://127.0.0.1:47821/mcp", TOKEN, PORT).is_err());
        assert!(check_entry(URL, TOKEN, None).is_err());
        for url in [
            "http://localhost:47999/mcp",
            "http://[::1]:47999/mcp",
            "https://127.0.0.1:47999/mcp",
            "http://127.0.0.1/mcp",
            "http://127.0.0.1:47999/mcp/",
            "http://127.0.0.1:47999/mcp?x=1",
            "http://user@127.0.0.1:47999/mcp",
            "http://127.0.0.1:47999/other",
            "http://example.com:47999/mcp",
            " http://127.0.0.1:47999/mcp",
        ] {
            assert!(check_entry(url, TOKEN, PORT).is_err(), "{url}");
        }
        for token in [
            "",
            "rimagent_",
            "token",
            "rimagent_ab cd",
            "rimagent_ab\ncd",
            "rimagent_ab\"cd",
            "Bearer rimagent_abcd",
        ] {
            assert!(check_entry(URL, token, PORT).is_err(), "{token:?}");
        }
        let long = format!("rimagent_{}", "a".repeat(MAX_TOKEN));
        assert!(check_entry(URL, &long, PORT).is_err());
    }

    /// A token `mintToken` makes from the bytes 0 to 31, and its hash; the TypeScript tests of
    /// `mintToken` check the same pair.
    const VECTOR_TOKEN: &str = "rimagent_AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    const VECTOR_HASH: &str = "LUU-s97KKahoHixw7P-8mjKqPa7WpBgUUVS9JD6SNzY";

    #[test]
    fn hashes_a_token_as_the_app_does() {
        assert_eq!(hash_token(VECTOR_TOKEN), VECTOR_HASH);
        assert_eq!(
            hash_token("abc"),
            "ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0"
        );
    }

    #[test]
    fn removes_the_rim_server_with_the_agents_token_and_keeps_a_backup() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(".claude.json");
        let original = serde_json::to_vec_pretty(&json!({
            "userID": "abc",
            "mcpServers": {
                "rim": rim_server(VECTOR_TOKEN),
                "github": { "type": "http", "url": "https://example.com/mcp" }
            }
        }))
        .unwrap();
        fs::write(&path, &original).unwrap();
        #[cfg(unix)]
        set_mode(&path, 0o644);

        assert!(rim_entry_is(&path, VECTOR_HASH));
        assert!(remove_rim_entry(&path, VECTOR_HASH).unwrap());
        assert_eq!(
            read_json(&path),
            json!({
                "userID": "abc",
                "mcpServers": { "github": { "type": "http", "url": "https://example.com/mcp" } }
            })
        );
        let backup = backup_path_of(&path);
        assert_eq!(fs::read(&backup).unwrap(), original);
        assert_eq!(
            names_in(home.path()),
            vec![
                ".claude.json".to_owned(),
                ".claude.json.rim-backup".to_owned()
            ]
        );
        #[cfg(unix)]
        {
            assert_eq!(mode_of(&path), 0o600);
            assert_eq!(mode_of(&backup), 0o600);
        }
        assert!(!rim_entry_is(&path, VECTOR_HASH));
        assert!(!remove_rim_entry(&path, VECTOR_HASH).unwrap());
    }

    #[test]
    fn removes_mcp_servers_when_rim_was_the_only_one() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(".claude.json");
        fs::write(
            &path,
            json!({ "userID": "abc", "mcpServers": { "rim": rim_server(VECTOR_TOKEN) } })
                .to_string(),
        )
        .unwrap();
        assert!(remove_rim_entry(&path, VECTOR_HASH).unwrap());
        assert_eq!(read_json(&path), json!({ "userID": "abc" }));
    }

    #[test]
    fn leaves_a_rim_server_with_another_token_or_shape_alone() {
        for settings in [
            json!({ "mcpServers": { "rim": rim_server(OTHER_TOKEN) } }),
            json!({ "mcpServers": { "rim": { "command": "x" } } }),
            json!({ "mcpServers": { "rim": { "headers": { "Authorization": VECTOR_TOKEN } } } }),
            json!({ "mcpServers": { "other": rim_server(VECTOR_TOKEN) } }),
            json!({ "mcpServers": [] }),
            json!({ "userID": "abc" }),
        ] {
            let home = tempfile::tempdir().unwrap();
            let path = home.path().join(".claude.json");
            let text = settings.to_string();
            fs::write(&path, &text).unwrap();
            assert!(!rim_entry_is(&path, VECTOR_HASH), "{text}");
            assert!(!remove_rim_entry(&path, VECTOR_HASH).unwrap(), "{text}");
            assert_eq!(fs::read_to_string(&path).unwrap(), text);
            assert_eq!(names_in(home.path()), vec![".claude.json".to_owned()]);
        }
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(".claude.json");
        let text = json!({ "mcpServers": { "rim": rim_server(VECTOR_TOKEN) } }).to_string();
        fs::write(&path, &text).unwrap();
        assert!(!rim_entry_is(&path, ""));
        assert!(!remove_rim_entry(&path, "").unwrap());
        assert_eq!(fs::read_to_string(&path).unwrap(), text);
    }

    #[test]
    fn removing_from_a_missing_file_changes_nothing() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(".claude.json");
        assert!(!rim_entry_is(&path, VECTOR_HASH));
        assert!(!remove_rim_entry(&path, VECTOR_HASH).unwrap());
        assert!(names_in(home.path()).is_empty());
    }

    #[test]
    fn removing_refuses_a_file_that_is_not_a_json_object() {
        for text in ["{\"mcpServers\": ", "[1, 2]", ""] {
            let home = tempfile::tempdir().unwrap();
            let path = home.path().join(".claude.json");
            fs::write(&path, text).unwrap();
            assert!(!rim_entry_is(&path, VECTOR_HASH));
            let error = remove_rim_entry(&path, VECTOR_HASH).unwrap_err();
            assert!(error.contains("isn't valid JSON"), "{error}");
            assert_eq!(fs::read_to_string(&path).unwrap(), text);
            assert_eq!(names_in(home.path()), vec![".claude.json".to_owned()]);
        }
    }

    #[cfg(unix)]
    #[test]
    fn removing_refuses_a_settings_file_that_is_a_link() {
        let home = tempfile::tempdir().unwrap();
        let real = home.path().join("real.json");
        let text = json!({ "mcpServers": { "rim": rim_server(VECTOR_TOKEN) } }).to_string();
        fs::write(&real, &text).unwrap();
        let path = home.path().join(".claude.json");
        std::os::unix::fs::symlink(&real, &path).unwrap();
        assert!(!rim_entry_is(&path, VECTOR_HASH));
        assert!(remove_rim_entry(&path, VECTOR_HASH).is_err());
        assert_eq!(fs::read_to_string(&real).unwrap(), text);
        assert!(fs::symlink_metadata(&path)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(
            names_in(home.path()),
            vec![".claude.json".to_owned(), "real.json".to_owned()]
        );
    }

    #[test]
    fn the_confirmation_names_the_file_and_the_backup() {
        let path = Path::new("/home/someone/.claude.json");
        let (title, message, ok) = confirm_text(path, false);
        assert_eq!(title, "Add RIM to Claude Code?");
        assert_eq!(
            message,
            "RIM will add a server called rim to /home/someone/.claude.json, so Claude Code can reach RIM on this computer. A copy of the file is kept as /home/someone/.claude.json.rim-backup."
        );
        assert_eq!(ok, "Add");
        let (_, message, ok) = confirm_text(path, true);
        assert!(message.starts_with(
            "RIM will update the server called rim in /home/someone/.claude.json with a new token"
        ));
        assert_eq!(ok, "Update");
    }
}
