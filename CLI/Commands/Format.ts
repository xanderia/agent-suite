/**
 * Markdown formatter — applies the `formatting` rules of the bundle's Configuration.yaml to every
 * Markdown file in the repository. Every rule is off unless the configuration turns it on, so a
 * repository that sets nothing gets nothing changed.
 *
 * Always, as the one baseline rule: trailing empty lines are dropped and the file ends in one newline.
 *
 * Fixed automatically, all four semantics-preserving:
 *   1. Line wrapping, `formatting.prose.wrapping`: `never` joins hard-wrapped prose into one line per
 *      paragraph, list item or quote paragraph; `preserve` leaves line breaks alone. A line only joins its
 *      predecessor where CommonMark would render the two as one paragraph anyway. A column width reflows
 *      prose: unwrap, then wrap at that many code points, continuation lines indented to the list item's
 *      content and quoted like their first line. Code, tables, headings, HTML, link definitions and
 *      hard-break lines stay as they are; a code span, link, image, autolink or tag is never broken, and no
 *      line is made to start with a block marker (`-`, `1.`, `#`, `>`, …). `.mdx` keeps its line breaks
 *      under a width, since some MDX renderers print a soft break as `<br>`. In `.mdx`, ESM lines
 *      (`import`, `export`) and `{…}` expressions are verbatim under every setting.
 *   2. Bushy tree, `formatting.prose.headings.tree: bushy`: a document whose front matter has a `title` and
 *      whose body hangs from one root `#` gets every heading moved up one level. A root `#` with nothing
 *      beneath it before the next heading only repeats the title and is dropped; one with an intro stays as
 *      the first branch. Heading text, and so every anchor, is unchanged.
 *   3. Heading spacing, `formatting.prose.headings.spacing: <n>`: n empty lines above every `#` and `##`,
 *      one above `##` directly after `#`, one above `###` and deeper, one below every heading.
 *   4. Dates, `naming.dates`: ISO `2026-10-17` in prose becomes that format. Left in ISO, where OKF or a
 *      machine requires it: front matter, `log.md` date headings, code, URLs, tags with their attributes,
 *      MDX expressions, quoted file names (`"Recording 2026-10-23.mov"`), and date-shaped parts of a larger
 *      token (timestamps such as `2026-05-11T07:33` or `2026-05-11 07:33`, versions like
 *      `2026-06-24.dahlia`, paths). `naming.dates_exclude` keeps whole files out, e.g. `**\/log.md`.
 *
 * Reported, never rewritten (restructuring needs judgment):
 *   - `formatting.prose.tables`: tables with more columns or longer cells than its limits;
 *   - `formatting.prose.lists.bold_titles: report`: a bullet that opens with a bold title
 *     (`- **One unit at a time.** …`), a heading in disguise;
 *   - `formatting.prose.headings.case: sentence`: a heading in Title Case. A heuristic that only flags
 *     what proper nouns cannot explain: a capitalized function word after the first (`Is`, `What`,
 *     `Without`), or three plain capitalized words in a row once `proper_nouns` are set aside.
 *
 * Which files: `formatting.scope`, `repository` (the default: every Markdown file git lists) or `bundle`
 * (only `layout.root`, minus the hard floor), both minus the ignore strategy (Files.ts),
 * `formatting.exclude` and the immutable, generated and vendored zones. `formatting.prose.wrapping_exclude`
 * and `naming.dates_exclude` keep files away from that one rule only.
 *
 * Runs as `xnd kb format [paths..] [--check]`, and as the plugin's PostToolUse hook
 * (`xnd kb format --hook`), which formats the edited file silently and exits 2 with the bold-title and
 * heading-case findings on stderr, so the agent fixes them in the file it edited. Table findings stay out
 * of the hook: they would nag on every edit of an older file. A configuration value the formatter cannot
 * honour stops `xnd kb format`; the hook skips that one rule and applies the rest, and `xnd kb verify`
 * reports the value.
 */

import chalk from 'chalk'
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

import { type Configuration, getList, getZoneGlobs } from '../Config.ts'
import { listMarkdown, readIgnoreList, type Scope } from '../Files.ts'


type Finding =
{
    File:                                                   string
    Line:                                                   number
    Kind:                                                   'table' | 'tree' | 'bold-title' | 'heading-case'
    Message:                                                string
}

type FormatResult =
{
    Content:                                                string
    Findings:                                               Omit<Finding, 'File'>[]
}

/**
 * The `formatting.prose` rules and `naming.dates`. The defaults change nothing.
 */
export type ProseRules =
{
    Wrapping:                                               'never' | 'preserve' | number       // `wrapping`: a number is the column width
    Tree:                                                   'bushy' | 'preserve'                // `headings.tree`
    HeadingSpacing:                                         number | null                       // `headings.spacing`: empty lines above `#` and `##`; null preserves
    HeadingCase:                                            'sentence' | 'preserve'             // `headings.case`
    ProperNouns:                                            string[]                            // `headings.proper_nouns`: capitalized names `sentence` never reports
    BoldTitles:                                             'report' | 'allow'                  // `lists.bold_titles`
    Tables:                                                 { MaxColumns: number, MaxWordsPerCell: number } | null   // `tables`; null reports none
    DateFormat:                                             string | null                       // `naming.dates`, e.g. `YYYY.MM.DD`; null leaves dates alone
}

type FormatOptions = ProseRules &
{
    isLog:                                                  boolean                             // a `log.md`, whose date headings OKF fixes as ISO
    isMDX?:                                                 boolean                             // an `.mdx`: ESM lines and `{…}` expressions are verbatim
}

type FormatConfig =
{
    Scope:                                                  Scope                               // `formatting.scope`
    Excluded:                                               Bun.Glob[]
    WrappingExcluded:                                       Bun.Glob[]                          // `formatting.prose.wrapping_exclude`
    DatesExcluded:                                          Bun.Glob[]                          // `naming.dates_exclude`
    IgnorePatterns:                                         string[] | null                     // `zones.ignore: file`
    Rules:                                                  ProseRules
    Error:                                                  string | null                       // a setting this formatter cannot honour
}


export const DefaultRules: ProseRules =
{
    Wrapping:                                               'preserve',
    Tree:                                                   'preserve',
    HeadingSpacing:                                         null,
    HeadingCase:                                            'preserve',
    ProperNouns:                                            [],
    BoldTitles:                                             'allow',
    Tables:                                                 null,
    DateFormat:                                             null,
}


const _Module_ =
{
    Config:
    {
        HeadingMaxCapitalRun:                               3,
        HeadingFunctionWords:                               new Set(("An The And But Or Nor For So Yet As At By In Of On To Up Is Are Was Were Be Been Am Not No Do Does Did " +
                                                                    "Has Have Had Can Could May Might Must Shall Should Will Would What How Why When Where Who Which This That " +
                                                                    "These Those It Its Your Our Their We You They All Any Each Every Both Some Such Only Also Just Even Still " +
                                                                    "Very More Most Much Many Few Other Another Same Before After During Without Within Between Against Across " +
                                                                    "Through Into Onto Upon From With About Above Below Over Under Per Via Than Then There Here Once Again " +
                                                                    "Always Never Nothing Something Everything Else Exactly Really Actually Already Instead Rather Whether " +
                                                                    "While Until Unless Because Since If Though Although").split(' ')),
    },

    Patterns:
    {
        Heading:                                            /^ {0,3}(#{1,6})(\s+.*|\s*)$/,
        Fence:                                              /^\s*(`{3,}|~{3,})/,
        ListItem:                                           /^\s*([-*+]|\d{1,9}[.)])(\s+|$)/,
        Blockquote:                                         /^\s*>/,
        Table:                                              /^\s*\|/,
        BoldTitleBullet:                                    /^\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[^\]]+\]\s+)?\*\*[^*]*?(?:[.!?]\*\*|\*\*\s*(?:—|–|,(?!\s*\*\*)))/,   // `- **Title.** …`, `- **Title** — …`; not `- **Key**: …` or `- **A**, **B**`
        HTML:                                               /^\s*<[!/?a-zA-Z]/,
        ThematicBreak:                                      /^ {0,3}([-*_])(\s*\1){2,}\s*$/,
        SetextUnderline:                                    /^ {0,3}(=+|-+)\s*$/,
        LinkDefinition:                                     /^\s*\[[^\]]+\]:\s/,
        HardBreak:                                          /( {2,}|\\|<br\s*\/?>)$/,
        ISODate:                                            /(?<![\w./#@:-])(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\w-]|\.\w|:\d|[ \t]+\d{1,2}:\d{2})/g,
        InlineVerbatim:                                     /(`+)[\s\S]*?\1|\]\((?:[^()]|\([^()]*\))*\)|<!--.*?-->|<[A-Za-z\/!][^>]*>|https?:\/\/[^\s)>\]]+|"[^"\n]*\.[A-Za-z0-9]{1,5}"|“[^”\n]*\.[A-Za-z0-9]{1,5}”/g,   // code span, link target, comment, tag or autolink, bare URL, quoted file name
        MDXExpression:                                      /\{[^{}\n]*\}/g,
        MDXBlock:                                           /^(?:(?:import|export)\s|\s*\{)/,
        WrapGroup:                                          /(`+)[\s\S]*?\1|!?\[(?:[^\[\]]|\[[^\]]*\])*\](?:\((?:[^()]|\([^()]*\))*\)|\[[^\]]*\])?|<[^>\n]+>|\{[^{}\n]*\}/g,   // never broken: code span, link or image, autolink or tag, MDX expression
    },
}




/**
 * Lines that must pass through untouched: fenced code (fences included) and multi-line HTML comments; in
 * `.mdx` also ESM (`import` / `export` after an empty line, up to the next empty line) and `{…}` expressions
 * (from a line that opens with `{` until its braces balance).
 */
function getVerbatimMask(Lines: string[], isMDX: boolean = false): boolean[]
{
    const Mask: boolean[] = new Array(Lines.length).fill(false)
    let FenceMarker: string | null = null
    let isInComment = false
    let isInESM = false
    let BraceDepth = 0
    const countBraces = (Text: string) => (Text.match(/\{/g)?.length ?? 0) - (Text.match(/\}/g)?.length ?? 0)

    for (let Index = 0; Index < Lines.length; Index++)
    {
        const Line = Lines[Index].replace(/^(\s*>)+/, '')                                         // fences may sit inside a blockquote

        if (isInESM)
        {
            isInESM = Line.trim() !== ''
            Mask[Index] = isInESM
            continue
        }
        if (BraceDepth > 0)
        {
            Mask[Index] = true
            BraceDepth += countBraces(Line)
            continue
        }

        if (FenceMarker !== null)
        {
            Mask[Index] = true
            const Close = Line.match(/^\s*(`{3,}|~{3,})\s*$/)
            if (Close && Close[1][0] === FenceMarker[0] && Close[1].length >= FenceMarker.length)
            {
                FenceMarker = null
            }
            continue
        }

        if (isInComment)
        {
            Mask[Index] = true
            if (Line.includes('-->'))
            {
                isInComment = false
            }
            continue
        }

        const Open = Line.match(_Module_.Patterns.Fence)
        if (Open)
        {
            Mask[Index] = true
            FenceMarker = Open[1]
            continue
        }

        if (/^\s*<!--/.test(Line) && ! Line.includes('-->'))
        {
            Mask[Index] = true
            isInComment = true
            continue
        }

        if (isMDX && /^(import|export)\s/.test(Lines[Index]) && (Index === 0 || Lines[Index - 1].trim() === ''))
        {
            Mask[Index] = true
            isInESM = true
        }
        else if (isMDX && /^\s*\{/.test(Line))
        {
            Mask[Index] = true
            BraceDepth = Math.max(0, countBraces(Line))
        }
    }

    return Mask
}




function getHeadingLevel(Line: string): number
{
    const Match = Line.match(_Module_.Patterns.Heading)
    return Match ? Match[1].length : 0
}




/**
 * True for a line that opens its own block and therefore never continues the paragraph above it.
 */
function isBlockStart(Text: string): boolean
{
    const P = _Module_.Patterns

    return P.Heading.test(Text)
        || P.Fence.test(Text)
        || P.ListItem.test(Text)
        || P.Blockquote.test(Text)
        || P.Table.test(Text)
        || P.HTML.test(Text)
        || P.ThematicBreak.test(Text)
        || P.SetextUnderline.test(Text)
        || P.LinkDefinition.test(Text)
}




/**
 * True for a line after which nothing may be appended: it ends its block by its nature or by a hard break.
 */
function isBlockEnd(Text: string): boolean
{
    const P = _Module_.Patterns

    return P.Heading.test(Text)
        || P.Table.test(Text)
        || P.HTML.test(Text)
        || P.ThematicBreak.test(Text)
        || P.SetextUnderline.test(Text)
        || P.LinkDefinition.test(Text)
        || P.HardBreak.test(Text)
}




function getIndent(Line: string): number
{
    return (Line.match(/^[ \t]*/)?.[0] ?? '').replace(/\t/g, '    ').length
}




/**
 * Rule 1 — join hard-wrapped lines. Inside a blockquote both lines must be quoted and the `>` of the
 * continuation is dropped; a list item's indented continuation lines join the item. Indented code
 * blocks (four spaces after a blank line, outside a list) stay verbatim. `isProse` marks the output lines
 * that went through the joining logic: the only lines a column width may reflow.
 */
function unwrapLines(Lines: string[], isMDX: boolean = false): { Lines: string[], isProse: boolean[] }
{
    const Mask = getVerbatimMask(Lines, isMDX)
    const Output: string[] = []
    const isProse: boolean[] = []
    let isLastJoinable = false
    let isInIndentedCode = false
    let isInTable = false

    for (let Index = 0; Index < Lines.length; Index++)
    {
        const Line = Lines[Index]

        if (Mask[Index] || Line.trim() === '')
        {
            Output.push(Line)
            isProse.push(false)
            isLastJoinable = false
            isInIndentedCode = isInIndentedCode && ! Mask[Index]
            isInTable = false
            continue
        }

        if (_Module_.Patterns.Table.test(Line))
        {
            isInTable = true
        }
        else if (isInTable)
        {
            Output.push(Line)                                                                       // glued to a table: GFM renders it as a row; reported, not joined
            isProse.push(false)
            isLastJoinable = false
            continue
        }

        const Indent = getIndent(Line)
        if (isInIndentedCode && Indent >= 4)
        {
            Output.push(Line)
            isProse.push(false)
            continue
        }
        isInIndentedCode = false

        const isAfterBlank = Output.length === 0 || Output[Output.length - 1].trim() === ''
        const LastContent = [ ...Output ].reverse().find((Text) => Text.trim() !== '') ?? ''
        const isInList = _Module_.Patterns.ListItem.test(LastContent) || getIndent(LastContent) >= 2
        if (isAfterBlank && Indent >= 4 && ! isInList)
        {
            Output.push(Line)
            isProse.push(false)
            isInIndentedCode = true
            isLastJoinable = false
            continue
        }

        const Previous = Output[Output.length - 1] ?? ''
        const isPreviousQuote = _Module_.Patterns.Blockquote.test(Previous)
        const isQuote = _Module_.Patterns.Blockquote.test(Line)
        const PreviousContent = isPreviousQuote ? Previous.replace(/^\s*>\s?/, '') : Previous
        const Content = isQuote ? Line.replace(/^\s*>\s?/, '') : Line

        const isOverIndented = ! _Module_.Patterns.ListItem.test(PreviousContent) && getIndent(Content) >= getIndent(PreviousContent) + 4

        const isJoinable = isLastJoinable
            && isPreviousQuote === isQuote
            && PreviousContent.trim() !== ''
            && Content.trim() !== ''
            && ! isOverIndented
            && ! isBlockEnd(PreviousContent)
            && ! isBlockStart(Content)

        if (isJoinable)
        {
            Output[Output.length - 1] = Previous.replace(/\s+$/, '') + ' ' + Content.trim()
        }
        else
        {
            Output.push(Line)
            isProse.push(true)
        }

        isLastJoinable = true
    }

    return { Lines: Output, isProse }
}




/**
 * The words of one line of prose, split at whitespace except inside a code span, a link or image, an
 * autolink or tag, or an MDX expression, each of which stays one token.
 */
function getWrapTokens(Text: string): string[]
{
    const Groups = [ ...Text.matchAll(_Module_.Patterns.WrapGroup) ].map((Match) => [ Match.index, Match.index + Match[0].length ])
    const Tokens: string[] = []
    let Current = ''
    let Group = 0

    for (let Index = 0; Index < Text.length; Index++)
    {
        while (Group < Groups.length && Groups[Group][1] <= Index)
        {
            Group++
        }
        const isInGroup = Group < Groups.length && Groups[Group][0] <= Index
        if ( ! isInGroup && /\s/.test(Text[Index]))
        {
            if (Current !== '')
            {
                Tokens.push(Current)
            }
            Current = ''
            continue
        }
        Current += Text[Index]
    }
    if (Current !== '')
    {
        Tokens.push(Current)
    }

    return Tokens
}




function getWidth(Text: string): number
{
    return [ ...Text ].length                                                                       // code points, not UTF-16 units
}




/**
 * Rule 1 with a column width — wrap each prose line that is too long. Runs on unwrapped lines, so a
 * paragraph is one line here. A break is skipped wherever the new line would open a block (a list marker,
 * `#`, `>`, a table pipe, a tag) or the line before it would end in a hard break; the line then runs long
 * instead. Both conditions are exactly what keeps the unwrap rule joining the lines again, so formatting
 * twice changes nothing.
 */
function wrapLines(Lines: string[], isProse: boolean[], Width: number, isMDX: boolean): string[]
{
    const P = _Module_.Patterns
    const Output: string[] = []
    let isInHTMLBlock = false

    for (let Index = 0; Index < Lines.length; Index++)
    {
        const Line = Lines[Index]
        if (Line.trim() === '')
        {
            isInHTMLBlock = false
            Output.push(Line)
            continue
        }

        const Quote = Line.match(/^(?:\s*>\s?)+/)?.[0] ?? ''
        const Body = Line.slice(Quote.length)
        isInHTMLBlock = isInHTMLBlock || P.HTML.test(Body)                                         // an HTML block runs to the next empty line

        const Next = Lines[Index + 1] ?? ''
        const isKept = ! isProse[Index]
            || isInHTMLBlock
            || getWidth(Line) <= Width
            || P.Heading.test(Body)
            || P.Table.test(Body)
            || P.ThematicBreak.test(Body)
            || P.SetextUnderline.test(Body)
            || P.LinkDefinition.test(Body)
            || P.Fence.test(Body)
            || P.HardBreak.test(Line)
            || (isMDX && P.MDXBlock.test(Body))
            || (P.SetextUnderline.test(Next) && ! P.ListItem.test(Body))                            // the text of a setext heading

        if (isKept)
        {
            Output.push(Line)
            continue
        }

        const Marker = Body.match(/^\s*(?:[-*+]|\d{1,9}[.)])\s+/)?.[0] ?? Body.match(/^\s*/)?.[0] ?? ''
        const Continuation = Quote + ' '.repeat(getWidth(Marker))
        const Tokens = getWrapTokens(Body.slice(Marker.length))
        let Current = Quote + Marker + (Tokens[0] ?? '')

        for (let Position = 1; Position < Tokens.length; Position++)
        {
            const Token = Tokens[Position]
            if (getWidth(Current) + 1 + getWidth(Token) <= Width)
            {
                Current += ' ' + Token
                continue
            }

            const Start = Token + (Position + 1 < Tokens.length ? ' ' + Tokens[Position + 1] : '')
            const isUnsafe = isBlockStart(Start) || P.HardBreak.test(Current) || (isMDX && P.MDXBlock.test(Start))
            if (isUnsafe)
            {
                Current += ' ' + Token
                continue
            }

            Output.push(Current)
            Current = Continuation + Token
        }
        Output.push(Current)
    }

    return Output
}




function normalizeTitle(Text: string): string
{
    return Text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}




/**
 * Rule 2 — bushy tree. Only for documents with a front matter `title` (so `index.md`, `log.md`,
 * READMEs and changelogs, whose heading levels are part of their format, are never touched), and only
 * when the lone `#` is that title. A lone `#` that is something else is a judgment call: reported.
 * Requiring the title match also keeps the rule idempotent: a second run finds nothing to promote.
 */
function promoteHeadings(Lines: string[], Title: string, isMDX: boolean): { Lines: string[], Note: string | null }
{
    const Unchanged = { Lines, Note: null }
    const Mask = getVerbatimMask(Lines, isMDX)
    const Headings: { Index: number, Level: number }[] = []

    for (let Index = 0; Index < Lines.length; Index++)
    {
        const Level = Mask[Index] ? 0 : getHeadingLevel(Lines[Index])
        if (Level > 0)
        {
            Headings.push({ Index, Level })
        }
    }

    const Roots = Headings.filter((Heading) => Heading.Level === 1)
    if (Roots.length > 1 || Headings.length < 2)
    {
        return Unchanged                                                                            // already bushy, or nothing to branch
    }

    let Root: { Index: number, Level: number } | null = null
    let Rest = Headings
    if (Roots.length === 1)
    {
        const RootText = Lines[Roots[0].Index].replace(/^\s*#+\s*/, '')
        const A = normalizeTitle(RootText)
        const B = normalizeTitle(Title)
        const isFirstLine = Lines.slice(0, Roots[0].Index).every((Line) => Line.trim() === '')
        const isTitle = isFirstLine || (A !== '' && B !== '' && (A.includes(B) || B.includes(A)))
        if (Headings[0].Level !== 1 || ! isTitle)
        {
            return { Lines, Note: `only one \`#\` heading ("${RootText}"): restructure into a bushy tree by hand` }
        }
        Root = Headings[0]
        Rest = Headings.slice(1)
    }

    const MinLevel = Math.min(...Rest.map((Heading) => Heading.Level))
    const Shift = MinLevel - 1
    if (Shift < 1)
    {
        return Unchanged
    }

    // The result must have at least two `#` branches; otherwise it is still a single-root tree, and a
    // second run would promote again. Only a human can split such a document sensibly.
    const hasRootIntro = Root !== null && Lines.slice(Root.Index + 1, Rest[0].Index).some((Line) => Line.trim() !== '')
    const ResultRoots = (hasRootIntro ? 1 : 0) + Rest.filter((Heading) => Heading.Level === MinLevel).length
    if (ResultRoots < 2)
    {
        const RootText = Root !== null ? Lines[Root.Index].replace(/^\s*#+\s*/, '') : Lines[Rest[0].Index].replace(/^\s*#+\s*/, '')
        return { Lines, Note: `only one top-level branch ("${RootText}"): restructure into a bushy tree by hand` }
    }

    const Output = [ ...Lines ]
    for (const Heading of Rest)
    {
        Output[Heading.Index] = Output[Heading.Index].replace(/^( {0,3})#+/, (_Match, Indent) => Indent + '#'.repeat(Heading.Level - Shift))
    }

    if (Root !== null)
    {
        const NextIndex = Rest[0].Index
        const hasIntro = Output.slice(Root.Index + 1, NextIndex).some((Line) => Line.trim() !== '')
        if ( ! hasIntro)
        {
            Output.splice(Root.Index, NextIndex - Root.Index)                                      // the title lives in the front matter
        }
    }

    return { Lines: Output, Note: null }
}




/**
 * Rule 3 — heading spacing: `Spacing` empty lines above `#` and `##`. Blank lines elsewhere are left alone.
 */
function spaceHeadings(Lines: string[], hasFrontMatter: boolean, Spacing: number, isMDX: boolean): string[]
{
    const Mask = getVerbatimMask(Lines, isMDX)
    const Output: string[] = []
    let PreviousContentLine: string | null = null

    for (let Index = 0; Index < Lines.length; Index++)
    {
        const Line = Lines[Index]
        const Level = Mask[Index] ? 0 : getHeadingLevel(Line)

        if (Level === 0)
        {
            Output.push(Line)
            if (Line.trim() !== '')
            {
                PreviousContentLine = Line
            }
            continue
        }

        while (Output.length > 0 && Output[Output.length - 1].trim() === '')
        {
            Output.pop()
        }

        let BlanksAbove = Level <= 2 ? Spacing : 1
        if (Level === 2 && PreviousContentLine !== null && ! Mask[Index] && getHeadingLevel(PreviousContentLine) === 1)
        {
            BlanksAbove = 1                                                                         // `##` directly under its `#` reads as one block
        }
        if (Output.length === 0 && ! hasFrontMatter)
        {
            BlanksAbove = 0                                                                         // first line of the file
        }

        for (let Count = 0; Count < BlanksAbove; Count++)
        {
            Output.push('')
        }
        Output.push(Line)
        PreviousContentLine = Line

        let Next = Index + 1
        while (Next < Lines.length && Lines[Next].trim() === '')
        {
            Next++
        }
        if (Next < Lines.length && (Mask[Next] || getHeadingLevel(Lines[Next]) === 0))
        {
            Output.push('')                                                                         // one blank below; a following heading brings its own
        }
        Index = Next - 1
    }

    return Output
}




/**
 * Rule 4 — dates. Only ISO dates that stand alone in prose are rewritten; see the header for what
 * stays ISO. Indented code is skipped the way rule 1 recognises it.
 */
function formatDates(Lines: string[], Options: FormatOptions): string[]
{
    if (Options.DateFormat === null || Options.DateFormat === 'YYYY-MM-DD')
    {
        return Lines
    }

    const Format = Options.DateFormat
    const Mask = getVerbatimMask(Lines, Options.isMDX)
    const Output = [ ...Lines ]
    let isInIndentedCode = false
    let LastContent = ''

    const rewriteProse = (Text: string) => Text.replace(_Module_.Patterns.ISODate, (_Match, Year, Month, Day) => Format.replace('YYYY', Year).replace('MM', Month).replace('DD', Day))

    for (let Index = 0; Index < Lines.length; Index++)
    {
        const Line = Lines[Index]

        if (Mask[Index])
        {
            isInIndentedCode = false
            continue
        }
        if (Line.trim() === '')
        {
            continue
        }

        const Indent = getIndent(Line)
        const isAfterBlank = Index === 0 || Lines[Index - 1].trim() === ''
        const isInList = _Module_.Patterns.ListItem.test(LastContent) || getIndent(LastContent) >= 2
        isInIndentedCode = Indent >= 4 && (isInIndentedCode || (isAfterBlank && ! isInList))
        LastContent = Line

        if (isInIndentedCode || (Options.isLog && getHeadingLevel(Line) > 0))
        {
            continue
        }

        let Result = ''
        let Position = 0
        const Verbatim = [ ...Line.matchAll(_Module_.Patterns.InlineVerbatim), ...(Options.isMDX ? Line.matchAll(_Module_.Patterns.MDXExpression) : []) ].sort((A, B) => A.index - B.index)
        for (const Match of Verbatim)
        {
            if (Match.index < Position)
            {
                continue                                                                            // inside a span already kept
            }
            Result += rewriteProse(Line.slice(Position, Match.index)) + Match[0]
            Position = Match.index + Match[0].length
        }
        Output[Index] = Result + rewriteProse(Line.slice(Position))
    }

    return Output
}




function findWideTables(Lines: string[], LineOffset: number, Limits: { MaxColumns: number, MaxWordsPerCell: number }, isMDX: boolean): Omit<Finding, 'File'>[]
{
    const Mask = getVerbatimMask(Lines, isMDX)
    const Findings: Omit<Finding, 'File'>[] = []
    const getCells = (Row: string) => Row.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((Cell) => Cell.trim())

    for (let Index = 0; Index < Lines.length; Index++)
    {
        if (Mask[Index] || ! _Module_.Patterns.Table.test(Lines[Index]) || (Index > 0 && _Module_.Patterns.Table.test(Lines[Index - 1]) && ! Mask[Index - 1]))
        {
            continue                                                                                // only look at the first row of each table
        }

        let End = Index
        while (End + 1 < Lines.length && ! Mask[End + 1] && _Module_.Patterns.Table.test(Lines[End + 1]))
        {
            End++
        }

        const Rows = Lines.slice(Index, End + 1).filter((Row) => ! /^\s*\|?\s*:?-{3,}/.test(Row))
        const Columns = getCells(Rows[0]).length
        const LongestCell = Math.max(0, ...Rows.flatMap(getCells).map((Cell) => Cell.replace(/[`*_]/g, '').split(/\s+/).filter(Boolean).length))
        const Reasons: string[] = []

        if (Columns > Limits.MaxColumns)
        {
            Reasons.push(`${Columns} columns`)
        }
        if (LongestCell > Limits.MaxWordsPerCell)
        {
            Reasons.push(`a cell with ${LongestCell} words`)
        }
        if (Reasons.length > 0)
        {
            Findings.push({ Line: Index + 1 + LineOffset, Kind: 'table', Message: `table with ${Reasons.join(' and ')}: use headings or a \`- **Key**: …\` list` })
        }

        let After = End + 1
        while (After < Lines.length && ! Mask[After] && Lines[After].trim() !== '' && ! _Module_.Patterns.Table.test(Lines[After]))
        {
            After++
        }
        if (After > End + 1)
        {
            Findings.push({ Line: End + 2 + LineOffset, Kind: 'table', Message: 'text glued to the table above renders as table rows: add an empty line before it' })
        }

        Index = End
    }

    return Findings
}




/**
 * Bullets that open with a bold title, and headings in Title Case (see the file header), each if its rule asks.
 */
function findHeadingStyle(Lines: string[], LineOffset: number, Rules: ProseRules, isMDX: boolean): Omit<Finding, 'File'>[]
{
    const Mask = getVerbatimMask(Lines, isMDX)
    const Findings: Omit<Finding, 'File'>[] = []

    for (let Index = 0; Index < Lines.length; Index++)
    {
        if (Mask[Index])
        {
            continue
        }
        if (Rules.BoldTitles === 'report' && _Module_.Patterns.BoldTitleBullet.test(Lines[Index]))
        {
            Findings.push({ Line: Index + 1 + LineOffset, Kind: 'bold-title', Message: 'bullet opens with a bold title: make the title a heading and the text its paragraph; bold only for `- **Key**: value`' })
        }
        if (Rules.HeadingCase === 'sentence' && getHeadingLevel(Lines[Index]) > 0 && isTitleCase(Lines[Index].replace(/^\s*#+\s*/, ''), Rules.ProperNouns))
        {
            Findings.push({ Line: Index + 1 + LineOffset, Kind: 'heading-case', Message: 'heading looks like Title Case: use sentence case, keep proper nouns' })
        }
    }

    return Findings
}



function isTitleCase(Text: string, ProperNouns: string[]): boolean
{
    let Plain = Text.replace(/`[^`]*`|\[[^\]]*\]\([^)]*\)|"[^"]*"|“[^”]*”/g, ' ')                   // code, links and quotes are names
    for (const Name of ProperNouns)
    {
        Plain = Plain.split(Name).join(' ')
    }

    for (const Clause of Plain.split(/[:,—–→(·]|\s-\s|[.?!]\s/))                                    // each clause starts a new sentence
    {
        const Words = Clause.split(/\s+/).map((Word) => Word.replace(/^[^A-Za-z]+|[^A-Za-z'’]+$/g, '')).filter(Boolean)
        let Run = 0
        for (const Word of Words.slice(1))
        {
            if (_Module_.Config.HeadingFunctionWords.has(Word))
            {
                return true
            }
            Run = /^[A-Z][a-z'’]+$/.test(Word) ? Run + 1 : 0
            if (Run >= _Module_.Config.HeadingMaxCapitalRun)
            {
                return true
            }
        }
    }

    return false
}




/**
 * Format one Markdown document. Pure: the same input always gives the same output, and formatting
 * an already formatted document changes nothing.
 */
export function formatMarkdown(Content: string, Options: FormatOptions = { ...DefaultRules, isLog: false }): FormatResult
{
    const Match = Content.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/)
    const FrontMatter = Match ? Match[0] : ''
    const Title = (FrontMatter.match(/^title:\s*["']?(.*?)["']?\s*$/m)?.[1] ?? '').trim()
    let TreeNote: string | null = null

    const isMDX = Options.isMDX ?? false
    let Lines = Content.slice(FrontMatter.length).split('\n')
    if (Options.Wrapping !== 'preserve')
    {
        Lines = unwrapLines(Lines, isMDX).Lines
    }
    if (Options.Tree === 'bushy' && Title !== '')
    {
        const Promoted = promoteHeadings(Lines, Title, isMDX)
        Lines = Promoted.Lines
        TreeNote = Promoted.Note
    }
    if (Options.HeadingSpacing !== null)
    {
        Lines = spaceHeadings(Lines, FrontMatter !== '', Options.HeadingSpacing, isMDX)
    }
    Lines = formatDates(Lines, Options)
    if (typeof Options.Wrapping === 'number')
    {
        const Unwrapped = unwrapLines(Lines, isMDX)                                                 // a no-op join that marks the prose lines
        Lines = wrapLines(Unwrapped.Lines, Unwrapped.isProse, Options.Wrapping, isMDX)
    }

    while (Lines.length > 0 && Lines[Lines.length - 1].trim() === '')
    {
        Lines.pop()
    }

    const FrontMatterLineCount = FrontMatter === '' ? 0 : FrontMatter.replace(/\n$/, '').split('\n').length
    const Findings = [ ...(Options.Tables ? findWideTables(Lines, FrontMatterLineCount, Options.Tables, isMDX) : []), ...findHeadingStyle(Lines, FrontMatterLineCount, Options, isMDX) ]
    if (TreeNote !== null)
    {
        Findings.unshift({ Line: FrontMatterLineCount + 1, Kind: 'tree', Message: TreeNote })
    }

    return {
        Content:                                            FrontMatter + Lines.join('\n') + '\n',
        Findings,
    }
}




/**
 * What Configuration.yaml decides for the formatter: which files (`formatting.scope`, the ignore strategy),
 * the paths never formatted (`formatting.exclude`, relative to the repository, and the bundle's immutable,
 * generated and vendored zones), the per-rule exclusions and the prose rules. Every value is checked before
 * any file is read; one the formatter cannot honour is reported in `Error`, and its rule keeps its default.
 * `xnd kb verify` reads the same function, so it reports what the formatter would refuse.
 */
export function readFormatConfig(ProjectRoot: string, Configuration: Configuration): FormatConfig
{
    const Rules: ProseRules = { ...DefaultRules }
    const Formatting: Record<string, any> = Configuration.Raw['formatting'] ?? {}
    const Prose: Record<string, any> = Formatting['prose'] ?? {}
    const Problems: string[] = []
    const isSet = (Value: unknown) => Value !== undefined && Value !== null

    const readChoice = <T extends string>(Key: string, Value: unknown, Choices: T[], Fallback: T): T =>
    {
        if ( ! isSet(Value))
        {
            return Fallback
        }
        if ( ! Choices.includes(Value as T))
        {
            Problems.push(`${Key} is \`${Value}\`; expected ${Choices.map((Choice) => `\`${Choice}\``).join(' or ')}, in ${Configuration.Path}`)
            return Fallback
        }
        return Value as T
    }
    const isCount = (Value: unknown) => typeof Value === 'number' && Number.isInteger(Value) && Value >= 0

    const Scope = readChoice<Scope>('formatting.scope', Formatting['scope'], [ 'repository', 'bundle' ], 'repository')

    if (typeof Prose['wrapping'] === 'number')
    {
        if (Number.isInteger(Prose['wrapping']) && Prose['wrapping'] > 0)
        {
            Rules.Wrapping = Prose['wrapping']
        }
        else
        {
            Problems.push(`formatting.prose.wrapping is ${Prose['wrapping']}; a column width is a whole number above 0, in ${Configuration.Path}`)
        }
    }
    else
    {
        Rules.Wrapping = readChoice<'never' | 'preserve'>('formatting.prose.wrapping', Prose['wrapping'], [ 'never', 'preserve' ], 'preserve')
    }

    const Headings: Record<string, any> = Prose['headings'] ?? {}
    Rules.Tree = readChoice('formatting.prose.headings.tree', Headings['tree'], [ 'bushy', 'preserve' ], Rules.Tree)
    Rules.HeadingCase = readChoice('formatting.prose.headings.case', Headings['case'], [ 'sentence', 'preserve' ], Rules.HeadingCase)
    Rules.ProperNouns = getList(Headings['proper_nouns'])
    if (isCount(Headings['spacing']))
    {
        Rules.HeadingSpacing = Headings['spacing']
    }
    else if (isSet(Headings['spacing']) && Headings['spacing'] !== 'preserve')
    {
        Problems.push(`formatting.prose.headings.spacing is \`${Headings['spacing']}\`; expected a number of empty lines or \`preserve\`, in ${Configuration.Path}`)
    }

    Rules.BoldTitles = readChoice('formatting.prose.lists.bold_titles', Prose['lists']?.['bold_titles'], [ 'report', 'allow' ], Rules.BoldTitles)

    const Tables: Record<string, any> | undefined = Prose['tables']
    if (isSet(Tables))
    {
        if (isCount(Tables['max_columns']) && isCount(Tables['max_words_per_cell']))
        {
            Rules.Tables = { MaxColumns: Tables['max_columns'], MaxWordsPerCell: Tables['max_words_per_cell'] }
        }
        else
        {
            Problems.push(`formatting.prose.tables needs \`max_columns\` and \`max_words_per_cell\` as numbers, or no key at all, in ${Configuration.Path}`)
        }
    }

    Rules.DateFormat = typeof Configuration.Raw['naming']?.['dates'] === 'string' ? Configuration.Raw['naming']['dates'] : null

    const Ignore = readIgnoreList(ProjectRoot, Configuration)
    if (Ignore.Error !== null)
    {
        Problems.push(Ignore.Error)
    }

    const toGlobs = (Value: unknown) => getList(Value).map((Pattern) => new Bun.Glob(Pattern))

    return {
        Scope,
        Excluded:                                           [ ...toGlobs(Formatting['exclude']), ...getZoneGlobs(Configuration, 'immutable'), ...getZoneGlobs(Configuration, 'generated'), ...getZoneGlobs(Configuration, 'vendored') ],
        WrappingExcluded:                                   toGlobs(Prose['wrapping_exclude']),
        DatesExcluded:                                      toGlobs(Configuration.Raw['naming']?.['dates_exclude']),
        IgnorePatterns:                                     Ignore.Patterns,
        Rules,
        Error:                                              Problems.length > 0 ? Problems.join('\n') : null,
    }
}




/**
 * Format files in place, or with `Check` only report what would change. Returns the process exit code:
 * 1 when `Check` finds a file that is not formatted, else 0. Findings never fail the run, except in
 * `Hook` mode: there bold-title and heading-case findings go to stderr with exit code 2, which Claude Code
 * hands to the agent. A setting in Configuration.yaml it cannot honour stops the run before any file is
 * touched, also with exit code 2; the hook instead applies every other rule and leaves the report to
 * `xnd kb verify`, so one bad value does not fail every edit in every session.
 */
export function formatFiles(ProjectRoot: string, Configuration: Configuration, Paths: string[], Options: { Check?: boolean, Hook?: boolean } = {}): number
{
    const c = chalk
    const Config = readFormatConfig(ProjectRoot, Configuration)
    if (Config.Error !== null && ! Options.Hook)
    {
        console.error(Config.Error)
        return 2
    }
    const Listing = listMarkdown(ProjectRoot, Configuration, Config.Scope, Config.IgnorePatterns, Paths)
    const Targets = [ ...Listing.Files, ...Listing.Ignored ]

    const Changed: string[] = []
    const Skipped: string[] = [ ...Listing.Ignored ]
    const Findings: Finding[] = []

    for (const File of Listing.Files)
    {
        if (Config.Excluded.some((Glob) => Glob.match(File)))
        {
            Skipped.push(File)
            continue
        }

        const isMDX = /\.mdx$/i.test(File)
        const Rules: FormatOptions = { ...Config.Rules, isLog: /(^|\/)log\.md$/.test(File), isMDX }
        if (Config.WrappingExcluded.some((Glob) => Glob.match(File)) || (isMDX && typeof Rules.Wrapping === 'number'))
        {
            Rules.Wrapping = 'preserve'                                                             // MDX keeps its line breaks under a width (see the header)
        }
        if (Config.DatesExcluded.some((Glob) => Glob.match(File)))
        {
            Rules.DateFormat = null
        }

        const Original = readFileSync(join(ProjectRoot, File), 'utf-8')
        const Result = formatMarkdown(Original, Rules)
        const isChangeLog = /(^|\/)(log|CHANGELOG)\.md$/.test(File)                                  // entries are bullets by format
        Findings.push(...Result.Findings.filter((Item) => ! (isChangeLog && Item.Kind === 'bold-title')).map((Item) => ({ File, ...Item })))

        if (Result.Content !== Original)
        {
            Changed.push(File)
            if ( ! Options.Check)
            {
                writeFileSync(join(ProjectRoot, File), Result.Content)
            }
        }
    }

    if (Options.Hook)
    {
        const HookFindings = Findings.filter((Item) => Item.Kind === 'bold-title' || Item.Kind === 'heading-case')
        if (HookFindings.length === 0)
        {
            return 0
        }
        console.error('Formatted. Fix these by hand in the file you edited (an older file may have many: fix those in the sections you touched and tell the user about the rest):')
        for (const Item of HookFindings)
        {
            console.error(`${Item.File}:${Item.Line} — ${Item.Message}`)
        }
        console.error(`A heading-case finding on a proper noun is a false positive: add the name to formatting.prose.headings.proper_nouns in ${Configuration.Path}.`)
        return 2
    }

    console.log()
    for (const File of Changed)
    {
        console.log(`  ${Options.Check ? c.yellow('would format') : c.green('formatted')}  ${File}`)
    }
    for (const Item of Findings)
    {
        console.log(`  ${c.cyan('by hand')}  ${Item.File}:${Item.Line} — ${Item.Message}`)
    }
    console.log()
    console.log(`  ${Targets.length - Skipped.length} file(s) checked, ${Changed.length} ${Options.Check ? 'not formatted' : 'formatted'}, ${Findings.length} finding(s) to fix by hand, ${Skipped.length} skipped (ignored, excluded or in a zone)`)
    console.log()

    return Options.Check && Changed.length > 0 ? 1 : 0
}
