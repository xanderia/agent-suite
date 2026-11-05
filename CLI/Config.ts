/**
 * Finds and reads the bundle's Configuration.yaml — the single source of truth that /xnd:kb-update,
 * /xnd:project-review and this CLI all read, so the linter and the gardener can never disagree.
 */

import { readFileSync } from 'fs'
import { dirname, join, relative, resolve } from 'path'


export type Configuration =
{
    Path:                                                   string                              // repository-relative, e.g. `Notes/_Configuration_/Configuration.yaml`
    Root:                                                   string                              // `layout.root`, repository-relative; defaults to the folder holding `_Configuration_/`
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
        Path = relative(ProjectRoot, resolve(Explicit))
    }
    else
    {
        const Found = [ '_Configuration_/Configuration.yaml', '*/_Configuration_/Configuration.yaml' ]
            .flatMap((Pattern) => [ ...new Bun.Glob(Pattern).scanSync({ cwd: ProjectRoot, onlyFiles: true }) ])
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

    const Root = typeof Raw['layout']?.['root'] === 'string' ? Raw['layout']['root'] : dirname(dirname(Path))
    return { Configuration: { Path, Root, Raw }, Error: null }
}



/**
 * A list of strings from the configuration, or none.
 */
export function getList(Value: unknown): string[]
{
    return Array.isArray(Value) ? Value.filter((Entry) => typeof Entry === 'string') : []
}



/**
 * `zones.*` patterns are relative to the bundle root, except those that open with a `**` segment, which
 * match at any depth. Returned as globs over repository-relative paths.
 */
export function getZoneGlobs(Configuration: Configuration, Zone: 'immutable' | 'generated'): Bun.Glob[]
{
    return getList(Configuration.Raw['zones']?.[Zone]).map((Pattern) => new Bun.Glob(Pattern.startsWith('**/') ? Pattern : join(Configuration.Root, Pattern)))
}
