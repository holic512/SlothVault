/**
 * @file document-upgrade.ts
 * @project SlothVault
 * @module Native Document Migration
 * @description Converts legacy body rows without changing release snapshots or editorial metadata.
 * @logic Page by primary key, preserve every body of a published v3 tree verbatim in a fragment, and atomically advance each converted row's format marker so an interrupted upgrade can resume.
 * @dependencies Prisma body delegates, document core and Markdown import
 * @index_tags database,migration,document,markdown,release,backup
 * @author holic512
 */
import 'server-only'
import {legacyDocument, parseStoredDocument, serializeDocument} from '@/modules/document/core'
import {fromMarkdown} from '@/modules/document/interop/markdown'
import type {AppPrismaClient} from './client'

/** Only call for marker 0 (or a validated pre-document backup format). */
export function migrateMarkdownBody(source: string, freeze: boolean) {
    const content = serializeDocument(freeze ? legacyDocument(source) : fromMarkdown(source))
    parseStoredDocument(content) // Never advance a row to a document the reader cannot open.
    return {content, documentVersion: 1 as const}
}

export async function upgradeDocumentBodies(client: AppPrismaClient) {
    for (const model of ['article', 'projectHome', 'systemHomepage', 'noteContent'] as const) {
        let after = 0
        while (true) {
            const page = {where: {documentVersion: 0, id: {gt: after}}, orderBy: {id: 'asc' as const}, take: 32}
            const rows = model === 'noteContent'
                ? (await client.noteContent.findMany({
                    ...page, select: {
                        id: true,
                        content: true,
                        noteInfo: {
                            select: {
                                category: {
                                    select: {
                                        projectVersion: {
                                            select: {
                                                publishedAt: true,
                                                manifestVersion: true
                                            }
                                        }
                                    }
                                }
                            }
                        },
                    }
                })).map(({id, content, noteInfo}) => {
                    const version = noteInfo.category.projectVersion
                    return {id, content, freeze: version.publishedAt !== null && version.manifestVersion === 3}
                })
                : (await (client[model] as Pick<typeof client.article, 'findMany'>).findMany({
                    ...page,
                    select: {id: true, content: true}
                })).map(row => ({...row, freeze: false}))
            if (!rows.length) break
            for (const row of rows) {
                let data: ReturnType<typeof migrateMarkdownBody>
                try {
                    data = migrateMarkdownBody(row.content, row.freeze)
                } catch {
                    throw new Error(`Unable to migrate ${model} ${row.id}: unsupported document body`)
                }
                await (client[model] as Pick<typeof client.article, 'updateMany'>).updateMany({
                    where: {
                        id: row.id,
                        documentVersion: 0
                    }, data
                })
                after = row.id
            }
        }
    }
}
