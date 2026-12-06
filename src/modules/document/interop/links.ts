/**
 * @file links.ts
 * @project SlothVault
 * @module Document URL projection
 * @description Discover and replace only rendered links and image addresses, never chart data or code samples.
 * @logic Work on a private copy and update native image, attachment, and link attributes in place.
 * @dependencies document core
 * @index_tags document,clone,links
 * @author holic512
 */
import {type Attrs, type DocumentV1, visitDocument} from '../core'

export function documentLinks(input: DocumentV1) {
    const document = structuredClone(input), urls = new Set<string>(),
        writes: ((replacements: ReadonlyMap<string, string>) => void)[] = []

    function link(attrs: Attrs, key: string) {
        const url = String(attrs[key])
        urls.add(url)
        writes.push(map => {
            if (map.has(url)) attrs[key] = map.get(url)
        })
    }

    visitDocument(document, n => {
        if (n.type === 'image') link(n.attrs!, 'src')
        if (n.type === 'attachment') link(n.attrs!, 'href')
        for (const m of n.marks || []) if (m.type === 'link') link(m.attrs!, 'href')
    })

    return {
        urls: [...urls],
        replace(replacements: ReadonlyMap<string, string>) {
            for (const write of writes) write(replacements)
            return document
        },
    }
}
