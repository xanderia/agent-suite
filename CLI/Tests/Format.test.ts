/**
 * Unit tests for `formatMarkdown`: column wrapping, MDX blocks and the date exceptions, each on a short
 * input whose expected output is spelled out. The fixture tests cover the commands around it.
 */

import { describe, expect, test } from 'bun:test'

import { DefaultRules, formatMarkdown } from '../Commands/Format.ts'


const format = (Content: string, Rules: Partial<Parameters<typeof formatMarkdown>[1]> = {}) => formatMarkdown(Content, { ...DefaultRules, isLog: false, ...Rules }).Content
const wrap = (Content: string, Width: number) => format(Content, { Wrapping: Width })



describe('column wrapping', () =>
{
    test('a paragraph reflows: unwrapped first, then wrapped at the width', () =>
    {
        expect(wrap('aaa bbb\nccc ddd eee fff ggg hhh iii\n', 11)).toBe('aaa bbb ccc\nddd eee fff\nggg hhh iii\n')
    })

    test('list items continue under their content, at every depth', () =>
    {
        expect(wrap('- aaa bbb ccc\n  - ddd eee fff\n1. ggg hhh iii\n', 11)).toBe('- aaa bbb\n  ccc\n  - ddd eee\n    fff\n1. ggg hhh\n   iii\n')
    })

    test('quoted prose keeps its marker on every line, a list inside a quote too', () =>
    {
        expect(wrap('> aaa bbb ccc\n\n> - ddd eee fff\n', 11)).toBe('> aaa bbb\n> ccc\n\n> - ddd eee\n>   fff\n')
    })

    test('code spans, links, images and tags are never broken; a long one gets its own line', () =>
    {
        expect(wrap('a `b c d e` f\n', 5)).toBe('a\n`b c d e`\nf\n')
        expect(wrap('see [the long link](https://example.com/x) now\n', 12)).toBe('see\n[the long link](https://example.com/x)\nnow\n')
        expect(wrap('an ![alt text](a.png) and <span class="x">y</span>\n', 12)).toBe('an\n![alt text](a.png)\nand <span class="x">y</span>\n')                     // a tag may not open a line: HTML block
    })

    test('no line is made to start with a block marker', () =>
    {
        expect(wrap('word word - next\n', 9)).toBe('word word -\nnext\n')
        expect(wrap('see item 1. Then more\n', 8)).toBe('see item 1.\nThen\nmore\n')
        expect(wrap('a long run # of words\n', 10)).toBe('a long run #\nof words\n')
        expect(wrap('quote this > and that\n', 10)).toBe('quote this >\nand that\n')
    })

    test('code, tables, headings, setext headings, HTML, link definitions and hard breaks stay', () =>
    {
        const Kept = [
            '# A heading that is far longer than the width',
            '',
            'A setext heading that is far longer than the width',
            '===',
            '',
            '| a table row that is far longer | than the width |',
            '| --- | --- |',
            '',
            '```',
            'a code line that is far longer than the width',
            '```',
            '',
            '    indented code that is far longer than the width',
            '',
            '<div>',
            'raw HTML content that is far longer than the width',
            '</div>',
            '',
            '[a definition]: https://example.com/a/link/definition/that/is/long',
            '',
            'a line ending in a hard break that is long\\',
            'next',
            '',
        ].join('\n')
        expect(wrap(Kept, 20)).toBe(Kept)
    })

    test('the width counts code points, not bytes or UTF-16 units', () =>
    {
        expect(wrap('äöü äöü äöü\n', 7)).toBe('äöü äöü\näöü\n')
        expect(wrap('🦁🦁 🦁🦁 🦁🦁\n', 5)).toBe('🦁🦁 🦁🦁\n🦁🦁\n')
    })

    test('formatting twice changes nothing', () =>
    {
        const Input = [
            'A paragraph that runs well past the width and has a `code span` and a [link](x.md) - and a dash 1. too.',
            '',
            '- a list item that runs well past the width',
            '  - a nested item that runs well past the width as well',
            '',
            '> a quote that runs well past the width, with > inside it',
            '',
        ].join('\n')
        for (const Width of [ 12, 20, 33, 60 ])
        {
            const Once = wrap(Input, Width)
            expect(wrap(Once, Width)).toBe(Once)
        }
    })

    test('front matter is never touched', () =>
    {
        const Input = '---\ntitle: a title that is far longer than the width allows\n---\n\nshort\n'
        expect(wrap(Input, 20)).toBe(Input)
    })
})



describe('MDX', () =>
{
    test('ESM lines and expressions stay on their own lines under `never`', () =>
    {
        const Input = 'import A from "./a"\nimport B from "./b"\n\n{/* one */}\n{/* two */}\n\nText one\ntext two\n'
        expect(format(Input, { Wrapping: 'never', isMDX: true })).toBe('import A from "./a"\nimport B from "./b"\n\n{/* one */}\n{/* two */}\n\nText one text two\n')
    })

    test('a multi-line expression stays verbatim until its braces balance', () =>
    {
        const Input = '{items.map((item) =>\n  item.name\n)}\n\nText\nmore\n'
        expect(format(Input, { Wrapping: 'never', isMDX: true })).toBe('{items.map((item) =>\n  item.name\n)}\n\nText more\n')
    })

    test('in .md, a `{` line is ordinary text', () =>
    {
        expect(format('Text\n{not mdx}\n', { Wrapping: 'never' })).toBe('Text {not mdx}\n')
    })
})



describe('dates', () =>
{
    const dates = (Content: string, isMDX = false) => format(Content, { DateFormat: 'YYYY.MM.DD', isMDX })

    test('prose dates are rewritten', () =>
    {
        expect(dates('Decided 2026-10-17.\n')).toBe('Decided 2026.10.17.\n')
    })

    test('timestamps with a space before the time stay', () =>
    {
        expect(dates('Logged 2026-05-11 07:33:46 +0200 and 2026-05-12T08:00.\n')).toBe('Logged 2026-05-11 07:33:46 +0200 and 2026-05-12T08:00.\n')
    })

    test('quoted file names stay; other quoted text does not', () =>
    {
        expect(dates('See "Screen Recording 2026-10-23 at 16.12.58.mov" and “Shot 2026-10-24.png”, "decided 2026-10-17".\n'))
            .toBe('See "Screen Recording 2026-10-23 at 16.12.58.mov" and “Shot 2026-10-24.png”, "decided 2026.10.17".\n')
    })

    test('tags with attributes stay, the text between them does not', () =>
    {
        expect(dates('<span title="2026-10-01">on 2026-10-02</span> <if test="x 2026-10-03">\n')).toBe('<span title="2026-10-01">on 2026.10.02</span> <if test="x 2026-10-03">\n')
    })

    test('MDX expressions stay', () =>
    {
        expect(dates('On 2026-10-17 and {props.date ?? "2026-01-01"}.\n', true)).toBe('On 2026.10.17 and {props.date ?? "2026-01-01"}.\n')
    })
})



describe('baseline', () =>
{
    test('without rules, only the final newline changes', () =>
    {
        expect(format('Hard\nwrapped.\n\n\n')).toBe('Hard\nwrapped.\n')
        expect(format('No final newline')).toBe('No final newline\n')
    })
})
