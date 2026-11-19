/**
 * xnd — the XANDERIA Agent Suite's CLI. Lints and formats an OKF knowledge bundle by the rules its
 * Configuration.yaml declares; knows nothing about any one project.
 *
 *   xnd kb verify [--strict] [--trust] [--config <path>]
 *   xnd kb format [paths..] [--check] [--config <path>]
 *   xnd kb format --hook             the plugin's PostToolUse hook: the hook's JSON on stdin
 */

import chalk from 'chalk'
import { dirname } from 'path'
import { parseArgs } from 'util'

import Plugin from '../plugins/xnd/.claude-plugin/plugin.json'
import { formatFiles } from './Commands/Format.ts'
import { verifyBundle } from './Commands/Verify.ts'
import { findConfiguration } from './Config.ts'


const Usage = `xnd ${Plugin.version} — OKF knowledge-bundle tools from the XANDERIA Agent Suite

Usage:
  xnd kb verify [--strict] [--trust]   Lint the bundle for OKF conformance and its house rules
  xnd kb format [paths..] [--check]    Format Markdown by the bundle's formatting rules

Options:
  --strict           verify: also report house-rule findings inside immutable zones
  --trust            verify: report the trust-tier distribution
  --check            format: change nothing; exit 1 if a file is not formatted
  --config <path>    The bundle's Configuration.yaml, if the repository has more than one
  --hook             format: run as the plugin's PostToolUse hook, reading the hook's JSON on stdin
  --version          Print the version and where this xnd runs from
  --help             Print this help

Without --config, xnd uses the one _Configuration_/Configuration.yaml at the repository
root or one folder below it. Every formatting rule is off unless that file turns it on;
the one baseline is that a formatted file ends in exactly one newline.`



function getGitRoot(Directory?: string): string | null
{
    const Result = Bun.spawnSync([ 'git', 'rev-parse', '--show-toplevel' ], { cwd: Directory })
    return Result.exitCode === 0 ? Result.stdout.toString().trim() : null
}



/**
 * After the agent edits a Markdown file: format it by its repository's rules, silently. Exit 2 hands the
 * findings only a rewrite can fix back to the agent; anything that is not a configured bundle's
 * Markdown exits 0 at once. A configuration value the formatter cannot honour does not fail the hook:
 * its rule is skipped, and `xnd kb verify` reports it.
 */
async function runHook(): Promise<number>
{
    let File: string | undefined
    try
    {
        File = JSON.parse(await Bun.stdin.text())?.['tool_input']?.['file_path']
    }
    catch
    {
        return 0
    }
    if (typeof File !== 'string' || ! /\.mdx?$/i.test(File) || File.includes('/node_modules/'))
    {
        return 0
    }

    const ProjectRoot = getGitRoot(dirname(File))                                                  // the file's own repository, so worktrees work too
    if (ProjectRoot === null)
    {
        return 0
    }
    const Found = findConfiguration(ProjectRoot)
    if (Found.Error !== null)
    {
        console.error(`xnd kb format: ${Found.Error}`)
        return 2
    }
    if (Found.Configuration === null)
    {
        return 0
    }

    try
    {
        return formatFiles(ProjectRoot, Found.Configuration, [ File ], { Hook: true })
    }
    catch (Problem)
    {
        console.error(`Markdown formatter failed on ${File}: ${Problem instanceof Error ? Problem.message : Problem}\nThe edit itself is saved.`)
        return 2
    }
}



/**
 * A header for people, not for pipes: snapshots and agents read the findings alone.
 */
function printHeader(Title: string): void
{
    if (process.stdout.isTTY)
    {
        console.log()
        console.log(chalk.bold(`  ${Title}`))
    }
}



async function main(): Promise<number>
{
    const { values: Options, positionals: Positionals } = parseArgs(
    {
        args:                                               Bun.argv.slice(2),
        allowPositionals:                                   true,
        options:
        {
            strict:                                         { type: 'boolean' },
            trust:                                          { type: 'boolean' },
            check:                                          { type: 'boolean' },
            config:                                         { type: 'string' },
            hook:                                           { type: 'boolean' },
            version:                                        { type: 'boolean' },
            help:                                           { type: 'boolean', short: 'h' },
        },
    })
    const [ Area, Action, ...Paths ] = Positionals

    if (Options.version)
    {
        console.log(`xnd ${Plugin.version} (${Bun.main})`)
        return 0
    }
    if (Options.help || Area !== 'kb' || (Action !== 'verify' && Action !== 'format'))
    {
        console.log(Usage)
        return Options.help ? 0 : 2
    }

    if (Action === 'format' && Options.hook)
    {
        return runHook()
    }

    const ProjectRoot = getGitRoot()
    if (ProjectRoot === null)
    {
        console.error('xnd kb works inside a git repository: run it from the project that holds the bundle')
        return 2
    }

    const { Configuration, Error } = findConfiguration(ProjectRoot, Options.config)
    if (Error !== null)
    {
        console.error(Error)
        return 2
    }

    if (Action === 'verify')
    {
        if (Configuration === null)
        {
            console.error('No _Configuration_/Configuration.yaml found, so the bundle root is unknown: run /xnd:kb-update to install one, or pass --config')
            return 2
        }
        printHeader('🔍 OKF verification')
        return verifyBundle(ProjectRoot, Configuration, Options.trust ?? false, Options.strict ?? false)
    }

    if (Configuration === null)
    {
        console.log('No _Configuration_/Configuration.yaml found: no formatting rules, nothing to change')
        return 0
    }
    printHeader(Options.check ? '🧹 Markdown format check' : '🧹 Markdown format')
    return formatFiles(ProjectRoot, Configuration, Paths, { Check: Options.check ?? false })
}



process.exitCode = await main()
