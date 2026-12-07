---
name: project-commit
description: Commit the working tree in reviewed chunks — summarizes what changed, proposes one commit per logical change, stages and commits only after you confirm the plan (or, once you turn the question off, right after showing it), and pushes only to the branch's own upstream. Asks for your defaults on the first run and keeps them in Configuration.yaml.
user-invocable: true
disable-model-invocation: true
argument-hint: "[setup] [dry-run] [stage=ask|all|staged] [chunks=topic|single] [message=history|conventional] [confirm=ask|never] [push=ask|always|never] [focus…]"
allowed-tools: Bash(sh ${CLAUDE_SKILL_DIR}/context.sh)
---



# 🦁 Project Commit

Turns a dirty working tree into a short series of commits, each holding one logical change. You read the changes, propose the commits, and **write nothing to git before the human has seen the plan and said yes to it**, in this run or once and for all with `confirm: never`. The human decides what gets staged, how the work is split, whether to be asked and whether it is pushed. Their standing answers live in the project's configuration, so the questions are asked only once.

The repository as it was when this skill loaded, read by a script that ships with the skill:

!`sh ${CLAUDE_SKILL_DIR}/context.sh`



## Hard rules

### 1. Nothing is written to git before the plan is shown and confirmed

Reading is free. Staging, committing and pushing come only after [Step 5](#step-5--confirm-the-plan) has shown the whole plan and the human has said yes to it. Under `confirm: never` the yes is standing: the plan is still shown in full, and the run goes on without waiting, except in the cases Step 5 lists. `dry-run` stops at the plan whatever `confirm` says.

### 2. Never rewrite or discard

No `--amend`, `reset`, `rebase`, `restore`, `checkout -- <path>`, `stash`, `clean` or `commit --fixup`. Every change you did not commit stays in the working tree exactly as it was, staged or not.

### 3. Never bypass the project's checks

No `--no-verify`, no `-c core.hooksPath=…`, no `--no-gpg-sign`. A failing hook is the project speaking: see [Step 6](#step-6--commit).

### 4. Push only with `git push`, to the current branch's configured upstream

Never name a remote or refspec yourself, never `--force` or `--force-with-lease`, never `--set-upstream`, never `--tags`, never another branch. A repository can hold a remote that must never receive this branch, such as a public mirror next to a private origin, and only the human knows which one it is. See [Step 7](#step-7--push).

### 5. Never commit a likely secret without the human's explicit yes for that file

A pushed secret stays in the remote's history, in clones and in forks, so deleting the commit does not undo the leak. The only fix is to rotate the secret. See [Step 3](#step-3--survey-the-changes).

### 6. One file, one commit

The unit is the whole file, never a hunk: a hunk-level split needs an interactive `git add -p`. When one file mixes two topics, put it where most of its change belongs and say so in the plan.



## Step 1 — Preflight

From the injected context above:

- **Not a git working tree** → say so and stop.
- **An operation in progress** (`MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `BISECT_LOG`, `rebase-merge`, `rebase-apply`) → stop. A commit in the middle of one belongs to that operation, and git refuses the per-path commits this skill makes during a merge. Name the operation and what finishes it (`git merge --continue`, `git rebase --continue`, …).
- **Detached HEAD** → say that commits made here belong to no branch, and ask whether to continue. Never push from a detached HEAD.
- **Nothing to commit** → say so. If the branch is ahead of its upstream, go straight to [Step 7](#step-7--push).



## Step 2 — Resolve the settings

### Where they live

The settings are the `commit` group of the project's `Configuration.yaml`, the file `/xnd:kb-update` writes. Look for `_Configuration_/Configuration.yaml` at the repository root or one folder below it, matching case-insensitively and accepting `.yml`. This is the same rule `xnd kb verify` uses. More than one match is an error: name them and ask which one applies.

```yaml
commit:                                     # /xnd:project-commit — your defaults, asked on its first run
    stage:      ask                         # ask: every run | all: every change, untracked files included | staged: only what is already staged
    chunks:     topic                       # topic: one commit per logical change | single: one commit for everything
    message:    history                     # history: the style of this repository's recent commits | conventional: Conventional Commits
    confirm:    ask                         # ask: wait for a yes on the plan | never: show the plan, then commit without asking
    push:       ask                         # ask: after committing | always: to the branch's upstream | never
```

**Every key is optional.** A missing key takes the value shown above. An unknown value is a configuration error: name the key and the allowed values, and ask for this run.

`confirm` and `push` are independent. `confirm: never` with `push: always` runs unattended all the way to the upstream: the plan is shown, but nothing waits for anyone to read it before the commits are pushed.

### First run: no `commit` group

Ask all four questions in **one** AskUser call, which is the tool's limit. Put the recommended option first and mark it `(recommended)`:

1. **Staging**: *Ask each time* (recommended), *Everything, untracked files included*, *Only what I staged*.
2. **Chunks**: *One commit per logical change* (recommended), *One commit for everything*.
3. **Message style**: *Match this repository's recent commits* (recommended), *Conventional Commits*.
4. **Push**: *Ask after committing* (recommended), *Always, to the branch's upstream*, *Never*.

`confirm` is not asked on the first run. It is written as `ask`, and [Step 5](#step-5--confirm-the-plan) offers to turn it off at the moment its question would be asked.

Write the answers as the `commit` group at the end of `Configuration.yaml`, with `confirm: ask` and the comments shown above, and change nothing else in the file. **With `dry-run` in the arguments, write nothing**: use the answers for this run, and offer to save them in the report. Otherwise the edit is now one of the working tree's changes. Let the plan put it where it belongs: with this run's other configuration changes, or as its own commit.

**No `Configuration.yaml` at all** → ask the same questions, use the answers for this run only, and say in one line that `/xnd:kb-update` creates the file that would remember them. Do not create it yourself, because it belongs to the knowledge base's setup.

### Arguments

Read `$ARGUMENTS` as words:

- **`setup`** → ask the four questions again in one AskUser call, with the current values marked, then **Confirmation** in a second call: *Ask before committing* (recommended), *Show the plan, then commit without asking*. Rewrite the group. Then continue with the run.
- **`key=value`** (`stage=all`, `confirm=ask`, `push=never`, …) → overrides that value for this run only. Never write it back.
- **`dry-run`** → run every step up to and including the plan, then stop. Nothing is staged, committed or pushed, and nothing is written, `Configuration.yaml` included.
- **Anything else is the focus**: paths, folders or a topic ("the Kotlin changes", `Code/Client/Web`). Plan only the changes that match it, and list the rest under *Not in this run*.

### `stage: ask`

Ask before you read any diffs, because the answer decides which changes the plan covers. Give the counts from the status (staged, unstaged, untracked) in the question, so the choice is informed:

- **Everything** (`all`): every tracked change and every untracked file, minus what Step 3 holds back.
- **Only what is staged** (`staged`): the index as it stands. Unstaged changes and untracked files stay out.

Offer *Everything* first when nothing is staged, and *Only what is staged* first when something is. A non-empty index usually means the human already chose.



## Step 3 — Survey the changes

Read what changed before you judge it. A file name says too little to tell apart a refactor, a fix and an accidental debug line.

1. List the paths in scope with `git -c core.quotePath=false status --porcelain=v1 -z --untracked-files=all`. The injected status is an overview only, never a list to parse. With `-z` each entry ends in a NUL and no name is quoted, which is the only safe parse of names with spaces. Each entry is `XY path`: `X` is the index, `Y` the working tree, and `??` means untracked. A rename is followed by a second NUL-terminated field: the **new** path comes first, the old one after it.
2. Read the change logs in the tree first: any changed `CHANGELOG.md`, `log.md`, release notes or the like. They name the topics, often per session, and tell a mechanical sweep (a reformat, a rename) apart from a content change faster than the files themselves do.
3. Read the diffs: `git diff --cached` for staged changes, `git diff` for unstaged ones, and the file itself for an untracked file. With a large tree, start from `git diff --stat` and read file by file. Binary files and files over about 1 MB get their name and size only.
4. Hold back likely secrets from every chunk, whatever the settings say. That means any file whose name or content suggests one: `.env*` (except `.env.example` and similar templates), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.keystore`, `*.jks`, `id_rsa*`, `id_ed25519*`, `*credentials*`, `*secret*`, a service-account JSON (`"private_key"`), or a diff that adds `-----BEGIN … PRIVATE KEY-----`, `AKIA…`, `sk_live_…`, `ghp_…`, `github_pat_…`, `xox[bp]-…`, or a long random string assigned to a name containing `key`, `token`, `secret` or `password`. Scan only the lines the diff **adds**. A content match counts when it carries a plausible key body, the long random part; a bare prefix or a placeholder (`sk_live_…`, `sk_live_xxx`) in documentation does not. List each held-back file with the reason; it is committed only if the human names it and says yes. Name documentation matches you let through under *Look at these* ("checked: documents a key format"), so the human sees the call you made.
5. Flag what looks unintended, without holding it back: build output, caches, logs, editor or OS files (`.DS_Store`), files over 5 MB, leftover debug output, conflict markers (`<<<<<<<`). Suggest a `.gitignore` line where one fits.
6. Read the commit hooks, if any (`git config core.hooksPath`, else `.git/hooks/pre-commit` and `commit-msg`). Note what they check, whether they check the commit's snapshot or the whole working tree, and which changes make them slow. [Step 6](#step-6--commit) needs to know.
7. Summarize the changes for the human, grouped by area, one line each: what changed and, where the diff shows it, why. This is their review of the work, so make it worth reading.



## Step 4 — Plan the commits

With `chunks: single`, the plan is one commit. With `chunks: topic`, group the files so that each commit is **one change a reader would want to understand, review or revert on its own**:

- A rename's old and new paths go together, in the same commit.
- Generated files go with what generates them: a lockfile with its manifest, built output with its source, a regenerated file with the change to its generator or its input.
- Tests and documentation go with the change they cover, not into a separate "tests" or "docs" commit. Documentation that stands alone is its own commit.
- A version bump goes with the change it versions.
- Order the commits so that each one leaves the tree as coherent as possible. What others depend on comes first: a shared type before its callers, a schema before the code that reads it.
- Prefer fewer, meaningful commits to many small ones. Ten files that serve one change are one commit.

**A tree that holds several sessions' work** has hub files that carry a line from every topic: a change log, an index, a task list, the instruction file. Whole files cannot split by topic, so the intermediate commits may not each be coherent: a commit can need a file the next one brings. When that happens, say in the plan which commits depend on which. The series is then coherent at its end, not at every step, and the human should know before confirming.

**Messages:**

- `message: history`: match the recent commits in the injected context. That covers the language, the subject's shape (a prefix such as `Area: …`, its case and its length), the tense, and whether bodies are used.
- `message: conventional`: `type(scope): subject`, with the type from `feat`, `fix`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, `perf` and `style`, and `!` plus a `BREAKING CHANGE:` footer for a breaking change.
- Either way: a subject that says what the commit does, a body only when the *why* is not obvious from the subject, no invented issue numbers, and every trailer your session's instructions require (a `Co-Authored-By` line, for example).

**`stage: staged` and partly staged files.** A file with both staged and unstaged changes (`MM`, `AM`, `RM`) cannot share a commit with fully staged files, because of how the files are committed in [Step 6](#step-6--commit). Put every such file into the **last** commit, and say so when that joins two topics.



## Step 5 — Confirm the plan

Show the plan as a numbered list. Each commit gets its message (subject and body) and its files. Then add these sections, each only when it is not empty:

- **Held back**: likely secrets, each with its reason (Step 3).
- **Not in this run**: changes outside the focus, or outside the staging choice.
- **Look at these**: what Step 3 flagged.
- **Then**: what [Step 7](#step-7--push) will do about pushing: *push to `origin/main`*, *ask*, *no push (setting `never`)* or *no push: no upstream*.

**`dry-run` ends here**, with the [report](#step-8--report), whatever `confirm` says.

**`confirm: ask`**: ask with one AskUser call. Offer *Commit as planned* (recommended), *Commit, and don't ask again*, *One commit for everything* and *Stop here (dry run)*, which commits nothing. The human can also answer in their own words to move a file, merge or split commits, reword a message, or release a held-back file. Apply the change, show the revised plan, and ask again.

*Commit, and don't ask again* commits as planned and sets `confirm: never` in the `commit` group of `Configuration.yaml`: add the line with its comment from [Step 2](#where-they-live), or change its value, and nothing else. A `confirm=ask` given for this run does not stop the write: the answer is newer than the argument. Each commit takes its paths' working-tree content, so if a planned commit already holds `Configuration.yaml`, it carries the new line too; otherwise the change stays uncommitted, and the report says so. With no `Configuration.yaml`, commit as planned, write nothing, and say in one line that `/xnd:kb-update` creates the file that would remember it.

**`confirm: never`**: show the plan in full as above, then go straight to [Step 6](#step-6--commit). Ask as under `ask`, without *Commit, and don't ask again*, and say in one line why the setting did not apply, when the plan has any of these:

- a file held back as a likely secret,
- a file with conflict markers,
- a file over 5 MB.

Each one is either irreversible once pushed (a leaked key needs rotating, a large file stays in every clone) or almost always a mistake. Held-back files stay out of the commits either way. Nothing else stops a `never` run, so it stays predictable: the other *Look at these* flags and commits that depend on each other are in the plan for the human to read.



## Step 6 — Commit

Commit the plan in order. Use `git --literal-pathspecs` with every path command, so a `[` or `*` in a file name is not read as a pattern. Quote every path.

**`stage: all`**, for each commit:

```sh
git --literal-pathspecs add -A -- <the commit's paths that are untracked or have unstaged changes>
git --literal-pathspecs commit -m "<subject>" [-m "<body>"] -- <every path of the commit, both sides of a rename>
```

**`stage: staged`**, for each commit except a last one holding partly staged files:

```sh
git --literal-pathspecs commit -m "<subject>" [-m "<body>"] -- <every path of the commit>
```

The last commit, if it holds partly staged files, is a plain `git commit -m …` with no paths. It commits the index exactly as it stands at that point.

**Why paths after `--`:** `git commit -- <paths>` commits exactly those paths and leaves everything else in the index untouched. So the next commit never picks up a leftover, and the human's own partial staging of the other files survives. Its one catch is that it takes each path's **working-tree** content, which is why partly staged files wait for the plain commit at the end.

After each commit, show its short hash and subject.

**A hook fails** (pre-commit, commit-msg): the commit did not happen, and the ones before it stand. Show the hook's output verbatim and stop. Offer to fix what it names when the fix is clearly part of this change, such as a formatter's rewrite, a lint finding or a stale generated file. Re-stage the commit's paths and retry the same commit. Never bypass the hook. When the fix is not obvious or not yours to make, stop and report which commits landed and which remain.

**A hook modifies files and the commit succeeds anyway** → mention it. Whatever the hook changed and did not stage is left uncommitted for the next run.

**A hook that checks the working tree**, not the commit's snapshot, passes or fails on the final state of every file. Its pass then says the whole tree is sound, not that this one commit is. Say so once, in the plan or here, when Step 3 found such a hook.

**A hook that may outlast your command timeout** (a native build, a full test suite): run that commit as a background command and wait for it to finish. A commit killed by a timeout did not happen; check `git log -1` before you retry, never assume.



## Step 7 — Push

Only after every planned commit landed:

1. **No upstream** for the branch → never push, whatever `push` says. List the remotes with their URLs and give the command the human can run once they have chosen: `git push -u <remote> <branch>`. Choosing the remote is the human's call (hard rule 4).
2. **`push: never`** → say what the branch is ahead by, and stop.
3. **`push: ask`** → ask, naming the upstream and the commits that would go out (`git log --oneline @{u}..HEAD`).
4. **`push: always`** → push without asking. The setting is the human's standing consent, and it covers a plain `git push` to this upstream and nothing more.

Before pushing, run `git fetch` for the upstream's remote and compare. **Behind or diverged** → do not push. Report the counts and stop. Never pull, merge or rebase on your own: integrating someone else's work is a decision.

`git push` runs with no arguments, so it goes only to the configured upstream. Show its output. A rejected push is reported verbatim, never retried with force.



## Step 8 — Report

End with:

- every commit made: short hash, subject, file count;
- the push: where it went and the remote's reply, or why nothing was pushed;
- what is still uncommitted, staged or not, including everything held back, and why;
- whether the plan was confirmed, or committed without asking under `confirm: never`;
- settings written to `Configuration.yaml` in this run, if any, `confirm: never` from Step 5 included, and whether that edit is committed or still in the working tree. After a dry run that asked the first-run questions without writing them, offer to save them.

$ARGUMENTS
