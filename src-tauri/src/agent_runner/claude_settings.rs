//! Claude Code's own connections to RIM: the MCP servers in Claude Code's settings whose address
//! is RIM's agent bridge on this computer. Only each server's name and address are read; nothing
//! else in those files is kept, logged or returned.

use std::collections::BTreeMap;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use url::{Host, Url};

/// The largest settings file read; a larger one counts as unreadable.
pub(crate) const MAX_FILE: u64 = 64 * 1024 * 1024;
/// The path of the bridge's MCP endpoint.
const MCP_PATH: &str = "/mcp";

/// The servers in Claude Code's settings that point at RIM's bridge, by name, and whether every
/// settings file that exists could be read.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeRimServers {
    names: Vec<String>,
    readable: bool,
}

/// One MCP server, as far as it is read: its address, when it has one.
#[derive(Deserialize)]
struct ServerAddress {
    #[serde(default)]
    url: Option<String>,
}

/// A file or a part of one that lists MCP servers under `mcpServers`.
#[derive(Deserialize)]
struct ServerList {
    #[serde(default, rename = "mcpServers")]
    mcp_servers: Option<BTreeMap<String, ServerAddress>>,
}

/// Claude Code's global settings file, as far as it is read: the servers of every folder and the
/// ones of each folder.
#[derive(Deserialize)]
struct GlobalSettings {
    #[serde(default, rename = "mcpServers")]
    mcp_servers: Option<BTreeMap<String, ServerAddress>>,
    #[serde(default)]
    projects: Option<BTreeMap<String, ServerList>>,
}

/// Why a settings file was not read.
#[derive(Debug)]
enum ReadFailure {
    /// It is there but could not be read or parsed.
    Unreadable,
}

/// Reads and parses `path` into `T`.
///
/// # Errors
///
/// [`ReadFailure::Unreadable`] when the file is there but cannot be opened, is too large or is not
/// the JSON `T` expects.
fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Result<Option<T>, ReadFailure> {
    let file = match File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(ReadFailure::Unreadable),
    };
    let mut bytes = Vec::new();
    file.take(MAX_FILE + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| ReadFailure::Unreadable)?;
    if bytes.len() as u64 > MAX_FILE {
        return Err(ReadFailure::Unreadable);
    }
    serde_json::from_slice(&bytes)
        .map(Some)
        .map_err(|_| ReadFailure::Unreadable)
}

/// Whether `address` is the bridge's MCP endpoint on `port`: host `127.0.0.1`, `localhost` or
/// `[::1]`, that port and the path `/mcp`.
pub(crate) fn is_bridge(address: &str, port: u16) -> bool {
    let Ok(url) = Url::parse(address.trim()) else {
        return false;
    };
    let local = match url.host() {
        Some(Host::Domain(name)) => name.eq_ignore_ascii_case("localhost"),
        Some(Host::Ipv4(ip)) => ip == std::net::Ipv4Addr::LOCALHOST,
        Some(Host::Ipv6(ip)) => ip == std::net::Ipv6Addr::LOCALHOST,
        None => false,
    };
    let path = url.path();
    local && url.port_or_known_default() == Some(port) && (path == MCP_PATH || path == "/mcp/")
}

/// Adds to `names` the servers of `servers` that point at the bridge on `port`.
fn collect(servers: Option<&BTreeMap<String, ServerAddress>>, port: u16, names: &mut Vec<String>) {
    for (name, server) in servers.into_iter().flatten() {
        let bridge = server
            .url
            .as_deref()
            .is_some_and(|address| is_bridge(address, port));
        if bridge && !names.contains(name) {
            names.push(name.clone());
        }
    }
}

/// Where Claude Code keeps its global settings: `.config.json` in its config folder when that
/// file is there, else `.claude.json` in `CLAUDE_CONFIG_DIR` or the home folder.
pub(crate) fn global_settings_path(home: &Path, config_dir: Option<&Path>) -> PathBuf {
    let folder = config_dir.map_or_else(|| home.join(".claude"), Path::to_path_buf);
    let legacy = folder.join(".config.json");
    if legacy.is_file() {
        return legacy;
    }
    config_dir.unwrap_or(home).join(".claude.json")
}

/// The servers in Claude Code's settings for sessions in `cwd` that point at the bridge on
/// `port`: the global ones, the ones the global file keeps for `cwd`, and those in
/// `<cwd>/.mcp.json`.
///
/// `readable` is `false` when the home folder is unknown, `cwd` is not a full path, or a file
/// that is there cannot be read or parsed; the names found in the other files are still listed.
pub(crate) fn rim_servers_in(
    home: Option<&Path>,
    config_dir: Option<&Path>,
    cwd: &str,
    port: u16,
) -> ClaudeRimServers {
    let mut names = Vec::new();
    let mut readable = true;
    match home {
        Some(home) => {
            let path = global_settings_path(home, config_dir);
            match read_json::<GlobalSettings>(&path) {
                Ok(Some(settings)) => {
                    collect(settings.mcp_servers.as_ref(), port, &mut names);
                    let trimmed = cwd.trim_end_matches(['/', '\\']);
                    let folder = settings
                        .projects
                        .as_ref()
                        .and_then(|projects| projects.get(cwd).or_else(|| projects.get(trimmed)));
                    if let Some(folder) = folder {
                        collect(folder.mcp_servers.as_ref(), port, &mut names);
                    }
                }
                Ok(None) => {}
                Err(ReadFailure::Unreadable) => readable = false,
            }
        }
        None => readable = false,
    }
    let folder = Path::new(cwd);
    if folder.is_absolute() {
        match read_json::<ServerList>(&folder.join(".mcp.json")) {
            Ok(Some(list)) => collect(list.mcp_servers.as_ref(), port, &mut names),
            Ok(None) => {}
            Err(ReadFailure::Unreadable) => readable = false,
        }
    } else {
        readable = false;
    }
    ClaudeRimServers { names, readable }
}

/// The servers in this person's Claude Code settings for sessions in `cwd` that point at RIM's
/// bridge on `port`.
pub(crate) fn rim_servers(cwd: &str, port: u16) -> ClaudeRimServers {
    let home = dirs::home_dir();
    let config_dir = config_dir_from_env();
    rim_servers_in(home.as_deref(), config_dir.as_deref(), cwd, port)
}

/// The folder `CLAUDE_CONFIG_DIR` names, when it is set and not empty.
pub(crate) fn config_dir_from_env() -> Option<PathBuf> {
    std::env::var_os("CLAUDE_CONFIG_DIR")
        .filter(|dir| !dir.is_empty())
        .map(PathBuf::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    const PORT: u16 = 47821;
    const FAKE_TOKEN: &str = "rimagent_fake-token-for-tests";

    fn write(path: &Path, text: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn server(url: &str) -> String {
        format!(
            r#"{{"type":"http","url":"{url}","headers":{{"Authorization":"Bearer {FAKE_TOKEN}"}}}}"#
        )
    }

    #[test]
    fn finds_user_scope_servers() {
        let home = tempfile::tempdir().unwrap();
        let cwd = tempfile::tempdir().unwrap();
        write(
            &home.path().join(".claude.json"),
            &format!(
                r#"{{"oauthAccount":{{"x":1}},"mcpServers":{{"rim":{},"other":{}}}}}"#,
                server("http://127.0.0.1:47821/mcp"),
                server("https://example.com/mcp")
            ),
        );
        let found = rim_servers_in(Some(home.path()), None, cwd.path().to_str().unwrap(), PORT);
        assert_eq!(
            found,
            ClaudeRimServers {
                names: vec!["rim".to_owned()],
                readable: true
            }
        );
    }

    #[test]
    fn finds_local_scope_servers_of_the_folder_only() {
        let home = tempfile::tempdir().unwrap();
        let cwd = tempfile::tempdir().unwrap();
        let folder = cwd.path().to_str().unwrap();
        write(
            &home.path().join(".claude.json"),
            &format!(
                r#"{{"projects":{{"{folder}":{{"history":[],"mcpServers":{{"rim-local":{}}}}},"/elsewhere":{{"mcpServers":{{"rim-there":{}}}}}}}}}"#,
                server("http://localhost:47821/mcp"),
                server("http://127.0.0.1:47821/mcp")
            ),
        );
        let found = rim_servers_in(Some(home.path()), None, folder, PORT);
        assert_eq!(found.names, vec!["rim-local".to_owned()]);
        assert!(found.readable);
    }

    #[test]
    fn finds_servers_in_the_folders_mcp_file() {
        let home = tempfile::tempdir().unwrap();
        let cwd = tempfile::tempdir().unwrap();
        write(
            &cwd.path().join(".mcp.json"),
            &format!(
                r#"{{"mcpServers":{{"rim-project-own":{},"stdio":{{"command":"x","args":[]}}}}}}"#,
                server("http://[::1]:47821/mcp")
            ),
        );
        let found = rim_servers_in(Some(home.path()), None, cwd.path().to_str().unwrap(), PORT);
        assert_eq!(found.names, vec!["rim-project-own".to_owned()]);
        assert!(found.readable);
    }

    #[test]
    fn ignores_other_ports_hosts_and_paths() {
        let home = tempfile::tempdir().unwrap();
        let cwd = tempfile::tempdir().unwrap();
        write(
            &home.path().join(".claude.json"),
            &format!(
                r#"{{"mcpServers":{{"a":{},"b":{},"c":{},"d":{},"e":{}}}}}"#,
                server("http://127.0.0.1:9999/mcp"),
                server("http://192.168.1.5:47821/mcp"),
                server("http://127.0.0.1:47821/other"),
                server("http://rim.example:47821/mcp"),
                server("not a url")
            ),
        );
        let found = rim_servers_in(Some(home.path()), None, cwd.path().to_str().unwrap(), PORT);
        assert_eq!(
            found,
            ClaudeRimServers {
                names: vec![],
                readable: true
            }
        );
    }

    #[test]
    fn never_returns_headers() {
        let home = tempfile::tempdir().unwrap();
        let cwd = tempfile::tempdir().unwrap();
        write(
            &home.path().join(".claude.json"),
            &format!(
                r#"{{"mcpServers":{{"rim":{}}}}}"#,
                server("http://127.0.0.1:47821/mcp")
            ),
        );
        let found = rim_servers_in(Some(home.path()), None, cwd.path().to_str().unwrap(), PORT);
        let answer = serde_json::to_string(&found).unwrap();
        assert_eq!(answer, r#"{"names":["rim"],"readable":true}"#);
        assert!(!answer.contains(FAKE_TOKEN));
        assert!(!format!("{found:?}").contains(FAKE_TOKEN));
    }

    #[test]
    fn reports_a_broken_file_as_unreadable_and_keeps_the_rest() {
        let home = tempfile::tempdir().unwrap();
        let cwd = tempfile::tempdir().unwrap();
        write(&home.path().join(".claude.json"), "{ not json");
        write(
            &cwd.path().join(".mcp.json"),
            &format!(
                r#"{{"mcpServers":{{"rim":{}}}}}"#,
                server("http://127.0.0.1:47821/mcp")
            ),
        );
        let found = rim_servers_in(Some(home.path()), None, cwd.path().to_str().unwrap(), PORT);
        assert_eq!(
            found,
            ClaudeRimServers {
                names: vec!["rim".to_owned()],
                readable: false
            }
        );
    }

    #[test]
    fn reports_a_wrong_shape_as_unreadable() {
        let home = tempfile::tempdir().unwrap();
        let cwd = tempfile::tempdir().unwrap();
        write(
            &home.path().join(".claude.json"),
            r#"{"mcpServers":{"rim":{"url":42}}}"#,
        );
        let found = rim_servers_in(Some(home.path()), None, cwd.path().to_str().unwrap(), PORT);
        assert!(!found.readable);
        assert!(found.names.is_empty());
    }

    #[test]
    fn missing_files_are_readable_and_empty() {
        let home = tempfile::tempdir().unwrap();
        let cwd = tempfile::tempdir().unwrap();
        let found = rim_servers_in(Some(home.path()), None, cwd.path().to_str().unwrap(), PORT);
        assert_eq!(
            found,
            ClaudeRimServers {
                names: vec![],
                readable: true
            }
        );
    }

    #[test]
    fn an_unknown_home_or_a_relative_folder_is_unreadable() {
        let cwd = tempfile::tempdir().unwrap();
        assert!(!rim_servers_in(None, None, cwd.path().to_str().unwrap(), PORT).readable);
        let home = tempfile::tempdir().unwrap();
        assert!(!rim_servers_in(Some(home.path()), None, "relative/folder", PORT).readable);
    }

    #[test]
    fn reads_the_config_folder_when_one_is_set() {
        let home = tempfile::tempdir().unwrap();
        let config = tempfile::tempdir().unwrap();
        let cwd = tempfile::tempdir().unwrap();
        write(
            &home.path().join(".claude.json"),
            &format!(
                r#"{{"mcpServers":{{"home":{}}}}}"#,
                server("http://127.0.0.1:47821/mcp")
            ),
        );
        write(
            &config.path().join(".claude.json"),
            &format!(
                r#"{{"mcpServers":{{"configured":{}}}}}"#,
                server("http://127.0.0.1:47821/mcp")
            ),
        );
        let found = rim_servers_in(
            Some(home.path()),
            Some(config.path()),
            cwd.path().to_str().unwrap(),
            PORT,
        );
        assert_eq!(found.names, vec!["configured".to_owned()]);
    }

    #[test]
    fn reads_the_legacy_config_file_when_it_is_there() {
        let home = tempfile::tempdir().unwrap();
        let cwd = tempfile::tempdir().unwrap();
        write(
            &home.path().join(".claude/.config.json"),
            &format!(
                r#"{{"mcpServers":{{"legacy":{}}}}}"#,
                server("http://127.0.0.1:47821/mcp")
            ),
        );
        write(
            &home.path().join(".claude.json"),
            &format!(
                r#"{{"mcpServers":{{"current":{}}}}}"#,
                server("http://127.0.0.1:47821/mcp")
            ),
        );
        let found = rim_servers_in(Some(home.path()), None, cwd.path().to_str().unwrap(), PORT);
        assert_eq!(found.names, vec!["legacy".to_owned()]);
    }
}
