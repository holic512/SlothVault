/**
 * @file document-view.tsx
 * @project SlothVault
 * @module Document reader
 * @description Render native document semantics and trusted effect nodes on all reading surfaces.
 * @logic Render native nodes directly, sharing heading numbering with preserved fragments rendered by the sanitized Markdown reader.
 * @dependencies document core, protected media, trusted chart and Mermaid renderers
 * @index_tags document,reader,preview,accessibility
 * @author holic512
 */
import {createElement, Fragment, type ReactNode} from 'react'
import GithubSlugger from 'github-slugger'
import {DocumentTabs} from '@/components/markdown/extension-blocks'
import {useTranslations} from 'next-intl'
import {DocumentImage, DocumentImages, ImagePreviewAction} from '@/components/markdown/document-images'
import {allocateMarkdownHeadingIds, type MarkdownPresentation, MarkdownView} from '@/components/markdown/markdown-view'
import {EffectView} from '../blocks/renderers'
import {type EffectId, effects} from '../core/registry'
import {contextualFileUrl, managedUploadPath} from '@/lib/managed-file-paths'
import styles from '@/styles/modules/markdown.module.css'
import {type DocNode, type DocumentV1, frozenMarkdownSource, nodeText} from '../core'

export type ReaderOptions = {
    className?: string;
    presentation?: MarkdownPresentation;
    projectId?: string;
    canDownload?: boolean;
    downloadMessage?: string
}

export function DocumentView({content, ...options}: ReaderOptions & { content: DocumentV1 }) {
    const t = useTranslations('MarkdownView'), slugger = new GithubSlugger()
    const original = frozenMarkdownSource(content)
    if (original !== null) return <MarkdownView content={original} {...options} />

    const footnotes = new Map<string, number>()
    const references = new Map<string, number>()
    function anchor(href: string, body: ReactNode, title?: string) {
        const restricted = Boolean(managedUploadPath(href)) && options.canDownload === false,
            external = /^(https?:)?\/\//i.test(href)
        return <a href={restricted ? undefined : contextualFileUrl(href, options.projectId, true)}
                  title={restricted ? options.downloadMessage || t('downloadUnavailable') : title}
                  aria-disabled={restricted || undefined} target={external ? '_blank' : undefined}
                  rel={external ? 'noopener noreferrer' : undefined}>{body}</a>
    }

    function render(n: DocNode, i: number): ReactNode {
        const attrs = n.attrs || {}, children = n.content?.map(render)
        let body: ReactNode
        if (n.type === 'tabs') body = <DocumentTabs panels={(children || []).map((body, j) => ({title: String(n.content![j].attrs!.title), body}))}/>
        else if (Object.hasOwn(effects, n.type)) body =
            <EffectView type={n.type as EffectId} attrs={attrs}>{children}</EffectView>
        else switch (n.type) {
            case 'footnoteReference': {
                const key = String(attrs.identifier), index = footnotes.get(key) ?? footnotes.size + 1
                footnotes.set(key, index)
                const count = (references.get(key) || 0) + 1
                references.set(key, count)
                body = <sup id={`fnref-${key}-${count}`}><a href={`#fn-${encodeURIComponent(key)}`} role="doc-noteref">{index}</a></sup>
                break
            }
            case 'footnoteDefinition':
                body = <aside id={`fn-${attrs.identifier}`} role="doc-footnote" className="document-footnote"><small>{String(attrs.identifier)}</small>{children} <a href={`#fnref-${encodeURIComponent(String(attrs.identifier))}-1`} aria-label={t('footnoteBack')}>↩</a></aside>
                break
            case 'text':
                body = n.text;
                break
            case 'paragraph':
                body = <p>{children}</p>;
                break
            case 'heading': {
                const id = slugger.slug(nodeText(n));
                body = createElement(`h${attrs.level}`, {id}, children);
                break
            }
            case 'hardBreak':
                body = <br/>;
                break
            case 'horizontalRule':
                body = <hr/>;
                break
            case 'blockquote':
                body = <blockquote>{children}</blockquote>;
                break
            case 'bulletList':
                body = <ul>{children}</ul>;
                break
            case 'orderedList':
                body = <ol start={Number(attrs.start)}>{children}</ol>;
                break
            case 'listItem':
                body = <li>{typeof attrs.checked === 'boolean' &&
                    <input type="checkbox" checked={attrs.checked} disabled/>}{children}</li>;
                break
            case 'codeBlock':
                body = <pre><code
                    className={attrs.language ? `language-${attrs.language}` : undefined}>{nodeText(n)}</code></pre>;
                break
            case 'table': {
                const rows = n.content || [], head = rows[0]?.content?.every(c => c.attrs?.header);
                body = <table>{head && <thead>{children?.[0]}</thead>}
                    <tbody>{head ? children?.slice(1) : children}</tbody>
                </table>;
                break
            }
            case 'tableRow':
                body = <tr>{children}</tr>;
                break
            case 'tableCell':
                body = createElement(attrs.header ? 'th' : 'td', {style: {textAlign: attrs.align}}, children);
                break
            case 'attachment':
                body = anchor(String(attrs.href), String(attrs.label));
                break
            case 'image':
                body = <DocumentImage src={String(attrs.src)} alt={String(attrs.alt || '')}
                                      title={attrs.title as string | undefined} projectId={options.projectId}
                                      linked={n.marks?.some(m => m.type === 'link')}/>;
                break
            case 'markdownFragment': {
                const source = String(attrs.source)
                body = <MarkdownView content={source} {...options} embedded
                                     headingIds={allocateMarkdownHeadingIds(source, slugger)}/>
                break
            }
        }
        for (const mark of n.marks || []) {
            if (mark.type === 'link') {
                body = anchor(String(mark.attrs!.href), body, mark.attrs!.title as string | undefined);
                if (n.type === 'image') body =
                    <span className="sloth-linked-image" data-image-preview="true">{body}<ImagePreviewAction/></span>
            } else body = createElement(({
                bold: 'strong',
                italic: 'em',
                strike: 'del',
                code: 'code'
            } as const)[mark.type], null, body)
        }
        return <Fragment key={i}>{body}</Fragment>
    }

    return <DocumentImages>
        <article className={`${styles.root} ${options.className || ''}`.trim()}
                 data-presentation={options.presentation || 'reading'}>{content.content.map(render)}</article>
    </DocumentImages>
}
