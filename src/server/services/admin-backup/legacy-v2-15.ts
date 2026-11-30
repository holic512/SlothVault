/**
 * @file legacy-v2-15.ts
 * @project SlothVault
 * @module Documentation Backup Compatibility
 * @description Validates pre-documentation backup rows before converting them to the current format.
 * @logic Reject documentation metadata in old source rows and add null only after original-row validation.
 * @dependencies backup row schemas, RecordStore
 * @index_tags backup,compatibility,documentation
 * @author holic512
 */
import 'server-only'
import {addPublicIdentifiers, prePublicIdDataSchema} from './legacy-v2-20'
import {z} from 'zod'
import {legacyProjectMenuSchema, markdownBackupDataSchema as backupDataSchema} from './database-schema'
import {addLegacyMenuIcons, parseMenuLegacyRow} from './legacy-v2-18'
import type {RecordStore} from './record-store'

const oldVersionSchema = prePublicIdDataSchema.shape.projectVersions.element.omit({documentationStateJson: true})

export function parseDocumentationLegacyRow(key: string, value: unknown): { id: string } {
    return key === 'projectVersions' ? oldVersionSchema.parse(value) : parseMenuLegacyRow(key, value)
}

export function convertDocumentationStore(store: RecordStore) {
    for (const row of store.iterate<Record<string, unknown> & { id: string }>('projectVersions')) {
        store.statement('UPDATE records SET json=? WHERE collection=? AND id=?').run(JSON.stringify({
            ...row,
            documentationStateJson: null
        }), 'projectVersions', row.id)
    }
}

const oldDataSchema = prePublicIdDataSchema.extend({
    projectVersions: z.array(oldVersionSchema),
    projectMenus: z.array(legacyProjectMenuSchema)
})
const oldPayloadSchema = z.strictObject({
    version: z.literal('2.15.0'),
    mode: z.literal('overwrite'),
    data: oldDataSchema
})

export function convertDocumentationPayload(input: unknown) {
    return backupDataSchema.parse(addPublicIdentifiers(addLegacyMenuIcons(oldPayloadSchema.parse(input).data)))
}
