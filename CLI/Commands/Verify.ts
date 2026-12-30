/**
 * `xnd kb verify` — checks an OKF bundle against the conformance rules and the house rules its
 * Configuration.yaml declares. Extracted from the XND CLI's `notes verify`.
 */

import chalk from 'chalk'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { dirname, join, posix, resolve } from 'path'

import { type Configuration, getList, getMetadataDir, getZoneGlobs } from '../Config.ts'
import { listMarkdown, readIgnoreList } from '../Files.ts'
import { readFormatConfig } from './Format.ts'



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
 * are non-errors when absent. Front matter is parsed as YAML, so a quoted value reads like a bare one.
 * `xnd kb verify --trust` reports the derived trust-tier distribution, a past `stale_after`
 * date raises a warning, and any other timestamp in the future an error (1.5.0). The two lists /xnd:kb-update
 * generates are checked against their source: the base prompt's workflows and the external-KB registry (1.6.0).
 *
 * Files come from the shared listing (Files.ts): `.md` under `layout.root`, minus the hard floor and the
 * ignore strategy. Files in `zones.vendored` (upstream documentation kept in upstream's form) get their
 * front matter linted, but no link or index check.
 */

type VerifyIssue =
{
    file:                                                   string
    message:                                                string
    level:                                                  'error' | 'warning'
    rule:                                                   'spec' | 'house'                   // OKF §11 hard rule, or a house rule of this bundle
    immutable:                                              boolean                            // inside a `zones.immutable` zone
}


type FrontMatter =
{
    Fields:                                                 Record<string, unknown> | null      // null: present, but not a YAML mapping
    Problem:                                                string | null
}



/**
 * The YAML front matter, or null when the file has none.
 */
function parseFrontmatter(content: string): FrontMatter | null
{
    if (!content.startsWith('---\n')) return null

    const end = content.indexOf('\n---', 3)
    if (end === -1) return null

    try
    {
        const parsed = Bun.YAML.parse(content.slice(4, end)) as unknown
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
        {
            return { Fields: null, Problem: 'not a mapping' }
        }
        return { Fields: parsed as Record<string, unknown>, Problem: null }
    }
    catch (problem)
    {
        return { Fields: null, Problem: problem instanceof Error ? problem.message : String(problem) }
    }
}



function getText(value: unknown): string | null
{
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}



/**
 * Every `by:` under `verified`, whether it is one mapping or a list of them.
 */
function getVerifiedActors(value: unknown): string[]
{
    const entries = Array.isArray(value) ? value : [ value ]
    return entries.flatMap((entry) => (entry !== null && typeof entry === 'object' && typeof (entry as Record<string, unknown>)['by'] === 'string') ? [ (entry as Record<string, string>)['by'] ] : [])
}



/**
 * Whether a `stale_after` value lies in the past: a bare date counts from the day after it, a timestamp
 * from its instant. Null when the value is no date at all.
 */
function isPast(value: unknown, now: Date): boolean | null
{
    const text = value instanceof Date ? value.toISOString() : String(value)
    const instant = Date.parse(text)
    if (Number.isNaN(instant)) return null

    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text < now.toISOString().slice(0, 10) : instant < now.getTime()
}



/**
 * The latest calendar date anywhere on Earth (UTC+14): a bare date after it has not begun in any
 * timezone, so whoever wrote it wrote a date still to come.
 */
function getLatestDate(now: Date): string
{
    return new Date(now.getTime() + 14 * 3600_000).toISOString().slice(0, 10)
}



/**
 * Whether a timestamp lies in the future: one with a time from its instant, allowing five minutes for
 * clocks that disagree; a bare date once no timezone has reached it. Null when the value is no date at all.
 */
function isFuture(value: unknown, now: Date): boolean | null
{
    const text = value instanceof Date ? value.toISOString() : String(value)
    const instant = Date.parse(text)
    if (Number.isNaN(instant)) return null

    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text > getLatestDate(now) : instant > now.getTime() + 5 * 60_000
}



/**
 * Every timestamp that records something which already happened (OKF §5): `generated.at`, each
 * `verified[].at`, each `sources[].last_modified` and both ends of every `usage_window`. Only
 * `stale_after` may name a time still to come. Keys as a reader finds them (`verified.at`).
 */
function getRecordedTimestamps(fields: Record<string, unknown>): [ string, unknown ][]
{
    const asList = (value: unknown) => (Array.isArray(value) ? value : [ value ]).filter((entry): entry is Record<string, unknown> => entry !== null && typeof entry === 'object' && !Array.isArray(entry))
    const window = (key: string, value: unknown): [ string, unknown ][] => asList(value).flatMap((entry) => [ [ `${key}.from`, entry['from'] ], [ `${key}.to`, entry['to'] ] ] as [ string, unknown ][])
    const sources = asList(fields['sources'])

    return ([
        ...asList(fields['generated']).map((entry) => [ 'generated.at', entry['at'] ]),
        ...asList(fields['verified']).map((entry) => [ 'verified.at', entry['at'] ]),
        ...sources.map((entry) => [ 'sources.last_modified', entry['last_modified'] ]),
        ...sources.flatMap((entry) => window('sources.usage_window', entry['usage_window'])),
        ...window('usage_window', fields['usage_window']),
    ] as [ string, unknown ][]).filter(([ , value ]) => value !== undefined && value !== null)
}



/** An inline link's parentheses: an optional `<…>` destination (any parentheses), then text with one paren level, e.g. "Definition (Server)". */
const InlineLinkPattern = /\]\(\s*((?:<[^<>\n]*>)?(?:[^()]|\([^()]*\))*)\)/g



/**
 * The relative path a link points to: `<…>`, title and anchor removed, percent-decoded.
 * Empty for a URL and for a pure anchor.
 */
function getLinkPath(raw: string): string
{
    const bracketed = /^<([^<>\n]*)>/.exec(raw.trim())                                         // the brackets end the path, whatever it contains
    const target = bracketed ? bracketed[1].trim() : raw.trim().replace(/\s+(?:"[^"]*"|'[^']*'|\([^()]*\))$/, '')
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return ''

    const path = target.split('#')[0]
    try
    {
        return decodeURIComponent(path)
    }
    catch
    {
        return path                                                                         // malformed escape: the raw path
    }
}



/**
 * Every file an index links to, as absolute paths: inline links and reference definitions, percent-decoded
 * and resolved against the index's folder. Matching paths rather than names is what makes `%28` and `(` agree.
 */
function getLinkedPaths(fromDir: string, body: string): Set<string>
{
    const withoutCode = body.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
    const targets = [
        ...[ ...withoutCode.matchAll(InlineLinkPattern) ].map((match) => match[1]),
        ...[ ...withoutCode.matchAll(/^\s*\[[^\]]+\]:\s*(<[^<>\n]*>|\S+)/gm) ].map((match) => match[1]),
    ]
    const linked = new Set<string>()

    for (const raw of targets)
    {
        const target = getLinkPath(raw)
        if (target !== '') linked.add(resolve(fromDir, target))
    }

    return linked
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
    Vendored:                                               Bun.Glob[]                         // `zones.vendored` — upstream documentation in upstream's form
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
        Vendored:                                           getZoneGlobs(configuration, 'vendored'),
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
 * The section under the `#` or `##` heading `title` (the Markdown formatter promotes headings), up to the
 * next heading of either level. Null when there is none.
 */
function getSection(content: string, title: string): string | null
{
    return content.match(new RegExp(`^#{1,2} ${title}$[\\s\\S]*?(?=^#{1,2} |(?![\\s\\S]))`, 'm'))?.[0] ?? null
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
 *
 * `formatting.*` is not among the keys: the formatter reads it from `Configuration.yaml` itself, and the
 * base prompt does not restate it (1.4.0), so a base prompt without it is current.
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

    const section = getSection(content, 'Bundle Configuration')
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
 * What the two list checks need to know about a concept, collected while the bundle is walked.
 */
type Concept =
{
    File:                                                   string                             // repository-relative
    Fields:                                                 Record<string, unknown>
}



/**
 * The concepts in one of the metadata directory's marker folders, at any depth: `_Workflows_/`, or `_Workflows/`
 * as some projects write it. Without the leading underscore a folder is the project's own content.
 */
function getMarkerConcepts(concepts: Concept[], metadataDir: string, name: string): Concept[]
{
    const prefix = metadataDir === '' ? '' : `${metadataDir}/`
    const pattern = new RegExp(`^_${name}_?/`, 'i')
    return concepts.filter(({ File }) => File.startsWith(prefix) && pattern.test(File.slice(prefix.length)))
}



/**
 * An agent told only that a workflows folder exists does not look into it when a matching task comes up, so
 * the base prompt lists every workflow (1.6.0). The review contract is not one: `/xnd:project-review` reads
 * it by its path. Neither is a deprecated workflow.
 */
function checkWorkflowList(projectRoot: string, config: BundleConfig, concepts: Concept[], metadataDir: string, issues: VerifyIssue[]): void
{
    const reviewPrompt = config.Raw['layout']?.['review_prompt']
    const workflows = getMarkerConcepts(concepts, metadataDir, 'workflows').filter(({ File, Fields }) => File !== reviewPrompt && getText(Fields['status']) !== 'deprecated')
    if (!config.BasePrompt || workflows.length === 0) return

    const path = join(projectRoot, config.BasePrompt)
    if (!existsSync(path)) return                                                         // reported by checkBasePromptDrift

    const section = getSection(readFileSync(path, 'utf-8'), 'Workflows')
    if (!section)
    {
        issues.push({ file: config.BasePrompt, message: `base prompt has no \`Workflows\` section (\`#\` or \`##\`), so sessions do not know the project's ${workflows.length} workflow(s); re-run \`/xnd:kb-update\``, level: 'warning', rule: 'house', immutable: false })
        return
    }

    const linked = getLinkedPaths(dirname(path), section)
    for (const { File } of workflows)
    {
        if (!linked.has(join(projectRoot, File)))
        {
            issues.push({ file: config.BasePrompt, message: `workflow not listed under \`Workflows\`: ${File}; re-run \`/xnd:kb-update\``, level: 'warning', rule: 'house', immutable: false })
        }
    }
}



/**
 * The date of the newest `verified` entry as written, in the format of `naming.dates`. Null without one.
 */
function getLastVerified(fields: Record<string, unknown>, dateFormat: string): string | null
{
    const entries = (Array.isArray(fields['verified']) ? fields['verified'] : [ fields['verified'] ]) as (Record<string, unknown> | null | undefined)[]
    const newest = entries
        .map((entry) => entry?.['at'])
        .filter((at) => at !== undefined && at !== null)
        .map((at) => at instanceof Date ? at.toISOString() : String(at))
        .filter((at) => !Number.isNaN(Date.parse(at)))
        .sort((a, b) => Date.parse(a) - Date.parse(b))
        .at(-1)
    if (newest === undefined) return null

    const [ year, month, day ] = newest.slice(0, 10).split('-')
    return dateFormat.replace('YYYY', year).replace('MM', month).replace('DD', day)
}



/**
 * The `Registry` table in the external KBs' `index.md` is a cache of each KB's `gotchas.md` front matter
 * (1.6.0): one row per KB, quoting its `upstream.version` in a code span and the date it was last verified.
 * Like the base-prompt check, a literal test: a row that does not hold the value is out of date.
 */
function checkRegistry(projectRoot: string, config: BundleConfig, concepts: Concept[], metadataDir: string, issues: VerifyIssue[]): void
{
    const heads = getMarkerConcepts(concepts, metadataDir, 'external').filter(({ File }) => posix.basename(File) === 'gotchas.md')
    if (heads.length === 0) return

    const folder = heads[0].File.split('/').slice(0, metadataDir === '' ? 1 : metadataDir.split('/').length + 1).join('/')
    const index = posix.join(folder, 'index.md')
    const path = join(projectRoot, index)
    const section = existsSync(path) ? getSection(readFileSync(path, 'utf-8'), 'Registry') : null
    if (!section)
    {
        issues.push({ file: index, message: `no \`Registry\` section (\`#\` or \`##\`) listing the ${heads.length} external KB(s) with their documented versions; re-run \`/xnd:kb-update\``, level: 'warning', rule: 'house', immutable: false })
        return
    }

    const dateFormat = typeof config.Raw['naming']?.['dates'] === 'string' ? config.Raw['naming']['dates'] : 'YYYY-MM-DD'
    const rows = section.split('\n').filter((line) => line.startsWith('|')).map((line) => ({ Line: line, Linked: getLinkedPaths(dirname(path), line) }))
    for (const { File, Fields } of heads)
    {
        const kb = posix.dirname(File)
        const name = posix.relative(folder, kb)
        const row = rows.find(({ Linked }) => [ kb, `${kb}/index.md`, File ].some((target) => Linked.has(join(projectRoot, target))))
        if (!row)
        {
            issues.push({ file: index, message: `external KB not in the Registry: ${name}; re-run \`/xnd:kb-update\``, level: 'warning', rule: 'house', immutable: false })
            continue
        }

        const version = (Fields['upstream'] as Record<string, unknown> | null | undefined)?.['version']
        if (version !== undefined && version !== null && !row.Line.includes(`\`${String(version)}\``))
        {
            issues.push({ file: index, message: `Registry row \`${name}\` is out of date: its gotchas.md documents version \`${String(version)}\`; re-run \`/xnd:kb-update\``, level: 'warning', rule: 'house', immutable: false })
        }

        const verified = getLastVerified(Fields, dateFormat)
        if (verified !== null && !row.Line.includes(verified))
        {
            issues.push({ file: index, message: `Registry row \`${name}\` is out of date: its gotchas.md was last verified ${verified}; re-run \`/xnd:kb-update\``, level: 'warning', rule: 'house', immutable: false })
        }
    }
}




/**
 * OKF §7: a `log.md` is a flat list of date-grouped entries and its date headings **MUST** use ISO
 * 8601 `YYYY-MM-DD`. This is part of conformance rule 3 (reserved files follow their structure), so
 * a `## 2026.08.31` heading is a spec error, not a house-style preference — the project's
 * `naming.dates` governs every other date a person reads, and must not leak in here. Headings that do not begin with a
 * year are left alone: they are prose sections, not date groups. A date no timezone has reached yet
 * is a house-rule error: a log records what happened.
 */
function checkLogHeadings(relFile: string, content: string, issues: VerifyIssue[], immutable: boolean, now: Date): void
{
    const withoutCodeBlocks = content.replace(/```[\s\S]*?```/g, '')

    for (const match of withoutCodeBlocks.matchAll(/^##\s+(\d\S*)/gm))
    {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(match[1]))
        {
            issues.push({ file: relFile, message: `log.md date heading \`${match[1]}\` is not ISO 8601 YYYY-MM-DD (OKF §7)`, level: 'error', rule: 'spec', immutable })
        }
        else if (match[1] > getLatestDate(now))
        {
            issues.push({ file: relFile, message: `log.md date heading \`${match[1]}\` lies in the future`, level: 'error', rule: 'house', immutable })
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

    for (const match of withoutCodeBlocks.matchAll(InlineLinkPattern))
    {
        const target = getLinkPath(match[1])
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
    const issues: VerifyIssue[] = []
    const config = readBundleConfig(configuration)
    const now = new Date()

    const ignoreList = readIgnoreList(projectRoot, configuration)
    for (const problem of [ ignoreList.Error, readFormatConfig(projectRoot, configuration).Error ].filter((text) => text !== null).flatMap((text) => text.split('\n')))
    {
        issues.push({ file: config.Path, message: problem, level: 'error', rule: 'house', immutable: false })
    }

    const allMarkdown = listMarkdown(projectRoot, configuration, 'bundle', ignoreList.Patterns).Files.filter((file) => file.toLowerCase().endsWith('.md'))
    const siblings = Map.groupBy(allMarkdown, (file) => dirname(file))
    const conceptCount = { value: 0 }
    const concepts: Concept[] = []                                                       // neither immutable nor vendored
    const tiers = { 'human-reviewed': 0, 'machine-confirmed': 0, 'unverified': 0 }       // v0.2 trust distribution

    for (const relFile of allMarkdown)
    {
        const filepath = join(projectRoot, relFile)
        const immutable = isImmutablePath(relFile, config.Immutable)
        const vendored = isImmutablePath(relFile, config.Vendored)
        const name = relFile.split('/').pop() ?? ''
        const isReserved = name === 'index.md' || name === 'log.md'
        const isBundleRootIndex = relFile === posix.join(configuration.Root, 'index.md')    // posix: relFile is `/`-separated on Windows too
        const content = readFileSync(filepath, 'utf-8')
        const frontmatter = parseFrontmatter(content)
        const fields = frontmatter?.Fields ?? null
        const fromDir = dirname(filepath)

        if (!isReserved)
        {
            conceptCount.value++

            if (!frontmatter)
            {
                issues.push({ file: relFile, message: 'missing or unparseable YAML frontmatter', level: 'error', rule: 'spec', immutable })
            }
            else if (!fields)
            {
                issues.push({ file: relFile, message: `unparseable YAML frontmatter: ${frontmatter.Problem}`, level: 'error', rule: 'spec', immutable })
            }
            else if (!getText(fields['type']))
            {
                issues.push({ file: relFile, message: 'frontmatter has no non-empty `type` field', level: 'error', rule: 'spec', immutable })
            }
            else if (config.Types.length > 0 && !config.Types.includes(getText(fields['type']) ?? ''))
            {
                issues.push({ file: relFile, message: `type \`${getText(fields['type'])}\` is not in \`vocabulary.types\``, level: 'warning', rule: 'house', immutable })
            }

            if (fields)
            {
                if (!immutable && !vendored) concepts.push({ File: relFile, Fields: fields })

                if (!getText(fields['description']))
                {
                    issues.push({ file: relFile, message: 'frontmatter has no `description` (index generation needs it)', level: 'warning', rule: 'house', immutable })
                }

                tiers[deriveTrustTier(getVerifiedActors(fields['verified']))]++                // v0.2 optional families — never an error when absent

                const status = getText(fields['status'])
                if (status && !['draft', 'stable', 'deprecated'].includes(status))
                {
                    issues.push({ file: relFile, message: `status \`${status}\` is not one of draft | stable | deprecated (OKF §5.4)`, level: 'warning', rule: 'house', immutable })
                }

                // `stale_after` is a producer's promise to re-verify. A deprecated document makes no
                // such promise — it is history, not stale guidance — so the check does not apply.
                const staleAfter = fields['stale_after']
                if (staleAfter !== undefined && staleAfter !== null && status !== 'deprecated')
                {
                    const past = isPast(staleAfter, now)
                    if (past === null)
                    {
                        issues.push({ file: relFile, message: `stale_after \`${String(staleAfter)}\` is not a date`, level: 'warning', rule: 'house', immutable })
                    }
                    else if (past)
                    {
                        issues.push({ file: relFile, message: `content past its stale_after date (${staleAfter instanceof Date ? staleAfter.toISOString() : String(staleAfter)}) — re-verify`, level: 'warning', rule: 'house', immutable })
                    }
                }

                // A record of something done cannot be dated later than now. The usual cause is a
                // local time written with a `Z` (or another offset) that is not its own.
                for (const [ key, value ] of getRecordedTimestamps(fields))
                {
                    if (isFuture(value, now))
                    {
                        issues.push({ file: relFile, message: `${key} \`${String(value)}\` lies in the future${String(value).includes('T') ? ' — check its UTC offset' : ''}`, level: 'error', rule: 'house', immutable })
                    }
                }
            }
        }
        else if (name === 'index.md')
        {
            if (frontmatter && !isBundleRootIndex)
            {
                issues.push({ file: relFile, message: 'index.md must not contain frontmatter (only the bundle root may declare okf_version)', level: 'error', rule: 'spec', immutable })
            }

            if (!vendored)
            {
                checkRelativeLinks(fromDir, relFile, content, issues, 'error', immutable)   // index links must resolve

                // Coverage: every concept .md in this directory should be linked from its index
                const body = frontmatter ? content.slice(content.indexOf('\n---', 3) + 4) : content
                const linked = getLinkedPaths(fromDir, body)
                for (const sibling of siblings.get(dirname(relFile)) ?? [])
                {
                    const siblingName = sibling.split('/').pop() ?? ''
                    if (siblingName !== 'index.md' && siblingName !== 'log.md' && !linked.has(join(projectRoot, sibling)))
                    {
                        issues.push({ file: relFile, message: `directory file not listed in index: ${siblingName}`, level: 'warning', rule: 'house', immutable })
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

            checkLogHeadings(relFile, content, issues, immutable, now)
        }

        if (!isReserved && !vendored)
        {
            checkRelativeLinks(fromDir, relFile, content, issues, 'warning', immutable)     // concept links may point to not-yet-written knowledge
        }
    }

    checkBasePromptDrift(projectRoot, config, issues)                                    // bundle-level, once — not per file
    checkWorkflowList(projectRoot, config, concepts, getMetadataDir(configuration), issues)
    checkRegistry(projectRoot, config, concepts, getMetadataDir(configuration), issues)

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
