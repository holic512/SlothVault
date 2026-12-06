/**
 * @file compatibility.ts
 * @project SlothVault
 * @module Backup Data Compatibility
 * @description Validates portable backup format and data version against the current schema contract.
 * @logic Accept only formatVersion 2 snapshots matching the current DATABASE_BACKUP_VERSION.
 * @dependencies backup data contracts, portable database export, private record store
 * @index_tags backup,version,compatibility,restore
 * @author holic512
 */
import 'server-only'
import type {DatabaseImportPayload} from './database-schema'
import type {BackupCompatibility} from '@/types/backup'
import {HttpError} from '@/server/http/errors'
import {ACTIVE_BACKUP_COLLECTION_KEYS, DATABASE_BACKUP_VERSION} from './constants'
import {parseBackupRow, storedPayload} from './database-export'
import type {RecordStore} from './record-store'

type BackupVersionAdapter = {
    collectionKeys: readonly string[]
    parseRow: (key: string, value: unknown) => { id: string }
    toCurrentPayload: (store: RecordStore) => DatabaseImportPayload
}

const currentAdapter: BackupVersionAdapter = {
    collectionKeys: ACTIVE_BACKUP_COLLECTION_KEYS,
    parseRow: parseBackupRow,
    toCurrentPayload: storedPayload,
}

export function backupCompatibility(manifest: {
    formatVersion?: unknown
    databaseVersion?: unknown
}): BackupCompatibility {
    const sourceVersion = typeof manifest.databaseVersion === 'string' ? manifest.databaseVersion : ''
    const common = {sourceVersion, targetVersion: DATABASE_BACKUP_VERSION}
    if (manifest.formatVersion !== 2) return {...common, status: 'unsupported', reason: 'format'}
    if (sourceVersion !== DATABASE_BACKUP_VERSION) return {...common, status: 'unsupported', reason: 'data-version'}
    return {...common, status: 'current', reason: null}
}

export function requireBackupCompatibility(manifest: {
    formatVersion?: unknown
    databaseVersion?: unknown
}): BackupVersionAdapter {
    const compatibility = backupCompatibility(manifest)
    if (compatibility.status === 'unsupported') throw new HttpError('Unsupported backup format or data version', 400, 400, {
        reason: 'BACKUP_UNSUPPORTED_FORMAT',
        compatibility,
    })
    return currentAdapter
}
