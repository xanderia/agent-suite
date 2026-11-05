/**
 * The committed `plugins/xnd/bin/xnd` is what every install runs: it must be today's source, built.
 */

import { expect, test } from 'bun:test'
import { readFileSync, statSync } from 'fs'

import { BinaryPath, buildCLI } from '../build.ts'


test('plugins/xnd/bin/xnd is a fresh build (run `bun run build` in CLI/)', async () =>
{
    expect(readFileSync(BinaryPath, 'utf-8') === await buildCLI()).toBe(true)
    expect(statSync(BinaryPath).mode & 0o111).toBe(0o111)
})
