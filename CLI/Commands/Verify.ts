/**
 * `xnd kb verify` — checks an OKF bundle against the conformance rules and the house rules its
 * Configuration.yaml declares. Extracted from the XND CLI's `notes verify`.
 */

import chalk from 'chalk'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'

import { type Configuration, getList, getZoneGlobs } from '../Config.ts'



function getChalk()
{
    return chalk
}


/**
 * OKF verification — checks the bundle under `layout.root` against the OKF v0.2 conformance rules.
 * Deterministic counterpart to the /xnd:kb-update skill:
 * frontmatter presence and type field, reserved-file rules, index coverage, link resolution.
 *
 * The three hard conformance rules are identical in v0.1 and v0.2; v0.2 only adds *optional*
 * frontmatter families (`sources`, `generated`, `verified`, `status`, `stale_after`) — all of which
 * are non-errors when absent. The flat line-anchored parseFrontmatter() reads only column-0 keys;
 * the nested `verified`/`generated` families are read by the indent-aware parseTrustLifecycle().
 * `xnd kb verify --trust` reports the derived trust-tier distribution, and a past `stale_after`
 * date raises a warning.
 */

type VerifyIssue =
{
    file:                                                   string
    message:                                                string
    level:                                                  'error' | 'warning'
    rule:                                                   'spec' | 'house'                   // OKF §11 hard rule, or a house rule of this bundle
    immutable:                                              boolean                            // inside a `zones.immutable` zone
}


function getMarkdownFilesFromDir(dirPath: string): string[]
{
    const files: string[] = []

    try
    {
        const entries = readdirSync(dirPath, { withFileTypes: true })

        for (const entry of entries)
        {
            const fullPath = join(dirPath, entry.name)
            if (entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
            {
                files.push(fullPath)
            }
            else if (entry.isDirectory())
            {
                files.push(...getMarkdownFilesFromDir(fullPath))
            }
        }

        return files.sort()
    }
    catch (error)
    {
        return []
    }
}


/**
 * Extract the YAML frontmatter block (as raw lines) or null when absent.
 * Line-based subset parser — enough for conformance checks, no YAML dependency.
 */
function parseFrontmatter(content: string): { fields: Record<string, string> } | null
{
    if (!content.startsWith('---\n')) return null

    const end = content.indexOf('\n---', 3)
    if (end === -1) return null

    const fields: Record<string, string> = {}
    for (const line of content.slice(4, end).split('\n'))
    {
        const match = line.match(/^([A-Za-z_][A-Za-z0-9_-]*):\s*(.*)$/)
        if (match) fields[match[1]] = match[2].trim()
    }

    return { fields }
}


/**
 * v0.2 trust/lifecycle extraction. The flat parseFrontmatter() above only sees column-0 keys, so
 * the nested `generated` / `verified` families need this indent-aware pass. Still no YAML dependency:
 * the frontmatter here is simple and predictable (2-space indent, scalar values, at most one list).
 */
type TrustLifecycle =
{
    verifiedActors: string[]                                                            // every `by:` under `verified`
    status: string | null
    staleAfter: string | null                                                          // YYYY-MM-DD
}


function parseTrustLifecycle(content: string): TrustLifecycle | null
{
    if (!content.startsWith('---\n')) return null

    const end = content.indexOf('\n---', 3)
    if (end === -1) return null

    const result: TrustLifecycle = { verifiedActors: [], status: null, staleAfter: null }
    let section: string | null = null                                                  // current top-level family

    for (const line of content.slice(4, end).split('\n'))
    {
        const top = line.match(/^([A-Za-z_][A-Za-z0-9_-]*):\s*(.*)$/)                   // a column-0 key ends any nested block
        if (top)
        {
            section = top[1]
            if (section === 'status')      result.status = top[2].trim() || null
            if (section === 'stale_after') result.staleAfter = top[2].trim() || null
            if (section === 'verified')                                                // inline form: verified: [{ by: human:alex }]
            {
                for (const m of top[2].matchAll(/by:\s*([^,}\]]+)/g)) result.verifiedActors.push(m[1].trim())
            }
            continue
        }
        if (section === 'verified')                                                    // block list / bare mapping under verified
        {
            const by = line.match(/^\s*(?:-\s*)?by:\s*(.+)$/)
            if (by) result.verifiedActors.push(by[1].trim())
        }
    }

    return result
}


/**
 * OKF v0.2 trust tier, derived solely from `verified` (§5.3 — `generated` never raises it):
 * absent -> unverified; only non-human actors -> machine-confirmed; any `human:<id>` -> human-reviewed.
 */
function deriveTrustTier(actors: string[]): 'unverified' | 'machine-confirmed' | 'human-reviewed'
{
    if (actors.length === 0) return 'unverified'
    if (actors.some((actor) => actor.startsWith('human:'))) return 'human-reviewed'
    return 'machine-confirmed'
}


/**
 * Bundle policy, read from Configuration.yaml.
 *
 * `zones.immutable` names the zones that must never be edited (`_Archive_` directories, published
 * review reports). Every *house-rule* finding inside them is therefore unactionable by contract —
 * a broken link in an archived plan is history, not a defect — so those are suppressed unless
 * `--strict` asks for them. OKF §11's three hard rules stay errors everywhere: an archived file that
 * lost its frontmatter still breaks the bundle, and that is worth knowing.
 *
 * `okf_version` is deliberately not read here: OKF §12 keeps it in the bundle-root `index.md`, and
 * no key lives in two places.
 */
type BundleConfig =
{
    Path:                                                   string                             // the configuration file, repository-relative
    Immutable:                                              Bun.Glob[]                         // `zones.immutable` — zones that may never be edited
    Types:                                                  string[]                           // `vocabulary.types` — the project's declared `type` vocabulary
    BasePrompt:                                             string | null                      // `layout.base_prompt` — regenerated from this config
    Raw:                                                    Record<string, any>
}


function readBundleConfig(configuration: Configuration): BundleConfig
{
    const parsed = configuration.Raw

    return {
        Path:                                               configuration.Path,
        Immutable:                                          getZoneGlobs(configuration, 'immutable'),
        Types:                                              getList(parsed['vocabulary']?.['types']),
        BasePrompt:                                         typeof parsed['layout']?.['base_prompt'] === 'string' ? parsed['layout']['base_prompt'] : null,
        Raw:                                                parsed,
    }
}




function isImmutablePath(relPath: string, globs: Bun.Glob[]): boolean
{
    return globs.some((glob) => glob.match(relPath))
}




/**
 * The base prompt is imported into `CLAUDE.md` and expanded into context at launch, so a stale copy
 * silently teaches every session the wrong rules — a failure that is invisible precisely because it
 * still reads like instruction. Editing `Configuration.yaml` by hand is expected and encouraged, so
 * the drift it causes has to be caught here rather than only on the next `/xnd:kb-update` run.
 *
 * The check is deliberately literal: the base prompt's `Bundle Configuration` table quotes each
 * value verbatim in a code span, so "is it still current?" is a substring test rather than a fuzzy
 * comparison that could pass on a near-miss.
 */
function checkBasePromptDrift(projectRoot: string, config: BundleConfig, issues: VerifyIssue[]): void
{
    if (!config.BasePrompt) return

    let content: string

    try
    {
        content = readFileSync(join(projectRoot, config.BasePrompt), 'utf-8')
    }
    catch
    {
        issues.push({ file: config.Path, message: `layout.base_prompt points at a file that does not exist: ${config.BasePrompt}`, level: 'error', rule: 'house', immutable: false })
        return
    }

    const section = content.match(/^#{1,2} Bundle Configuration$[\s\S]*?(?=^#{1,2} |(?![\s\S]))/m)?.[0]           // `#` or `##`: the Markdown formatter promotes headings
    if (!section)
    {
        issues.push({ file: config.BasePrompt, message: 'base prompt has no `Bundle Configuration` section (`#` or `##`) to check against Configuration.yaml', level: 'warning', rule: 'house', immutable: false })
        return
    }

    const declared: [string, unknown][] =
    [
        ['spec.sha',                                        config.Raw['spec']?.['sha']],
        ['layout.root',                                     config.Raw['layout']?.['root']],
        ['layout.metadata_dir',                             config.Raw['layout']?.['metadata_dir']],
        ['naming.files',                                    config.Raw['naming']?.['files']],
        ['naming.folders',                                  config.Raw['naming']?.['folders']],
        ['naming.dates',                                    config.Raw['naming']?.['dates']],
        ['formatting.prose.wrapping',                       config.Raw['formatting']?.['prose']?.['wrapping']],
        ['verifier',                                        config.Raw['verifier']],
    ]

    for (const [key, value] of declared)
    {
        if (value === undefined || value === null) continue
        if (!section.includes(`\`${value}\``))                                                     // quoted in a code span: a bare `never` would match prose
        {
            issues.push({ file: config.BasePrompt, message: `out of date with Configuration.yaml — \`${key}\` is \`${value}\`, which the Bundle Configuration table does not quote; re-run \`/xnd:kb-update\``, level: 'warning', rule: 'house', immutable: false })
        }
    }
}




/**
 * OKF §7: a `log.md` is a flat list of date-grouped entries and its date headings **MUST** use ISO
 * 8601 `YYYY-MM-DD`. This is part of conformance rule 3 (reserved files follow their structure), so
 * a `## 2026.08.31` heading is a spec error, not a house-style preference — the project's
 * `naming.dates` governs every other date a person reads, and must not leak in here. Headings that do not begin with a
 * year are left alone: they are prose sections, not date groups.
 */
function checkLogHeadings(relFile: string, content: string, issues: VerifyIssue[], immutable: boolean): void
{
    const withoutCodeBlocks = content.replace(/```[\s\S]*?```/g, '')

    for (const match of withoutCodeBlocks.matchAll(/^##\s+(\d\S*)/gm))
    {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(match[1]))
        {
            issues.push({ file: relFile, message: `log.md date heading \`${match[1]}\` is not ISO 8601 YYYY-MM-DD (OKF §7)`, level: 'error', rule: 'spec', immutable })
        }
    }
}


/**
 * Resolve every relative markdown link in `content` against `fromDir`,
 * reporting targets that do not exist. External URLs and pure anchors are skipped.
 */
function checkRelativeLinks(fromDir: string, relFile: string, content: string, issues: VerifyIssue[], level: 'error' | 'warning', immutable: boolean): void
{
    const withoutCodeBlocks = content.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
    const linkPattern = /\[[^\]]*\]\(((?:[^()]|\([^()]*\))+)\)/g                            // tolerates one paren level, e.g. "Definition (Server)"
    let match: RegExpExecArray | null

    while ((match = linkPattern.exec(withoutCodeBlocks)) !== null)
    {
        let target = match[1].trim()
        if (target.startsWith('http://') || target.startsWith('https://') || target.startsWith('#') || target.startsWith('mailto:')) continue

        target = decodeURIComponent(target.split('#')[0])
        if (target === '') continue

        try
        {
            readdirSync(join(fromDir, target), { withFileTypes: true })                     // directory target
        }
        catch
        {
            try
            {
                readFileSync(join(fromDir, target))                                        // file target
            }
            catch
            {
                issues.push({ file: relFile, message: `broken link: ${match[1]}`, level, rule: 'house', immutable })
            }
        }
    }
}


/**
 * Verify the whole bundle. Returns process-style exit code (0 ok, 1 errors).
 */
export async function verifyBundle(projectRoot: string, configuration: Configuration, showTrust: boolean = false, strict: boolean = false): Promise<number>
{
    const c = getChalk()
    const notesRoot = join(projectRoot, configuration.Root)
    const issues: VerifyIssue[] = []
    const config = readBundleConfig(configuration)

    const allMarkdown = getMarkdownFilesFromDir(notesRoot)
    const conceptCount = { value: 0 }
    const tiers = { 'human-reviewed': 0, 'machine-confirmed': 0, 'unverified': 0 }       // v0.2 trust distribution
    const todayStr = new Date().toISOString().slice(0, 10)                               // YYYY-MM-DD, for stale_after

    for (const filepath of allMarkdown)
    {
        const relFile = filepath.replace(projectRoot + '/', '')
        const immutable = isImmutablePath(relFile, config.Immutable)
        const name = filepath.split('/').pop() ?? ''
        const isReserved = name === 'index.md' || name === 'log.md'
        const isBundleRootIndex = filepath === join(notesRoot, 'index.md')
        const content = readFileSync(filepath, 'utf-8')
        const frontmatter = parseFrontmatter(content)
        const fromDir = filepath.slice(0, filepath.lastIndexOf('/'))

        if (!isReserved)
        {
            conceptCount.value++

            if (!frontmatter)
            {
                issues.push({ file: relFile, message: 'missing or unparseable YAML frontmatter', level: 'error', rule: 'spec', immutable })
            }
            else if (!frontmatter.fields['type'])
            {
                issues.push({ file: relFile, message: 'frontmatter has no non-empty `type` field', level: 'error', rule: 'spec', immutable })
            }
            else if (config.Types.length > 0 && !config.Types.includes(frontmatter.fields['type']))
            {
                issues.push({ file: relFile, message: `type \`${frontmatter.fields['type']}\` is not in \`vocabulary.types\``, level: 'warning', rule: 'house', immutable })
            }

            if (frontmatter && !frontmatter.fields['description'])
            {
                issues.push({ file: relFile, message: 'frontmatter has no `description` (index generation needs it)', level: 'warning', rule: 'house', immutable })
            }

            const trust = parseTrustLifecycle(content)                                   // v0.2 optional families — never an error when absent
            if (trust)
            {
                tiers[deriveTrustTier(trust.verifiedActors)]++

                if (trust.status && !['draft', 'stable', 'deprecated'].includes(trust.status))
                {
                    issues.push({ file: relFile, message: `status \`${trust.status}\` is not one of draft | stable | deprecated (OKF §5.4)`, level: 'warning', rule: 'house', immutable })
                }

                // `stale_after` is a producer's promise to re-verify. A deprecated document makes no
                // such promise — it is history, not stale guidance — so the check does not apply.
                if (trust.staleAfter && trust.staleAfter < todayStr && trust.status !== 'deprecated')
                {
                    issues.push({ file: relFile, message: `content past its stale_after date (${trust.staleAfter}) — re-verify`, level: 'warning', rule: 'house', immutable })
                }
            }
        }
        else if (name === 'index.md')
        {
            if (frontmatter && !isBundleRootIndex)
            {
                issues.push({ file: relFile, message: 'index.md must not contain frontmatter (only the bundle root may declare okf_version)', level: 'error', rule: 'spec', immutable })
            }

            checkRelativeLinks(fromDir, relFile, content, issues, 'error', immutable)       // index links must resolve

            // Coverage: every concept .md in this directory should be listed in its index
            const body = frontmatter ? content.slice(content.indexOf('\n---', 3) + 4) : content
            for (const entry of readdirSync(fromDir, { withFileTypes: true }))
            {
                if (entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'index.md' && entry.name !== 'log.md')
                {
                    const encoded = encodeURIComponent(entry.name).replace(/%2F/g, '/')
                    if (!body.includes(entry.name) && !body.includes(encoded))
                    {
                        issues.push({ file: relFile, message: `directory file not listed in index: ${entry.name}`, level: 'warning', rule: 'house', immutable })
                    }
                }
            }
        }
        else if (name === 'log.md')
        {
            if (frontmatter)
            {
                issues.push({ file: relFile, message: 'log.md must not contain frontmatter', level: 'error', rule: 'spec', immutable })
            }

            checkLogHeadings(relFile, content, issues, immutable)
        }

        if (!isReserved)
        {
            checkRelativeLinks(fromDir, relFile, content, issues, 'warning', immutable)     // concept links may point to not-yet-written knowledge
        }
    }

    checkBasePromptDrift(projectRoot, config, issues)                                    // bundle-level, once — not per file

    // A house-rule finding inside an immutable zone cannot be acted on without violating the zone,
    // so reporting it is not feedback — it is noise that teaches the reader to ignore the linter.
    // It is suppressed but never hidden: the count is always printed, and `--strict` shows every one.
    const isSuppressed = (issue: VerifyIssue) => issue.immutable && issue.rule === 'house'
    const suppressed = issues.filter(isSuppressed)
    const reported = strict ? issues : issues.filter((issue) => !isSuppressed(issue))

    const errors = reported.filter((issue) => issue.level === 'error')
    const warnings = reported.filter((issue) => issue.level === 'warning')

    const label = (issue: VerifyIssue) => `${issue.immutable ? c.gray('[immutable] ') : ''}${issue.file} — ${issue.message}`

    for (const issue of errors)   console.log(c.red(`  ✖ ${label(issue)}`))
    for (const issue of warnings) console.log(c.yellow(`  ⚠ ${label(issue)}`))

    console.log()
    console.log(c.cyan(`  Checked ${allMarkdown.length} markdown files (${conceptCount.value} concepts)`))

    if (errors.length === 0 && warnings.length === 0)
    {
        console.log(c.green('  ✓ Bundle is OKF-conformant, no warnings'))
    }
    else
    {
        console.log(errors.length > 0
            ? c.red(`  ✖ ${errors.length} error(s), ${warnings.length} warning(s)`)
            : c.yellow(`  ⚠ 0 errors, ${warnings.length} warning(s)`))
    }

    if (suppressed.length > 0 && !strict)
    {
        console.log(c.gray(`  · ${suppressed.length} house-rule finding(s) suppressed in immutable zones — run with --strict to see them`))
    }
    console.log()

    if (showTrust)
    {
        const total = tiers['human-reviewed'] + tiers['machine-confirmed'] + tiers['unverified']
        console.log(c.cyan(`  Trust tiers — derived from \`verified\` only (${total} concepts):`))
        console.log(c.green (`    human-reviewed:    ${tiers['human-reviewed']}`))
        console.log(c.yellow(`    machine-confirmed: ${tiers['machine-confirmed']}`))
        console.log(c.gray  (`    unverified:        ${tiers['unverified']}`))
        console.log(c.gray  ('    (`verified` is added on human review, never bulk-stamped)'))
        console.log()
    }

    return errors.length > 0 ? 1 : 0
}
