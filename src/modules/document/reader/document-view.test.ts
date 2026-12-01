import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {expect, it, vi} from 'vitest'
import {MarkdownView} from '@/components/markdown/markdown-view'
import {fromMarkdown} from '../interop/markdown'
import {DocumentView} from './document-view'

vi.mock('next-intl', () => ({useTranslations: () => (key: string) => key}))

it('preserves legacy link targets and heading order across native nodes and Markdown fragments', () => {
    const markdown = [
        '# Guide',
        '[Jump into layout](#inside-layout) and [Jump to duplicate](#guide-2)',
        ':::columns{count="2"}\n\n## Inside *layout*\n\n## Guide\n\n[Jump out](#guide-1)\n\n:::',
        '## Guide',
        '<section>\n<h2>Guide</h2>\n<h2 id="custom-anchor">Custom</h2>\n</section>',
    ].join('\n\n')
    const document = fromMarkdown(markdown)
    expect(document.content.map((node) => node.type)).toEqual(['heading', 'paragraph', 'columns', 'heading', 'markdownFragment'])
    const legacy = renderToStaticMarkup(createElement(MarkdownView, {content: markdown}))
    const migrated = renderToStaticMarkup(createElement(DocumentView, {content: document}))
    const headingIds = (html: string) => Array.from(html.matchAll(/<h[1-6]\b[^>]*\bid="([^"]+)"/g), (match) => match[1])
    expect(headingIds(legacy)).toEqual(['guide', 'inside-layout', 'guide-1', 'guide-2', 'guide-3', 'user-content-custom-anchor'])
    expect(headingIds(migrated)).toEqual(headingIds(legacy))
    expect(migrated).toContain('class="sloth-content-grid"')
    expect(migrated).toContain('href="#inside-layout">Jump into layout</a>')
    expect(migrated).toContain('href="#guide-2">Jump to duplicate</a>')
    expect(migrated).toContain('href="#guide-1">Jump out</a>')
})

it('renders native tabs and gives repeated footnotes distinct anchors and a working backlink', () => {
    const source = '正文[^note]\n\n::::tabs\n\n:::tab{title="示例"}\n\n页内[^note]\n\n:::\n\n::::\n\n[^note]: 注释正文'
    const html = renderToStaticMarkup(createElement(DocumentView, {content: fromMarkdown(source)}))
    expect(html).toContain('role="tablist"')
    expect(html).toContain('role="tabpanel"')
    expect(html).toContain('>示例</button>')
    expect(html.match(/href="#fn-note" role="doc-noteref">1<\/a>/g)).toHaveLength(2)
    expect(html).toContain('id="fnref-note-2"')
    expect(html).toContain('id="fn-note" role="doc-footnote"')
    expect(html).toContain('href="#fnref-note-1"')
    expect(html).toContain('注释正文')
})
