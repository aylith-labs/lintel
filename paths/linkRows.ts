/**
 * Lintel: links that a program broke over several rows.
 *
 * A terminal knows when it wrapped a row itself. A program that wraps its own text, inside a box
 * or with an indent, prints separate rows, and the terminal sees a link that stops at the edge.
 * This finds the rest. It is pure: the host supplies the rows and runs its own pattern.
 */
export interface LinkPart { row: number; start: number; end: number }
export interface JoinedLink { text: string; parts: LinkPart[] }

/** The second column of a wide glyph. Hosts fill it in, so that an index is always a column. */
export const wideFiller = '\uffff'
const maxGap = 4
const maxRows = 32
/** Words that follow a link far more often than they end one. */
const words = new Set(['a', 'after', 'and', 'are', 'as', 'at', 'before', 'but', 'by', 'for', 'from', 'has', 'if', 'in', 'into', 'is', 'it', 'not', 'of', 'on', 'or', 'so', 'that', 'the', 'then', 'this', 'to', 'was', 'when', 'which', 'with'])

const isBlank = (ch: string | undefined) => ch === undefined || ch === ' ' || ch === '\u00a0' || ch === '\0'
/** Box drawing and blocks: what programs draw the sides of a box with. A "|" is a table, whose rows are not broken. */
const isEdge = (ch: string) => ch >= '\u2500' && ch <= '\u259f'
const isText = (ch: string | undefined) => !isBlank(ch) && !isEdge(ch!)
const isLetter = (ch: string) => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')
const isSymbol = (ch: string) => (ch >= '\u00a1' && ch <= '\u00bf') || (ch >= '\u2000' && ch <= '\u2bff')
const isUpper = (ch: string) => ch >= 'A' && ch <= 'Z'
const glyphs = (cells: string) => cells.replaceAll(wideFiller, '')

/** "/home" of "/home/user/a.md". */
function firstFolder (path: string): string {
    const end = path.indexOf('/', 1)
    return end < 0 ? path : path.slice(0, end)
}
/** Whether the last name in a path already has an extension, as in "/tmp/a.md". */
function hasExtension (path: string): boolean {
    return /\.[A-Za-z][A-Za-z0-9]{1,4}$/.test(path)
}

/** Whether `next`, the first word of the following row, reads like more of `link` and not like a word of its own. */
function continues (link: string, next: string, alone: boolean, exact: boolean): boolean {
    if (/^(?:[A-Za-z][A-Za-z0-9+.-]*:\/\/|[A-Za-z]:[\\/]|\\\\|~\/)/.test(next)) return false
    // Cut short by the program, or followed by a mark of some kind.
    if (link.endsWith('\u2026') || isSymbol(next[0])) return false
    const url = link.includes('://')
    // A list of paths: each has a row of its own, and they begin alike.
    if (!url && next.startsWith('/') && firstFolder(next) === firstFolder(link)) return false
    // A list of files: the first one is complete, and so is the next.
    if (!url && hasExtension(link) && /^[\w-]+\.[A-Za-z]/.test(next)) return false
    const body = next.replace(/[.,:;!?)\]}>'"]+$/, '')
    if (!body) return false
    if (![...body].every(isLetter)) return true
    if (words.has(body.toLowerCase())) return false
    const titled = isUpper(body[0]) && ![...body.slice(1)].some(isUpper)
    return !titled && (alone || exact)
}

/**
 * The whole of a link that starts at `rows[row][start]` and was found to end before `end`.
 *
 * `rows` holds one character for each column. `match` runs the pattern that found the link on a
 * text that starts with it, and returns how long the link is there.
 * Returns null when the link does not go on in the next row.
 */
export function joinLinkRows (rows: readonly string[], row: number, start: number, end: number, match: (text: string) => number): JoinedLink | null {
    const line = rows[row]
    const width = line.length
    let stop = end
    while (stop < width && isText(line[stop])) stop++
    let right = stop
    while (right < width && isBlank(line[right])) right++
    const gap = right - stop
    if ((right < width && !isEdge(line[right])) || gap > maxGap) return null
    let left = start
    while (left > 0 && !isEdge(line[left - 1])) left--
    let indent = left
    while (isBlank(line[indent])) indent++
    let tokenStart = start
    while (tokenStart > left && isText(line[tokenStart - 1])) tokenStart--
    const inside = (cells: string | undefined): cells is string =>
        cells !== undefined && (left === 0 || isEdge(cells[left - 1] ?? ' ')) && (right >= width || isEdge(cells[right] ?? ' '))
    const textEnd = (cells: string) => {
        let last = right
        while (last > left && isBlank(cells[last - 1])) last--
        return last
    }
    // The link ends where the rows are broken, so no row next to it goes on further.
    if (inside(rows[row - 1]) && textEnd(rows[row - 1]) > stop) return null

    // Everything up to the edge so far, and how much of that is the link: a pattern leaves out the
    // full stop at the end of a row, which turns out to be part of it when the link goes on.
    let text = glyphs(line.slice(start, stop))
    let linked = 0
    const parts: LinkPart[] = [{ row, start, end: stop }]
    let length = stop - tokenStart
    let column = -1
    let previousEnd = stop
    for (let next = row + 1; next < rows.length && parts.length < maxRows; next++) {
        const cells = rows[next]
        if (!inside(cells) || textEnd(cells) > stop) break
        let from = left
        while (from < right && isBlank(cells[from])) from++
        let to = from
        while (to < right && isText(cells[to])) to++
        if (from === to) break
        const aligned = column >= 0 ? from === column : (from >= indent && from <= start) || (gap === 0 && from === left)
        // A word that fits in a row is moved to the next one, not broken. Only a program that
        // fills every column, like a terminal inside this one, breaks those too.
        length += to - from
        if (!aligned || (gap > 0 && length <= stop - from)) break
        const exact = start === indent && gap === (left > 0 ? indent - left : 0)
        const token = glyphs(cells.slice(from, to))
        if (!continues(text, token, to >= textEnd(cells), exact)) break
        const whole = text + token
        const found = match(whole)
        if (found <= text.length) break
        // The columns of the part of the token that is in the link.
        let used = from
        for (let count = found - text.length; count > 0; used++) if (cells[used] !== wideFiller) count--
        while (used < to && cells[used] === wideFiller) used++
        if (parts.length > 1) parts[parts.length - 1].end = previousEnd
        parts.push({ row: next, start: from, end: used })
        previousEnd = to
        text = whole
        linked = found
        column = from
        if (to < stop - 1 || /[^.,:;!?-]/.test(whole.slice(found))) break
    }
    return parts.length > 1 ? { text: text.slice(0, linked), parts } : null
}
