/**
 * Builds the CLI into one file, `plugins/xnd/bin/xnd`, with its dependencies inlined: a marketplace
 * install copies the plugin folder as it is and runs no build. `Tests/Build.test.ts` fails when the
 * committed file differs from a fresh build, so a stale one cannot be published.
 */

import { chmodSync, writeFileSync } from 'fs'
import { join } from 'path'


export const BinaryPath = join(import.meta.dir, '..', 'plugins', 'xnd', 'bin', 'xnd')



export async function buildCLI(): Promise<string>
{
    const Result = await Bun.build({ entrypoints: [ join(import.meta.dir, 'index.ts') ], target: 'bun' })
    if ( ! Result.success)
    {
        throw new AggregateError(Result.logs, 'xnd build failed')
    }
    return '#!/usr/bin/env bun\n' + await Result.outputs[0].text()
}



if (import.meta.main)
{
    writeFileSync(BinaryPath, await buildCLI())
    chmodSync(BinaryPath, 0o755)
    console.log(`✓ ${BinaryPath}`)
}
