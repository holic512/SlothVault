/**
 * @file legacy-v2-21.ts
 * @project SlothVault
 * @module Backup Document Compatibility
 * @description Upgrades validated Markdown-era payloads to marked native documents.
 * @logic Resolve historical v3 ownership via note/category/version IDs, converting one record at a time in the archive's temporary store without touching source bytes or credentials.
 * @dependencies document database upgrade, backup row schemas, record store
 * @index_tags backup,markdown,migration,document,release
 * @author holic512
 */
import 'server-only'
import type {z} from 'zod'
import {migrateMarkdownBody} from '@/server/database/document-upgrade'
import type {markdownBackupDataSchema} from './database-schema'
import {recordIndex, type RecordStore} from './record-store'

type MarkdownData = z.infer<typeof markdownBackupDataSchema>

function bodyConverter(data: Pick<MarkdownData, 'noteInfos' | 'categories' | 'projectVersions'>) {
    const notes = recordIndex(data.noteInfos), categories = recordIndex(data.categories),
        versions = recordIndex(data.projectVersions)
    return <T extends { content: string; noteInfoId?: string }>(row: T) => {
        const note = row.noteInfoId && notes.get(row.noteInfoId)
        const category = note && categories.get(note.categoryId)
        const version = category && versions.get(category.projectVersionId)
        return {...row, ...migrateMarkdownBody(row.content, Boolean(version && version.publishedAt && version.manifestVersion === 3))}
    }
}

export function convertMarkdownPayload(data: MarkdownData) {
    const convert = bodyConverter(data)
    return {
        ...data,
        articles: data.articles.map(convert),
        projectHomes: data.projectHomes.map(convert),
        systemHomepages: data.systemHomepages.map(convert),
        noteContents: data.noteContents.map(convert)
    }
}

export function convertMarkdownStore(store: RecordStore) {
    const convert = bodyConverter({
        noteInfos: store.rows('noteInfos'),
        categories: store.rows('categories'),
        projectVersions: store.rows('projectVersions')
    })
    for (const key of ['articles', 'projectHomes', 'systemHomepages', 'noteContents']) {
        for (const row of store.iterate<{ id: string; content: string; noteInfoId?: string }>(key)) {
            store.statement('UPDATE records SET json=? WHERE collection=? AND id=?').run(JSON.stringify(convert(row)), key, row.id)
        }
    }
}
