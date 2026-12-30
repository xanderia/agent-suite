# Update Migration

What an **existing installation** needs after the plugin moves on. [CHANGELOG.md](../../CHANGELOG.md) records what changed in the plugin; this file records what to **check and fix in your project**, so your setup and your knowledge base end up where a fresh install would put them.

It is written for your agent as much as for you. It ships inside the plugin, so every installed copy carries the entries that match its own version.



## How to use it

1. **Update the plugin**, then start a fresh session.
2. **Run `/xnd:kb-check-setup`.** It is read-only, and cites the IDs below for anything it finds.
3. **Run `/xnd:kb-update`.** Its Phase 0 walks this file and applies every entry whose *Fix by* names it. It reports the rest under *What needs you*.
4. **Handle the entries marked *you*.** They need a decision, or they touch something the skills may not edit, such as your verifier's source code.

**You never need to know which version you came from.** Every *Detect* is safe to run on any installation, and every *Fix* is a no-op when *Detect* finds nothing. Running the whole file again is harmless.



## Severity

| | Meaning |
| :--- | :--- |
| 🔴 | **Broken.** Rules are not reaching the agent, or a skill would act on a wrong reading. Fix first |
| 🟠 | **Drift.** Something reads as true and no longer is, or will mislead a later run |
| 🟢 | **Improvement.** The installation works; this brings it up to the current shape |



## At a glance

| ID | | What | Fix by |
| :--- | :--- | :--- | :--- |
| [1.6.0-A](#160-a--workflows-the-session-does-not-know) | 🟠 | Workflows the session does not know | `kb-update`, from this file |
| [1.6.0-B](#160-b--external-kb-registry-missing-or-out-of-date) | 🟠 | External-KB registry missing or out of date | `kb-update`, from this file |
| [1.5.0-A](#150-a--records-dated-in-the-future) | 🟠 | Records dated in the future | `kb-update`, from this file |
| [1.4.0-A](#140-a--formatting-restated-outside-the-configuration) | 🟠 | Formatting restated outside the configuration | `kb-update`, from this file |
| [1.3.0-A](#130-a--a-commit-confirmation-that-could-not-be-turned-off) | 🟢 | A commit confirmation that could not be turned off | you |
| [1.1.0-A](#110-a--front-matter-that-is-not-valid-yaml) | 🟠 | Front matter that is not valid YAML | `kb-update`, from this file |
| [1.1.0-B](#110-b--workarounds-for-a-bundle-rooted-at-) | 🟢 | Workarounds for a bundle rooted at `/` | you |
| [1.1.0-C](#110-c--new-optional-formatting-and-zone-keys) | 🟢 | New optional formatting and zone keys | `kb-update`, from this file |
| [1.0.0-C](#100-c--installed-from-the-old-marketplace-name) | 🔴 | Installed from the old marketplace name | you |
| [1.0.0-A](#100-a--formatting-rules-not-in-the-configuration) | 🟢 | Formatting rules not in the configuration | `kb-update`, from this file |
| [1.0.0-B](#100-b--verifier-is-not-the-bundled-xnd-kb-verify) | 🟢 | Verifier is not the bundled `xnd kb verify` | you |
| [0.14.0-A](#0140-a--no-prose-wrapping-rule) | 🟢 | No prose-wrapping rule | `kb-update`, from this file |
| [0.13.0-A](#0130-a--date-format-scoped-to-filenames) | 🟠 | Date format scoped to filenames | `kb-update`, from this file |
| [0.12.0-A](#0120-a--no-task-list-declared) | 🟢 | No task list declared | you |
| [0.9.0-A](#090-a--the-base-prompt-never-loads) | 🔴 | The base prompt never loads | `kb-update`, automatic |
| [0.9.0-B](#090-b--claude-code-does-not-load-the-anchor-file) | 🔴 | Claude Code does not load the anchor file | you |
| [0.9.0-C](#090-c--a-second-install-over-a-working-one) | 🔴 | A second install over a working one | you |
| [0.9.0-D](#090-d--the-anchor-has-no-link) | 🟢 | The anchor has no link | `kb-update`, automatic |
| [0.9.0-E](#090-e--leftover-import-path-exemptions) | 🟢 | Leftover import-path exemptions | `kb-update`, from this file |
| [0.9.0-F](#090-f--external-kbs-name-the-projects-own-versions) | 🟠 | External KBs name the project's own versions | `kb-update`, per KB |
| [0.6.0-A](#060-a--a-kb-documents-a-newer-version-than-you-run) | 🟠 | A KB documents a newer version than you run | `kb-update`, per KB |
| [0.5.0-A](#050-a--configuration-still-in-indexmd-frontmatter) | 🟠 | Configuration still in `index.md` frontmatter | `kb-update`, automatic |
| [0.5.0-B](#050-b--review-contract-at-the-old-path) | 🟠 | Review contract at the old path | `kb-update`, from this file |
| [0.4.0-A](#040-a--external-kbs-without-upstream-metadata) | 🟢 | External KBs without `upstream:` metadata | `kb-update`, per KB |
| [0.4.0-B](#040-b--hand-written-external-kb-registry) | 🟠 | Hand-written external-KB registry | `kb-update`, automatic |
| [0.3.0-A](#030-a--inline-install-shape) | 🟢 | Inline install shape | `kb-update`, automatic |
| [0.2.0-A](#020-a--archived-files-stranded-on-an-old-spec) | 🟠 | Archived files stranded on an old spec | `kb-update`, Phase 1 |
| [0.2.0-B](#020-b--the-verifier-nags-about-archives) | 🟠 | The verifier nags about archives | you |
| [0.2.0-C](#020-c--lifecycle-in-tags) | 🟢 | Lifecycle expressed as tags | `kb-update`, automatic |

*Fix by* means:

- **`kb-update`, automatic** — a named step does it on every maintain run.
- **`kb-update`, from this file** — Phase 0 applies the fix written here.
- **`kb-update`, per KB** — it happens as each external KB is verified (`/xnd:kb-update external`, or `/xnd:kb-update <kb-name>` for one).
- **you** — needs your decision.

Paths below use `{Metadata_Dir}` for `layout.metadata_dir`, read from `Configuration.yaml`.


---



## 1.6.0

### 1.6.0-A · Workflows the session does not know

🟠 Up to 1.5.x the base prompt did not say which workflows the project has. Agents told only that a workflows folder exists did not open it when asked for something a workflow covered, and improvised instead. From 1.6.0 the base prompt carries a generated `Workflows` list, and the anchor in the instruction file points to it.

- **Detect.** `{Metadata_Dir}/_Workflows_/` (or `_Workflows/`) holds a workflow besides `layout.review_prompt`, and the base prompt has no `Workflows` section or its section does not link that workflow; or the anchor section does not mention the list; or an instruction file `@`-imports a path through `_Workflows_/`, which loads nothing ([0.9.0-A](#090-a--the-base-prompt-never-loads)). `xnd kb verify` reports the first two cases.
- **Fix.** `kb-update`, from this file: write the section as [The workflow list](skills/kb-update/SKILL.md#the-workflow-list) describes, and add the anchor's sentence from [Install step 8](skills/kb-update/SKILL.md#8-write-the-install-artifacts). A dead import, or a hand-kept list of workflows in the instruction file outside the anchor, is removed only after the human approves the exact edit (hard rule 7). Workflows kept in another folder are not found: tell the human (you).
- **Verify.** `xnd kb verify` reports no workflow finding. In a fresh session, `/xnd:kb-check-setup` Check 9 is ✅.

### 1.6.0-B · External-KB registry missing or out of date

🟠 `kb-update` has generated the registry since 0.4.0, but its shape was written down nowhere, and nothing noticed when it was missing or old: a KB added between two runs had no row, and a new version stayed unlisted. From 1.6.0 the shape is fixed, `xnd kb verify` compares the table with each KB, and `/xnd:kb-check-setup` looks for it.

- **Detect.** Run `xnd kb verify`: findings naming the `Registry`. Without Bun: `{Metadata_Dir}/_External_/index.md` has no `Registry` section, a KB with a `gotchas.md` has no row, or a row's version or date differs from that file's front matter.
- **Fix.** `kb-update`, from this file: regenerate the section in [The registry's shape](skills/kb-update/SKILL.md#the-registrys-shape), whatever the scope of the run. It copies front matter, so it fetches nothing. Under *Adding a knowledge base* in the base prompt, add the rule that a new KB gets its row in the same change. A KB without `upstream:` gets a row with `—` and is [0.4.0-A](#040-a--external-kbs-without-upstream-metadata).
- **Verify.** `xnd kb verify` reports no `Registry` finding, and `/xnd:kb-check-setup` Check 10 is ✅.



## 1.5.0

### 1.5.0-A · Records dated in the future

🟠 Up to 1.4.x, `xnd kb verify` checked `stale_after` against the clock and no other timestamp, so a `generated.at` or `verified[].at` written with the wrong offset (a local `23:50` given a `Z`) passed a clean run. A `verified` stamp in the future claims a review newer than any that happened. From 1.5.0 every recorded timestamp and every `log.md` date heading in the future is an error.

- **Detect.** Run `xnd kb verify`: findings ending in *lies in the future*. A stamp only a few hours ahead stops being reported once that time passes, so run it soon after updating.
- **Fix.** `kb-update`, from this file. For each finding, take the time the change was made: the author date of the last commit that touched the file (`git log -1 --format=%aI -- <file>`) if that commit wrote the stamp, otherwise the current time, with the machine's own offset. Write it in place of the future value. Move a future `log.md` heading to the date its entries were written, merging with an existing heading of that date. Leave `stale_after` alone, and every file in `zones.immutable`: list those for the human (you).
- **Verify.** `xnd kb verify` reports no *lies in the future* finding.



## 1.4.0

### 1.4.0-A · Formatting restated outside the configuration

🟠 Up to 1.3.x, `kb-update` wrote the prose-wrapping rule into the base prompt, as a Bundle Configuration row and as prose, and `xnd kb verify` and `/xnd:kb-check-setup` demanded the row. The formatter already enforces `formatting.prose.wrapping`, so the copy only added a way to be wrong: a project that switched to `preserve` kept a base prompt telling every session to hard-wrap, and `kb-update` put the rule back. Projects often restated the same rules in `AGENTS.md` or `CLAUDE.md` too. From 1.4.0 `formatting.*` lives only in `Configuration.yaml`, and the base prompt carries one line saying so.

What counts as a restatement depends on what the formatter does while an agent edits:

- **Rewritten by the hook**: wrapping, heading tree, heading spacing (and dates, but `naming.dates` is not a formatting key and stays in the base prompt). A passage stating one of these is redundant.
- **Reported back to the agent by the hook**: bold-title bullets, Title Case headings. Redundant too: the agent hears it at the edit.
- **Not enforced while editing**: table limits, which only `xnd kb format --check` reports. Guidance such as *tables only for few-word cells; convert a wide one when you work in the file* is not redundant and stays. Only the numbers go, replaced by a pointer to `Configuration.yaml`.
- **Any restated value** (`never`, `preserve`, `60`, `4` columns) is a restatement, whatever the rule.

- **Detect.** Read `AGENTS.md`, `CLAUDE.md` and the base prompt from disk. In the base prompt: a Bundle Configuration row naming a `formatting.` key, a redundant passage or a restated value, or no line *Formatting is configured in `Configuration.yaml` and applied by `xnd kb format`*. In either instruction file, outside the anchor section: a redundant passage or a restated value. Elsewhere, such as a style guide the sessions do not load: a restated value only.
- **Fix.** `kb-update`, from this file. In the base prompt, remove the row and the passages and add the formatting line from [Install step 8](skills/kb-update/SKILL.md#8-write-the-install-artifacts). In the instruction files, remove the redundant passages and restated values, keeping what is not redundant, reworded to point at `Configuration.yaml` where a value was; show every passage with its replacement and ask once for all of them, because hard rule 7 allows an edit there only with the human's approval, then make exactly the confirmed edits. Leave `Configuration.yaml` untouched. A restated value elsewhere is listed for the human (you).
- **Verify.** `/xnd:kb-check-setup` Check 6 finds no `formatting` row, redundant passage or restated value in the base prompt or either instruction file, and `xnd kb verify` reports no base-prompt drift for it.



## 1.3.0

### 1.3.0-A · A commit confirmation that could not be turned off

🟢 1.3.0 adds `commit.confirm` to `/xnd:project-commit`: `ask` (the default, and 1.2.0's behaviour) waits for a yes on the plan; `never` shows the plan and commits without asking, except when it holds a likely secret, conflict markers or a file over 5 MB. In 1.2.0 nothing could turn the question off, so a project that wanted that had to tell its agent in a memory note or an instruction-file line.

- **Detect.** The `commit` group of `Configuration.yaml` has a `confirm` value other than `ask` or `never`; or a memory note or instruction-file line tells sessions to skip `/xnd:project-commit`'s confirmation, or names `commit.confirm`. A `commit` group without `confirm`, or no group at all, needs nothing: the default reproduces 1.2.0.
- **Fix.** You: set `confirm: ask` or `confirm: never`. With 1.3.0 installed and `confirm: never` in the group, delete the stopgap note or line, because the skill now reads the key itself. Keep it until then: 1.2.0 ignores the key.
- **Verify.** `/xnd:project-commit dry-run` shows its plan without a configuration error.



## 1.2.0

Nothing to migrate. The `commit` group is written by `/xnd:project-commit`'s own first run.



## 1.1.0

### 1.1.0-A · Front matter that is not valid YAML

🟠 Before 1.1.0, `xnd kb verify` read front matter line by line and kept quotes as part of a value, so a quoted `stale_after` always counted as past and a quoted `type` missed the vocabulary. It now parses front matter as YAML, which also catches what no YAML reader accepts: most often an unquoted value containing `: `, such as `description: Which node: modules …`. Editors, site generators and other agents fail on those files too.

- **Detect.** `xnd kb verify` reports `unparseable YAML frontmatter` for a file.
- **Fix.** `kb-update`, from this file: quote the value the parser stops at (`description: "Which node: modules …"`, escaping `"` and `\` inside), changing nothing else. Inside a `zones.immutable` zone, edit nothing and list the file for the human (you).
- **Verify.** `xnd kb verify` reports no `unparseable YAML frontmatter` outside immutable zones.

### 1.1.0-B · Workarounds for a bundle rooted at `/`

🟢 Up to 1.0.0, a bundle with `layout.root: "/"` (or `.`) got zone globs that never matched, a verifier that walked every folder (`node_modules/` included) and ignored `zones.ignore`, and a hook that failed every edit when `formatting.prose.wrapping` was a number. Projects worked around it by repeating their zones in `formatting.exclude`, setting `verifier: null` or `wrapping: preserve`. 1.1.0 fixes all three.

- **Detect.** `layout.root` is `/`, `./` or `.`, and `formatting.exclude` repeats a `zones.immutable`, `zones.generated` or ignore-list pattern; or `verifier` is `null` or `wrapping` is `preserve` with a comment saying why.
- **Fix.** You: drop the repeated `formatting.exclude` lines, then check that `xnd kb format --check` skips the same files as before. Set `verifier: "xnd kb verify"` ([1.0.0-B](#100-b--verifier-is-not-the-bundled-xnd-kb-verify)), and the column width you wanted, then run `/xnd:kb-update` so the base prompt quotes both.
- **Verify.** `xnd kb verify` lists only files inside the bundle, and `xnd kb format --check` reports the zones as skipped.

### 1.1.0-C · New optional formatting and zone keys

🟢 1.1.0 adds four optional keys, all off when absent: `formatting.scope` (`repository` or `bundle`), `formatting.prose.wrapping_exclude` and `naming.dates_exclude` (repository-relative globs one rule leaves alone, e.g. `**/log.md` for ISO dates in log entries), and `zones.vendored` (upstream documentation: never formatted, links and index coverage not checked). A column width in `formatting.prose.wrapping` is now honoured instead of refused.

- **Detect.** `Configuration.yaml` names none of the four keys, not even commented out.
- **Fix.** `kb-update`, from this file: add them commented out next to their neighbours (`scope` and `wrapping_exclude` under `formatting:`, `dates_exclude` under `naming:`, `vendored` under `zones:`), with their choices. Turn none on without the human.
- **Verify.** `xnd kb verify` reports no configuration error.



## 1.0.0

### 1.0.0-C · Installed from the old marketplace name

🔴 The marketplace was renamed from `agent-skill-suite` to `xanderia` in 1.0.0, and the repository to `xanderia/agent-suite`. An install recorded as `xnd@agent-skill-suite` gets no further updates: Claude Code looks it up in a catalog that no longer carries that name.

- **Detect.** `/plugin` lists the plugin as `xnd@agent-skill-suite`, or a settings file's `enabledPlugins` names `xnd@agent-skill-suite`.
- **Fix.** You, in Claude Code: `/plugin marketplace remove agent-skill-suite`, then `/plugin marketplace add xanderia/agent-suite`, then `/plugin install xnd@xanderia`. A marketplace added from a local path is re-added from that path instead. A project that commits `enabledPlugins` or `extraKnownMarketplaces` in `.claude/settings.json` changes the names there too.
- **Verify.** `/xnd:kb-version` reports 1.0.0 or later from a fresh session.

### 1.0.0-A · Formatting rules not in the configuration

🟢 1.0.0 ships `xnd kb format` and a PostToolUse hook that runs it on every Markdown file the agent edits. They apply only what `Configuration.yaml` sets: `formatting.prose.wrapping` and `naming.dates`, which older installs may have, and the new `formatting.prose.headings` (`tree`, `spacing`, `case`, `proper_nouns`), `formatting.prose.lists.bold_titles`, `formatting.prose.tables` and `formatting.exclude`. Nothing is broken without them; the hook simply leaves those rules alone.

- **Detect.** `Configuration.yaml` has no `formatting.prose.headings`, `formatting.prose.lists`, `formatting.prose.tables` or `formatting.exclude` key, and no commented-out block naming them.
- **Fix.** `kb-update`, from this file: add them commented out under `formatting:`, with their choices, as [Install question 4](skills/kb-update/SKILL.md#4-prose-wrapping) describes. Turn none on without the human: each one changes or reports files the project wrote its own way. A project formatter that already enforces such a rule is the human's to retire or keep (you).
- **Verify.** `xnd kb format --check` runs and reports only what the human turned on.

### 1.0.0-B · Verifier is not the bundled `xnd kb verify`

🟢 The suite now ships its verifier: `xnd kb verify`, in the plugin's `bin/`, reading the same `Configuration.yaml` as the skills. It needs Bun 1.2.21 or later.

- **Detect.** `verifier` is `null` or another command.
- **Fix.** You: set `verifier: "xnd kb verify"` if Bun is available, then run `/xnd:kb-update` so the base prompt quotes it. A project verifier you prefer keeps working; the [Verifier contract](skills/kb-update/SKILL.md#verifier-contract) still applies to it. For a bundle rooted at `/`, use 1.1.0 or later: 1.0.0's verifier walks the whole repository, `node_modules/` included, and misses the zones ([1.1.0-B](#110-b--workarounds-for-a-bundle-rooted-at-)).
- **Verify.** `xnd kb verify` exits 0, and `/xnd:kb-check-setup` Check 8 finds Bun.



## 0.14.0

### 0.14.0-A · No prose-wrapping rule

🟢 Before 0.14.0 the config had no say over line breaks in Markdown prose. Agents wrapped or didn't as they pleased, and a project that wanted one style could only state it in prose of its own.

- **Detect.** `Configuration.yaml` has no `formatting.prose.wrapping`.
- **Fix.** `kb-update`, from this file: sample the bundle's Markdown and ask [Install question 4](skills/kb-update/SKILL.md#4-prose-wrapping), recommending what is dominant; write the answer under a new top-level `formatting:` group. Nothing else restates it: before 1.4.0 the base prompt quoted it too, which [1.4.0-A](#140-a--formatting-restated-outside-the-configuration) undoes. A project verifier or formatter that should enforce the key is yours to update (you).
- **Verify.** `Configuration.yaml` has `formatting.prose.wrapping`, and `xnd kb format --check` runs without a configuration error.



## 0.13.0

### 0.13.0-A · Date format scoped to filenames

🟠 Before 0.13.0 the date format was `naming.dates_in_filenames`, and the base prompt stated it for filenames only. Agents read that as permission to write ISO dates in headings, prose and tables.

- **Detect.** `Configuration.yaml` has `naming.dates_in_filenames` and no `naming.dates`.
- **Fix.** `kb-update`, from this file: rename the key to `naming.dates`, keeping its value, and regenerate the base prompt, so its Bundle Configuration table quotes `naming.dates` and its rules state the format for every date outside frontmatter and `log.md` date headings. A project verifier or formatter that reads the old key is yours to update (you). Since 1.0.0 the key also switches on date rewriting: the plugin's hook rewrites ISO dates in every Markdown file the agent edits. Before renaming, tell the human, and list what should keep ISO (log entries, data tables, generated deliverables) in `naming.dates_exclude` (1.1.0) or `formatting.exclude`.
- **Verify.** `/xnd:kb-check-setup` Check 6 finds `naming.dates` quoted in the base prompt.



## 0.12.0

### 0.12.0-A · No task list declared

🟢 `/xnd:project-review` now links each new report as the first body line of the project's task list. It only does so when `Configuration.yaml` names that file.

- **Detect.** `layout.task_list` is absent from `Configuration.yaml`, and the project keeps a task list (a `ToDo.md` or similar in `{Metadata_Dir}/_Plans_/`).
- **Fix.** You: add `layout.task_list: "<path to the task list>"`. Leaving it unset keeps the old behaviour; nothing breaks.
- **Verify.** `/xnd:kb-check-setup` Check 4 finds the file. The next review report appears as the task list's first body line.



## 0.11.0

Nothing to migrate. `/xnd:kb-version` is new and needs nothing from the project.



## 0.10.0

Nothing to migrate. This file is new, and `kb-update` Phase 0 walks it from now on.



## 0.9.0

### 0.9.0-A · The base prompt never loads

🔴 Affects every anchored install made with the defaults of 0.3.0 to 0.8.0.

- **Detect.** The anchor's `@` import path contains a segment wrapped in `_` or `*`, such as `@Notes/_Workflows_/knowledge-base/base-prompt.md`. Markdown reads `_Workflows_` as emphasis, so the path splits and nothing is imported, silently. Escaping the underscores does not help. `/xnd:kb-check-setup` shows Checks 3 and 5 as ❌.
- **Fix.** `kb-update`, automatic: *Phase 0 → Migrate an unloadable base prompt*. It moves the base prompt and its `index.md` to `{Metadata_Dir}/Knowledge Base/` (cased per `naming.folders`), and rewrites `layout.base_prompt`, the anchor's link and import, and every index that listed the old path.
- **Verify.** In a fresh session, `/xnd:kb-check-setup` Check 3 is ✅.

### 0.9.0-B · Claude Code does not load the anchor file

🔴 This happens when the anchor sits in an `AGENTS.md` that a `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` hides, because that file neither imports `AGENTS.md` nor is a symlink to it.

- **Detect.** `/xnd:kb-check-setup` Check 2 is ❌. The table it uses is in [How agents load the instruction files](skills/kb-check-setup/SKILL.md#how-agents-load-the-instruction-files).
- **Fix.** You decide; the plugin takes no side. The options:
  - add `@AGENTS.md` to `CLAUDE.md`;
  - move the anchor into the file that is loaded;
  - make `CLAUDE.md` a symlink to `AGENTS.md`;
  - set *Project instructions* to load both, which is per-user.

  `/xnd:kb-check-setup` gives the trade-off of each.
- **Verify.** In a fresh session, Checks 2 and 3 are ✅.

### 0.9.0-C · A second install over a working one

🔴 Before 0.9.0, `kb-update` looked for the marker in `CLAUDE.md` first. If `CLAUDE.md` existed but the anchor was in `AGENTS.md`, a run could miss it and install a second time.

- **Detect.** Any of these:
  - both instruction files carry `<!-- okf:installed -->` (`/xnd:kb-check-setup` Check 1 ❌);
  - a second `Configuration.yaml`;
  - a second base prompt.
- **Fix.** You decide which installation to keep. Delete the duplicate's anchor, config and base prompt by hand. The skills never delete. Compare the two configs first, since the second install asked its questions afresh.
- **Verify.** Check 1 is ✅, with exactly one marker.

### 0.9.0-D · The anchor has no link

🟢 Most non-Claude agents that read `AGENTS.md` do not expand `@` imports. Without a markdown link, they never find the base prompt.

- **Detect.** The anchor section has an `@` import but no markdown link to the same file.
- **Fix.** `kb-update`, automatic: *Phase 0 → Repair the anchor*. It writes spaces as `%20` in the link and as `\ ` in the import.
- **Verify.** `/xnd:kb-check-setup` Check 5 shows no ⚠️ for the link.

### 0.9.0-E · Leftover import-path exemptions

🟢 Older installs reserved kebab-case names for the base prompt because an `@` import was believed unable to take a space. It can, with a backslash, so the exemptions protect nothing.

- **Detect.** `naming.reserved` lists `base-prompt.md`, or `naming.reserved_folders` lists `_Workflows_/knowledge-base`, while `layout.base_prompt` no longer uses that path.
- **Fix.** `kb-update`, from this file: remove the stale entries, and add a line to `log.md`. If the base prompt still carries a kebab-case name in a project whose convention differs, **only propose** renaming it to the convention. A rename changes the file's identity, so that is your call.
- **Verify.** Neither entry remains; `/xnd:kb-check-setup` stays ✅.

### 0.9.0-F · External KBs name the project's own versions

🟠 0.6.0 told `kb-update` to record disagreement between the project's version sources (binary, pin, container tag) inside a KB. 0.9.0 reverses that. An external KB describes upstream only, because a recorded in-use version goes stale on every upgrade and nothing prompts the edit.

- **Detect.** An external KB states what *this project* installs, pins, bundles or deploys. Examples: "the installed binary is …", "the repo pins …", "the Dockerfile resolves to …", or a table of the project's version sources. `/xnd:project-review` dimension 9 names each one by file and line.
- **Fix.** `kb-update`, per KB: Phase 3 removes these back-references as it verifies each KB. There is no bulk migration, deliberately; each removal is checked against the KB's content.
- **Still allowed:** the documented upstream version, upstream markers such as `[1.4]`, and dated `log.md` entries.
- **Verify.** The next `/xnd:project-review` finds none.



## 0.8.0

Nothing to migrate. Review reports written before 0.8.0 carry no `reviewer:` stamp, and they stay that way because they are immutable. When `/xnd:project-review diff` compares an unstamped report with a stamped one, a difference may come from the reviewer version rather than from the project.



## 0.7.0

Nothing to migrate. `/xnd:project-review` gained dimension 10 (*Configuration Conformance*), so expect new findings about your config on the next review. They are about the config, not regressions.



## 0.6.0

### 0.6.0-A · A KB documents a newer version than you run

🟠 Without markers, a reader cannot tell which documented APIs their installed version lacks.

- **Detect.** An external KB's `gotchas.md` `upstream.version` is newer than the version the project uses.
- **Fix.** `kb-update`, per KB. Every fact upstream added after the in-use version gets an inline marker (`[1.4]`), and the root `index.md` gets a banner naming the **documented** version. Under 0.9.0-F, the banner does not name the in-use version.
- **Verify.** Unmarked content holds on the older version too.



## 0.5.0

### 0.5.0-A · Configuration still in `index.md` frontmatter

🟠 Every skill since 0.7.0/0.8.0 reads `Configuration.yaml`. A bundle still on the old layout is reported, but none of its keys are found.

- **Detect.** `{Metadata_Dir}/index.md` frontmatter carries `okf_*` keys other than `okf_version`.
- **Fix.** `kb-update`, automatic: *Phase 0 → Migrate frontmatter config → `Configuration.yaml`*. `okf_version` stays in `index.md`, where OKF §12 puts it.
- **Verify.** `/xnd:kb-check-setup` Check 4 is ✅.

### 0.5.0-B · Review contract at the old path

🟠 0.5.0 moved the review contract, but no step ever migrated it. `/xnd:project-review` then runs with the core dimensions only and silently ignores your project's dimensions.

- **Detect.** `{Metadata_Dir}/ReviewConfiguration.md` exists, and `layout.review_prompt` is absent or points at nothing.
- **Fix.** `kb-update`, from this file:
  1. `git mv` the file to `{Metadata_Dir}/_Workflows_/Review Prompt.md`, named per `naming.files`.
  2. Set `layout.review_prompt` to the new path.
  3. Repoint inbound links from active documents. Links from archives stay frozen.
  4. Index both ends and log the move.
- **Verify.** `/xnd:kb-check-setup` Check 4 finds `layout.review_prompt`.



## 0.4.0

### 0.4.0-A · External KBs without `upstream:` metadata

🟢 The external-KB registry and the staleness checks read the pinned version from each KB's `gotchas.md` frontmatter.

- **Detect.** An external KB's `gotchas.md` has no `upstream: {product, version, kind}`. The registry in `{Metadata_Dir}/_External_/index.md` shows it without a version.
- **Fix.** `kb-update`, per KB: Phase 3 stamps it as it verifies the KB.
- **Verify.** The KB's row in the generated registry shows a version.

### 0.4.0-B · Hand-written external-KB registry

🟠 A hand-maintained registry drifts silently. XANDERIA's described a spec version five weeks out of date.

- **Detect.** `{Metadata_Dir}/_External_/index.md` lacks the "this table is generated" banner.
- **Fix.** `kb-update`, automatic: Phase 6 regenerates it from each KB's frontmatter.
- **Verify.** The banner is present, and each row matches its KB's `gotchas.md`.



## 0.3.0

### 0.3.0-A · Inline install shape

🟢 The whole instruction text sits pasted into the instruction file instead of in an imported base prompt.

- **Detect.** The section carrying `<!-- okf:installed -->` has no `@` import line and holds the full rules.
- **Fix.** `kb-update`, automatic: *Phase 0 → Migrate inline → anchored*. It moves the text into `layout.base_prompt` and rebases its links. 0.9.0-A's path rule applies to the new location.
- **Verify.** `/xnd:kb-check-setup` Checks 3 and 5 are ✅.



## 0.2.0

### 0.2.0-A · Archived files stranded on an old spec

🟠 These are files frozen in an immutable zone before a spec migration could reach them.

- **Detect.** Files under `zones.immutable` have frontmatter that no longer parses under the current OKF spec, such as bare dates where the spec requires datetimes with an offset.
- **Fix.** `kb-update`, Phase 1, under its narrow spec-migration exception: frontmatter only, never body or links, always reported.
- **Verify.** The verifier shows no hard-rule errors inside immutable zones.

### 0.2.0-B · The verifier nags about archives

🟠 A verifier that reports findings nobody may fix teaches its reader to skip the real ones.

- **Detect.** Your verifier prints house-rule warnings (broken links, `stale_after`) for files in `zones.immutable`, or checks `stale_after` on `status: deprecated` documents.
- **Fix.** You. The verifier is your code; the skills only report it. The required behaviour is in `kb-update`'s *Verifier contract*: suppress and count those findings, and offer `--strict`.
- **Verify.** The verifier prints a suppressed count, and `--strict` shows the suppressed findings.

### 0.2.0-C · Lifecycle in tags

🟢 A `deprecated` or `obsolete` tag duplicates `status` and drifts against it.

- **Detect.** An active document carries a lifecycle tag (`deprecated`, `obsolete`, `draft`).
- **Fix.** `kb-update`, automatic: Phase 5 expresses lifecycle through `status` and drops the tag. Archived documents keep their tags, because immutability wins.
- **Verify.** No active document carries a lifecycle tag.


---



## Writing an entry

For maintainers: [MAINTAINING.md](../../MAINTAINING.md) requires an entry for every release that changes what an existing installation should contain.

- Use an ID of `<version>-<letter>`, and never renumber. Reports and runs cite these IDs.
- Write a *Detect* that is safe and conclusive on **any** installation, whichever version it came from.
- Write a *Fix* that is a no-op when *Detect* finds nothing.
- Give a *Verify* that a fresh session can run, preferably `/xnd:kb-check-setup`.
- Name the *Fix by* honestly. Anything a skill may not do under its hard rules is **you**.
