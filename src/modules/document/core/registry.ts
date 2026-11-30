/**
 * @file registry.ts
 * @project SlothVault
 * @module Document contract
 * @description Trusted node inventory shared by validation, editor schema and MCP discovery.
 * @logic Content expressions and attribute schemas describe local modules; data never selects executable code.
 * @dependencies zod, document/blocks
 * @index_tags document,registry,schema
 * @author holic512
 */
import {z} from 'zod'
import {chartPresets, echarts} from '../blocks/echarts'
import {counter} from '../blocks/counter'
import {mermaid} from '../blocks/mermaid'
import {callout} from '../blocks/callout'
import {details} from '../blocks/details'

export const effects = {echarts, mermaid, counter, callout, details}
export type EffectId = keyof typeof effects
export const urlSchema = z.string().min(1).max(8192).refine(s => s === s.trim() && !/[\s\\\u0000-\u001f]/u.test(s.split(/[?#]/, 1)[0]) && !/[\u0000-\u001f]/u.test(s) && (!/^[a-z][a-z\d+.-]*:/i.test(s) || /^(https?:|mailto:|tel:)/i.test(s)), 'Unsafe URL') // eslint-disable-line no-control-regex
const empty = z.strictObject({})
export const markSchemas = {
    bold: empty,
    italic: empty,
    strike: empty,
    code: empty,
    link: z.strictObject({href: urlSchema, title: z.string().optional()})
}
export const nodes = {
    paragraph: {content: 'inline*', attrs: empty},
    heading: {content: 'inline*', attrs: z.strictObject({level: z.number().int().min(1).max(6)})},
    text: {content: '', attrs: empty},
    hardBreak: {content: '', attrs: empty},
    horizontalRule: {content: '', attrs: empty},
    blockquote: {content: 'block+', attrs: empty},
    bulletList: {content: 'listItem+', attrs: empty},
    orderedList: {content: 'listItem+', attrs: z.strictObject({start: z.number().int().min(0).max(999999999)})},
    listItem: {content: 'paragraph block*', attrs: z.strictObject({checked: z.boolean().optional()})},
    codeBlock: {content: 'text*', attrs: z.strictObject({language: z.string().max(100).optional()})},
    image: {
        content: '',
        attrs: z.strictObject({src: urlSchema, alt: z.string().optional(), title: z.string().optional()})
    },
    attachment: {content: '', attrs: z.strictObject({href: urlSchema, label: z.string().min(1)})},
    table: {content: 'tableRow+', attrs: empty},
    tableRow: {content: 'tableCell+', attrs: empty},
    tableCell: {
        content: 'inline*',
        attrs: z.strictObject({header: z.boolean().optional(), align: z.enum(['left', 'center', 'right']).optional()})
    },
    markdownFragment: {content: '', attrs: z.strictObject({source: z.string().max(500_000)})}, ...effects,
} as const
export type NodeId = keyof typeof nodes
export const inlineTypes: ReadonlySet<string> = new Set(['text', 'hardBreak', 'image', 'attachment'])

export function isBlock(type: string) {
    return Object.hasOwn(nodes, type) && !inlineTypes.has(type) && !['listItem', 'tableRow', 'tableCell'].includes(type)
}

export function documentCapabilities() {
    return {
        version: 1,
        root: {version: 1, type: 'doc', content: [{type: 'paragraph'}]},
        nodes: Object.entries(nodes).map(([type, spec]) => ({
            type,
            content: spec.content,
            attributes: z.toJSONSchema(spec.attrs, {unrepresentable: 'any'}), ...(type === 'echarts' ? {presets: chartPresets} : {}), ...(Object.hasOwn(effects, type) ? {example: effects[type as EffectId].example} : {})
        })),
        marks: Object.entries(markSchemas).map(([type, schema]) => ({type, attributes: z.toJSONSchema(schema)}))
    }
}
