//! Git worktrees for agent team workers: each worker gets a folder of its own next to the
//! project's repository, on a new branch.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::Serialize;
use tokio::process::Command;
use tokio::time::timeout;

/// How long one git call may take.
const GIT_TIMEOUT: Duration = Duration::from_secs(30);
/// Most characters of git's error line shown to the person.
const MAX_GIT_MESSAGE: usize = 200;

const BAD_SLUG: &str = "A worker's name must be 1 to 48 lowercase letters, digits and hyphens.";
const NO_FOLDER: &str = "The project's folder doesn't exist.";
const NOT_A_REPOSITORY: &str =
    "The project's folder is not a git repository, so workers can't get folders of their own.";
const NO_GIT: &str =
    "Git isn't installed or isn't on the PATH, so workers can't get folders of their own.";
const NO_COMMITS: &str =
    "The project's repository has no commits yet, so a worker has nothing to start from.";
const TOO_SLOW: &str = "Git took too long to make the worker's folder.";

/// A worker's folder made for it: where its session runs and the branch it works on.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkerFolder {
    /// The folder the worker's session runs in: the worktree, plus the project folder's place
    /// inside its repository when the project folder is not the repository's top.
    pub folder: String,
    /// The worktree's top folder.
    pub worktree: String,
    /// The new branch, `rim/<slug>`.
    pub branch: String,
}

/// Whether `slug` is 1 to 48 lowercase letters, digits and hyphens, starting and ending with a
/// letter or digit.
fn is_valid_slug(slug: &str) -> bool {
    let bytes = slug.as_bytes();
    let plain = |b: &u8| b.is_ascii_lowercase() || b.is_ascii_digit();
    match (bytes.first(), bytes.last()) {
        (Some(first), Some(last)) => {
            bytes.len() <= 48
                && plain(first)
                && plain(last)
                && bytes.iter().all(|b| plain(b) || *b == b'-')
        }
        _ => false,
    }
}

/// What a finished git call left.
struct GitOutput {
    success: bool,
    stdout: String,
    stderr: String,
}

/// Runs `git` with `args` in a 30-second limit, without a shell, a terminal prompt or stdin.
async fn git(args: &[&std::ffi::OsStr]) -> Result<GitOutput, String> {
    let mut command = Command::new("git");
    command
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(super::process::CREATE_NO_WINDOW);
    let output = match timeout(GIT_TIMEOUT, command.output()).await {
        Err(_) => return Err(TOO_SLOW.to_owned()),
        Ok(Err(error)) if error.kind() == std::io::ErrorKind::NotFound => {
            return Err(NO_GIT.to_owned())
        }
        Ok(Err(error)) => return Err(format!("Git couldn't be started: {error}")),
        Ok(Ok(output)) => output,
    };
    Ok(GitOutput {
        success: output.status.success(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

/// Makes a git worktree for a worker of the project whose folder is `project_folder`, in
/// `<repository>.rim-workers/<slug>` next to the repository, on a new branch `rim/<slug>`.
///
/// # Errors
///
/// A sentence for the page when `slug` is not 1 to 48 lowercase letters, digits and hyphens,
/// the project folder is not an existing absolute folder, git is missing or too slow, the folder
/// is not in a git repository or the repository has no commits, the worker's folder or branch
/// already exists, or git cannot make the worktree.
pub async fn make_worker_folder(project_folder: &Path, slug: &str) -> Result<WorkerFolder, String> {
    use std::ffi::OsStr;

    if !is_valid_slug(slug) {
        return Err(BAD_SLUG.to_owned());
    }
    if !project_folder.is_absolute() || !project_folder.is_dir() {
        return Err(NO_FOLDER.to_owned());
    }

    let found = git(&[
        OsStr::new("-C"),
        project_folder.as_os_str(),
        OsStr::new("rev-parse"),
        OsStr::new("--show-toplevel"),
        OsStr::new("--show-prefix"),
    ])
    .await?;
    if !found.success {
        return Err(NOT_A_REPOSITORY.to_owned());
    }
    let mut lines = found.stdout.split('\n');
    let top = PathBuf::from(lines.next().unwrap_or_default().trim_end_matches('\r'));
    let prefix = lines.next().unwrap_or_default().trim_end_matches('\r');
    if top.as_os_str().is_empty() {
        return Err(NOT_A_REPOSITORY.to_owned());
    }
    let prefix = prefix.trim_end_matches('/');

    let head = git(&[
        OsStr::new("-C"),
        top.as_os_str(),
        OsStr::new("rev-parse"),
        OsStr::new("--verify"),
        OsStr::new("--quiet"),
        OsStr::new("HEAD"),
    ])
    .await?;
    if !head.success {
        return Err(NO_COMMITS.to_owned());
    }

    let (Some(parent), Some(name)) = (top.parent(), top.file_name()) else {
        return Err(NOT_A_REPOSITORY.to_owned());
    };
    let mut workers = name.to_os_string();
    workers.push(".rim-workers");
    let workers = parent.join(workers);
    let dest = workers.join(slug);
    if dest.exists() {
        return Err(format!("A worker folder named {slug} already exists."));
    }
    std::fs::create_dir_all(&workers)
        .map_err(|error| format!("The worker folders' folder couldn't be made: {error}"))?;

    let branch = format!("rim/{slug}");
    let existing = git(&[
        OsStr::new("-C"),
        top.as_os_str(),
        OsStr::new("show-ref"),
        OsStr::new("--verify"),
        OsStr::new("--quiet"),
        OsStr::new(&format!("refs/heads/{branch}")),
    ])
    .await?;
    if existing.success {
        return Err(format!("A branch named {branch} already exists."));
    }

    let added = git(&[
        OsStr::new("-C"),
        top.as_os_str(),
        OsStr::new("worktree"),
        OsStr::new("add"),
        OsStr::new("-b"),
        OsStr::new(&branch),
        dest.as_os_str(),
        OsStr::new("HEAD"),
    ])
    .await?;
    if !added.success {
        let line = added.stderr.lines().next().unwrap_or_default().trim();
        let line: String = line.chars().take(MAX_GIT_MESSAGE).collect();
        return Err(format!("Git couldn't make the worker's folder: {line}"));
    }

    let folder = if prefix.is_empty() {
        dest.clone()
    } else {
        dest.join(prefix)
    };
    Ok(WorkerFolder {
        folder: folder.to_string_lossy().into_owned(),
        worktree: dest.to_string_lossy().into_owned(),
        branch,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command as StdCommand;

    fn run(dir: &Path, args: &[&str]) -> String {
        let out = StdCommand::new("git")
            .arg("-C")
            .arg(dir)
            .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
            .args(args)
            .output()
            .expect("git runs");
        assert!(out.status.success(), "git {args:?}: {out:?}");
        String::from_utf8_lossy(&out.stdout).trim().to_owned()
    }

    /// A repository `<temp>/repo` with one commit and a `sub/dir` folder holding a file.
    fn repo() -> (tempfile::TempDir, PathBuf) {
        let temp = tempfile::tempdir().expect("temp dir");
        let root = temp.path().canonicalize().expect("canonical").join("repo");
        std::fs::create_dir_all(root.join("sub/dir")).expect("folders");
        std::fs::write(root.join("sub/dir/file.txt"), "x").expect("file");
        run(&root, &["init", "-b", "main"]);
        run(&root, &["add", "."]);
        run(&root, &["commit", "-m", "first"]);
        (temp, root)
    }

    #[tokio::test]
    async fn makes_the_worktree_next_to_the_repository() {
        let (temp, root) = repo();
        let made = make_worker_folder(&root, "review-1").await.expect("made");
        let dest = temp
            .path()
            .canonicalize()
            .unwrap()
            .join("repo.rim-workers/review-1");
        assert_eq!(made.worktree, dest.to_string_lossy());
        assert_eq!(made.folder, made.worktree);
        assert_eq!(made.branch, "rim/review-1");
        assert_eq!(
            run(&dest, &["rev-parse", "--abbrev-ref", "HEAD"]),
            "rim/review-1"
        );
        assert_eq!(run(&root, &["status", "--porcelain"]), "");
    }

    #[tokio::test]
    async fn keeps_the_project_folders_place_in_the_repository() {
        let (temp, root) = repo();
        let made = make_worker_folder(&root.join("sub/dir"), "w")
            .await
            .expect("made");
        let dest = temp
            .path()
            .canonicalize()
            .unwrap()
            .join("repo.rim-workers/w");
        assert_eq!(made.worktree, dest.to_string_lossy());
        assert_eq!(Path::new(&made.folder), dest.join("sub/dir"));
        assert!(Path::new(&made.folder).join("file.txt").is_file());
    }

    #[tokio::test]
    async fn refuses_a_folder_that_is_not_a_repository() {
        let temp = tempfile::tempdir().expect("temp dir");
        let error = make_worker_folder(temp.path(), "w").await.unwrap_err();
        assert_eq!(error, NOT_A_REPOSITORY);
    }

    #[tokio::test]
    async fn refuses_a_repository_without_commits() {
        let temp = tempfile::tempdir().expect("temp dir");
        run(temp.path(), &["init", "-b", "main"]);
        let error = make_worker_folder(temp.path(), "w").await.unwrap_err();
        assert_eq!(error, NO_COMMITS);
    }

    #[tokio::test]
    async fn refuses_an_existing_folder() {
        let (_temp, root) = repo();
        make_worker_folder(&root, "w").await.expect("first");
        let error = make_worker_folder(&root, "w").await.unwrap_err();
        assert_eq!(error, "A worker folder named w already exists.");
    }

    #[tokio::test]
    async fn refuses_an_existing_branch() {
        let (_temp, root) = repo();
        run(&root, &["branch", "rim/w"]);
        let error = make_worker_folder(&root, "w").await.unwrap_err();
        assert_eq!(error, "A branch named rim/w already exists.");
    }

    #[tokio::test]
    async fn refuses_a_relative_or_missing_project_folder() {
        assert_eq!(
            make_worker_folder(Path::new("relative/folder"), "w")
                .await
                .unwrap_err(),
            NO_FOLDER
        );
        let temp = tempfile::tempdir().expect("temp dir");
        assert_eq!(
            make_worker_folder(&temp.path().join("missing"), "w")
                .await
                .unwrap_err(),
            NO_FOLDER
        );
    }

    #[tokio::test]
    async fn refuses_bad_slugs_before_anything_else() {
        for slug in ["", "-a", "a-", "A", "a_b", &"a".repeat(49), "../x"] {
            let error = make_worker_folder(Path::new("relative"), slug)
                .await
                .unwrap_err();
            assert_eq!(error, BAD_SLUG, "{slug:?}");
        }
    }

    #[test]
    fn checks_slugs() {
        for slug in ["a", "review-1", &"a".repeat(48), "a-b-c"] {
            assert!(is_valid_slug(slug), "{slug:?}");
        }
        for slug in ["", "-a", "a-", "A", "a_b", &"a".repeat(49), "../x"] {
            assert!(!is_valid_slug(slug), "{slug:?}");
        }
    }
}
