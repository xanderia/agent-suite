/**
 * Which Markdown files `xnd kb verify`, `xnd kb format` and the hook look at. One listing for all three,
 * so they can never disagree on what is excluded:
 *
 *   - git's view of the repository: tracked and untracked files, `.gitignore` respected, and a tracked file
 *     that `.gitignore` matches left out as well;
 *   - `zones.ignore: file` adds the gitignore-syntax patterns in the fenced blocks of
 *     `{layout.metadata_dir}/Ignore.md`, matched by git itself, so the syntax is git's to the letter;
 *   - the bundle scope only: files under `layout.root`, minus the hard floor at any depth. The floor bounds
 *     what is knowledge; the formatter's repository scope follows git alone, so `.claude/` skills and the
 *     like keep their formatting.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, relative, resolve } from 'path'

import { type Configuration, getMetadataDir } from './Config.ts'


export type Scope = 'bundle' | 'repository'

export type IgnoreList =
{
    Patterns:                                               string[] | null                     // null: `.gitignore` only
    Error:                                                  string | null
}

export type Listing =
{
    Files:                                                  string[]                            // repository-relative, sorted
    Ignored:                                                string[]                            // named or listed, but outside the scope or ignored
}


export const HardFloor = new Set([ '.git', 'node_modules', 'Build', 'dist', '.claude', '.next', 'target', 'vendor' ])




/**
 * `zones.ignore`: `gitignore` (the default) needs nothing beyond git's own listing; `file` reads the
 * patterns from the fenced blocks of `Ignore.md`.
 */
export function readIgnoreList(ProjectRoot: string, Configuration: Configuration): IgnoreList
{
    const Mode = Configuration.Raw['zones']?.['ignore'] ?? 'gitignore'
    if (Mode === 'gitignore')
    {
        return { Patterns: null, Error: null }
    }
    if (Mode !== 'file')
    {
        return { Patterns: null, Error: `zones.ignore is \`${Mode}\`; expected \`gitignore\` or \`file\`, in ${Configuration.Path}` }
    }

    const Path = join(getMetadataDir(Configuration), 'Ignore.md')
    let Content: string
    try
    {
        Content = readFileSync(join(ProjectRoot, Path), 'utf-8')
    }
    catch
    {
        return { Patterns: null, Error: `zones.ignore is \`file\`, but ${Path} does not exist` }
    }

    const Patterns = [ ...Content.matchAll(/^[ \t]*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)^[ \t]*\1[ \t]*$/gm) ]
        .flatMap((Match) => Match[2].split('\n'))
        .map((Line) => Line.trim())
        .filter((Line) => Line !== '' && ! Line.startsWith('#'))
    if (Patterns.length === 0)
    {
        return { Patterns: null, Error: `${Path} holds no fenced block of gitignore patterns` }
    }

    return { Patterns, Error: null }
}




function isInBundle(File: string, Root: string): boolean
{
    return Root === '' || File.startsWith(Root + '/')
}




function isUnderFloor(File: string): boolean
{
    return File.split('/').slice(0, -1).some((Segment) => HardFloor.has(Segment))
}




/**
 * The paths git would ignore: `.gitignore` and the global excludes, plus `Patterns` when given. `--no-index`
 * makes tracked files count too.
 */
function getIgnored(ProjectRoot: string, Files: string[], Patterns: string[] | null): Set<string>
{
    if (Files.length === 0)
    {
        return new Set()
    }

    const Directory = Patterns === null ? null : mkdtempSync(join(tmpdir(), 'xnd-ignore-'))
    try
    {
        const Arguments = [ 'git' ]
        if (Directory !== null)
        {
            writeFileSync(join(Directory, 'exclude'), (Patterns ?? []).join('\n') + '\n')
            Arguments.push('-c', `core.excludesFile=${join(Directory, 'exclude')}`)
        }
        Arguments.push('check-ignore', '--no-index', '-z', '--stdin')

        const Result = Bun.spawnSync(Arguments, { cwd: ProjectRoot, stdin: Buffer.from(Files.join('\0')) })
        return new Set(Result.stdout.toString().split('\0').filter(Boolean))
    }
    finally
    {
        if (Directory !== null)
        {
            rmSync(Directory, { recursive: true, force: true })
        }
    }
}




/**
 * The Markdown files (`.md`, `.mdx`) in `Scope`: the named `Paths`, or every file git lists. Paths outside
 * the repository and files that are not Markdown are dropped silently; files outside the scope or ignored
 * come back in `Ignored`.
 */
export function listMarkdown(ProjectRoot: string, Configuration: Configuration, Scope: Scope, Patterns: string[] | null, Paths: string[] = []): Listing
{
    const Candidates = Paths.length > 0
        ? Paths.map((Path) => relative(ProjectRoot, resolve(Path)).replaceAll('\\', '/'))      // Windows: git's paths, and every report, use `/`
        : Bun.spawnSync([ 'git', 'ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '*.md', '*.mdx' ], { cwd: ProjectRoot })
            .stdout.toString().split('\0').filter((File) => File !== '' && existsSync(join(ProjectRoot, File)))     // a tracked file deleted in the working tree is gone

    const Markdown = [ ...new Set(Candidates) ].filter((File) => /\.mdx?$/i.test(File) && ! File.startsWith('..')).sort()
    const OutOfScope = Scope === 'bundle' ? Markdown.filter((File) => ! isInBundle(File, Configuration.Root) || isUnderFloor(File)) : []
    const Ignored = getIgnored(ProjectRoot, Markdown, Patterns)
    for (const File of OutOfScope)
    {
        Ignored.add(File)
    }

    return {
        Files:                                              Markdown.filter((File) => ! Ignored.has(File)),
        Ignored:                                            Markdown.filter((File) => Ignored.has(File)),
    }
}
