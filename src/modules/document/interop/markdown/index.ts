/**
 * @file index.ts
 * @project SlothVault
 * @module Markdown import
 * @description Convert pasted, migrated or MCP-supplied Markdown to independent document nodes.
 * @logic Use parser offsets rather than re-stringifying unsupported fragments; references with document-wide scope stay together.
 * @dependencies remark parser, document registry
 * @index_tags document,markdown,migration,paste
 * @author holic512
 */
import type {Definition, ListItem, PhrasingContent, Root, RootContent, TableCell} from 'mdast'
import {createMarkdownParser} from '@/lib/markdown/processor'
import {parseConfiguration} from '@/lib/markdown/contract'
import {type DocMark, type DocNode, documentSchema, type DocumentV1, emptyDocument, legacyDocument} from '../../core'
import {urlSchema} from '../../core/registry'

const withChildren = (type: DocNode['type'], children: DocNode[], attrs?: DocNode['attrs']): DocNode => ({type, ...(attrs ? {attrs} : {}), ...(children.length ? {content: children} : {})})

export function fromMarkdown(source: string): DocumentV1 {
    if (source.length > 500_000) throw new RangeError('DOCUMENT_SIZE')
    if (!source.trim()) return emptyDocument()
    const tree: Root = createMarkdownParser().parse(source)
    const definitions = new Map<string, Definition>()
    for (const n of tree.children) if (n.type === 'definition' && !definitions.has(n.identifier)) definitions.set(n.identifier, n)
    let needsGlobalContext = false

    function fragment(n: RootContent): DocNode {
        // Footnotes and references inside opaque layouts need their original document-wide definitions.
        function scoped(node: RootContent): boolean {
            return ['definition', 'footnoteDefinition', 'footnoteReference', 'imageReference', 'linkReference'].includes(node.type) || 'children' in node && node.children.some(scoped)
        }

        if (scoped(n)) needsGlobalContext = true
        return {
            type: 'markdownFragment',
            attrs: {source: source.slice(n.position!.start.offset!, n.position!.end.offset!)}
        }
    }

    function inline(nodes: PhrasingContent[], marks: DocMark[] = []): DocNode[] {
        return nodes.flatMap((n): DocNode[] => {
            const marked = marks.length ? {marks} : {}
            switch (n.type) {
                case 'text':
                    return n.value ? [{type: 'text', text: n.value, ...marked}] : []
                case 'break':
                    return [{type: 'hardBreak', ...marked}]
                case 'inlineCode':
                    return [{type: 'text', text: n.value, marks: [...marks, {type: 'code'}]}]
                case 'strong':
                case 'emphasis':
                case 'delete':
                    return inline(n.children, [...marks, {
                        type: ({
                            strong: 'bold',
                            emphasis: 'italic',
                            delete: 'strike'
                        } as const)[n.type]
                    }])
                case 'link':
                    return inline(n.children, [...marks, {
                        type: 'link',
                        attrs: {href: urlSchema.parse(n.url), ...(n.title ? {title: n.title} : {})}
                    }])
                case 'imageReference':
                case 'linkReference': {
                    const definition = definitions.get(n.identifier)
                    if (!definition) throw new Error('Preserve unresolved reference')
                    const {url, title} = definition
                    return inline([n.type === 'linkReference' ? {
                        type: 'link',
                        url,
                        title,
                        children: n.children
                    } : {type: 'image', url, title, alt: n.alt}], marks)
                }
                case 'image':
                    return [{
                        type: 'image',
                        attrs: {src: urlSchema.parse(n.url), ...(n.alt ? {alt: n.alt} : {}), ...(n.title ? {title: n.title} : {})}, ...marked
                    }]
                default:
                    throw new Error('Preserve containing block')
            }
        })
    }

    function block(n: RootContent): DocNode {
        try {
            switch (n.type) {
                case 'paragraph':
                    return withChildren('paragraph', inline(n.children))
                case 'heading':
                    return withChildren('heading', inline(n.children), {level: n.depth})
                case 'thematicBreak':
                    return {type: 'horizontalRule'}
                case 'blockquote':
                    return withChildren('blockquote', n.children.length ? n.children.map(block) : [{type: 'paragraph'}])
                case 'list':
                    return withChildren(n.ordered ? 'orderedList' : 'bulletList', n.children.map((item: ListItem) => {
                        const children = item.children.map(block);
                        if (children[0]?.type !== 'paragraph') children.unshift({type: 'paragraph'})
                        return withChildren('listItem', children, item.checked == null ? undefined : {checked: item.checked})
                    }), n.ordered ? {start: n.start ?? 1} : undefined)
                case 'table':
                    return withChildren('table', n.children.map((r, i) => withChildren('tableRow', r.children.map((c: TableCell, j) => withChildren('tableCell', inline(c.children), {...(i === 0 ? {header: true} : {}), ...(n.align?.[j] ? {align: n.align[j]} : {})})))))
                case 'code': {
                    if (n.meta) break
                    if (n.lang === 'mermaid') return {type: 'mermaid', attrs: {source: n.value}}
                    if (n.lang === 'echarts' || n.lang === 'counter') return {
                        type: n.lang,
                        attrs: parseConfiguration(n.lang, n.value)
                    }
                    return withChildren('codeBlock', n.value ? [{
                        type: 'text',
                        text: n.value
                    }] : [], n.lang ? {language: n.lang} : undefined)
                }
                case 'containerDirective':
                    if (n.name === 'callout' || n.name === 'details') return withChildren(n.name, n.children.length ? n.children.map(block) : [{type: 'paragraph'}], n.attributes || {});
                    break
            }
        } catch { /* Invalid or richer syntax belongs to the sanitized compatibility reader. */
        }
        return fragment(n)
    }

    const content = tree.children.filter(n => n.type !== 'definition').map(n => {
        const converted = block(n)
        return documentSchema.safeParse({
            version: 1,
            type: 'doc',
            content: [converted]
        }).success ? converted : fragment(n)
    })
    const result: DocumentV1 = {version: 1, type: 'doc', content}
    return !needsGlobalContext && documentSchema.safeParse(result).success ? result : legacyDocument(source)
}
