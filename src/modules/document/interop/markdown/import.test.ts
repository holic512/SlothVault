import {describe, expect, it} from 'vitest'
import {markdownPresets} from '@/lib/markdown/contract'
import {documentCapabilities, documentSchema, type DocumentV1} from '../../core'
import {editorSchema, toDocument} from '../../editor/schema'
import {fromMarkdown} from './index'

function roundTrip(doc: DocumentV1) {
    const pm = editorSchema.nodeFromJSON(doc)
    pm.check()
    return toDocument(pm)
}
describe('native Markdown import', () => {
    it('resolves links and footnotes across the entire document without freezing neighboring blocks', () => {
        const source =
            '# 中文 Heading\n\n- [x] [site][home]\n\n> quote[^one]\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n![alt][pic]\n\n```ts\nconst n = 1\n```\n\n[^one]: see [site][home]\n\n[home]: /docs\n[pic]: /image.png'
        const doc = fromMarkdown(source)
        expect(doc.content.map((n) => n.type)).toEqual([
            'heading',
            'bulletList',
            'blockquote',
            'table',
            'paragraph',
            'codeBlock',
            'footnoteDefinition',
        ])
        expect(doc.content[0].attrs).toEqual({level: 1})
        expect(doc.content[1].content?.[0].attrs).toEqual({checked: true})
        expect(doc.content[2].content?.[0].content?.at(-1)).toEqual({
            type: 'footnoteReference',
            attrs: {identifier: 'one'},
        })
        expect(doc.content[4].content?.[0].attrs?.src).toBe('/image.png')
        expect(doc.content.at(-1)?.content?.[0].content?.at(-1)?.marks?.[0].attrs?.href).toBe('/docs')
        expect(roundTrip(doc)).toEqual(doc)
    })
    it('imports each supported layout with editable children; editors and MCP advertise the same types', () => {
        const ids = documentCapabilities().nodes.map((n) => n.type)
        for (const p of markdownPresets.filter(
            (p) => ['layout', 'motion'].includes(p.category) && p.id !== 'counter',
        )) {
            const doc = fromMarkdown(p.source.replace('{{selection}}', '## 子标题'))
            expect(doc.content[0].type).toBe(p.extension)
            expect(ids).toContain(p.extension)
            expect(roundTrip(doc)).toEqual(doc)
        }
        const tab = {type: 'tab', attrs: {title: 'A'}, content: [{type: 'paragraph'}]}
        expect(documentSchema.safeParse({version: 1, type: 'doc', content: [tab]}).success).toBe(false)
        expect(
            documentSchema.safeParse({
                version: 1,
                type: 'doc',
                content: [{type: 'tabs', content: [{type: 'paragraph'}]}],
            }).success,
        ).toBe(false)
    })
    it('preserves only the unsupported local block and any external definitions it needs', () => {
        const source =
            '# 原生\n\n:::unknown\n\nA [ref][target]\n\n:::\n\n<div data-x="a">Keep</div>\n\n## Native\n\n[target]: /example'
        const doc = fromMarkdown(source)
        expect(doc.content.map((n) => n.type)).toEqual(['heading', 'markdownFragment', 'markdownFragment', 'heading'])
        expect(doc.content[1].attrs?.source).toContain('[target]: /example')
        expect(doc.content[2].attrs?.source).toBe('<div data-x="a">Keep</div>')
    })
})
