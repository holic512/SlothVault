/**
 * @file links.ts
 * @project SlothVault
 * @module Document URL projection
 * @description Discover and replace only rendered links and image addresses, never chart data or code samples.
 * @logic Work on a private copy; legacy fragments use source-offset edits so other bytes survive.
 * @dependencies markdown-links, document core
 * @index_tags document,clone,links
 * @author holic512
 */
import {contentLinkEdits, replaceContentLinks} from '@/lib/markdown-links'
import {type Attrs, type DocumentV1, visitDocument} from '../core'

export function documentLinks(input: DocumentV1) {
    const document = structuredClone(input), urls = new Set<string>(),
        writes: ((replacements: ReadonlyMap<string, string>) => void)[] = []

    function link(attrs: Attrs, key: string) {
        const url = String(attrs[key]);
        urls.add(url);
        writes.push(map => {
            if (map.has(url)) attrs[key] = map.get(url)
        })
    }

    visitDocument(document, n => {
        if (n.type === 'image') link(n.attrs!, 'src')
        if (n.type === 'attachment') link(n.attrs!, 'href')
        for (const m of n.marks || []) if (m.type === 'link') link(m.attrs!, 'href')
        if (n.type === 'markdownFragment') {
            const source = String(n.attrs!.source), edits = contentLinkEdits(source);
            edits.forEach(edit => urls.add(edit.url));
            writes.push(map => {
                n.attrs!.source = replaceContentLinks(source, edits, map)
            })
        }
    })
    return {
        urls: [...urls], replace(map: ReadonlyMap<string, string>) {
            writes.forEach(write => write(map));
            return document
        }
    }
}
