//! The git side of an ended agent team worker: what changed on its branch since it started,
//! cleaning its folder and branch up, and finding its folder to open.

use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use serde::Serialize;

use super::worker_folder::{
    error_line, git_in, git_limited, has_branch, is_valid_slug, GitOutput, WorkerBase,
};

/// The one answer for a folder, repository or name that is not a worker's RIM made.
const NOT_A_WORKER: &str = "That isn't a worker folder RIM made.";
const FOLDER_GONE: &str = "The worker's folder doesn't exist anymore.";
const NOT_READ: &str = "Git couldn't read the worker's changes";
const NOT_CLEANED: &str = "Git couldn't clean up";
/// The end of a worker's top folder's parent's name.
const WORKERS_SUFFIX: &str = ".rim-workers";
/// Most repositories one worker can have.
const MAX_BASES: usize = 20;
/// Most commits listed for one repository.
const MAX_COMMITS: usize = 100;
/// Most changed files listed for one repository.
const MAX_FILES: usize = 500;
/// Most characters of a commit's subject.
const MAX_SUBJECT: usize = 200;
/// Characters of a commit id shown.
const SHORT_SHA: usize = 7;
/// Most ignored paths listed for one repository.
const MAX_IGNORED_PATHS: usize = 20;
/// How long removing one worktree may take: it deletes every file in it, build output included.
const REMOVE_TIMEOUT: Duration = Duration::from_secs(600);
const REMOVE_TOO_SLOW: &str = "Git took too long to remove the worker's folder. Try again.";

/// What changed in one repository of a worker since it started.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoChanges {
    /// The repository's folder name inside the project's folder, or "" for one repository.
    pub repo: String,
    /// The worker's branch, `rim/<slug>`.
    pub branch: String,
    /// The commit the worker started from.
    pub base_sha: String,
    /// The branch the repository was on when the worker started.
    pub base_branch: String,
    /// Whether the worker's branch still exists.
    pub branch_exists: bool,
    /// Whether the repository's worktree folder still exists.
    pub folder_exists: bool,
    /// The branch's commits since the start, newest first, at most 100.
    pub commits: Vec<CommitLine>,
    /// Whether there are more than the commits listed.
    pub more_commits: bool,
    /// The files changed since the start, sorted by path, at most 500.
    pub files: Vec<FileChange>,
    /// Whether there are more than the files listed.
    pub more_files: bool,
    /// Lines added over all changed files; binary files count 0.
    pub added: u64,
    /// Lines removed over all changed files; binary files count 0.
    pub removed: u64,
    /// Whether the branch's tip is in `merged_into`: the branch the worker started from when it
    /// still exists, else the repository's current commit.
    pub merged: bool,
    /// The branch the merge was checked against: the one the worker started from, or the current
    /// branch when that one is gone; `None` when the repository's `HEAD` is detached.
    pub merged_into: Option<String>,
    /// How many entries `git status` lists in the worktree folder; 0 when the folder is gone or
    /// git cannot read it.
    pub uncommitted: u32,
    /// How many files and folders git ignores in the worktree folder; 0 when the folder is gone or
    /// git cannot read it.
    pub ignored: u32,
    /// The first 20 of those, sorted, as git gives them: relative paths, folders ending with `/`.
    pub ignored_paths: Vec<String>,
    /// Whether git read the worktree folder's status: `false` when the folder exists and git
    /// could not list its uncommitted changes or the files it ignores, `true` otherwise.
    pub status_read: bool,
}

/// What a clean-up left.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Cleaned {
    /// Whether the worker's top folder is still there, holding files the worker wrote or changed;
    /// only for a worker of several repositories.
    pub folder_kept: bool,
}

/// One commit on a worker's branch.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitLine {
    /// The commit id's first 7 characters.
    pub sha: String,
    /// The commit's subject, at most 200 characters.
    pub subject: String,
}

/// One file a worker's branch changed.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    /// The file's path in the repository; its new path when it was renamed.
    pub path: String,
    /// Lines added, or `None` for a binary file.
    pub added: Option<u64>,
    /// Lines removed, or `None` for a binary file.
    pub removed: Option<u64>,
}

/// One repository of a worker, checked: its recorded start, its top folder and its folder in the
/// worker's folder.
struct CheckedBase<'a> {
    base: &'a WorkerBase,
    repository: PathBuf,
    path: PathBuf,
}

/// Whether `path` has a `.` or `..` component.
fn climbs(path: &Path) -> bool {
    path.components()
        .any(|part| matches!(part, Component::ParentDir | Component::CurDir))
}

/// Whether `path`'s parent folder's name ends with `.rim-workers` and its own name is `slug`.
fn named_like_a_worker(path: &Path, slug: &str) -> bool {
    path.file_name().and_then(OsStr::to_str) == Some(slug)
        && path
            .parent()
            .and_then(Path::file_name)
            .and_then(OsStr::to_str)
            .is_some_and(|name| name.len() > WORKERS_SUFFIX.len() && name.ends_with(WORKERS_SUFFIX))
}

/// Checks that `worktree` is a worker's top folder RIM names: an absolute path without `.` or `..`,
/// named by a valid slug, in a folder whose name ends with `.rim-workers`, and, when it exists,
/// a real folder rather than a link whose real place is named the same way.
///
/// # Errors
///
/// "That isn't a worker folder RIM made." when any of that fails.
pub(super) fn checked_worker(worktree: &Path) -> Result<(PathBuf, String), String> {
    let refuse = || NOT_A_WORKER.to_owned();
    if !worktree.is_absolute() || climbs(worktree) {
        return Err(refuse());
    }
    let slug = worktree
        .file_name()
        .and_then(OsStr::to_str)
        .filter(|slug| is_valid_slug(slug))
        .ok_or_else(refuse)?
        .to_owned();
    if !named_like_a_worker(worktree, &slug) {
        return Err(refuse());
    }
    if let Ok(meta) = std::fs::symlink_metadata(worktree) {
        if meta.file_type().is_symlink() {
            return Err(refuse());
        }
        let real = worktree.canonicalize().map_err(|_| refuse())?;
        if !named_like_a_worker(&real, &slug) {
            return Err(refuse());
        }
    }
    Ok((worktree.to_path_buf(), slug))
}

/// Whether `repo` is fit as a repository's folder name in a worker's folder: empty only for a
/// worker of one repository, otherwise one plain path segment that does not start with a dot.
fn valid_repo(repo: &str, several: bool) -> bool {
    if repo.is_empty() {
        return !several;
    }
    !repo.starts_with('.')
        && !repo.contains(['/', '\\', ':', '\0'])
        && matches!(
            Path::new(repo).components().collect::<Vec<_>>().as_slice(),
            [Component::Normal(_)]
        )
}

/// Whether `sha` is a full commit id: 40 or 64 lowercase hexadecimal digits.
fn is_full_sha(sha: &str) -> bool {
    (sha.len() == 40 || sha.len() == 64)
        && sha
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Checks each of a worker's recorded starts against `worktree`: at most 20, distinct fit
/// `repo` names, a full commit id, and an absolute `repository` outside the worker's folder that
/// git reports as its own top folder.
///
/// # Errors
///
/// "That isn't a worker folder RIM made." when a start fails a check, or a sentence for the page
/// when git is missing or too slow.
async fn checked_bases<'a>(
    worktree: &Path,
    bases: &'a [WorkerBase],
) -> Result<Vec<CheckedBase<'a>>, String> {
    let refuse = || NOT_A_WORKER.to_owned();
    if bases.len() > MAX_BASES {
        return Err(refuse());
    }
    let several = bases.len() > 1;
    let mut checked: Vec<CheckedBase<'a>> = Vec::with_capacity(bases.len());
    for base in bases {
        if !valid_repo(&base.repo, several)
            || checked.iter().any(|done| done.base.repo == base.repo)
            || !is_full_sha(&base.sha)
        {
            return Err(refuse());
        }
        let repository = PathBuf::from(&base.repository);
        if !repository.is_absolute() || climbs(&repository) || repository.starts_with(worktree) {
            return Err(refuse());
        }
        let top = git_in(&repository, &["rev-parse", "--show-toplevel"]).await?;
        let reported = top.stdout.lines().next().unwrap_or_default();
        if !top.success || reported.is_empty() || Path::new(reported) != repository {
            return Err(refuse());
        }
        let path = if base.repo.is_empty() {
            worktree.to_path_buf()
        } else {
            worktree.join(&base.repo)
        };
        checked.push(CheckedBase {
            base,
            repository,
            path,
        });
    }
    Ok(checked)
}

/// Whether `path` is a folder itself, not a link to one.
fn is_real_dir(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir())
}

/// The sentence `failure` with git's error line.
fn failed(failure: &str, output: &GitOutput) -> String {
    format!("{failure}: {}", error_line(output))
}

/// How many entries `git status --porcelain` lists in the folder `path`, untracked files included,
/// or what git left when it failed.
///
/// # Errors
///
/// A sentence for the page when git is missing, cannot be started or takes too long.
pub(super) async fn status_count(path: &Path) -> Result<Result<u32, GitOutput>, String> {
    let status = git_in(path, &["status", "--porcelain", "--untracked-files=normal"]).await?;
    if !status.success {
        return Ok(Err(status));
    }
    let count = status
        .stdout
        .lines()
        .filter(|line| !line.is_empty())
        .count();
    Ok(Ok(u32::try_from(count).unwrap_or(u32::MAX)))
}

/// How many entries `git status --porcelain` lists in the worktree folder `path`, untracked files
/// included; `None` when the folder has no `.git` of its own or git cannot read it.
async fn uncommitted(path: &Path) -> Result<Option<u32>, String> {
    if std::fs::symlink_metadata(path.join(".git")).is_err() {
        return Ok(None);
    }
    Ok(status_count(path).await?.ok())
}

/// The files and folders git ignores in the worktree folder `path`, as `git status --porcelain
/// --ignored=matching` gives them, a folder ending with `/`; `None` when the folder has no `.git`
/// of its own or git cannot read it.
async fn ignored(path: &Path) -> Result<Option<Vec<String>>, String> {
    if std::fs::symlink_metadata(path.join(".git")).is_err() {
        return Ok(None);
    }
    let status = git_in(
        path,
        &[
            "status",
            "--porcelain",
            "--ignored=matching",
            "--untracked-files=normal",
        ],
    )
    .await?;
    if !status.success {
        return Ok(None);
    }
    Ok(Some(
        status
            .stdout
            .lines()
            .filter_map(|line| line.strip_prefix("!! "))
            .map(str::to_owned)
            .collect(),
    ))
}

/// Whether `name` can be read as a branch name only, without revision syntax such as `~`, `^`,
/// `:`, `@{` or `..` that would make git read another commit.
fn plain_branch_name(name: &str) -> bool {
    !name.is_empty()
        && name != "HEAD"
        && !name.starts_with('-')
        && !name.contains("..")
        && !name.contains("@{")
        && !name
            .chars()
            .any(|c| c.is_control() || matches!(c, ' ' | '~' | '^' | ':' | '?' | '*' | '[' | '\\'))
}

/// Whether `branch_ref` is merged, and into which branch: the branch `base` records the worker
/// starting from when `repository` still has it, else `repository`'s `HEAD`, named by its current
/// branch, or `None` when it is detached.
async fn is_merged(
    repository: &Path,
    branch_ref: &str,
    base: &WorkerBase,
) -> Result<(bool, Option<String>), String> {
    if plain_branch_name(&base.branch) {
        let target = format!("refs/heads/{}", base.branch);
        let exists = git_in(
            repository,
            &[
                "rev-parse",
                "--verify",
                "--quiet",
                &format!("{target}^{{commit}}"),
            ],
        )
        .await?
        .success;
        if exists {
            let merged = git_in(
                repository,
                &["merge-base", "--is-ancestor", branch_ref, &target],
            )
            .await?
            .success;
            return Ok((merged, Some(base.branch.clone())));
        }
    }
    let merged = git_in(
        repository,
        &["merge-base", "--is-ancestor", branch_ref, "HEAD"],
    )
    .await?
    .success;
    let current = git_in(repository, &["symbolic-ref", "--quiet", "--short", "HEAD"]).await?;
    let name = current
        .stdout
        .lines()
        .next()
        .map(str::trim)
        .filter(|name| current.success && !name.is_empty())
        .map(str::to_owned);
    Ok((merged, name))
}

/// Parses `git log --format=%H%x1f%s` output into commit lines.
fn parse_commits(stdout: &str) -> Vec<CommitLine> {
    stdout
        .lines()
        .filter_map(|line| line.split_once('\u{1f}'))
        .map(|(sha, subject)| CommitLine {
            sha: sha.chars().take(SHORT_SHA).collect(),
            subject: subject.chars().take(MAX_SUBJECT).collect(),
        })
        .collect()
}

/// Parses `git diff --numstat -z` output into changed files, taking a renamed file's new path.
fn parse_numstat(stdout: &str) -> Vec<FileChange> {
    let mut files = Vec::new();
    let mut fields = stdout.split('\0');
    while let Some(field) = fields.next() {
        let mut parts = field.splitn(3, '\t');
        let (Some(added), Some(removed), Some(path)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let path = if path.is_empty() {
            let _old = fields.next();
            fields.next().unwrap_or_default()
        } else {
            path
        };
        if path.is_empty() {
            continue;
        }
        files.push(FileChange {
            path: path.to_owned(),
            added: added.parse().ok(),
            removed: removed.parse().ok(),
        });
    }
    files
}

/// What changed in one checked repository of the worker `slug`.
async fn repo_changes(checked: &CheckedBase<'_>, slug: &str) -> Result<RepoChanges, String> {
    let base = checked.base;
    let repository = checked.repository.as_path();
    let branch = format!("rim/{slug}");
    let branch_ref = format!("refs/heads/{branch}");
    let folder_exists = is_real_dir(&checked.path);
    let (uncommitted, ignored_paths) = if folder_exists {
        (
            uncommitted(&checked.path).await?,
            ignored(&checked.path).await?,
        )
    } else {
        (Some(0), Some(Vec::new()))
    };
    let status_read = uncommitted.is_some() && ignored_paths.is_some();
    let uncommitted = uncommitted.unwrap_or(0);
    let mut ignored_paths = ignored_paths.unwrap_or_default();
    let ignored = u32::try_from(ignored_paths.len()).unwrap_or(u32::MAX);
    ignored_paths.sort();
    ignored_paths.truncate(MAX_IGNORED_PATHS);
    let mut changes = RepoChanges {
        repo: base.repo.clone(),
        branch: branch.clone(),
        base_sha: base.sha.clone(),
        base_branch: base.branch.clone(),
        branch_exists: has_branch(repository, &branch).await?,
        folder_exists,
        commits: Vec::new(),
        more_commits: false,
        files: Vec::new(),
        more_files: false,
        added: 0,
        removed: 0,
        merged: false,
        merged_into: None,
        uncommitted,
        ignored,
        ignored_paths,
        status_read,
    };
    if !changes.branch_exists {
        return Ok(changes);
    }

    let limit = (MAX_COMMITS + 1).to_string();
    let range = format!("{}..{branch_ref}", base.sha);
    let log = git_in(
        repository,
        &[
            "log",
            "--no-color",
            "--no-show-signature",
            "--format=%H%x1f%s",
            "-n",
            &limit,
            &range,
            "--",
        ],
    )
    .await?;
    if !log.success {
        return Err(failed(NOT_READ, &log));
    }
    let mut commits = parse_commits(&log.stdout);
    changes.more_commits = commits.len() > MAX_COMMITS;
    commits.truncate(MAX_COMMITS);
    changes.commits = commits;

    let range = format!("{}...{branch_ref}", base.sha);
    let diff = git_in(
        repository,
        &[
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--numstat",
            "-z",
            &range,
            "--",
        ],
    )
    .await?;
    if !diff.success {
        return Err(failed(NOT_READ, &diff));
    }
    let mut files = parse_numstat(&diff.stdout);
    files.sort_by(|a, b| a.path.cmp(&b.path));
    for file in &files {
        changes.added = changes.added.saturating_add(file.added.unwrap_or(0));
        changes.removed = changes.removed.saturating_add(file.removed.unwrap_or(0));
    }
    changes.more_files = files.len() > MAX_FILES;
    files.truncate(MAX_FILES);
    changes.files = files;

    (changes.merged, changes.merged_into) = is_merged(repository, &branch_ref, base).await?;
    Ok(changes)
}

/// What changed in each repository of the worker whose top folder is `worktree`, since the
/// starts recorded in `bases`: the commits on its `rim/<slug>` branch, the files changed with
/// lines added and removed, whether the branch is merged into the branch it started from (or the
/// repository's current branch when that one is gone), and how many uncommitted changes and files
/// git ignores its folder has, or that git could not read that. Read from the repositories, so it
/// works after the folder is gone.
///
/// # Errors
///
/// "That isn't a worker folder RIM made." when `worktree` or a start fails the checks, or a
/// sentence for the page when git is missing, too slow or cannot read a repository.
pub async fn worker_changes(
    worktree: &Path,
    bases: &[WorkerBase],
) -> Result<Vec<RepoChanges>, String> {
    let (worktree, slug) = checked_worker(worktree)?;
    let checked = checked_bases(&worktree, bases).await?;
    let mut all = Vec::with_capacity(checked.len());
    for one in &checked {
        all.push(repo_changes(one, &slug).await?);
    }
    Ok(all)
}

/// Whether `path` is one of `repository`'s linked worktrees, comparing real paths.
async fn is_registered_worktree(repository: &Path, path: &Path) -> Result<bool, String> {
    let list = git_in(repository, &["worktree", "list", "--porcelain"]).await?;
    if !list.success {
        return Err(failed(NOT_CLEANED, &list));
    }
    let Ok(wanted) = path.canonicalize() else {
        return Ok(false);
    };
    Ok(list
        .stdout
        .lines()
        .filter_map(|line| line.strip_prefix("worktree "))
        .skip(1)
        .any(|listed| {
            Path::new(listed)
                .canonicalize()
                .is_ok_and(|real| real == wanted)
        }))
}

/// Runs `git -C <repository> <args>` for a clean-up step and fails with git's error line.
async fn clean_step(repository: &Path, args: &[&str]) -> Result<(), String> {
    let output = git_in(repository, args).await?;
    if output.success {
        Ok(())
    } else {
        Err(failed(NOT_CLEANED, &output))
    }
}

/// Removes the worker's top folder `top` of a worker of several repositories when, its worktrees
/// gone, it holds only plain files that are the same, byte for byte, as the files of the same name
/// at the top of `project`: the copies made when the worker started. Anything else in it, such as a
/// file the worker wrote or changed, leaves it and its files as they are.
fn remove_top_folder(top: &Path, project: &Path) {
    if !is_real_dir(top) {
        return;
    }
    let Ok(entries) = std::fs::read_dir(top) else {
        return;
    };
    let Ok(paths) = entries
        .map(|entry| entry.map(|entry| entry.path()))
        .collect::<Result<Vec<_>, _>>()
    else {
        return;
    };
    let all_copies = paths.iter().all(|path| {
        let Some(name) = path.file_name() else {
            return false;
        };
        let original = project.join(name);
        std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_file())
            && std::fs::symlink_metadata(&original).is_ok_and(|meta| meta.is_file())
            && matches!(
                (std::fs::read(path), std::fs::read(&original)),
                (Ok(copy), Ok(source)) if copy == source
            )
    });
    if !all_copies {
        return;
    }
    for path in &paths {
        let _ = std::fs::remove_file(path);
    }
    let _ = std::fs::remove_dir(top);
}

/// What the check before a clean-up found for one repository.
struct Found {
    folder_exists: bool,
    /// Whether git read the folder's uncommitted changes and the files it ignores.
    status_read: bool,
    branch_exists: bool,
}

/// Deletes the worktree folder `path`, whose status git cannot read, with everything in it, for
/// `git worktree prune` to forget it after.
///
/// # Errors
///
/// "Git couldn't clean up:" with the system's reason when the folder cannot be deleted.
async fn remove_unreadable_folder(path: &Path) -> Result<(), String> {
    let path = path.to_path_buf();
    tokio::task::spawn_blocking(move || std::fs::remove_dir_all(path))
        .await
        .map_err(|error| format!("{NOT_CLEANED}: {error}"))?
        .map_err(|error| format!("{NOT_CLEANED}: {error}"))
}

/// Deletes an ended worker's folder (its worktrees) and, unless `keep_branch`, its `rim/<slug>`
/// branch in each repository of `bases`. Checks everything before changing anything: each
/// existing folder must be a worktree of its repository; a folder with uncommitted changes needs
/// `discard_uncommitted`, a folder holding files git ignores (or whose ignored files git cannot
/// list) needs `discard_ignored`, and a branch with commits not merged into the branch the worker
/// started from (or the repository's current branch when that one is gone) needs `keep_branch` or
/// `discard_unmerged`. A folder whose status git cannot read needs both discards and is deleted
/// with everything in it, since git refuses to remove it. For a worker of several repositories,
/// the top folder goes too when only unchanged copies of the project's top-level files are left
/// in it; the returned [`Cleaned`] says whether it stayed.
///
/// # Errors
///
/// "That isn't a worker folder RIM made." when `worktree`, a start or a folder fails the checks;
/// a sentence naming the folder with uncommitted changes or files git ignores, or the branch with
/// commits not merged, when the person has not agreed to lose them; "Git couldn't clean up:" with
/// git's error line when a step fails, after which nothing further is done; or a sentence for the
/// page when git is missing or too slow.
pub async fn clean_worker(
    worktree: &Path,
    bases: &[WorkerBase],
    keep_branch: bool,
    discard_uncommitted: bool,
    discard_ignored: bool,
    discard_unmerged: bool,
) -> Result<Cleaned, String> {
    let (worktree, slug) = checked_worker(worktree)?;
    let checked = checked_bases(&worktree, bases).await?;
    if checked.is_empty() {
        return Err(NOT_A_WORKER.to_owned());
    }
    let branch = format!("rim/{slug}");
    let branch_ref = format!("refs/heads/{branch}");

    let mut found = Vec::with_capacity(checked.len());
    for one in &checked {
        let folder_exists = is_real_dir(&one.path);
        let mut status_read = true;
        if folder_exists {
            if !is_registered_worktree(&one.repository, &one.path).await? {
                return Err(NOT_A_WORKER.to_owned());
            }
            let place = || {
                if one.base.repo.is_empty() {
                    "The worker's folder".to_owned()
                } else {
                    format!("Its {} folder", one.base.repo)
                }
            };
            let uncommitted = uncommitted(&one.path).await?;
            let ignored = ignored(&one.path).await?;
            status_read = uncommitted.is_some() && ignored.is_some();
            let dirty = !status_read || uncommitted.is_some_and(|count| count > 0);
            if dirty && !discard_uncommitted {
                return Err(format!(
                    "{} has uncommitted changes. Agree to lose them to clean up.",
                    place()
                ));
            }
            let holds_ignored = !status_read || ignored.is_some_and(|paths| !paths.is_empty());
            if holds_ignored && !discard_ignored {
                return Err(format!(
                    "{} has files git ignores, such as build output. Agree to lose them to clean up.",
                    place()
                ));
            }
        }
        let branch_exists = has_branch(&one.repository, &branch).await?;
        if branch_exists
            && !keep_branch
            && !discard_unmerged
            && !is_merged(&one.repository, &branch_ref, one.base).await?.0
        {
            let range = format!("{}..{branch_ref}", one.base.sha);
            let count = git_in(&one.repository, &["rev-list", "--count", &range, "--"]).await?;
            if !count.success {
                return Err(failed(NOT_CLEANED, &count));
            }
            let ahead: u64 = count.stdout.trim().parse().unwrap_or(u64::MAX);
            if ahead > 0 {
                return Err(format!(
                    "{branch} has commits that aren't merged. Agree to lose them, or keep the branch."
                ));
            }
        }
        found.push(Found {
            folder_exists,
            status_read,
            branch_exists,
        });
    }

    for (one, found) in checked.iter().zip(&found) {
        if found.folder_exists && !found.status_read {
            remove_unreadable_folder(&one.path).await?;
        } else if found.folder_exists {
            let mut args: Vec<&OsStr> = vec![
                OsStr::new("-C"),
                one.repository.as_os_str(),
                OsStr::new("worktree"),
                OsStr::new("remove"),
            ];
            if discard_uncommitted {
                args.push(OsStr::new("--force"));
            }
            args.push(one.path.as_os_str());
            let removed = git_limited(&args, REMOVE_TIMEOUT, REMOVE_TOO_SLOW).await?;
            if !removed.success {
                return Err(failed(NOT_CLEANED, &removed));
            }
        }
        clean_step(&one.repository, &["worktree", "prune"]).await?;
        if !keep_branch && found.branch_exists {
            clean_step(&one.repository, &["branch", "-D", &branch]).await?;
        }
    }

    let several = checked.iter().any(|one| !one.base.repo.is_empty());
    if several {
        if let Some(project) = checked[0].repository.parent() {
            remove_top_folder(&worktree, project);
        }
    }
    Ok(Cleaned {
        folder_kept: several && is_real_dir(&worktree),
    })
}

/// The worker's top folder `path`, checked to be a worker folder RIM names and to exist, for
/// opening in the file manager.
///
/// # Errors
///
/// "That isn't a worker folder RIM made." when `path` fails the checks, or a sentence saying the
/// folder is gone.
pub fn worker_folder_to_open(path: &Path) -> Result<PathBuf, String> {
    let (path, _slug) = checked_worker(path)?;
    if !is_real_dir(&path) {
        return Err(FOLDER_GONE.to_owned());
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::super::worker_folder::make_worker_folder;
    use super::super::worker_folder::tests::{parent, repo, run};
    use super::*;

    /// Commits `name` holding `body` in the folder `dir`.
    fn commit(dir: &Path, name: &str, body: &str, message: &str) {
        std::fs::write(dir.join(name), body).expect("file");
        run(dir, &["add", name]);
        run(dir, &["commit", "-m", message]);
    }

    fn has_rim_branch(repository: &Path, slug: &str) -> bool {
        !run(repository, &["branch", "--list", &format!("rim/{slug}")]).is_empty()
    }

    #[tokio::test]
    async fn lists_commits_files_and_uncommitted_changes() {
        let (_temp, root) = repo();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        commit(&worktree, "new.txt", "one\ntwo\n", "Add new");
        std::fs::write(worktree.join("dirty.txt"), "x").expect("file");

        let changes = worker_changes(&worktree, &made.bases)
            .await
            .expect("changes");
        assert_eq!(changes.len(), 1);
        let one = &changes[0];
        assert_eq!(one.repo, "");
        assert_eq!(one.branch, "rim/w");
        assert_eq!(one.base_sha, made.bases[0].sha);
        assert_eq!(one.base_branch, "main");
        assert!(one.branch_exists);
        assert!(one.folder_exists);
        assert_eq!(one.commits.len(), 1);
        assert_eq!(one.commits[0].subject, "Add new");
        assert_eq!(one.commits[0].sha.len(), 7);
        assert!(!one.more_commits);
        assert_eq!(
            one.files,
            vec![FileChange {
                path: "new.txt".to_owned(),
                added: Some(2),
                removed: Some(0),
            }]
        );
        assert_eq!((one.added, one.removed), (2, 0));
        assert!(!one.merged);
        assert_eq!(one.merged_into.as_deref(), Some("main"));
        assert_eq!(one.uncommitted, 1);
        assert_eq!(one.ignored, 0);
        assert!(one.ignored_paths.is_empty());
        assert!(one.status_read);

        run(&root, &["merge", "--no-edit", "rim/w"]);
        let changes = worker_changes(&worktree, &made.bases)
            .await
            .expect("changes");
        assert!(changes[0].merged);
    }

    /// Makes git ignore `patterns` in `root` and all its worktrees, without a commit.
    fn ignore(root: &Path, patterns: &str) {
        std::fs::write(root.join(".git/info/exclude"), patterns).expect("exclude");
    }

    #[tokio::test]
    async fn lists_the_files_and_folders_git_ignores() {
        let (_temp, root) = repo();
        ignore(&root, "*.secret\nbuild/\n");
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        std::fs::write(worktree.join("work.secret"), "x").expect("file");
        std::fs::create_dir_all(worktree.join("build")).expect("folder");
        std::fs::write(worktree.join("build/out.o"), "x").expect("file");

        let changes = worker_changes(&worktree, &made.bases)
            .await
            .expect("changes");
        assert_eq!(changes[0].uncommitted, 0);
        assert_eq!(changes[0].ignored, 2);
        assert_eq!(changes[0].ignored_paths, ["build/", "work.secret"]);
    }

    #[tokio::test]
    async fn refuses_ignored_files_unless_agreed_and_changes_nothing() {
        let (_temp, root) = repo();
        ignore(&root, "*.secret\n");
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        std::fs::write(worktree.join("work.secret"), "x").expect("file");

        let error = clean_worker(&worktree, &made.bases, false, true, false, true)
            .await
            .unwrap_err();
        assert_eq!(
            error,
            "The worker's folder has files git ignores, such as build output. Agree to lose them to clean up."
        );
        assert!(worktree.join("work.secret").is_file());
        assert!(has_rim_branch(&root, "w"));

        clean_worker(&worktree, &made.bases, false, false, true, false)
            .await
            .expect("cleaned");
        assert!(!worktree.exists());
        assert!(!has_rim_branch(&root, "w"));
    }

    #[tokio::test]
    async fn checks_the_merge_into_the_branch_the_worker_started_from() {
        let (_temp, root) = repo();
        run(&root, &["branch", "other"]);
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        commit(&worktree, "new.txt", "x", "Add new");
        run(&root, &["merge", "--no-edit", "rim/w"]);
        run(&root, &["checkout", "other"]);

        let changes = worker_changes(&worktree, &made.bases)
            .await
            .expect("changes");
        assert!(changes[0].merged);
        assert_eq!(changes[0].merged_into.as_deref(), Some("main"));

        run(&root, &["branch", "-D", "main"]);
        let changes = worker_changes(&worktree, &made.bases)
            .await
            .expect("changes");
        assert!(!changes[0].merged);
        assert_eq!(changes[0].merged_into.as_deref(), Some("other"));
        assert_eq!(
            clean_worker(&worktree, &made.bases, false, false, false, false)
                .await
                .unwrap_err(),
            "rim/w has commits that aren't merged. Agree to lose them, or keep the branch."
        );
        assert!(worktree.is_dir());

        run(&root, &["checkout", "--detach", "HEAD"]);
        let changes = worker_changes(&worktree, &made.bases)
            .await
            .expect("changes");
        assert!(!changes[0].merged);
        assert_eq!(changes[0].merged_into, None);
    }

    #[test]
    fn reads_only_plain_branch_names() {
        for name in ["main", "feature/x", "release-1.0"] {
            assert!(plain_branch_name(name), "{name:?}");
        }
        for name in [
            "", "HEAD", "main~1", "main^", "a..b", "x@{1}", "-x", "a:b", "a b",
        ] {
            assert!(!plain_branch_name(name), "{name:?}");
        }
    }

    #[tokio::test]
    async fn reads_a_missing_branch_as_gone() {
        let (_temp, root) = repo();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        run(&root, &["worktree", "remove", &made.worktree]);
        run(&root, &["branch", "-D", "rim/w"]);
        let changes = worker_changes(&worktree, &made.bases)
            .await
            .expect("changes");
        let one = &changes[0];
        assert!(!one.branch_exists);
        assert!(!one.folder_exists);
        assert!(one.commits.is_empty());
        assert!(one.files.is_empty());
        assert!(!one.merged);
        assert_eq!(one.uncommitted, 0);
        assert!(one.status_read);
    }

    #[tokio::test]
    async fn reads_a_folder_git_cannot_read_as_unread_and_cleans_it_only_when_agreed() {
        let (_temp, root) = repo();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        std::fs::write(worktree.join("work.txt"), "x").expect("file");
        std::fs::remove_file(worktree.join(".git")).expect("no .git");

        let changes = worker_changes(&worktree, &made.bases)
            .await
            .expect("changes");
        assert!(changes[0].folder_exists);
        assert!(!changes[0].status_read);
        assert_eq!((changes[0].uncommitted, changes[0].ignored), (0, 0));

        for (discard_uncommitted, discard_ignored) in [(false, false), (true, false), (false, true)]
        {
            assert!(
                clean_worker(
                    &worktree,
                    &made.bases,
                    false,
                    discard_uncommitted,
                    discard_ignored,
                    true
                )
                .await
                .is_err(),
                "{discard_uncommitted} {discard_ignored}"
            );
            assert!(worktree.join("work.txt").is_file());
            assert!(has_rim_branch(&root, "w"));
        }

        let cleaned = clean_worker(&worktree, &made.bases, false, true, true, true)
            .await
            .expect("cleaned");
        assert_eq!(cleaned, Cleaned { folder_kept: false });
        assert!(!worktree.exists());
        assert!(!has_rim_branch(&root, "w"));
    }

    #[tokio::test]
    async fn reads_each_repository_of_a_multi_repository_worker() {
        let (_temp, root) = parent();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        commit(
            &worktree.join("b"),
            "file.txt",
            "changed\nmore\n",
            "Change b",
        );
        let changes = worker_changes(&worktree, &made.bases)
            .await
            .expect("changes");
        assert_eq!(changes.len(), 2);
        assert_eq!(changes[0].repo, "a");
        assert!(changes[0].commits.is_empty());
        assert_eq!(changes[1].repo, "b");
        assert_eq!(changes[1].commits[0].subject, "Change b");
        assert_eq!(changes[1].files[0].path, "file.txt");
        assert_eq!((changes[1].added, changes[1].removed), (2, 1));
    }

    #[tokio::test]
    async fn refuses_uncommitted_changes_and_changes_nothing() {
        let (_temp, root) = repo();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        std::fs::write(worktree.join("dirty.txt"), "x").expect("file");
        let error = clean_worker(&worktree, &made.bases, false, false, false, true)
            .await
            .unwrap_err();
        assert_eq!(
            error,
            "The worker's folder has uncommitted changes. Agree to lose them to clean up."
        );
        assert!(worktree.join("dirty.txt").is_file());
        assert!(has_rim_branch(&root, "w"));

        clean_worker(&worktree, &made.bases, false, true, true, true)
            .await
            .expect("cleaned");
        assert!(!worktree.exists());
        assert!(!has_rim_branch(&root, "w"));
    }

    #[tokio::test]
    async fn refuses_unmerged_commits_unless_agreed_or_kept() {
        let (_temp, root) = repo();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        commit(&worktree, "new.txt", "x", "Add new");
        let error = clean_worker(&worktree, &made.bases, false, false, false, false)
            .await
            .unwrap_err();
        assert_eq!(
            error,
            "rim/w has commits that aren't merged. Agree to lose them, or keep the branch."
        );
        assert!(worktree.is_dir());
        assert!(has_rim_branch(&root, "w"));

        clean_worker(&worktree, &made.bases, true, false, false, false)
            .await
            .expect("cleaned");
        assert!(!worktree.exists());
        assert!(has_rim_branch(&root, "w"));
        assert_eq!(
            run(&root, &["worktree", "list", "--porcelain"])
                .lines()
                .filter(|line| line.starts_with("worktree "))
                .count(),
            1
        );
    }

    #[tokio::test]
    async fn cleans_a_merged_branch_without_asking() {
        let (_temp, root) = repo();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        commit(&worktree, "new.txt", "x", "Add new");
        run(&root, &["merge", "--no-edit", "rim/w"]);
        clean_worker(&worktree, &made.bases, false, false, false, false)
            .await
            .expect("cleaned");
        assert!(!worktree.exists());
        assert!(!has_rim_branch(&root, "w"));
    }

    #[tokio::test]
    async fn cleans_every_repository_and_the_top_folder_of_a_multi_repository_worker() {
        let (_temp, root) = parent();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        assert!(worktree.join("CLAUDE.md").is_file());
        commit(&worktree.join("a"), "new.txt", "x", "Add new");
        std::fs::write(worktree.join("b/dirty.txt"), "x").expect("file");

        let error = clean_worker(&worktree, &made.bases, false, false, false, true)
            .await
            .unwrap_err();
        assert_eq!(
            error,
            "Its b folder has uncommitted changes. Agree to lose them to clean up."
        );
        assert!(worktree.join("a").is_dir());
        assert!(has_rim_branch(&root.join("a"), "w"));

        let cleaned = clean_worker(&worktree, &made.bases, false, true, true, true)
            .await
            .expect("cleaned");
        assert_eq!(cleaned, Cleaned { folder_kept: false });
        assert!(!worktree.exists());
        for name in ["a", "b"] {
            assert!(!has_rim_branch(&root.join(name), "w"), "{name}");
        }
        assert!(root.join("CLAUDE.md").is_file());
    }

    #[tokio::test]
    async fn leaves_a_top_folder_holding_more_than_copied_files() {
        let (_temp, root) = parent();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        std::fs::create_dir_all(worktree.join("notes")).expect("folder");
        let cleaned = clean_worker(&worktree, &made.bases, false, false, false, false)
            .await
            .expect("cleaned");
        assert_eq!(cleaned, Cleaned { folder_kept: true });
        assert!(worktree.join("notes").is_dir());
        assert!(worktree.join("CLAUDE.md").is_file());
        assert!(!worktree.join("a").exists());
    }

    #[tokio::test]
    async fn leaves_a_top_folder_whose_copied_file_the_worker_changed() {
        let (_temp, root) = parent();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        std::fs::write(worktree.join("CLAUDE.md"), "changed by the worker").expect("file");
        std::fs::write(worktree.join("notes.md"), "written by the worker").expect("file");
        let cleaned = clean_worker(&worktree, &made.bases, false, false, false, false)
            .await
            .expect("cleaned");
        assert_eq!(cleaned, Cleaned { folder_kept: true });
        assert!(!worktree.join("a").exists());
        assert_eq!(
            std::fs::read_to_string(worktree.join("CLAUDE.md")).expect("kept"),
            "changed by the worker"
        );
        assert!(worktree.join("notes.md").is_file());
    }

    #[tokio::test]
    async fn refuses_a_folder_outside_a_workers_folder() {
        let (temp, root) = repo();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let elsewhere = temp.path().canonicalize().unwrap().join("other/w");
        std::fs::create_dir_all(&elsewhere).expect("folder");
        for path in [
            elsewhere.as_path(),
            Path::new("relative.rim-workers/w"),
            &PathBuf::from(&made.worktree).join("../w"),
        ] {
            assert_eq!(
                clean_worker(path, &made.bases, false, true, true, true)
                    .await
                    .unwrap_err(),
                NOT_A_WORKER,
                "{path:?}"
            );
        }
        assert!(elsewhere.is_dir());
        assert_eq!(worker_folder_to_open(&elsewhere).unwrap_err(), NOT_A_WORKER);
        assert!(has_rim_branch(&root, "w"));
    }

    #[tokio::test]
    async fn refuses_a_repository_that_is_not_its_own_top() {
        let (_temp, root) = repo();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        let mut bases = made.bases.clone();
        bases[0].repository = root.join("sub").to_string_lossy().into_owned();
        assert_eq!(
            clean_worker(&worktree, &bases, false, true, true, true)
                .await
                .unwrap_err(),
            NOT_A_WORKER
        );
        assert_eq!(
            worker_changes(&worktree, &bases).await.unwrap_err(),
            NOT_A_WORKER
        );
        assert!(worktree.is_dir());
    }

    #[tokio::test]
    async fn refuses_a_folder_that_is_not_a_worktree_of_the_repository() {
        let (_temp, root) = repo();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let (_other_temp, other) = repo();
        let mut bases = made.bases.clone();
        bases[0].repository = other.to_string_lossy().into_owned();
        bases[0].sha = run(&other, &["rev-parse", "HEAD"]);
        let worktree = PathBuf::from(&made.worktree);
        assert_eq!(
            clean_worker(&worktree, &bases, false, true, true, true)
                .await
                .unwrap_err(),
            NOT_A_WORKER
        );
        assert!(worktree.is_dir());
    }

    #[tokio::test]
    async fn refuses_bad_repo_names_and_commit_ids() {
        let (_temp, root) = parent();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        let edits: [fn(&mut Vec<WorkerBase>); 6] = [
            |bases| bases[0].repo = "..".to_owned(),
            |bases| bases[0].repo = "a/../b".to_owned(),
            |bases| bases[0].repo = String::new(),
            |bases| bases[1].repo = "a".to_owned(),
            |bases| bases[0].sha = "--all".to_owned(),
            |bases| bases[0].sha.truncate(7),
        ];
        for edit in edits {
            let mut bases = made.bases.clone();
            edit(&mut bases);
            assert_eq!(
                clean_worker(&worktree, &bases, false, true, true, true)
                    .await
                    .unwrap_err(),
                NOT_A_WORKER,
                "{bases:?}"
            );
        }
        assert!(worktree.join("a").is_dir());
        assert!(has_rim_branch(&root.join("a"), "w"));
    }

    #[tokio::test]
    async fn opens_only_an_existing_worker_folder() {
        let (_temp, root) = repo();
        let made = make_worker_folder(&root, "w", None, None)
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        assert_eq!(worker_folder_to_open(&worktree), Ok(worktree.clone()));
        let gone = worktree.with_file_name("gone");
        assert_eq!(worker_folder_to_open(&gone).unwrap_err(), FOLDER_GONE);
    }

    #[tokio::test]
    async fn keeps_working_after_the_leads_folder_is_removed() {
        let (_temp, root) = repo();
        let lead = make_worker_folder(&root, "lead", None, None)
            .await
            .expect("lead");
        let lead_folder = PathBuf::from(&lead.worktree);
        let made = make_worker_folder(&root, "w", None, Some(&lead_folder))
            .await
            .expect("made");
        let worktree = PathBuf::from(&made.worktree);
        commit(&worktree, "new.txt", "x", "Add new");
        run(&lead_folder, &["merge", "--no-edit", "rim/w"]);
        clean_worker(&lead_folder, &lead.bases, true, false, false, false)
            .await
            .expect("cleaned");
        assert!(!lead_folder.exists());

        let changes = worker_changes(&worktree, &made.bases)
            .await
            .expect("changes");
        assert!(changes[0].merged);
        assert_eq!(changes[0].merged_into.as_deref(), Some("rim/lead"));
    }

    #[test]
    fn parses_renames_and_binary_files() {
        let files = parse_numstat("1\t2\tplain.txt\0-\t-\timage.png\x003\t0\t\0old.txt\0new.txt\0");
        assert_eq!(
            files,
            vec![
                FileChange {
                    path: "plain.txt".to_owned(),
                    added: Some(1),
                    removed: Some(2),
                },
                FileChange {
                    path: "image.png".to_owned(),
                    added: None,
                    removed: None,
                },
                FileChange {
                    path: "new.txt".to_owned(),
                    added: Some(3),
                    removed: Some(0),
                },
            ]
        );
    }
}
