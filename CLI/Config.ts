/**
 * Finds and reads the bundle's Configuration.yaml — the single source of truth that /xnd:kb-update,
 * /xnd:project-review and this CLI all read, so the linter and the gardener can never disagree.
 */

import { readFileSync } from 'fs'
import { dirname, join, posix, relative, resolve } from 'path'


export type Configuration =
{
    Path:                                                   string                              // repository-relative, e.g. `Notes/_Configuration_/Configuration.yaml`
    Root:                                                   string                              // `layout.root`, repository-relative, '' for the repository itself; defaults to the folder holding `_Configuration_/`
    Raw:                                                    Record<string, any>
}

export type ConfigurationResult = { Configuration: Configuration | null, Error: string | null }



/**
 * `Explicit` (from `--config`) wins. Otherwise the one `_Configuration_/Configuration.yaml` at the
 * repository root or one folder below it; none is no configuration, more than one is an error.
 */
export function findConfiguration(ProjectRoot: string, Explicit?: string): ConfigurationResult
{
    let Path: string

    if (Explicit !== undefined)
    {
        Path = relative(ProjectRoot, resolve(Explicit)).replaceAll('\\', '/')                   // Windows: reported paths stay `/`-separated
    }
    else
    {
        const Found = [ '_Configuration_/Configuration.yaml', '*/_Configuration_/Configuration.yaml' ]
            .flatMap((Pattern) => [ ...new Bun.Glob(Pattern).scanSync({ cwd: ProjectRoot, onlyFiles: true }) ])
            .map((Found) => Found.replaceAll('\\', '/'))                                            // Windows: the glob returns `\`
            .sort()
        if (Found.length === 0)
        {
            return { Configuration: null, Error: null }
        }
        if (Found.length > 1)
        {
            return { Configuration: null, Error: `found ${Found.length} bundle configurations (${Found.join(', ')}): name one with --config` }
        }
        Path = Found[0]
    }

    let Raw: Record<string, any>
    try
    {
        Raw = (Bun.YAML.parse(readFileSync(join(ProjectRoot, Path), 'utf-8')) ?? {}) as Record<string, any>
    }
    catch (Problem)
    {
        return { Configuration: null, Error: `cannot read ${Path}: ${Problem instanceof Error ? Problem.message : Problem}` }
    }

    const Root = normalizeFolder(typeof Raw['layout']?.['root'] === 'string' ? Raw['layout']['root'] : dirname(dirname(Path)))
    return { Configuration: { Path, Root, Raw }, Error: null }
}



/**
 * A repository-relative folder as the configuration may write it: `/`, `.` and `./` all mean the
 * repository itself and become '', so joining a pattern to it never yields an absolute path.
 */
export function normalizeFolder(Folder: string): string
{
    const Trimmed = Folder.trim().replaceAll('\\', '/').replace(/^\.?\/+/, '').replace(/\/+$/, '')     // Windows: a folder derived from a path arrives with `\`
    return Trimmed === '.' ? '' : Trimmed
}



/**
 * `layout.metadata_dir`, or the bundle root when the configuration names none.
 */
export function getMetadataDir(Configuration: Configuration): string
{
    const Value = Configuration.Raw['layout']?.['metadata_dir']
    return typeof Value === 'string' ? normalizeFolder(Value) : Configuration.Root
}



/**
 * A list of strings from the configuration, or none.
 */
export function getList(Value: unknown): string[]
{
    return Array.isArray(Value) ? Value.filter((Entry) => typeof Entry === 'string') : []
}



/**
 * `zones.*` patterns are relative to the bundle root (`layout.root`), except those that open with a `**`
 * segment, which match at any depth. With the root at `/` they are repository-relative. Returned as globs
 * over repository-relative paths.
 */
export function getZoneGlobs(Configuration: Configuration, Zone: 'immutable' | 'generated' | 'vendored'): Bun.Glob[]
{
    return getList(Configuration.Raw['zones']?.[Zone]).map((Pattern) => new Bun.Glob(Pattern.startsWith('**/') ? Pattern : posix.join(Configuration.Root, Pattern)))   // posix: a glob reads `\` as an escape
}
