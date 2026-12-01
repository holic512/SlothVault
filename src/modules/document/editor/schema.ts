/**
 * @file schema.ts
 * @project SlothVault
 * @module Document editor adapter
 * @description Adapt the shared node catalog to ProseMirror, without leaking editor internals into the wire format.
 * @logic Derive node groups, content expressions and attribute names from contracts and serialize only present attributes.
 * @dependencies prosemirror-model, document core
 * @index_tags editor,schema,prosemirror
 * @author holic512
 */
import {type DOMOutputSpec, type Node as PMNode, type NodeSpec, Schema, type TagParseRule} from 'prosemirror-model'
import {effects, inlineTypes, isBlock, type NodeId, nodes} from '../core/registry'
import type {DocNode, DocumentV1} from '../core'

const tags: Partial<Record<NodeId, string>> = {
    paragraph: 'p',
    blockquote: 'blockquote',
    bulletList: 'ul',
    orderedList: 'ol',
    listItem: 'li',
    horizontalRule: 'hr',
    hardBreak: 'br',
    table: 'table',
    tableRow: 'tr',
    tableCell: 'td'
}

function presentAttrs(attrs: PMNode['attrs']) {
    return Object.fromEntries(Object.entries(attrs).filter(([, v]) => v !== null))
}

function dom(n: PMNode): DOMOutputSpec {
    const type = n.type.name as NodeId, a = n.attrs
    if (Object.hasOwn(effects, type) || type === 'markdownFragment') {
        const data = {'data-document-node': type, 'data-document-attrs': JSON.stringify(presentAttrs(a))}
        return n.isLeaf ? ['div', data, type] : ['div', {
            ...data,
            'data-document-container': type,
            'data-title': a.title || a.tone || type
        }, 0]
    }
    switch (type) {
        case 'footnoteReference':
            return ['sup', {'data-footnote-reference': a.identifier}, a.identifier]
        case 'footnoteDefinition':
            return ['aside', {'data-footnote-definition': a.identifier}, 0]
        case 'heading':
            return [`h${a.level}`, 0]
        case 'codeBlock':
            return ['pre', {'data-language': a.language}, ['code', 0]]
        case 'orderedList':
            return ['ol', {start: a.start}, 0]
        case 'listItem':
            return ['li', {'data-checked': a.checked}, 0]
        case 'image':
            return ['img', {src: a.src, alt: a.alt, title: a.title}]
        case 'attachment':
            return ['span', {'data-attachment': a.href}, a.label]
        case 'table':
            return ['table', ['tbody', 0]]
        case 'tableCell':
            return [a.header ? 'th' : 'td', {align: a.align}, 0]
        default:
            return n.isLeaf ? [tags[type]!] : [tags[type]!, 0]
    }
}

function parseRules(type: NodeId): TagParseRule[] {
    if (Object.hasOwn(effects, type) || type === 'markdownFragment') return [{
        tag: `[data-document-node="${type}"]`, getAttrs: el => {
            try {
                const value = JSON.parse(el.getAttribute('data-document-attrs') || '{}');
                return nodes[type].attrs.safeParse(value).success ? value : false
            } catch {
                return false
            }
        }
    }]
    switch (type) {
        case 'footnoteReference':
            return [{tag: 'sup[data-footnote-reference]', getAttrs: e => ({identifier: e.dataset.footnoteReference})}]
        case 'footnoteDefinition':
            return [{tag: 'aside[data-footnote-definition]', getAttrs: e => ({identifier: e.dataset.footnoteDefinition})}]
        case 'codeBlock':
            return [{
                tag: 'pre',
                preserveWhitespace: 'full',
                getAttrs: e => ({language: e.getAttribute('data-language')})
            }]
        case 'heading':
            return [1, 2, 3, 4, 5, 6].map(level => ({tag: `h${level}`, attrs: {level}}))
        case 'image':
            return [{
                tag: 'img[src]',
                getAttrs: e => ({
                    src: e.getAttribute('src'),
                    alt: e.getAttribute('alt'),
                    title: e.getAttribute('title')
                })
            }]
        case 'attachment':
            return [{
                tag: 'span[data-attachment]',
                getAttrs: e => ({href: e.getAttribute('data-attachment'), label: e.textContent})
            }]
        case 'orderedList':
            return [{tag: 'ol', getAttrs: e => ({start: Number(e.getAttribute('start') || 1)})}]
        case 'listItem':
            return [{
                tag: 'li',
                getAttrs: e => ({checked: e.hasAttribute('data-checked') ? e.dataset.checked === 'true' : null})
            }]
        case 'tableCell':
            return ['td', 'th'].map(tag => ({
                tag,
                getAttrs: e => ({header: tag === 'th' || null, align: e.getAttribute('align')})
            }))
        default:
            return tags[type] ? [{tag: tags[type]!}] : []
    }
}

const specs: Record<string, NodeSpec> = {doc: {content: 'block+'}}
for (const [key, def] of Object.entries(nodes)) {
    const type = key as NodeId, inline = inlineTypes.has(type)
    const attrs = Object.fromEntries(Object.keys(def.attrs.shape).map(k => [k, {default: type === 'heading' && k === 'level' || type === 'orderedList' && k === 'start' ? 1 : null}]))
    specs[type] = {
        group: inline ? 'inline' : isBlock(type) ? 'block' : undefined, inline,
        ...(def.content ? {content: def.content} : {}), ...(Object.keys(attrs).length ? {attrs} : {}),
        ...(type === 'text' ? {} : {toDOM: dom, parseDOM: parseRules(type)}),
        ...(def.content ? {selectable: false} : {}),
        ...(type === 'codeBlock' ? {
            marks: '',
            code: true,
            defining: true
        } : type === 'heading' ? {defining: true} : {}),
        ...(Object.hasOwn(effects, type) || type === 'markdownFragment' ? {selectable: !def.content, isolating: true} : {}),
    }
}
export const editorSchema = new Schema({
    nodes: specs, marks: {
        bold: {parseDOM: [{tag: 'strong'}, {tag: 'b'}], toDOM: () => ['strong', 0]},
        italic: {parseDOM: [{tag: 'em'}, {tag: 'i'}], toDOM: () => ['em', 0]},
        strike: {parseDOM: [{tag: 's'}, {tag: 'del'}], toDOM: () => ['del', 0]},
        code: {code: true, parseDOM: [{tag: 'code'}], toDOM: () => ['code', 0]},
        link: {
            inclusive: false,
            attrs: {href: {}, title: {default: null}},
            parseDOM: [{
                tag: 'a[href]',
                getAttrs: e => ({href: e.getAttribute('href'), title: e.getAttribute('title')})
            }],
            toDOM: m => ['a', {href: m.attrs.href, title: m.attrs.title}, 0]
        },
    }
})

// ProseMirror emits null for absent optional attributes. Keep nulls inside chart data.
export function toDocNode(node: PMNode): DocNode {
    const json: DocNode = node.toJSON()
    function clean(n: DocNode) {
        if (n.attrs) {
            n.attrs = presentAttrs(n.attrs)
            if (!Object.keys(n.attrs).length) delete n.attrs
        }
        for (const m of n.marks || []) if (m.attrs) m.attrs = presentAttrs(m.attrs)
        n.content?.forEach(clean)
    }
    clean(json)
    return json
}
export function toDocument(doc: PMNode): DocumentV1 {
    return {version: 1, type: 'doc', content: doc.content.content.map(toDocNode)}
}

export {presentAttrs}
