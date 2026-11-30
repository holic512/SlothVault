import {legacyDocument, serializeDocument} from '@/modules/document/core'
import {fromMarkdown} from '@/modules/document/interop/markdown'
import {canonicalReleaseManifest, releaseManifestHash} from './release-manifest'
import {describe, expect, it} from 'vitest'
import {randomUUID} from 'node:crypto'

import type {BackupData} from './admin-backup/database-schema'
import {parseDatabaseImportPayload as parse} from './admin-backup/database-validation'
import {RETIRED_CORE_COLLECTIONS} from './admin-backup/retired-core-data'
import {DATABASE_BACKUP_VERSION} from './admin-backup/constants'

const parseDatabaseImportPayload = (input: { data: unknown; version?: string; mode?: string }) => parse({
    ...input,
    version: DATABASE_BACKUP_VERSION,
    mode: 'overwrite'
})

const publicIdentity = () => ({publicId: randomUUID(), legacyUrlId: null})

function removePublicIdentities(data: Record<string, unknown>) {
    for (const key of ['articles', 'projects', 'projectVersions', 'noteInfos']) {
        for (const row of data[key] as Array<Record<string, unknown>>) {
            delete row.publicId;
            delete row.legacyUrlId
        }
    }
    return data
}

const timestamp = '2026-07-19T00:00:00.000Z'

function emptyBackup(): BackupData {
    return {
        users: [],
        userWallets: [],
        userDeletionRecords: [],
        pointTransactions: [],
        pluginInstallations: [], pluginTables: [], pluginMigrations: [], pluginPointReceipts: [], pluginRows: [],
        giftCardBatches: [],
        giftCards: [],
        membershipLevels: [],
        membershipGrants: [],
        articles: [],
        projects: [
            {
                ...publicIdentity(), id: '1',
                projectName: 'project',
                avatar: null,
                weight: 0,
                status: 1,
                requireAuth: false,
                readAccessMode: 'PUBLIC',
                downloadAccessMode: 'FOLLOW_READ',
                readMembershipLevelIds: [],
                downloadMembershipLevelIds: [],
                createdAt: timestamp,
                updatedAt: timestamp,
                isDeleted: false,
            },
        ],
        projectVersions: [],
        categories: [],
        projectMenus: [],
        projectHomes: [],
        noteInfos: [],
        noteContents: [],
        fileManagements: [],
        fileReferences: [],
        systemConfigs: [],
        systemHomepages: [],
        releaseCredentials: [],
        releaseCredentialAttempts: [],
    }
}

describe('project menu icon backup contracts', () => {
    const menu = {
        id: '2', projectId: '1', parentId: null, label: 'Menu', url: null, isExternal: false,
        weight: 0, status: 1, createdAt: timestamp, updatedAt: timestamp, isDeleted: false
    }

    it.each([null, 'github', 'none'] as const)('retains explicit current icon %s', icon => {
        const data = emptyBackup()
        data.projectMenus = [{...menu, icon}]
        expect(parse({version: DATABASE_BACKUP_VERSION, mode: 'overwrite', data}).data.projectMenus[0].icon).toBe(icon)
    })

    it.each([undefined, '', 'Github', 'unknown', 42, false, {}])('rejects missing or invalid current icons: %s', icon => {
        const data = {...emptyBackup(), projectMenus: [{...menu, icon}]}
        expect(() => parse({version: DATABASE_BACKUP_VERSION, mode: 'overwrite', data})).toThrow()
    })

    it.each(['2.13.0', '2.14.0', '2.15.0', '2.16.0', '2.17.0', '2.18.0'])('converts %s JSON menus and rejects a new field disguised as legacy data', version => {
        const data: Record<string, unknown> = removePublicIdentities({...emptyBackup(), projectMenus: [menu]})
        if (version <= '2.16.0') for (const key of Object.keys(data)) if (key.startsWith('plugin')) delete data[key]
        if (version <= '2.14.0') delete data.userWallets
        if (version === '2.13.0') delete data.userDeletionRecords
        expect(parse({version, mode: 'overwrite', data}).data.projectMenus[0].icon).toBeNull()
        expect(() => parse({
            version,
            mode: 'overwrite',
            data: {...data, projectMenus: [{...menu, icon: null}]}
        })).toThrow()
    })
})

describe('database backup system branding validation', () => {
    it('retains a system-logo path independently of file record IDs', () => {
        const data = emptyBackup()
        const filePath = 'uploads/system-logo/6e2c5774-3a95-4c34-8ac2-17dc8d7df5cf.png'
        data.fileManagements.push({
            id: '91',
            originalName: 'logo.png',
            fileName: '6e2c5774-3a95-4c34-8ac2-17dc8d7df5cf.png',
            filePath,
            fileSize: '1200',
            businessType: 'SystemLogo',
            status: 1,
            createTime: timestamp,
        })
        data.systemConfigs.push({
            id: '92',
            configKey: 'SYSTEM_LOGO_FILE_PATH',
            configValue: filePath,
            description: 'Optional managed system logo',
            createdAt: timestamp,
            updatedAt: timestamp,
        })

        const parsed = parseDatabaseImportPayload({data, mode: 'insert'}).data
        expect(parsed.systemConfigs[0].configValue).toBe(parsed.fileManagements[0].filePath)
    })
})

describe('database backup independent article validation', () => {
    it('accepts visible and withdrawn 2.6 articles while rejecting an incomplete publication state', () => {
        const data = emptyBackup()
        data.articles.push({
            ...publicIdentity(),
            id: '40',
            title: 'Independent article',
            summary: null,
            cover: null,
            documentVersion: 1, content: serializeDocument(fromMarkdown('# Body')),
            status: 1,
            requiredMembershipLevelId: null,
            allowedMembershipLevelIds: [],
            publishedAt: timestamp,
            createdAt: timestamp,
            updatedAt: timestamp,
            isDeleted: false,
        })
        expect(parseDatabaseImportPayload({data, version: '2.6.0'}).data.articles).toHaveLength(1)

        data.articles[0].publishedAt = null
        expect(() => parseDatabaseImportPayload({data, version: '2.6.0'})).toThrow(/published article/)
    })

    it('rejects article covers outside the managed article-cover directory', () => {
        const data = emptyBackup()
        data.articles.push({
            ...publicIdentity(),
            id: '41',
            title: 'Unsafe cover',
            summary: null,
            cover: 'https://example.com/cover.png',
            documentVersion: 1, content: serializeDocument(fromMarkdown('# Body')),
            status: 0,
            requiredMembershipLevelId: null,
            allowedMembershipLevelIds: [],
            publishedAt: null,
            createdAt: timestamp,
            updatedAt: timestamp,
            isDeleted: false,
        })

        expect(() => parseDatabaseImportPayload({data, version: '2.6.0'})).toThrow(/article-cover/)
    })
})

describe('database backup membership validation', () => {
    it('accepts levels, grants, and member-only article references as one relation-closed snapshot', () => {
        const data = emptyBackup()
        data.users.push({
            id: '7',
            username: 'admin',
            password: 'hash',
            passwordConfigured: true,
            usernameChangeMonth: null,
            usernameChangeCount: 0,
            credentialsRevision: 0,
            email: null,
            displayName: null,
            avatar: null,
            bio: null,
            role: 'ADMIN',
            status: 1,
            pointsBalance: 20,
            walletAddress: null,
            lastLoginAt: null,
            createdAt: timestamp,
            updatedAt: timestamp,
        })
        data.membershipLevels.push({
            id: '11', name: 'VIP', rank: 1, pricePoints: 10, validityDays: 30,
            status: 1, createdAt: timestamp, updatedAt: timestamp,
        })
        data.membershipGrants.push({
            attributionJson: '{}',
            id: '12', userId: '7', membershipLevelId: '11', source: 'POINT_PURCHASE',
            pointsCost: 10, grantedByUserId: null, grantedAt: timestamp,
            expiresAt: '2026-08-20T00:00:00.000Z', revokedAt: null, revokedByUserId: null,
        })
        data.articles.push({
            ...publicIdentity(),
            id: '13',
            title: 'Member article',
            summary: null,
            cover: null,
            documentVersion: 1,
            content: serializeDocument(fromMarkdown('# Body')),
            status: 1,
            requiredMembershipLevelId: '11',
            allowedMembershipLevelIds: [],
            publishedAt: timestamp,
            createdAt: timestamp,
            updatedAt: timestamp,
            isDeleted: false,
        })

        const parsed = parseDatabaseImportPayload({data, version: '2.7.0'}).data
        expect(parsed.membershipGrants[0].membershipLevelId).toBe('11')
        expect(parsed.articles[0].requiredMembershipLevelId).toBe('11')

        parsed.membershipLevels.push({...parsed.membershipLevels[0], id: '14'})
        expect(() => parseDatabaseImportPayload({data: parsed, version: '2.7.0'})).toThrow(/membershipLevel rank/)
    })
})

describe('database backup release validation', () => {
    it('round-trips note-content evidence identity and validates its parent version', () => {
        const data = emptyBackup()
        const evidenceId = '61785fd5-b940-48ae-9300-06c05dd49686'
        data.users.push({
            id: '7',
            username: 'admin',
            password: 'hash',
            passwordConfigured: true,
            usernameChangeMonth: null,
            usernameChangeCount: 0,
            credentialsRevision: 0,
            email: null,
            displayName: null,
            avatar: null,
            bio: null,
            role: 'ADMIN',
            status: 1,
            pointsBalance: 0,
            walletAddress: null,
            lastLoginAt: null,
            createdAt: timestamp,
            updatedAt: timestamp,
        })
        data.projectVersions.push({
            ...publicIdentity(),
            id: '2',
            projectId: '1',
            version: 'published',
            description: null,
            weight: 1,
            status: 1,
            releaseId: 'b98bce11-168d-4d74-bfc0-975e083c3fe3', ...snapshot('published'),
            documentationStateJson: null,
            manifestVersion: 3,
            publishedAt: timestamp,
            createdAt: timestamp,
            updatedAt: timestamp,
            isDeleted: false,
        })
        data.categories.push({
            id: '3', projectVersionId: '2', categoryName: 'Guides', weight: 0, status: 1,
            createdAt: timestamp, updatedAt: timestamp, isDeleted: false,
        })
        data.noteInfos.push({
            ...publicIdentity(), attributionJson: '{}',
            id: '4', categoryId: '3', authorId: '7', noteTitle: 'Start', tags: [], weight: 0, status: 1,
            createdAt: timestamp, updatedAt: timestamp, isDeleted: false,
        })
        data.noteContents.push({
            id: '5',
            noteInfoId: '4',
            evidenceId,
            documentVersion: 1,
            content: serializeDocument(legacyDocument('# Start')),
            versionNote: 'v1',
            isPrimary: true,
            status: 1,
            createdAt: timestamp,
            updatedAt: timestamp,
            isDeleted: false,
        })
        const parsed = parseDatabaseImportPayload({data, version: '2.5.0'})
        expect(parsed.data.noteContents[0].evidenceId).toBe(evidenceId)
        expect(parsed.data.releaseCredentials).toEqual([])

        parsed.data.categories[0].projectVersionId = '999'
        expect(() => parseDatabaseImportPayload({data: parsed.data, version: '2.5.0'})).toThrow(/projectVersionId/)
    })

})

describe('content manifest v3 backup contract', () => {
    it('allows repeated body hashes and keeps release IDs unique', () => {
        const data = emptyBackup()
        data.projectVersions = [1, 2].map(id => ({
            ...publicIdentity(),
            id: String(id), projectId: '1', version: `v${id}`, description: null, weight: 0,
            status: 1, releaseId: `550e8400-e29b-41d4-a716-44665544000${id}`,
            ...snapshot(`v${id}`), documentationStateJson: null, manifestVersion: 3, publishedAt: timestamp,
            createdAt: timestamp, updatedAt: timestamp, isDeleted: false,
        }))
        expect(parseDatabaseImportPayload({data, version: '2.7.0'}).data.projectVersions).toHaveLength(2)
        data.projectVersions[1].releaseId = data.projectVersions[0].releaseId
        expect(() => parseDatabaseImportPayload({data, version: '2.7.0'})).toThrow(/releaseId/)
    })
})

function snapshot(version: string) {
    const releaseManifestJson = canonicalReleaseManifest({
        schema: 3,
        projectName: 'project',
        version,
        contentHash: 'a'.repeat(64)
    })
    return {releaseManifestJson, releaseHash: releaseManifestHash(releaseManifestJson)}
}

describe('current database format', () => {
    it('rejects old versions, insert operations, and omitted collections', () => {
        const data = emptyBackup()
        expect(() => parse({data, mode: 'overwrite', version: '2.12.0'})).toThrow()
        expect(() => parse({data, mode: 'insert', version: DATABASE_BACKUP_VERSION})).toThrow()
        Reflect.deleteProperty(data, 'pluginRows')
        expect(() => parse({data, mode: 'overwrite', version: DATABASE_BACKUP_VERSION})).toThrow(/missing a collection/)
    })
    it('requires explicit access policies rather than widening missing permissions', () => {
        const data = emptyBackup()
        Reflect.deleteProperty(data.projects[0], 'readAccessMode')
        expect(() => parseDatabaseImportPayload({data})).toThrow(/access policy/)
    })
})


describe('explicit pre-plugin 2.16 source envelope', () => {
    it('converts only an explicit overwrite request and rejects ignored outer fields', () => {
        const data = Object.fromEntries(Object.entries(removePublicIdentities(emptyBackup())).filter(([key]) => !key.startsWith('plugin')))
        expect(parse({version: '2.16.0', mode: 'overwrite', data}).version).toBe(DATABASE_BACKUP_VERSION)
        expect(() => parse({version: '2.16.0', mode: 'append', data})).toThrow()
        expect(() => parse({version: '2.16.0', mode: 'overwrite', data, unexpected: true})).toThrow()
    })
})

// Historical collection names are compatibility guards, never active business models.
describe('retired core backup guard', () => {
    it('accepts empty historical padding without returning retired collections', () => {
        const data = {...emptyBackup(), ...Object.fromEntries(RETIRED_CORE_COLLECTIONS.map(key => [key, []]))}
        const parsed = parseDatabaseImportPayload({data}).data
        for (const key of RETIRED_CORE_COLLECTIONS) expect(parsed).not.toHaveProperty(key)
        expect(data).toHaveProperty(RETIRED_CORE_COLLECTIONS[0])
    })
    it.each(RETIRED_CORE_COLLECTIONS)('rejects nonempty or malformed %s instead of silently discarding it', key => {
        for (const value of [[{id: '1'}], null, {}]) {
            expect(() => parseDatabaseImportPayload({
                data: {
                    ...emptyBackup(),
                    [key]: value
                }
            })).toThrow(expect.objectContaining({status: 400, data: {reason: 'BACKUP_RETIRED_CORE_DATA'}}))
        }
    })
})
