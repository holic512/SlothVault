import {describe, expect, it} from 'vitest'
import {serializeDocument} from '@/modules/document/core'
import {fromMarkdown} from '@/modules/document/interop/markdown'
import {contextualFileUrl, extractStoredDocumentFiles, managedUploadPath} from './managed-files'

describe('managed file reference parsing', () => {
    it('indexes native document images and links with distinct capabilities', () => {
        const doc = serializeDocument(fromMarkdown('![diagram](/uploads/docs/a.png)\n\n[file](/uploads/docs/source.zip)\n\n[copy image](/uploads/docs/a.png)'))
        expect(extractStoredDocumentFiles(doc)).toEqual(expect.arrayContaining([
            {filePath: 'uploads/docs/a.png', usage: 'READ_MEDIA'},
            {filePath: 'uploads/docs/a.png', usage: 'DOWNLOAD'},
            {filePath: 'uploads/docs/source.zip', usage: 'DOWNLOAD'},
        ]))
    })
    it('does not grant references for code blocks or external URLs', () => {
        const doc = serializeDocument(fromMarkdown('`[file](/uploads/a.zip)`\n\n```md\n![x](/uploads/a.png)\n```\n\n[file](https://external.example/uploads/a.zip)'))
        expect(extractStoredDocumentFiles(doc)).toEqual([])
    })
    it.each(['/uploads/%2e%2e/a.zip', '/uploads/a/%2e%2e/%2e%2e/x', '/uploads/a%5Cb.zip', '/uploads/%00x', '/uploads//a', '/uploads/%ZZ'])('rejects unsafe paths %s', (path) => expect(managedUploadPath(path)).toBeNull())
    it('recognizes absolute same-site addresses only for the configured origin', () => {
        expect(managedUploadPath('https://vault.example/uploads/a.zip', 'https://vault.example')).toBe('uploads/a.zip')
        expect(managedUploadPath('https://external.example/uploads/a.zip', 'https://vault.example')).toBeNull()
    })
    it('adds verified project context to rendered links without rewriting stored documents', () => {
        const doc = serializeDocument(fromMarkdown('[file](/uploads/docs/source.zip)'))
        expect(contextualFileUrl('/uploads/docs/source.zip', '3', true)).toBe('/uploads/docs/source.zip?projectId=3&download=1')
        expect(contextualFileUrl('/uploads/docs/a.png', '3')).toBe('/uploads/docs/a.png?projectId=3')
        expect(extractStoredDocumentFiles(doc)).toEqual([{filePath: 'uploads/docs/source.zip', usage: 'DOWNLOAD'}])
    })
})
