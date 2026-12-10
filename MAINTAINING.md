# Maintaining the suite

How this repository is built, versioned and published. If you only want to *use* the plugin, the [README](README.md) is the whole story.



## Where the source lives

The published repository is an export. Development happens inside a private monorepo, and `git subtree` pushes this directory out to GitHub with its history intact:

```
Monorepo (private)                        GitHub (public)
Code/AgentSuite/            ──subtree──▶   xanderia/agent-suite
  .claude-plugin/                            ↑ marketplace root
    marketplace.json                         .claude-plugin/marketplace.json
  CLI/                                       CLI/…  ← source of `xnd`; not part of an install
  plugins/xnd/                               plugins/xnd/…
    .claude-plugin/plugin.json
    bin/xnd                                  ← CLI/ built into one file, committed
    hooks/hooks.json                         ← PostToolUse: `xnd kb format --hook`
    skills/{kb-version, kb-check-setup, kb-update, project-review, project-commit, plugin-uninstall}/SKILL.md
    Update Migration.md                      ← ships with the plugin; kb-update walks it
  README.md · MAINTAINING.md · CHANGELOG.md
```

```bash
git subtree push --prefix=Code/AgentSuite skill-suite main
```

**A renamed prefix needs one force push.** `git subtree split` follows only the current prefix, so after the folder moved from `Code/AgentSkillSuite` (2026.11.05) the split history starts at the move and no longer descends from the published `main`. The first push after a rename is `git push --force skill-suite "$(git subtree split --prefix=Code/AgentSuite)":main`; every push after it is the ordinary `subtree push` again. The old commits stay in the monorepo.

`subtree` was chosen over submodules or a separate checkout because it needs no extra tooling and keeps the private repository private. The marketplace submission form does accept a *"Path within repository"*, which would let a subdirectory of a public repo serve as the marketplace — but that means publishing the whole monorepo, which is the thing subtree exists to avoid.

**The branch argument is the remote's branch.** The monorepo's trunk is `alpha`; the subtree pushes to `main`, because `/plugin marketplace add owner/repo` reads the repository's **default branch** and contributors expect `main`.

> If your upstream remote is a different host from your fork's, a first subtree push can fail with `Permission denied (publickey)` — the local SSH agent offers the wrong host's key and never reaches the right one. A per-host `IdentitiesOnly yes` block in `~/.ssh/config` fixes it. The symptom looks nothing like an auth-configuration problem, which is why it is worth naming.



## Working on it

Three loops, each answering a different question:

- **The CLI**: `bun test` in `CLI/` ([The CLI](#the-cli)). Fast, and no Claude session.
- **A skill or the hook**: `claude --plugin-dir ./plugins/xnd`, then `/reload-plugins` after each edit. Nothing is installed; the session loads your working tree.
- **Before publishing**: check the export, not the working tree ([Before you publish](#before-you-publish)).

### The home project installs it like everyone else

The monorepo the suite is developed in installs `xnd@xanderia` from GitHub, exactly as a user does, and never links it to the working tree. A directory-sourced marketplace (`/plugin marketplace add ./Code/AgentSuite`) is linked, not copied, so it hides the bugs a real install exposes: a file that is gitignored or never committed, a `bin/xnd` that was not rebuilt, a path that resolves only inside the checkout.

The price is lag. A change reaches the home project only after it is published and updated, so its sessions run the published `xnd`, hook included. A new configuration key is published before the project turns it on, because an older `xnd` ignores keys it does not know, and says nothing.



## The CLI

`xnd kb verify` and `xnd kb format` lint and format a bundle by its `Configuration.yaml` and nothing else: every project's rules are config keys, and every `formatting` rule is off until a project sets it. The source is `CLI/` (Bun, TypeScript, `chalk` its one dependency); the plugin ships it built.

```bash
cd CLI
bun install
bun test                    # fixtures in CLI/Fixtures/, snapshots in Tests/__snapshots__/
bun run build               # writes plugins/xnd/bin/xnd
```

Snapshots change on purpose only: `bun test --update-snapshots` after a deliberate change, then read the snapshot diff before committing it.

### The built file is committed

A marketplace install copies the plugin folder and runs no build. `Tests/Build.test.ts` fails when `bin/xnd` differs from a fresh build, so build after every change to `CLI/` and after every version bump. The CLI has no version of its own: `xnd --version` prints the plugin's, read from `plugin.json` at build time.

### Bun 1.2.21 or later

`Bun.YAML` arrived in 1.2.21. Without Bun the hook exits 0 and the skills fall back to their manual checklist.

### `bin/` reaches the agent, not the terminal

Claude Code puts the plugin's `bin/` on the Bash tool's `PATH` while the plugin is enabled. A terminal has no `xnd`: the installed copy sits in a versioned folder under `~/.claude/plugins/cache/`, so a link to it breaks with the next update. Run it through the agent, or from a checkout (`bun CLI/index.ts kb verify`). claude.ai and Cowork do not install a plugin with a top-level `bin/`.



## Versioning

`plugins/xnd/.claude-plugin/plugin.json` carries the version. The rule the `kb-update` skill applies to itself, and the one to apply by hand:

| Change | Bump |
| :--- | :--- |
| Editorial correction; rewording that does not change behaviour | patch |
| A new or changed rule, phase, or config key | minor |
| A config key renamed or removed; an install shape that old installs cannot read | major |

Record every release in [CHANGELOG.md](CHANGELOG.md). The skills are prompts, not code — a behaviour change is invisible in a diff unless someone writes it down.

If the release changes what an existing installation should contain, also add an entry to [Update Migration.md](plugins/xnd/Update%20Migration.md). That covers a new file, key, location or rule, and a fixed bug that left damage in projects. Its closing section, *Writing an entry*, has the rules: stable IDs, a *Detect* that works on any version, a *Fix* that is a no-op when nothing is detected, and an honest *Fix by*. The changelog says what the plugin does now; the migration file says what a project has to do about it. Without that entry, an older install stays in its old shape and no error ever shows.



## The spec baseline

`kb-update` tracks the [OKF specification](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md) by **commit SHA, never by the declared version string**. This is not caution for its own sake: on 2026.08.21 the spec changed materially — every timestamp became an ISO 8601 datetime with an explicit UTC offset — while still declaring `Version 0.2`. A version check would have reported "nothing to do" and been wrong.

The SHA the skill's instructions were written against is recorded in its `## Spec baseline` section. When the spec moves, `Phase 1b — Self-update` brings the skill's own text in line and updates that line, provided the consuming project sets `layout.skill_source` in its `Configuration.yaml`. Without that key the skill reports what needs changing rather than editing a read-only marketplace install.



## Before you publish

Bump the version **before** the build, because the binary carries it. Then write the changelog entry and any `Update Migration.md` entry, and commit:

```bash
(cd CLI && bun run build && bun test) # bin/xnd rebuilt for the new version, fixtures green
```

### Check the export, not the working tree

GitHub receives the split commit, and a working tree can pass where that commit fails. Export it and run the checks there:

```bash
COMMIT=$(git subtree split -q --prefix=Code/AgentSuite)          # in the monorepo
DIR=$(mktemp -d) && git archive "$COMMIT" | tar -x -C "$DIR"
cd "$DIR" && claude plugin validate . --strict && claude plugin validate plugins/xnd
cd CLI && bun install --frozen-lockfile && XND_BINARY="$DIR/plugins/xnd/bin/xnd" bun test
git -C <monorepo> push skill-suite "$COMMIT":refs/heads/main      # what `git subtree push` does
```

The plugin is validated without `--strict`: since Claude Code 2.1.337 the validator warns that claude.ai refuses a plugin with a `bin/` folder, which the suite accepts (→ `bin/` reaches the agent, not the terminal). Any other warning still needs fixing. `XND_BINARY` runs the fixtures against the exported `bin/xnd` instead of the source. Its folder has no `node_modules` above it, so a binary that needs anything outside the plugin fails here, and so does a missing one. In the monorepo, `xnd-dev deploy agent-suite-check` runs these checks, and `xnd-dev deploy agent-suite-publish-github` runs them and then pushes the same commit.

### After publishing

- **Home project**: `/plugin marketplace update xanderia`, then `/xnd:kb-version` in a fresh session shows the new version. With auto-update on for the marketplace (`/plugin` → Marketplaces; off by default for third-party marketplaces), the next session picks it up by itself.
- **Onboarding**: in a scratch project with no bundle, install from GitHub and run `/xnd:kb-update`, then `/xnd:kb-check-setup` from a fresh session. The home project is long set up, so it never runs the first-install path again.

**Check that the anchor still loads.** An `@` import that fails says nothing, and one did for five releases. In a project using the plugin, run `/xnd:kb-check-setup` from a fresh session. It's read-only. Alternatively, ask a headless session for a value only the base prompt carries, with tools disabled so it can't read the file:

```bash
echo "Without tools: what does the spec.sha row of the Bundle Configuration table in your project
instructions show? Reply with only the value, or NONE." | claude -p --tools ""
```

`NONE` means the import is broken. The usual cause is a `_Name_` segment in the path.

Submission to the community marketplace goes through the Console form at `platform.claude.com/plugins/submit`; no subscription tier gates creating or self-publishing a marketplace.



## What is deliberately not here

### Project-specific rules

Every one lives in the consuming project's config — `{metadata dir}/_Configuration_/Configuration.yaml` (grouped `spec`, `layout`, `naming`, `formatting`, `vocabulary`, `zones`, plus `verifier` and `title`), and review dimensions in `_Workflows_/Review Prompt.md`. A rule that cannot be expressed in config is a bug in the skill or the CLI, not a reason to hardcode.

### An npm package or a standalone binary

`xnd` reaches agents through the plugin. `bun build --compile` would drop the Bun requirement at about 60 MB per platform, too heavy to commit.
