/**
 * Fixture tests for `xnd kb verify` and `xnd kb format`: each folder in `Fixtures/` is copied into a
 * fresh git repository, the command runs there, and its output (and for `format` every resulting file)
 * is compared with the snapshot. Update snapshots on purpose only: `bun test --update-snapshots`.
 */

import { describe, expect, test } from 'bun:test'
import { cpSync, mkdtempSync, readFileSync, realpathSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'


const CLIRoot = join(import.meta.dir, '..')
const FixtureRoot = join(CLIRoot, 'Fixtures')
const TemporaryRoot = realpathSync(tmpdir())                                                        // macOS: /var is a symlink to /private/var
const Program = process.env.XND_BINARY ?? join(CLIRoot, 'index.ts')                                 // the source; or a built bin/xnd, as the publish check runs it



function makeRepository(Fixture: string): string
{
    const Repository = mkdtempSync(join(TemporaryRoot, `xnd-kb-${Fixture}-`))
    cpSync(join(FixtureRoot, Fixture), Repository, { recursive: true })
    Bun.spawnSync([ 'git', '-c', 'init.defaultBranch=main', 'init', '-q' ], { cwd: Repository })
    Bun.spawnSync([ 'git', 'add', '-A' ], { cwd: Repository })
    return Repository
}



/**
 * Run `kb <Arguments>` in the repository. Output is stripped of colour and of the repository's
 * temporary path.
 */
function runKB(Repository: string, Arguments: string[], Input?: string): string
{
    const Result = Bun.spawnSync([ 'bun', Program, 'kb', ...Arguments ], { cwd: Repository, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }, stdin: Input === undefined ? 'ignore' : Buffer.from(Input) })
    const Output = (Result.stdout.toString() + Result.stderr.toString())
        .replace(/\x1b\[[0-9;]*m/g, '')
        .split('\n')
        .map((Line) => Line.replaceAll(Repository, '<repository>').trimEnd())
        .join('\n')
        .replace(/^\n+|\s+$/g, '')

    return Output === '' ? `exit ${Result.exitCode}` : `exit ${Result.exitCode}\n${Output}`
}



function readMarkdown(Repository: string): string
{
    const Files = Bun.spawnSync([ 'git', 'ls-files', '--cached', '--others', '-z', '--', '*.md', '*.mdx' ], { cwd: Repository }).stdout.toString().split('\0').filter(Boolean).sort()
    return Files.map((File) => `═══ ${File}\n${readFileSync(join(Repository, File), 'utf-8')}`).join('\n')
}



describe('kb verify', () =>
{
    test('a conformant bundle', () =>
    {
        expect(runKB(makeRepository('Valid'), [ 'verify', '--trust' ])).toMatchSnapshot()
    })

    test('every finding kind', () =>
    {
        expect(runKB(makeRepository('Findings'), [ 'verify', '--trust' ])).toMatchSnapshot()
    })

    test('every finding kind, immutable zones included', () =>
    {
        expect(runKB(makeRepository('Findings'), [ 'verify', '--strict' ])).toMatchSnapshot()
    })

    test('a base prompt that drifted from its configuration', () =>
    {
        expect(runKB(makeRepository('Drift'), [ 'verify' ])).toMatchSnapshot()
    })

    test('a bundle outside Notes/, root taken from where its configuration lives', () =>
    {
        expect(runKB(makeRepository('Elsewhere'), [ 'verify', '--strict' ])).toMatchSnapshot()
    })

    test('no configuration: the bundle root is unknown', () =>
    {
        expect(runKB(makeRepository('Unconfigured'), [ 'verify' ])).toMatchSnapshot()
    })

    test('two configurations: one must be named', () =>
    {
        const Repository = makeRepository('TwoBundles')
        expect(runKB(Repository, [ 'verify' ])).toMatchSnapshot()
        expect(runKB(Repository, [ 'verify', '--config', 'Wiki/_Configuration_/Configuration.yaml' ])).toMatchSnapshot()
    })
})



describe('kb format', () =>
{
    test('check, format, then check again', () =>
    {
        const Repository = makeRepository('Format')
        const Before = runKB(Repository, [ 'format', '--check' ])
        const Formatted = runKB(Repository, [ 'format' ])
        const After = runKB(Repository, [ 'format', '--check' ])

        expect(Before).toMatchSnapshot()
        expect(Formatted).toMatchSnapshot()
        expect(readMarkdown(Repository)).toMatchSnapshot()
        expect(After).toMatchSnapshot()
        expect(After.startsWith('exit 0')).toBe(true)                                              // idempotent
    })

    test('named files only', () =>
    {
        const Repository = makeRepository('Format')
        expect(runKB(Repository, [ 'format', '--check', 'README.md', 'Notes/_Archive_/Old.md' ])).toMatchSnapshot()
    })

    test('no formatting key: nothing changes', () =>
    {
        const Repository = makeRepository('Elsewhere')
        const Before = readMarkdown(Repository)
        expect(runKB(Repository, [ 'format' ])).toMatchSnapshot()
        expect(readMarkdown(Repository)).toBe(Before)
    })

    test('no configuration: nothing changes', () =>
    {
        const Repository = makeRepository('Unconfigured')
        const Before = readMarkdown(Repository)
        expect(runKB(Repository, [ 'format' ])).toMatchSnapshot()
        expect(readMarkdown(Repository)).toBe(Before)
    })

    test('values it cannot honour: refuses before touching a file', () =>
    {
        const Repository = makeRepository('Invalid')
        const Before = readMarkdown(Repository)
        expect(runKB(Repository, [ 'format' ])).toMatchSnapshot()
        expect(readMarkdown(Repository)).toBe(Before)
    })

    test('as the PostToolUse hook: formats the edited file, hands back what needs a rewrite', () =>
    {
        const Repository = makeRepository('Format')
        const Hook = (File: string) => runKB(Repository, [ 'format', '--hook' ], JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: join(Repository, File) } }))

        expect(Hook('Notes/Guide.md')).toMatchSnapshot()
        expect(Hook('README.md')).toBe('exit 0')
        expect(Hook('Notes/_Archive_/Old.md')).toBe('exit 0')
        expect(Hook('Code/Client/Expo/index.ts')).toBe('exit 0')
        expect(readMarkdown(Repository)).toMatchSnapshot()
    })

    test('as the PostToolUse hook, without a configuration: silent, nothing changes', () =>
    {
        const Repository = makeRepository('Unconfigured')
        const Before = readMarkdown(Repository)
        expect(runKB(Repository, [ 'format', '--hook' ], JSON.stringify({ tool_input: { file_path: join(Repository, 'Notes/index.md') } }))).toBe('exit 0')
        expect(readMarkdown(Repository)).toBe(Before)
    })

    test('the named configuration\'s rules', () =>
    {
        const Repository = makeRepository('TwoBundles')
        expect(runKB(Repository, [ 'format', '--config', 'Wiki/_Configuration_/Configuration.yaml' ])).toMatchSnapshot()
        expect(readMarkdown(Repository)).toMatchSnapshot()
    })
})
