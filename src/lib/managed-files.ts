/**
 * @file managed-files.ts
 * @project SlothVault
 * @module Managed Content References
 * @description Extracts rendered local file references from canonical stored documents.
 * @logic Walk native image, attachment, and link nodes directly, distinguish inline images from downloads, and normalize local upload paths.
 * @dependencies document core, managed-file-paths
 * @index_tags files,document,references,permissions,immutable-content
 * @author holic512
 */
import {parseStoredDocument, visitDocument} from '@/modules/document/core'
import {isInlineImagePath, managedUploadPath} from './managed-file-paths'

export {managedUploadPath, isInlineImagePath, contextualFileUrl} from './managed-file-paths'

export type FileUsage = 'READ_MEDIA' | 'DOWNLOAD'
export const FILE_SOURCE_TYPES = ['NOTE_CONTENT', 'PROJECT_HOME', 'PROJECT_MENU', 'ARTICLE', 'SYSTEM_HOMEPAGE', 'PROJECT_AVATAR', 'USER_AVATAR', 'SYSTEM_CONFIG'] as const
export type FileSourceType = typeof FILE_SOURCE_TYPES[number]
export type ManagedFileLink = { filePath: string; usage: FileUsage }

/** Extract only actual media and anchor nodes from canonical document trees. */
export function extractStoredDocumentFiles(content: string): ManagedFileLink[] {
    if (!content.includes('/uploads/')) return []
    const links = new Map<string, ManagedFileLink>()
    const add = (url: unknown, image: boolean) => {
        const filePath = managedUploadPath(String(url))
        if (!filePath) return
        const usage = image && isInlineImagePath(filePath) ? 'READ_MEDIA' : 'DOWNLOAD'
        links.set(`${filePath}:${usage}`, {filePath, usage})
    }
    visitDocument(parseStoredDocument(content), n => {
        if (n.type === 'image') add(n.attrs!.src, true)
        if (n.type === 'attachment') add(n.attrs!.href, false)
        for (const m of n.marks || []) if (m.type === 'link') add(m.attrs!.href, false)
    })
    return [...links.values()]
}
