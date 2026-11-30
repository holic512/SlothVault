/**
 * @file index.ts
 * @project SlothVault
 * @module Document core
 * @description Versioned document boundary, canonical storage and semantic projections.
 * @logic Validate structure against the trusted registry without executing providers; v3 can retain exact Markdown bytes.
 * @dependencies zod, registry
 * @index_tags document,serialization,validation
 * @author holic512
 */
import {z} from 'zod'
import {inlineTypes, isBlock, markSchemas, type NodeId, nodes} from './registry'

export {documentCapabilities, effects, type EffectId, type NodeId} from './registry'
export type Attrs = Record<string, unknown>
export type DocMark = { type: keyof typeof markSchemas; attrs?: Attrs }
export type DocNode = { type: NodeId; attrs?: Attrs; content?: DocNode[]; text?: string; marks?: DocMark[] }
export type DocumentV1 = { version: 1; type: 'doc'; content: DocNode[] }
export const emptyDocument = (): DocumentV1 => ({version: 1, type: 'doc', content: [{type: 'paragraph'}]})
export const legacyDocument = (source: string): DocumentV1 => ({
    version: 1,
    type: 'doc',
    content: [{type: 'markdownFragment', attrs: {source}}]
})
export const frozenMarkdownSource = (doc: DocumentV1): string | null => doc.content.length === 1 && doc.content[0].type === 'markdownFragment' ? String(doc.content[0].attrs!.source) : null
const mark = z.strictObject({
    type: z.enum(Object.keys(markSchemas) as [DocMark['type'], ...DocMark['type'][]]),
    attrs: z.record(z.string(), z.unknown()).optional()
})
const rawNode = z.strictObject({
    type: z.enum(Object.keys(nodes) as [NodeId, ...NodeId[]]),
    attrs: z.record(z.string(), z.unknown()).optional(),
    text: z.string().min(1).optional(),
    marks: z.array(mark).max(5).optional(),
    content: z.array(z.unknown()).optional()
})
export const documentSchema = z.strictObject({
    version: z.literal(1),
    type: z.literal('doc'),
    content: z.array(z.unknown()).min(1)
}).superRefine((doc, ctx) => {
    let count = 0, chars = 0
    type Path = (string | number)[]
    const issue = (path: Path, message: string) => ctx.addIssue({code: 'custom', path, message})

    function walk(children: unknown[], model: string, path: Path, depth: number) {
        if (depth > 40) {
            issue(path, 'DOCUMENT_DEPTH');
            return
        }
        if (model.includes('+') && !children.length || model === 'paragraph block*' && !children.length) issue(path, 'Missing child')
        for (const [i, child] of children.entries()) {
            if (++count > 30_000) {
                if (count === 30_001) issue(path, 'NODE_LIMIT');
                return
            }
            const at = [...path, i], parsed = rawNode.safeParse(child)
            if (!parsed.success) {
                const err = parsed.error.issues[0];
                issue([...at, ...err.path.map(k => typeof k === 'number' ? k : String(k))], err.message);
                continue
            }
            const n = parsed.data, spec = nodes[n.type]
            const allowed = model === 'block+' ? isBlock(n.type) : model === 'inline*' ? inlineTypes.has(n.type) : model === 'paragraph block*' ? (i ? isBlock(n.type) : n.type === 'paragraph') : model.replace(/[+*]$/, '') === n.type
            if (!allowed) issue(at, `Unexpected ${n.type} in ${model || 'leaf'}`)
            const attrs = spec.attrs.safeParse(n.attrs || {})
            if (!attrs.success) for (const err of attrs.error.issues) issue([...at, 'attrs', ...err.path.map(p => typeof p === 'number' ? p : String(p))], err.message)
            if ((n.type === 'text') !== (n.text !== undefined)) issue(at, 'Only text nodes carry non-empty text')
            chars += n.text?.length || 0
            if (n.type === 'markdownFragment' || n.type === 'mermaid') chars += String(n.attrs?.source || '').length
            if (n.marks?.length && (!inlineTypes.has(n.type) || model === 'text*' || new Set(n.marks.map(m => m.type)).size !== n.marks.length)) issue(at, 'Invalid marks')
            for (const [j, m] of (n.marks || []).entries()) if (!markSchemas[m.type].safeParse(m.attrs || {}).success) issue([...at, 'marks', j], 'Invalid mark attributes')
            if (!spec.content && n.content !== undefined) issue(at, 'Leaf cannot have children')
            if (spec.content) walk(n.content || [], spec.content, [...at, 'content'], depth + 1)
        }
    }

    walk(doc.content, 'block+', ['content'], 1)
    if (chars > 500_000 || !ctx.issues.length && JSON.stringify(doc).length > 4_000_000) issue([], 'DOCUMENT_SIZE')
}) as z.ZodType<DocumentV1>

/** Lexical object keys, unchanged Unicode and significant array order (also used by release v4). */
export function serializeDocument(doc: DocumentV1): string {
    return JSON.stringify(doc, (_, value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value)
}

export function parseStoredDocument(value: string): DocumentV1 {
    return documentSchema.parse(JSON.parse(value))
}

export function visitDocument(doc: DocumentV1, fn: (node: DocNode) => void) {
    const visit = (node: DocNode) => {
        fn(node);
        node.content?.forEach(visit)
    };
    doc.content.forEach(visit)
}

export function nodeText(n: DocNode): string {
    if (n.type === 'text') return n.text!
    if (n.type === 'hardBreak') return '\n'
    if (n.type === 'markdownFragment') return String(n.attrs!.source)
    if (n.type === 'image' || n.type === 'attachment') return String(n.attrs?.alt || n.attrs?.label || '')
    if (!n.content) return ''
    return n.content.map(nodeText).join(nodes[n.type].content === 'inline*' || n.type === 'codeBlock' ? '' : '\n')
}

export function documentText(doc: DocumentV1) {
    return doc.content.map(nodeText).join('\n')
}

export function hasDocumentContent(doc: DocumentV1): boolean {
    let meaningful = false;
    visitDocument(doc, n => {
        if (['echarts', 'counter', 'mermaid', 'image', 'attachment', 'horizontalRule'].includes(n.type) || n.text?.trim() || n.type === 'markdownFragment' && String(n.attrs!.source).trim()) meaningful = true
    });
    return meaningful
}
