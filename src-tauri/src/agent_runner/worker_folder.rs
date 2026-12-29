//! Git worktrees for agent team leads and workers: each gets a folder of its own next to the
//! project's repository, on a new branch, starting from the project's checkout or from a lead's
//! worktree. Also reads the state of the repositories in a project's folder.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::process::Command;
use tokio::time::timeout;

use super::worker_history::{checked_worker, status_count};

/// How long one git call may take.
const GIT_TIMEOUT: Duration = Duration::from_secs(30);
/// Most characters of git's error line shown to the person.
const MAX_GIT_MESSAGE: usize = 200;

const BAD_SLUG: &str = "A worker's name must be 1 to 48 lowercase letters, digits and hyphens.";
const NO_FOLDER: &str = "The project's folder doesn't exist.";
const NOT_A_REPOSITORY: &str = "The project's folder neither is nor holds a git repository, so workers can't get folders of their own.";
const ONE_REPOSITORY: &str =
    "The project's folder is one git repository, so a worker gets all of it. Leave repos out.";
const NO_GIT: &str =
    "Git isn't installed or isn't on the PATH, so workers can't get folders of their own.";
const NO_COMMITS: &str =
    "The project's repository has no commits yet, so a worker has nothing to start from.";
const TOO_SLOW: &str = "Git took too long to make the worker's folder.";
const NO_LEAD_FOLDER: &str = "The lead's folder isn't one RIM made, or it's gone.";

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
    /// The repository folder names given worktrees, in order; empty when the project's folder is
    /// inside one repository.
    pub repos: Vec<String>,
    /// Where each repository of the worker started, in the order of `repos`; one entry with an
    /// empty `repo` when the project's folder is inside one repository.
    pub bases: Vec<WorkerBase>,
}

/// The state of one repository in a project's folder.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRepo {
    /// The repository's folder name inside the project's folder, or "" when the project's folder
    /// is (inside) one repository.
    pub repo: String,
    /// `git rev-parse --abbrev-ref HEAD`, "HEAD" when detached.
    pub branch: String,
    /// How many entries `git status --porcelain --untracked-files=normal` lists.
    pub uncommitted: u32,
}

/// Where one repository of a worker started: the repository, the commit and the branch it was on.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkerBase {
    /// The repository's folder name inside the project's folder, or "" when the project's folder
    /// is (inside) one repository.
    pub repo: String,
    /// The repository's top folder, absolute: the original checkout, not the worktree.
    pub repository: String,
    /// The full commit id the worktree started from.
    pub sha: String,
    /// The branch the repository was on then (`git rev-parse --abbrev-ref HEAD`), or "HEAD" when
    /// detached.
    pub branch: String,
}

/// Whether `slug` is 1 to 48 lowercase letters, digits and hyphens, starting and ending with a
/// letter or digit.
pub(super) fn is_valid_slug(slug: &str) -> bool {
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
pub(super) struct GitOutput {
    /// Whether git exited with status 0.
    pub(super) success: bool,
    /// What git wrote to its standard output, decoded lossily.
    pub(super) stdout: String,
    /// What git wrote to its error output, decoded lossily.
    pub(super) stderr: String,
}

/// Runs `git` with `args` in a 30-second limit, without a shell, a terminal prompt or stdin.
///
/// # Errors
///
/// A sentence for the page when git is missing, cannot be started or takes too long.
pub(super) async fn git(args: &[&std::ffi::OsStr]) -> Result<GitOutput, String> {
    git_limited(args, GIT_TIMEOUT, TOO_SLOW).await
}

/// Runs `git` with `args` within `limit`, without a shell, a terminal prompt or stdin; git is
/// killed when the limit passes.
///
/// # Errors
///
/// A sentence for the page when git is missing or cannot be started, or `too_slow` when it takes
/// longer than `limit`.
pub(super) async fn git_limited(
    args: &[&std::ffi::OsStr],
    limit: Duration,
    too_slow: &str,
) -> Result<GitOutput, String> {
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
    let output = match timeout(limit, command.output()).await {
        Err(_) => return Err(too_slow.to_owned()),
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

/// Most repositories one worker may be given.
const MAX_REPOS: usize = 20;
/// Largest top-level file copied into a worker's folder.
const MAX_COPIED_FILE: u64 = 1024 * 1024;

/// The first line of git's error output, cut to a length fit for the page.
pub(super) fn error_line(output: &GitOutput) -> String {
    let line = output.stderr.lines().next().unwrap_or_default().trim();
    line.chars().take(MAX_GIT_MESSAGE).collect()
}

/// Runs `git -C <repository> <args>` in a 30-second limit.
///
/// # Errors
///
/// A sentence for the page when git is missing, cannot be started or takes too long.
pub(super) async fn git_in(repository: &Path, args: &[&str]) -> Result<GitOutput, String> {
    use std::ffi::OsStr;
    let mut all: Vec<&OsStr> = vec![OsStr::new("-C"), repository.as_os_str()];
    all.extend(args.iter().map(OsStr::new));
    git(&all).await
}

/// Whether `repository` has a commit to start a worktree from.
async fn has_commits(repository: &Path) -> Result<bool, String> {
    Ok(
        git_in(repository, &["rev-parse", "--verify", "--quiet", "HEAD"])
            .await?
            .success,
    )
}

/// Whether `repository` already has a local branch `branch`.
///
/// # Errors
///
/// A sentence for the page when git is missing, cannot be started or takes too long.
pub(super) async fn has_branch(repository: &Path, branch: &str) -> Result<bool, String> {
    let reference = format!("refs/heads/{branch}");
    Ok(
        git_in(repository, &["show-ref", "--verify", "--quiet", &reference])
            .await?
            .success,
    )
}

/// The first line of a successful git call's output, or the sentence `failure` with git's
/// error line.
fn first_line(output: &GitOutput, failure: &str) -> Result<String, String> {
    if !output.success {
        return Err(format!("{failure}: {}", error_line(output)));
    }
    let line = output.stdout.lines().next().unwrap_or_default();
    if line.trim().is_empty() {
        return Err(format!("{failure}."));
    }
    Ok(line.to_owned())
}

/// Where a worker starts: the top folder of `repository` as git reports it, and the commit `HEAD`
/// points at and the branch it is on in `source`, the checkout or worktree of it the worker starts
/// from, recorded under `repo`.
async fn base_of(source: &Path, repository: &Path, repo: &str) -> Result<WorkerBase, String> {
    const FAILURE: &str = "Git couldn't tell where the worker starts";
    let top = first_line(
        &git_in(repository, &["rev-parse", "--show-toplevel"]).await?,
        FAILURE,
    )?;
    let sha = first_line(&git_in(source, &["rev-parse", "HEAD"]).await?, FAILURE)?;
    let branch = first_line(
        &git_in(source, &["rev-parse", "--abbrev-ref", "HEAD"]).await?,
        FAILURE,
    )?;
    Ok(WorkerBase {
        repo: repo.to_owned(),
        repository: top,
        sha,
        branch,
    })
}

/// Checks that `from` is an existing worker folder RIM names.
///
/// # Errors
///
/// "The lead's folder isn't one RIM made, or it's gone." otherwise.
fn check_lead_folder(from: &Path) -> Result<(), String> {
    if checked_worker(from).is_err() || !from.is_dir() {
        return Err(NO_LEAD_FOLDER.to_owned());
    }
    Ok(())
}

/// The real path of the git folder the checkout or worktree at `folder` shares with the other
/// worktrees of its repository, or `None` when git cannot tell.
async fn common_dir(folder: &Path) -> Result<Option<PathBuf>, String> {
    let output = git_in(
        folder,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    )
    .await?;
    let line = output.stdout.lines().next().unwrap_or_default();
    if !output.success || line.is_empty() {
        return Ok(None);
    }
    Ok(Path::new(line).canonicalize().ok())
}

/// Checks that `source` is a worktree of the same repository as `repository`.
///
/// # Errors
///
/// "The lead's folder isn't one RIM made, or it's gone." when it is not, or a sentence for the
/// page when git is missing or too slow.
async fn check_same_repository(source: &Path, repository: &Path) -> Result<(), String> {
    let theirs = common_dir(source).await?;
    if theirs.is_none() || theirs != common_dir(repository).await? {
        return Err(NO_LEAD_FOLDER.to_owned());
    }
    Ok(())
}

/// Adds a worktree of `repository` at `dest` on the new `branch`, from the commit `start` names.
async fn add_worktree(
    repository: &Path,
    dest: &Path,
    branch: &str,
    start: &str,
) -> Result<GitOutput, String> {
    use std::ffi::OsStr;
    git(&[
        OsStr::new("-C"),
        repository.as_os_str(),
        OsStr::new("worktree"),
        OsStr::new("add"),
        OsStr::new("-b"),
        OsStr::new(branch),
        dest.as_os_str(),
        OsStr::new(start),
    ])
    .await
}

/// The folders directly in `project_folder` that are git repositories, sorted by name.
fn find_repositories(project_folder: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(project_folder) else {
        return Vec::new();
    };
    let mut found: Vec<String> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let path = entry.path();
            (!name.starts_with('.') && path.is_dir() && path.join(".git").exists()).then_some(name)
        })
        .collect();
    found.sort();
    found
}

/// Copies the plain files at the top of `source` into `dest`: no hidden files, links, folders or
/// files over 1 MiB. A file that cannot be copied is skipped.
fn copy_top_level_files(source: &Path, dest: &Path) {
    let Ok(entries) = std::fs::read_dir(source) else {
        return;
    };
    for entry in entries.filter_map(Result::ok) {
        let name = entry.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        let Ok(meta) = std::fs::symlink_metadata(entry.path()) else {
            continue;
        };
        if meta.is_file() && meta.len() <= MAX_COPIED_FILE {
            let _ = std::fs::copy(entry.path(), dest.join(&name));
        }
    }
}

/// Makes git worktrees for a worker of the project whose folder is `project_folder`, on a new
/// branch `rim/<slug>`, in `<folder>.rim-workers/<slug>` next to the folder.
///
/// When the project's folder is inside one git repository, the worker gets a worktree of it, and
/// `repos` must be left out. When the folder is not a repository but holds repositories one
/// level down, the worker gets a folder holding a worktree of each repository named in `repos`
/// (all of them, at most 20, when `repos` is left out) and a copy of the plain files at the
/// folder's top.
///
/// `from` is the top folder of a lead's worktree. With it, each worktree starts at the commit the
/// lead's worktree of that repository is at, the branch recorded is the lead's, and the top-level
/// files are copied from `from`; the repositories to choose from are those both `from` and the
/// project's folder hold. The new folder's place and the recorded repository stay those of the
/// project's folder.
///
/// # Errors
///
/// A sentence for the page when `slug` is not 1 to 48 lowercase letters, digits and hyphens,
/// the project folder is not an existing absolute folder, git is missing or too slow, the folder
/// is not or holds no git repository, `repos` is not fit for the folder or is left out for a folder
/// holding more than 20 repositories, a repository has no
/// commits, the worker's folder or branch already exists, or git cannot make a worktree. With
/// `from`: "The lead's folder isn't one RIM made, or it's gone." when it is not an existing folder
/// RIM made holding worktrees of the project's repositories.
pub async fn make_worker_folder(
    project_folder: &Path,
    slug: &str,
    repos: Option<&[String]>,
    from: Option<&Path>,
) -> Result<WorkerFolder, String> {
    use std::ffi::OsStr;

    if !is_valid_slug(slug) {
        return Err(BAD_SLUG.to_owned());
    }
    if !project_folder.is_absolute() || !project_folder.is_dir() {
        return Err(NO_FOLDER.to_owned());
    }
    if let Some(from) = from {
        check_lead_folder(from)?;
    }
    let repos = repos.filter(|names| !names.is_empty());

    let found = git(&[
        OsStr::new("-C"),
        project_folder.as_os_str(),
        OsStr::new("rev-parse"),
        OsStr::new("--show-toplevel"),
        OsStr::new("--show-prefix"),
    ])
    .await?;
    if !found.success {
        return make_multi_repo_folder(project_folder, slug, repos, from).await;
    }
    if repos.is_some() {
        return Err(ONE_REPOSITORY.to_owned());
    }
    let mut lines = found.stdout.split('\n');
    let top = PathBuf::from(lines.next().unwrap_or_default().trim_end_matches('\r'));
    let prefix = lines.next().unwrap_or_default().trim_end_matches('\r');
    if top.as_os_str().is_empty() {
        return Err(NOT_A_REPOSITORY.to_owned());
    }
    let prefix = prefix.trim_end_matches('/');

    if !has_commits(&top).await? {
        return Err(NO_COMMITS.to_owned());
    }
    if let Some(from) = from {
        check_same_repository(from, &top).await?;
    }
    let base = base_of(from.unwrap_or(&top), &top, "").await?;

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
    if has_branch(&top, &branch).await? {
        return Err(format!("A branch named {branch} already exists."));
    }

    let start = from.map_or("HEAD", |_| base.sha.as_str());
    let added = add_worktree(&top, &dest, &branch, start).await?;
    if !added.success {
        return Err(format!(
            "Git couldn't make the worker's folder: {}",
            error_line(&added)
        ));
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
        repos: Vec::new(),
        bases: vec![base],
    })
}

/// The worker's folder for a project folder that holds repositories rather than being one.
async fn make_multi_repo_folder(
    project_folder: &Path,
    slug: &str,
    repos: Option<&[String]>,
    from: Option<&Path>,
) -> Result<WorkerFolder, String> {
    let mut available = find_repositories(project_folder);
    if available.is_empty() {
        return Err(NOT_A_REPOSITORY.to_owned());
    }
    let mut holder = "project's";
    if let Some(from) = from {
        let held = find_repositories(from);
        available.retain(|name| held.contains(name));
        if available.is_empty() {
            return Err(NO_LEAD_FOLDER.to_owned());
        }
        holder = "lead's";
    }
    let chosen: Vec<String> = match repos {
        None => {
            if available.len() > MAX_REPOS {
                let name = project_folder
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_default();
                return Err(format!(
                    "{name} holds {} repositories. Name at most {MAX_REPOS} with repos.",
                    available.len()
                ));
            }
            available
        }
        Some(names) => {
            if names.len() > MAX_REPOS {
                return Err(format!("Name at most {MAX_REPOS} repositories."));
            }
            let mut chosen: Vec<String> = Vec::new();
            for name in names {
                if !available.contains(name) {
                    return Err(format!(
                        "The {holder} folder has no repository named {name}. It has: {}.",
                        available.join(", ")
                    ));
                }
                if !chosen.contains(name) {
                    chosen.push(name.clone());
                }
            }
            chosen
        }
    };

    let branch = format!("rim/{slug}");
    let mut bases = Vec::with_capacity(chosen.len());
    for name in &chosen {
        let repository = project_folder.join(name);
        if !has_commits(&repository).await? {
            return Err(no_commits_in(name));
        }
        let source = from.map(|from| from.join(name));
        if let Some(source) = &source {
            check_same_repository(source, &repository).await?;
        }
        if has_branch(&repository, &branch).await? {
            return Err(format!("A branch named {branch} already exists in {name}."));
        }
        bases.push(base_of(source.as_deref().unwrap_or(&repository), &repository, name).await?);
    }

    let (Some(parent), Some(folder_name)) = (project_folder.parent(), project_folder.file_name())
    else {
        return Err(NOT_A_REPOSITORY.to_owned());
    };
    let mut workers = folder_name.to_os_string();
    workers.push(".rim-workers");
    let dest = parent.join(workers).join(slug);
    if dest.exists() {
        return Err(format!("A worker folder named {slug} already exists."));
    }
    std::fs::create_dir_all(&dest)
        .map_err(|error| format!("The worker folders' folder couldn't be made: {error}"))?;

    let mut made: Vec<&String> = Vec::new();
    for (name, base) in chosen.iter().zip(&bases) {
        let repository = project_folder.join(name);
        let start = from.map_or("HEAD", |_| base.sha.as_str());
        let added = add_worktree(&repository, &dest.join(name), &branch, start).await;
        let failure = match added {
            Ok(output) if output.success => {
                made.push(name);
                continue;
            }
            Ok(output) => error_line(&output),
            Err(message) => message,
        };
        for done in made.iter().rev() {
            let repository = project_folder.join(done);
            let target = dest.join(done);
            let _ = git_in(
                &repository,
                &["worktree", "remove", "--force", &target.to_string_lossy()],
            )
            .await;
            let _ = git_in(&repository, &["branch", "-D", &branch]).await;
        }
        let _ = std::fs::remove_dir_all(&dest);
        return Err(format!(
            "Git couldn't make the worker's folder: {failure} (in {name})"
        ));
    }

    copy_top_level_files(from.unwrap_or(project_folder), &dest);
    let dest_text = dest.to_string_lossy().into_owned();
    Ok(WorkerFolder {
        folder: dest_text.clone(),
        worktree: dest_text,
        branch,
        repos: chosen,
        bases,
    })
}

/// The sentence for a repository of a project's folder that has no commit to start from.
fn no_commits_in(name: &str) -> String {
    format!("The repository {name} has no commits yet, so a worker has nothing to start from.")
}

/// The state of the repository at `top`, recorded under `repo`.
async fn project_repo(top: &Path, repo: &str) -> Result<ProjectRepo, String> {
    let shown = if repo.is_empty() {
        "the project's folder"
    } else {
        repo
    };
    let failure = format!("Git couldn't read {shown}");
    let branch = first_line(
        &git_in(top, &["rev-parse", "--abbrev-ref", "HEAD"]).await?,
        &failure,
    )?;
    let uncommitted = status_count(top)
        .await?
        .map_err(|output| format!("{failure}: {}", error_line(&output)))?;
    Ok(ProjectRepo {
        repo: repo.to_owned(),
        branch,
        uncommitted,
    })
}

/// The branch and the number of uncommitted changes of each repository of the project whose folder
/// is `project_folder`: one entry for the repository the folder is inside, read at its top folder,
/// or one for each repository the folder holds one level down, sorted by name.
///
/// # Errors
///
/// A sentence for the page when the project folder is not an existing absolute folder, git is
/// missing or too slow, the folder is not or holds no git repository, a repository has no commits,
/// or git cannot read one.
pub async fn project_repos(project_folder: &Path) -> Result<Vec<ProjectRepo>, String> {
    if !project_folder.is_absolute() || !project_folder.is_dir() {
        return Err(NO_FOLDER.to_owned());
    }
    let found = git_in(project_folder, &["rev-parse", "--show-toplevel"]).await?;
    if found.success {
        let top = PathBuf::from(found.stdout.lines().next().unwrap_or_default());
        if top.as_os_str().is_empty() {
            return Err(NOT_A_REPOSITORY.to_owned());
        }
        if !has_commits(&top).await? {
            return Err(NO_COMMITS.to_owned());
        }
        return Ok(vec![project_repo(&top, "").await?]);
    }
    let names = find_repositories(project_folder);
    if names.is_empty() {
        return Err(NOT_A_REPOSITORY.to_owned());
    }
    let read = names.iter().map(|name| async move {
        let repository = project_folder.join(name);
        if !has_commits(&repository).await? {
            return Err(no_commits_in(name));
        }
        project_repo(&repository, name).await
    });
    futures_util::future::join_all(read)
        .await
        .into_iter()
        .collect()
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use std::process::Command as StdCommand;

    /// Runs git with `args` in `dir` as a test committer and returns its trimmed output.
    pub(in crate::agent_runner) fn run(dir: &Path, args: &[&str]) -> String {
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
    pub(in crate::agent_runner) fn repo() -> (tempfile::TempDir, PathBuf) {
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
        let made = make_worker_folder(&root, "review-1", None, None)
            .await
            .expect("made");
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
        assert_eq!(
            made.bases,
            vec![WorkerBase {
                repo: String::new(),
                repository: root.to_string_lossy().into_owned(),
                sha: run(&root, &["rev-parse", "HEAD"]),
                branch: "main".to_owned(),
            }]
        );
    }

    #[tokio::test]
    async fn keeps_the_project_folders_place_in_the_repository() {
        let (temp, root) = repo();
        let made = make_worker_folder(&root.join("sub/dir"), "w", None, None)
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
        assert_eq!(made.bases.len(), 1);
        assert_eq!(made.bases[0].repo, "");
        assert_eq!(made.bases[0].repository, root.to_string_lossy());
    }

    #[tokio::test]
    async fn records_a_detached_head_as_head() {
        let (_temp, root) = repo();
        let sha = run(&root, &["rev-parse", "HEAD"]);
        run(&root, &["checkout", "--detach", "HEAD"]);
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        assert_eq!(made.bases[0].sha, sha);
        assert_eq!(made.bases[0].branch, "HEAD");
    }

    #[tokio::test]
    async fn refuses_a_folder_that_is_not_a_repository() {
        let temp = tempfile::tempdir().expect("temp dir");
        let error = make_worker_folder(temp.path(), "w", None, None)
            .await
            .unwrap_err();
        assert_eq!(error, NOT_A_REPOSITORY);
    }

    #[tokio::test]
    async fn refuses_a_repository_without_commits() {
        let temp = tempfile::tempdir().expect("temp dir");
        run(temp.path(), &["init", "-b", "main"]);
        let error = make_worker_folder(temp.path(), "w", None, None)
            .await
            .unwrap_err();
        assert_eq!(error, NO_COMMITS);
    }

    #[tokio::test]
    async fn refuses_an_existing_folder() {
        let (_temp, root) = repo();
        make_worker_folder(&root, "w", None, None)
            .await
            .expect("first");
        let error = make_worker_folder(&root, "w", None, None)
            .await
            .unwrap_err();
        assert_eq!(error, "A worker folder named w already exists.");
    }

    #[tokio::test]
    async fn refuses_an_existing_branch() {
        let (_temp, root) = repo();
        run(&root, &["branch", "rim/w"]);
        let error = make_worker_folder(&root, "w", None, None)
            .await
            .unwrap_err();
        assert_eq!(error, "A branch named rim/w already exists.");
    }

    #[tokio::test]
    async fn refuses_a_relative_or_missing_project_folder() {
        assert_eq!(
            make_worker_folder(Path::new("relative/folder"), "w", None, None)
                .await
                .unwrap_err(),
            NO_FOLDER
        );
        let temp = tempfile::tempdir().expect("temp dir");
        assert_eq!(
            make_worker_folder(&temp.path().join("missing"), "w", None, None)
                .await
                .unwrap_err(),
            NO_FOLDER
        );
    }

    #[tokio::test]
    async fn refuses_bad_slugs_before_anything_else() {
        for slug in ["", "-a", "a-", "A", "a_b", &"a".repeat(49), "../x"] {
            let error = make_worker_folder(Path::new("relative"), slug, None, None)
                .await
                .unwrap_err();
            assert_eq!(error, BAD_SLUG, "{slug:?}");
        }
    }

    /// A folder `<temp>/parent` holding repositories `a` and `b` with one commit each, and
    /// top-level `CLAUDE.md`, `.env`, a 2 MiB `big.bin` and a plain `notes` folder.
    pub(in crate::agent_runner) fn parent() -> (tempfile::TempDir, PathBuf) {
        let temp = tempfile::tempdir().expect("temp dir");
        let root = temp
            .path()
            .canonicalize()
            .expect("canonical")
            .join("parent");
        for name in ["a", "b"] {
            let repository = root.join(name);
            std::fs::create_dir_all(&repository).expect("folder");
            std::fs::write(repository.join("file.txt"), name).expect("file");
            run(&repository, &["init", "-b", "main"]);
            run(&repository, &["add", "."]);
            run(&repository, &["commit", "-m", "first"]);
        }
        std::fs::write(root.join("CLAUDE.md"), "rules").expect("file");
        std::fs::write(root.join(".env"), "secret").expect("file");
        std::fs::write(root.join("big.bin"), vec![0u8; 2 * 1024 * 1024]).expect("file");
        std::fs::create_dir_all(root.join("notes")).expect("folder");
        (temp, root)
    }

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|name| (*name).to_owned()).collect()
    }

    #[tokio::test]
    async fn makes_a_worktree_of_every_repository_and_copies_plain_files() {
        let (temp, root) = parent();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let dest = temp
            .path()
            .canonicalize()
            .unwrap()
            .join("parent.rim-workers/w");
        assert_eq!(made.folder, dest.to_string_lossy());
        assert_eq!(made.worktree, made.folder);
        assert_eq!(made.branch, "rim/w");
        assert_eq!(made.repos, names(&["a", "b"]));
        for name in ["a", "b"] {
            assert_eq!(
                run(&dest.join(name), &["rev-parse", "--abbrev-ref", "HEAD"]),
                "rim/w"
            );
        }
        assert_eq!(
            made.bases,
            ["a", "b"]
                .iter()
                .map(|name| WorkerBase {
                    repo: (*name).to_owned(),
                    repository: root.join(name).to_string_lossy().into_owned(),
                    sha: run(&root.join(name), &["rev-parse", "HEAD"]),
                    branch: "main".to_owned(),
                })
                .collect::<Vec<_>>()
        );
        assert!(dest.join("CLAUDE.md").is_file());
        assert!(!dest.join(".env").exists());
        assert!(!dest.join("big.bin").exists());
        assert!(!dest.join("notes").exists());
    }

    #[tokio::test]
    async fn makes_only_the_named_repositories() {
        let (temp, root) = parent();
        let repos = names(&["b"]);
        let made = make_worker_folder(&root, "w", Some(&repos), None)
            .await
            .expect("made");
        let dest = temp
            .path()
            .canonicalize()
            .unwrap()
            .join("parent.rim-workers/w");
        assert_eq!(made.repos, repos);
        assert_eq!(made.bases.len(), 1);
        assert_eq!(made.bases[0].repo, "b");
        assert!(dest.join("b/file.txt").is_file());
        assert!(!dest.join("a").exists());
    }

    #[tokio::test]
    async fn refuses_an_unknown_repository_naming_the_known_ones() {
        let (_temp, root) = parent();
        let error = make_worker_folder(&root, "w", Some(&names(&["c"])), None)
            .await
            .unwrap_err();
        assert_eq!(
            error,
            "The project's folder has no repository named c. It has: a, b."
        );
    }

    #[tokio::test]
    async fn refuses_more_than_twenty_repositories() {
        let (_temp, root) = parent();
        let many: Vec<String> = (0..21).map(|n| format!("r{n}")).collect();
        let error = make_worker_folder(&root, "w", Some(&many), None)
            .await
            .unwrap_err();
        assert_eq!(error, "Name at most 20 repositories.");
    }

    #[tokio::test]
    async fn refuses_more_than_twenty_repositories_found_when_none_are_named() {
        let temp = tempfile::tempdir().expect("temp dir");
        let root = temp.path().canonicalize().expect("canonical").join("many");
        for n in 0..21 {
            let repository = root.join(format!("r{n:02}"));
            std::fs::create_dir_all(&repository).expect("folder");
            std::fs::write(repository.join("file.txt"), "x").expect("file");
            run(&repository, &["init", "-b", "main"]);
            run(&repository, &["add", "."]);
            run(&repository, &["commit", "-m", "first"]);
        }
        let error = make_worker_folder(&root, "w", None, None)
            .await
            .unwrap_err();
        assert_eq!(
            error,
            "many holds 21 repositories. Name at most 20 with repos."
        );
        assert!(!temp.path().join("many.rim-workers").exists());
        for n in 0..21 {
            let repository = root.join(format!("r{n:02}"));
            assert_eq!(run(&repository, &["branch", "--list", "rim/w"]), "");
        }

        let made = make_worker_folder(&root, "w", Some(&names(&["r03", "r17"])), None)
            .await
            .expect("made");
        assert_eq!(made.repos, names(&["r03", "r17"]));
    }

    #[tokio::test]
    async fn refuses_a_folder_holding_no_repository() {
        let temp = tempfile::tempdir().expect("temp dir");
        std::fs::create_dir_all(temp.path().join("plain")).expect("folder");
        let error = make_worker_folder(temp.path(), "w", None, None)
            .await
            .unwrap_err();
        assert_eq!(error, NOT_A_REPOSITORY);
    }

    #[tokio::test]
    async fn refuses_repos_for_one_repository_but_accepts_an_empty_list() {
        let (_temp, root) = repo();
        let error = make_worker_folder(&root, "w", Some(&names(&["x"])), None)
            .await
            .unwrap_err();
        assert_eq!(error, ONE_REPOSITORY);
        let made = make_worker_folder(&root, "w", Some(&[]), None)
            .await
            .expect("made");
        assert!(made.repos.is_empty());
    }

    #[tokio::test]
    async fn refuses_before_making_anything_when_a_branch_exists() {
        let (temp, root) = parent();
        run(&root.join("b"), &["branch", "rim/w"]);
        let error = make_worker_folder(&root, "w", None, None)
            .await
            .unwrap_err();
        assert_eq!(error, "A branch named rim/w already exists in b.");
        assert!(!temp.path().join("parent.rim-workers").exists());
        assert_eq!(run(&root.join("a"), &["branch", "--list", "rim/w"]), "");
    }

    #[tokio::test]
    async fn refuses_a_repository_without_commits_naming_it() {
        let (_temp, root) = parent();
        std::fs::create_dir_all(root.join("c")).expect("folder");
        run(&root.join("c"), &["init", "-b", "main"]);
        let error = make_worker_folder(&root, "w", None, None)
            .await
            .unwrap_err();
        assert_eq!(
            error,
            "The repository c has no commits yet, so a worker has nothing to start from."
        );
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

    /// A lead's folder of the project at `root`, holding `repos`, with its top folder.
    async fn lead(root: &Path, repos: Option<&[String]>) -> (WorkerFolder, PathBuf) {
        let made = make_worker_folder(root, "lead", repos, None)
            .await
            .expect("lead");
        let folder = PathBuf::from(&made.worktree);
        (made, folder)
    }

    /// Writes `name` in the folder `dir` and commits it.
    fn commit(dir: &Path, name: &str) {
        std::fs::write(dir.join(name), "x").expect("file");
        run(dir, &["add", name]);
        run(dir, &["commit", "-m", name]);
    }

    #[tokio::test]
    async fn starts_a_worker_from_the_leads_commit() {
        let (_temp, root) = repo();
        let (_, from) = lead(&root, None).await;
        commit(&from, "lead.txt");
        let made = make_worker_folder(&root, "w", None, Some(&from))
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        assert!(worktree.join("lead.txt").is_file());
        assert_eq!(worktree.parent(), from.parent());
        assert_eq!(
            made.bases,
            vec![WorkerBase {
                repo: String::new(),
                repository: root.to_string_lossy().into_owned(),
                sha: run(&from, &["rev-parse", "HEAD"]),
                branch: "rim/lead".to_owned(),
            }]
        );
    }

    #[tokio::test]
    async fn leaves_out_what_the_lead_did_not_commit() {
        let (_temp, root) = repo();
        let (_, from) = lead(&root, None).await;
        std::fs::write(from.join("draft.txt"), "x").expect("file");
        std::fs::write(from.join("sub/dir/file.txt"), "changed").expect("file");
        let made = make_worker_folder(&root, "w", None, Some(&from))
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        assert!(!worktree.join("draft.txt").exists());
        assert_eq!(
            std::fs::read_to_string(worktree.join("sub/dir/file.txt")).expect("read"),
            "x"
        );
    }

    #[tokio::test]
    async fn starts_a_worker_of_several_repositories_from_the_leads_folder() {
        let (_temp, root) = parent();
        let (_, from) = lead(&root, None).await;
        commit(&from.join("b"), "lead.txt");
        std::fs::write(from.join("CLAUDE.md"), "the lead's rules").expect("file");
        let made = make_worker_folder(&root, "w", None, Some(&from))
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        assert_eq!(made.repos, names(&["a", "b"]));
        assert!(worktree.join("b/lead.txt").is_file());
        for (base, name) in made.bases.iter().zip(["a", "b"]) {
            assert_eq!(base.repository, root.join(name).to_string_lossy());
            assert_eq!(base.sha, run(&from.join(name), &["rev-parse", "HEAD"]));
            assert_eq!(base.branch, "rim/lead");
        }
        assert_eq!(
            std::fs::read_to_string(worktree.join("CLAUDE.md")).expect("read"),
            "the lead's rules"
        );
    }

    #[tokio::test]
    async fn refuses_a_repository_the_lead_does_not_have() {
        let (temp, root) = parent();
        let (_, from) = lead(&root, Some(&names(&["a"]))).await;
        let error = make_worker_folder(&root, "w", Some(&names(&["b"])), Some(&from))
            .await
            .unwrap_err();
        assert_eq!(
            error,
            "The lead's folder has no repository named b. It has: a."
        );
        assert!(!temp.path().join("parent.rim-workers/w").exists());
        let made = make_worker_folder(&root, "w", None, Some(&from))
            .await
            .expect("made");
        assert_eq!(made.repos, names(&["a"]));
    }

    #[tokio::test]
    async fn refuses_a_folder_that_is_not_a_leads() {
        let (temp, root) = repo();
        let (_, from) = lead(&root, None).await;
        let base = temp.path().canonicalize().expect("canonical");
        let plain = base.join("plain");
        std::fs::create_dir_all(&plain).expect("folder");
        let (_other_temp, other) = repo();
        let (_, theirs) = lead(&other, None).await;
        let climbing = from.join("../lead");
        let missing = from.with_file_name("gone");
        for folder in [&plain, &missing, &theirs, &climbing, &root] {
            assert_eq!(
                make_worker_folder(&root, "w", None, Some(folder))
                    .await
                    .unwrap_err(),
                NO_LEAD_FOLDER,
                "{folder:?}"
            );
        }
        assert!(!base.join("repo.rim-workers/w").exists());
        assert_eq!(run(&root, &["branch", "--list", "rim/w"]), "");
    }

    #[tokio::test]
    async fn refuses_another_projects_folder_for_several_repositories() {
        let (temp, root) = parent();
        let (_other_temp, other) = parent();
        let (_, theirs) = lead(&other, None).await;
        assert_eq!(
            make_worker_folder(&root, "w", None, Some(&theirs))
                .await
                .unwrap_err(),
            NO_LEAD_FOLDER
        );
        assert!(!temp.path().join("parent.rim-workers").exists());
    }

    /// The entry [`project_repos`] gives for `repo`.
    fn state(repo: &str, branch: &str, uncommitted: u32) -> ProjectRepo {
        ProjectRepo {
            repo: repo.to_owned(),
            branch: branch.to_owned(),
            uncommitted,
        }
    }

    #[tokio::test]
    async fn reports_a_projects_repositories() {
        let (_temp, root) = repo();
        assert_eq!(
            project_repos(&root).await.expect("read"),
            [state("", "main", 0)]
        );
        std::fs::write(root.join("new.txt"), "x").expect("file");
        assert_eq!(
            project_repos(&root.join("sub/dir")).await.expect("read"),
            [state("", "main", 1)]
        );
        run(&root, &["checkout", "--detach", "HEAD"]);
        assert_eq!(
            project_repos(&root).await.expect("read"),
            [state("", "HEAD", 1)]
        );

        let (_several_temp, several) = parent();
        std::fs::write(several.join("b/file.txt"), "changed").expect("file");
        std::fs::write(several.join("b/new.txt"), "x").expect("file");
        assert_eq!(
            project_repos(&several).await.expect("read"),
            [state("a", "main", 0), state("b", "main", 2)]
        );

        std::fs::create_dir_all(several.join("c")).expect("folder");
        run(&several.join("c"), &["init", "-b", "main"]);
        assert_eq!(
            project_repos(&several).await.unwrap_err(),
            "The repository c has no commits yet, so a worker has nothing to start from."
        );

        let empty = tempfile::tempdir().expect("temp dir");
        assert_eq!(
            project_repos(empty.path()).await.unwrap_err(),
            NOT_A_REPOSITORY
        );
        assert_eq!(
            project_repos(&empty.path().join("missing"))
                .await
                .unwrap_err(),
            NO_FOLDER
        );
        run(empty.path(), &["init", "-b", "main"]);
        assert_eq!(project_repos(empty.path()).await.unwrap_err(), NO_COMMITS);
    }
}
