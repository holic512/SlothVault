export type FlowNode = {id: string; label: string; shape: 'rect' | 'rounded' | 'diamond'}
export type Flow = {direction: string; nodes: FlowNode[]; edges: {from: string; to: string; label: string}[]}
const id = '[A-Za-z_][A-Za-z_0-9]*'
const nodePattern = new RegExp(`^(${id})(?:\\[([^\\[\\]\\r\\n]*)\\]|\\(([^()\\r\\n]*)\\)|\\{([^{}\\r\\n]*)\\})?`)
const escaped: Record<string, string> = {
    '#': '35',
    '"': 'quot',
    '|': '124',
    '[': '91',
    ']': '93',
    '(': '40',
    ')': '41',
    '{': '123',
    '}': '125',
    '<': '60',
    '>': '62',
    ';': '59',
    '&': '38',
}
const entities = Object.fromEntries(Object.entries(escaped).map(([char, entity]) => [entity, char]))
const decode = (s: string) =>
    s.replace(/^"(.*)"$/, '$1').replace(/#(\w+);/g, (match, key: string) => entities[key] ?? match)
const encode = (s: string) =>
    Array.from(s)
        .map((c) => (escaped[c] ? `#${escaped[c]};` : c))
        .join('')
        .replace(/[\r\n]+/g, ' ')
// Accept a deliberately small complete grammar. Anything not represented by the form stays source-only.
export function parseFlow(source: string): Flow | null {
    let rest = source.trim()
    const dir = /^(?:flowchart|graph)[ \t]+(TD|TB|BT|LR|RL)[ \t]*(?=;|\r?\n|$)/.exec(rest)
    if (!dir) return null
    rest = rest.slice(dir[0].length)
    const graph: Flow = {direction: dir[1], nodes: [], edges: []}
    function node() {
        const match = nodePattern.exec(rest)
        if (!match || ['end', 'subgraph', 'direction'].includes(match[1])) return null
        const [, id, a, b, c] = match,
            raw = a ?? b ?? c
        if (
            raw !== undefined &&
            (!/^(?:"[^"<>]*"|[^"<>;|()[\]{}]+)$/.test(raw) ||
                raw.replace(/#(\w+);/g, (m, k: string) => (Object.hasOwn(entities, k) ? '' : m)).includes('#'))
        )
            return null
        const existing = graph.nodes.find((n) => n.id === id),
            parsed: FlowNode = {
                id,
                label: raw === undefined ? id : decode(raw),
                shape: a !== undefined ? 'rect' : b !== undefined ? 'rounded' : c !== undefined ? 'diamond' : 'rect',
            }
        if (!existing) graph.nodes.push(parsed)
        else if (raw !== undefined) Object.assign(existing, parsed)
        rest = rest.slice(match[0].length).replace(/^[ \t]+/, '')
        return id
    }
    while ((rest = rest.replace(/^[\s;]+/, ''))) {
        let from = node()
        if (!from) return null
        while (rest && !/^[;\r\n]/.test(rest)) {
            const edge = /^-->[ \t]*(?:\|([^|\r\n]*)\|[ \t]*)?/.exec(rest)
            if (!edge || /["<>]/.test(edge[1] || '')) return null
            rest = rest.slice(edge[0].length)
            const to = node()
            if (!to) return null
            graph.edges.push({from, to, label: decode(edge[1] || '')})
            from = to
        }
    }
    return graph
}
export function flowSource(g: Flow) {
    const shape = {rect: ['[', ']'], rounded: ['(', ')'], diamond: ['{', '}']}
    return [
        `flowchart ${g.direction}`,
        ...g.nodes.map((n) => `  ${n.id}${shape[n.shape][0]}"${encode(n.label)}"${shape[n.shape][1]}`),
        ...g.edges.map((e) => `  ${e.from} -->${e.label ? `|${encode(e.label)}|` : ''} ${e.to}`),
    ].join('\n')
}
