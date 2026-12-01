/**
 * @file index.ts
 * @project SlothVault
 * @module Markdown import
 * @description Convert pasted, file-imported or MCP-supplied Markdown to independent document nodes.
 * @logic Use parser offsets rather than re-stringifying unsupported fragments; resolve definitions across the whole document before converting individual blocks.
 * @dependencies remark parser, document registry
 * @index_tags document,markdown,import,paste
 * @author holic512
 */
import type {Definition, FootnoteDefinition, ListItem, PhrasingContent, Root, RootContent, TableCell} from 'mdast'
import {createMarkdownParser, directiveConfiguration} from '@/lib/markdown/processor'
import {directiveSchemas, type DirectiveId, parseConfiguration} from '@/lib/markdown/contract'
import {type DocMark, type DocNode, documentSchema, type DocumentV1, emptyDocument} from '../../core'
import {urlSchema} from '../../core/registry'

const withChildren = (type: DocNode['type'], children: DocNode[], attrs?: DocNode['attrs']): DocNode => ({type, ...(attrs && Object.keys(attrs).length ? {attrs} : {}), ...(children.length ? {content: children} : {})})

export function fromMarkdown(source: string): DocumentV1 {
    if (source.length > 500_000) throw new RangeError('DOCUMENT_SIZE')
    if (!source.trim()) return emptyDocument()
    const tree: Root = createMarkdownParser().parse(source)
    const definitions = new Map<string, Definition>()
    const footnotes = new Map<string, FootnoteDefinition>()
    function index(n: RootContent | Root) {
        if (n.type === 'definition' && !definitions.has(n.identifier)) definitions.set(n.identifier, n)
        if (n.type === 'footnoteDefinition' && !footnotes.has(n.identifier)) footnotes.set(n.identifier, n)
        if ('children' in n) n.children.forEach(index)
    }
    index(tree)
    const raw = (n: RootContent) => source.slice(n.position!.start.offset!, n.position!.end.offset!)
    function fragment(n: RootContent): DocNode {
        // A fragment is rendered independently. Bring only definitions referenced outside its own source span.
        const needed = new Set<RootContent>()
        function collect(child: RootContent) {
            const def = child.type === 'footnoteReference' ? footnotes.get(child.identifier)
                : child.type === 'linkReference' || child.type === 'imageReference' ? definitions.get(child.identifier) : undefined
            if (def && !needed.has(def) && !(def.position!.start.offset! >= n.position!.start.offset! && def.position!.end.offset! <= n.position!.end.offset!)) {
                needed.add(def); collect(def)
            }
            if ('children' in child) child.children.forEach(collect)
        }
        collect(n)
        return {type: 'markdownFragment', attrs: {source: [n, ...needed].map(raw).join('\n\n')}}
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
                case 'footnoteReference':
                    return [{type: 'footnoteReference', attrs: {identifier: n.identifier}, ...marked}]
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

    function block(n: RootContent, depth = 0, parent?: string): DocNode {
        const children = (items: RootContent[], nextDepth = depth, nextParent?: string): DocNode[] => {
            const result = items.filter(item => item.type !== 'definition').map(item => block(item, nextDepth, nextParent))
            return result.length ? result : [{type: 'paragraph'}]
        }
        try {
            switch (n.type) {
                case 'paragraph':
                    return withChildren('paragraph', inline(n.children))
                case 'heading':
                    return withChildren('heading', inline(n.children), {level: n.depth})
                case 'thematicBreak':
                    return {type: 'horizontalRule'}
                case 'blockquote':
                    return withChildren('blockquote', children(n.children))
                case 'list':
                    return withChildren(n.ordered ? 'orderedList' : 'bulletList', n.children.map((item: ListItem) => {
                        const children = item.children.filter(child => child.type !== 'definition').map(child => block(child, depth));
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
                case 'footnoteDefinition':
                    return withChildren('footnoteDefinition', children(n.children), {identifier: n.identifier})
                case 'containerDirective': {
                    if (!Object.hasOwn(directiveSchemas, n.name)) break
                    const type = n.name as DirectiveId
                    if (type === 'tabs' && (!n.children.length || n.children.some(child => child.type !== 'containerDirective' || child.name !== 'tab'))) break
                    const attrs = directiveConfiguration(type, n.attributes || {}, depth + 1, parent)
                    const items = children(n.children, depth + 1, type)
                    if (type === 'tabs' && items.some(item => item.type !== 'tab')) break
                    return withChildren(type, items, attrs)
                }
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
    return content.length ? documentSchema.parse({version: 1, type: 'doc', content}) : emptyDocument()
}
