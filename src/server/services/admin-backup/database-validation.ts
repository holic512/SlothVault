/**
 * @file database-validation.ts
 * @project SlothVault
 * @module Admin Database Backup Validation
 * @description Validates cross-record backup relations, immutable release metadata, and current portable records before mutation.
 * @logic Reject broken active relations, invalid homepage-cover settings, duplicate evidence identities, and invalid business fields before restoration.
 * @dependencies server/http/errors, backup constants, database backup schema
 * @index_tags admin,backup,database,validation,relations,request-limits
 * @author holic512
 */
import 'server-only'
import {convertMarkdownPayload} from './legacy-v2-21'
import {frozenMarkdownSource, parseStoredDocument} from '@/modules/document/core'
import {addPublicIdentifiers, parsePublicIdLegacyRow, publicIdentityCollections} from './legacy-v2-20'
import {stripEmptyRetiredCollections} from './retired-core-data'
import {discardRetiredCardPayload} from './retired-gift-cards'
import {validatePluginBackup} from '@/server/plugins/backup'
import {readDocumentationState} from '@/lib/project-documentation'
import {convertDocumentationPayload} from './legacy-v2-15'
import {convertWalletPayload} from './legacy-v2-14'
import {
    ACTIVE_BACKUP_COLLECTION_KEYS,
    DATABASE_BACKUP_VERSION,
    RESTORE_COMMIT_CONFIG_KEY,
    RETIRED_CARD_SOURCE_VERSIONS
} from './constants'
import {addLegacyMenuIcons} from './legacy-v2-18'
import {z} from 'zod'
import {PublicKey} from '@solana/web3.js'
import {attributionCollections, convertLegacyPayload, legacyAttributionFields} from './legacy-v2-13'
import {readAttribution} from '@/lib/user-attribution'
import {backupMap, backupSet, recordIndex, recordStore} from './record-store'
import {canonicalProjectVersionEvidenceMemo} from '@/server/services/project-version-evidence-protocol'
import {canonicalReleaseManifest, parseReleaseManifest, releaseManifestHash} from '@/server/services/release-manifest'

import {HttpError} from '@/server/http/errors'
import {extractStoredDocumentFiles, managedUploadPath} from '@/lib/managed-files'
import {parseHomepageCover, readHomepageCover} from '@/lib/homepage-cover'
import {CONFIG_KEYS} from '@/server/services/system-config'
import {
    type BackupData,
    type DatabaseImportPayload,
    databaseImportPayloadSchema,
    markdownBackupDataSchema,
} from './database-schema'

function invalidBackup(message: string): never {
    throw new HttpError(`Invalid backup data: ${message}`, 400, 400)
}

export function hasDatabaseErrorCode(error: unknown, code: string) {
    return (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: unknown }).code === code
    )
}

function mapById<T extends { id: string }>(label: string, items: T[]) {
    if (recordStore(items)) return recordIndex(items)
    const result = backupMap<T>(items)
    for (const item of items) {
        if (result.has(item.id)) invalidBackup(`duplicate ${label} id ${item.id}`)
        result.set(item.id, item)
    }
    return result
}

function assertUniqueField<T>(
    label: string,
    items: T[],
    valueOf: (item: T) => string | null,
) {
    const values = backupSet(items)
    for (const item of items) {
        const value = valueOf(item)
        if (value === null) continue
        if (values.has(value)) invalidBackup(`duplicate ${label} ${value}`)
        values.add(value)
    }
}

function assertReference<T>(
    index: Map<string, T>,
    id: string,
    label: string,
) {
    if (!index.has(id)) invalidBackup(`unknown ${label} ${id}`)
}

export function validateBackupRelations(data: BackupData) {
    for (const key of publicIdentityCollections) {
        const identities: Array<{ publicId: string; legacyUrlId: string | null }> = data[key]
        assertUniqueField(`${key} publicId`, identities, item => item.publicId)
        assertUniqueField(`${key} legacyUrlId`, identities, item => item.legacyUrlId)
    }
    if (data.giftCards.length || data.giftCardBatches.length) invalidBackup('Historical gift cards are retired; new cards must use generic plugin rows')
    validatePluginBackup(data)

    for (const [key, model] of Object.entries(attributionCollections)) {
        for (const row of data[key as keyof BackupData] as Array<Record<string, unknown>>) {
            const snapshots = readAttribution(row.attributionJson as string)
            const mandatory = !['pointTransaction', 'membershipGrant', 'noteInfo'].includes(model)
            for (const field of legacyAttributionFields[model]) {
                if (mandatory && row[field] === null && !snapshots[field]) invalidBackup(`Missing historical attribution: ${key}.${field}`)
            }
        }
    }
    const users = mapById('user', data.users)
    mapById('userWallet', data.userWallets)
    assertUniqueField('wallet binding address', data.userWallets, item => item.address)
    const firstWallets = backupMap<typeof data.userWallets[number]>(data.userWallets)
    for (const wallet of data.userWallets) {
        assertReference(users, wallet.userId, 'wallet binding userId')
        try {
            if (new PublicKey(wallet.address).toBase58() !== wallet.address) invalidBackup('non-canonical wallet address')
        } catch {
            invalidBackup('invalid wallet address')
        }
        const first = firstWallets.get(wallet.userId)
        if (!first || new Date(wallet.createdAt).getTime() < new Date(first.createdAt).getTime() || (new Date(wallet.createdAt).getTime() === new Date(first.createdAt).getTime() && BigInt(wallet.id) < BigInt(first.id))) firstWallets.set(wallet.userId, wallet)
    }
    for (const user of data.users) if (user.walletAddress !== (firstWallets.get(user.id)?.address ?? null)) invalidBackup('wallet projection mismatch')
    const pointTransactions = mapById('pointTransaction', data.pointTransactions)
    const giftCardBatches = mapById('giftCardBatch', data.giftCardBatches)
    const giftCards = mapById('giftCard', data.giftCards)
    const membershipLevels = mapById('membershipLevel', data.membershipLevels)
    const membershipGrants = mapById('membershipGrant', data.membershipGrants)
    const articles = mapById('article', data.articles)
    const projects = mapById('project', data.projects)
    const projectVersions = mapById('projectVersion', data.projectVersions)
    const categories = mapById('category', data.categories)
    const projectMenus = mapById('projectMenu', data.projectMenus)
    const projectHomes = mapById('projectHome', data.projectHomes)
    const noteInfos = mapById('noteInfo', data.noteInfos)
    const noteContents = mapById('noteContent', data.noteContents)
    const fileManagements = mapById('fileManagement', data.fileManagements)
    const systemConfigs = mapById('systemConfig', data.systemConfigs)
    for (const config of systemConfigs.values()) {
        if (config.configKey !== CONFIG_KEYS.SYSTEM_HOMEPAGE_COVER) continue
        let cover
        try {
            cover = parseHomepageCover(JSON.parse(config.configValue))
        } catch {
            invalidBackup('invalid homepage cover configuration')
        }
        if (!cover) invalidBackup('invalid homepage cover configuration')
    }
    const systemHomepages = mapById('systemHomepage', data.systemHomepages)
    const releaseCredentials = mapById('releaseCredential', data.releaseCredentials)
    mapById('releaseCredentialAttempt', data.releaseCredentialAttempts)

    for (const version of projectVersions.values()) {
        const state = readDocumentationState(version.documentationStateJson)
        if (version.publishedAt && state.pending) invalidBackup('published version has an unfinished documentation sync')
        const previous = state.clonedFromVersionId ? projectVersions.get(state.clonedFromVersionId) : null
        if (previous && previous.projectId !== version.projectId) invalidBackup('documentation source belongs to another project')
        for (const binding of state.categories) {
            const category = categories.get(binding.categoryId)
            if (!category || category.projectVersionId !== version.id) invalidBackup('documentation category belongs to another version')
        }
        for (const binding of state.documents) {
            const note = noteInfos.get(binding.noteId)
            if (!note || categories.get(note.categoryId)?.projectVersionId !== version.id) invalidBackup('documentation note belongs to another version')
        }
    }

    if (data.users.length > 0 && !data.users.some((user) => user.role === 'ADMIN')) {
        invalidBackup('user collection does not contain an administrator')
    }
    for (const item of pointTransactions.values()) {
        assertReference(users, item.userId, 'pointTransaction userId')
    }
    for (const item of giftCardBatches.values()) {
        if (item.createdById) assertReference(users, item.createdById, 'giftCardBatch createdById')
    }
    for (const item of giftCards.values()) {
        assertReference(giftCardBatches, item.batchId, 'giftCard batchId')
        if (item.redeemedById) assertReference(users, item.redeemedById, 'giftCard redeemedById')
    }
    assertUniqueField('membershipLevel rank', data.membershipLevels, (item) => String(item.rank))
    for (const item of membershipGrants.values()) {
        assertReference(users, item.userId, 'membershipGrant userId')
        assertReference(membershipLevels, item.membershipLevelId, 'membershipGrant membershipLevelId')
        if (item.grantedByUserId) assertReference(users, item.grantedByUserId, 'membershipGrant grantedByUserId')
        if (item.revokedByUserId) assertReference(users, item.revokedByUserId, 'membershipGrant revokedByUserId')
        if (item.expiresAt && new Date(item.expiresAt).getTime() <= new Date(item.grantedAt).getTime()) {
            invalidBackup(`membershipGrant ${item.id} expires before its grant time`)
        }
    }
    for (const item of data.articles) {
        if (item.status === 1 && (!item.publishedAt || item.isDeleted)) {
            invalidBackup(`published article ${item.id} must be visible and have publishedAt`)
        }
        if (item.requiredMembershipLevelId) {
            assertReference(membershipLevels, item.requiredMembershipLevelId, 'article requiredMembershipLevelId')
        }
        assertUniqueField('article membership type', item.allowedMembershipLevelIds, (id) => id)
        for (const id of item.allowedMembershipLevelIds) assertReference(membershipLevels, id, 'article membership type')
    }

    for (const item of data.projects) {
        for (const [mode, ids] of [[item.readAccessMode, item.readMembershipLevelIds], [item.downloadAccessMode, item.downloadMembershipLevelIds]] as const) {
            if ((mode === 'MEMBERSHIPS') !== (ids.length > 0)) invalidBackup(`project ${item.id} has an inconsistent membership policy`)
            assertUniqueField('project membership type', ids, (id) => id)
            for (const id of ids) assertReference(membershipLevels, id, 'project membership type')
        }
    }

    mapById('fileReference', data.fileReferences)
    assertUniqueField('file reference source', data.fileReferences, (item) => `${item.fileId}:${item.sourceType}:${item.sourceId}:${item.usage}`)
    for (const reference of data.fileReferences) {
        assertReference(fileManagements, reference.fileId, 'fileReference fileId')
        if (reference.projectId) assertReference(projects, reference.projectId, 'fileReference projectId')
        let expectedProjectId: string | null = null
        let content = ''
        let menuPath: string | null = null
        let mediaPath: string | null = null
        switch (reference.sourceType) {
            case 'NOTE_CONTENT': {
                assertReference(noteContents, reference.sourceId, 'fileReference content')
                const note = noteInfos.get(noteContents.get(reference.sourceId)!.noteInfoId)
                const category = note && categories.get(note.categoryId)
                expectedProjectId = category ? projectVersions.get(category.projectVersionId)?.projectId ?? null : null
                content = noteContents.get(reference.sourceId)!.content
                break
            }
            case 'PROJECT_HOME':
                assertReference(projectHomes, reference.sourceId, 'fileReference project home')
                expectedProjectId = projectHomes.get(reference.sourceId)!.projectId
                content = projectHomes.get(reference.sourceId)!.content
                break
            case 'PROJECT_MENU':
                assertReference(projectMenus, reference.sourceId, 'fileReference menu')
                expectedProjectId = projectMenus.get(reference.sourceId)!.projectId
                menuPath = managedUploadPath(projectMenus.get(reference.sourceId)!.url ?? undefined)
                break
            case 'ARTICLE':
                assertReference(articles, reference.sourceId, 'fileReference article')
                content = articles.get(reference.sourceId)!.content
                mediaPath = managedUploadPath(articles.get(reference.sourceId)!.cover ?? undefined)
                break
            case 'SYSTEM_HOMEPAGE':
                assertReference(systemHomepages, reference.sourceId, 'fileReference homepage')
                content = systemHomepages.get(reference.sourceId)!.content
                break
            case 'PROJECT_AVATAR':
                assertReference(projects, reference.sourceId, 'fileReference project avatar')
                expectedProjectId = reference.sourceId
                mediaPath = managedUploadPath(projects.get(reference.sourceId)!.avatar ?? undefined)
                break
            case 'USER_AVATAR':
                assertReference(users, reference.sourceId, 'fileReference user avatar')
                mediaPath = managedUploadPath(users.get(reference.sourceId)!.avatar ?? undefined)
                break
            case 'SYSTEM_CONFIG': {
                assertReference(systemConfigs, reference.sourceId, 'fileReference system config')
                const config = systemConfigs.get(reference.sourceId)!
                if (([CONFIG_KEYS.SYSTEM_LOGO_FILE_PATH, CONFIG_KEYS.SYSTEM_FAVICON_FILE_PATH] as string[]).includes(config.configKey)) mediaPath = managedUploadPath(`/${config.configValue}`)
                if (config.configKey === CONFIG_KEYS.SYSTEM_HOMEPAGE_COVER) mediaPath = readHomepageCover(config.configValue).filePath || null
                break
            }
        }
        if (reference.projectId !== expectedProjectId) invalidBackup('fileReference project does not match its source')
        const filePath = fileManagements.get(reference.fileId)!.filePath
        const links = reference.sourceType === 'PROJECT_MENU' ? [{
            filePath: menuPath,
            usage: 'DOWNLOAD'
        }] : [...extractStoredDocumentFiles(content), {filePath: mediaPath, usage: 'READ_MEDIA'}]
        if (!links.some((link) => link.filePath === filePath && link.usage === reference.usage)) invalidBackup('fileReference file is absent from its source')
    }

    for (const item of data.projectVersions) {
        assertReference(projects, item.projectId, 'projectId')
        const releaseFields = [
            item.releaseId,
            item.releaseHash,
            item.manifestVersion,
            item.publishedAt,
        ]
        const present = releaseFields.filter((value) => value !== null).length
        if (present !== 0 && present !== releaseFields.length) {
            invalidBackup(`projectVersion ${item.id} has partial release metadata`)
        }
        if (present === 0 && item.status !== 0) {
            invalidBackup(`draft projectVersion ${item.id} must have status 0`)
        }
        if (present === releaseFields.length && item.status !== 0 && item.status !== 1) {
            invalidBackup(`published projectVersion ${item.id} must have status 0 or 1`)
        }
        if (present === releaseFields.length) {
            try {
                const snapshot = parseReleaseManifest(item.releaseManifestJson, item.manifestVersion)
                if (snapshot.version !== item.version || releaseManifestHash(item.releaseManifestJson!) !== item.releaseHash) throw new Error('Snapshot digest mismatch')
            } catch {
                invalidBackup(`projectVersion ${item.id} has invalid publication snapshot`)
            }
        } else if (item.releaseManifestJson !== null) invalidBackup(`draft projectVersion ${item.id} has a publication snapshot`)
        if (present === releaseFields.length && item.isDeleted) {
            invalidBackup(`published projectVersion ${item.id} cannot be deleted`)
        }
    }
    for (const item of data.categories) {
        assertReference(projectVersions, item.projectVersionId, 'projectVersionId')
    }
    for (const item of data.projectMenus) {
        assertReference(projects, item.projectId, 'projectId')
        if (item.parentId) {
            const parent = projectMenus.get(item.parentId)
            if (!parent) invalidBackup(`unknown projectMenu parentId ${item.parentId}`)
            if (parent.projectId !== item.projectId) {
                invalidBackup(`projectMenu ${item.id} parent belongs to another project`)
            }
        }
    }
    for (const item of data.projectHomes) {
        assertReference(projects, item.projectId, 'projectId')
    }
    for (const item of data.noteInfos) {
        assertReference(categories, item.categoryId, 'categoryId')
        if (item.authorId && users.size > 0) assertReference(users, item.authorId, 'authorId')
    }
    for (const item of data.noteContents) {
        assertReference(noteInfos, item.noteInfoId, 'noteInfoId')
        const category = categories.get(noteInfos.get(item.noteInfoId)!.categoryId)!
        const version = projectVersions.get(category.projectVersionId)!
        if (version.publishedAt && version.manifestVersion === 3 && frozenMarkdownSource(parseStoredDocument(item.content)) === null) invalidBackup(`noteContent ${item.id} is not a sealed v3 body`)
    }
    for (const item of data.releaseCredentials) {
        const version = projectVersions.get(item.projectVersionId)
        if (!version) {
            invalidBackup(`unknown releaseCredential projectVersionId ${item.projectVersionId}`)
        }
        if (item.issuerUserId) assertReference(users, item.issuerUserId, 'releaseCredential issuerUserId')

        if (item.noteContentId !== null) {
            invalidBackup(`project-version releaseCredential ${item.id} cannot reference note content`)
        }
        if (!version.releaseId || !version.releaseHash || version.manifestVersion === null) {
            invalidBackup(`releaseCredential ${item.id} references an unpublished project version`)
        }
        if (
            item.subjectId !== version.releaseId ||
            item.subjectHash !== version.releaseHash ||
            item.subjectManifestVersion !== version.manifestVersion
        ) {
            invalidBackup(`releaseCredential ${item.id} does not match project version release metadata`)
        }
        try {
            const memo = JSON.parse(item.memo)
            const manifest = parseReleaseManifest(canonicalReleaseManifest(memo.manifest), version.manifestVersion)
            const canonical = canonicalProjectVersionEvidenceMemo({
                installationId: memo.installationId,
                releaseId: version.releaseId!,
                manifest,
                releaseHash: version.releaseHash!,
                network: item.network,
                signer: item.signerAddress
            })
            if (typeof memo.installationId !== 'string' || !memo.installationId || canonical !== item.memo || canonicalReleaseManifest(manifest) !== version.releaseManifestJson) throw new Error('Memo snapshot mismatch')
        } catch {
            invalidBackup(`releaseCredential ${item.id} has invalid publication Memo`)
        }
    }
    for (const item of data.releaseCredentialAttempts) {
        assertReference(releaseCredentials, item.credentialId, 'releaseCredentialAttempt credentialId')
        if (item.issuerUserId) assertReference(users, item.issuerUserId, 'releaseCredentialAttempt issuerUserId')
        const credential = releaseCredentials.get(item.credentialId)!
        try {
            const memo = JSON.parse(item.memo)
            const current = JSON.parse(credential.memo)
            if (memo.releaseId !== current.releaseId || memo.releaseHash !== current.releaseHash || memo.network !== credential.network || memo.signer !== item.signerAddress || canonicalReleaseManifest(memo.manifest) !== canonicalReleaseManifest(current.manifest)) throw new Error('Attempt snapshot mismatch')
        } catch {
            invalidBackup(`releaseCredentialAttempt ${item.id} differs from its publication snapshot`)
        }
    }
    const homeProjects = backupSet(data.projectHomes)
    for (const home of projectHomes.values()) {
        if (homeProjects.has(home.projectId)) {
            invalidBackup(`multiple projectHomes for projectId ${home.projectId}`)
        }
        homeProjects.add(home.projectId)
    }

    const menuStore = recordStore(data.projectMenus)
    if (menuStore) {
        menuStore.db.exec("CREATE INDEX IF NOT EXISTS relation_parentId ON records(collection,json_extract(json,'$.parentId'))")
        const result = menuStore.db.prepare(`WITH RECURSIVE tree(id) AS (SELECT id FROM records WHERE collection='projectMenus' AND json_extract(json,'$.parentId') IS NULL UNION ALL SELECT r.id FROM records r JOIN tree t ON json_extract(r.json,'$.parentId')=t.id WHERE r.collection='projectMenus') SELECT count(*) AS n FROM tree`).get() as {
            n: number
        }
        if (result.n !== projectMenus.size) invalidBackup('projectMenu parent cycle detected')
    } else {
        const menuChildren = new Map<string, string[]>()
        const menuQueue: string[] = []
        for (const menu of projectMenus.values()) {
            if (!menu.parentId) {
                menuQueue.push(menu.id)
                continue
            }
            const children = menuChildren.get(menu.parentId) || []
            children.push(menu.id)
            menuChildren.set(menu.parentId, children)
        }
        let visitedMenus = 0
        for (let index = 0; index < menuQueue.length; index += 1) {
            const id = menuQueue[index]
            visitedMenus += 1
            for (const childId of menuChildren.get(id) || []) {
                menuQueue.push(childId)
            }
        }
        if (visitedMenus !== projectMenus.size) {
            invalidBackup('projectMenu parent cycle detected')
        }
    }

    assertUniqueField('configKey', data.systemConfigs, (item) => item.configKey)
    assertUniqueField('username', data.users, (item) => item.username)
    assertUniqueField(
        'email',
        data.users.filter((item): item is typeof item & { email: string } => item.email !== null),
        (item) => item.email,
    )
    assertUniqueField(
        'walletAddress',
        data.users.filter(
            (item): item is typeof item & { walletAddress: string } => item.walletAddress !== null,
        ),
        (item) => item.walletAddress,
    )
    assertUniqueField('giftCard codeHash', data.giftCards, (item) => item.codeHash)
    assertUniqueField(
        'releaseId',
        data.projectVersions.filter(
            (item): item is typeof item & { releaseId: string } => item.releaseId !== null,
        ),
        (item) => item.releaseId,
    )
    assertUniqueField(
        'noteContent evidenceId',
        data.noteContents.filter(
            (item): item is typeof item & { evidenceId: string } => item.evidenceId !== null,
        ),
        (item) => item.evidenceId,
    )
    assertUniqueField(
        'releaseCredential subject/network',
        data.releaseCredentials,
        (item) => {
            const version = projectVersions.get(item.projectVersionId)
            const subjectId = item.subjectId || version?.releaseId || ''
            return `${item.subjectType}:${subjectId}:${item.network}`
        },
    )
    assertUniqueField(
        'releaseCredential transactionSignature',
        data.releaseCredentials.filter(
            (item): item is typeof item & { transactionSignature: string } =>
                item.transactionSignature !== null,
        ),
        (item) => item.transactionSignature,
    )
}

export function parseDatabaseImportPayload(input: unknown): DatabaseImportPayload {
    if (input && typeof input === 'object' && 'data' in input && input.data && typeof input.data === 'object' && !Array.isArray(input.data)) input = {
        ...input,
        data: stripEmptyRetiredCollections(input.data as Record<string, unknown>)
    }
    const sourceVersion = (input as { version?: string } | null)?.version
    if (input && typeof input === 'object' && 'version' in input && input.version === '2.13.0') input = {
        version: '2.21.0',
        mode: 'overwrite',
        data: convertLegacyPayload(input)
    }
    if (input && typeof input === 'object' && 'version' in input && input.version === '2.14.0') input = {
        version: '2.21.0',
        mode: 'overwrite',
        data: convertWalletPayload(input)
    }
    if (input && typeof input === 'object' && 'version' in input && input.version === '2.15.0') input = {
        version: '2.21.0',
        mode: 'overwrite',
        data: convertDocumentationPayload(input)
    }
    if (input && typeof input === 'object' && 'version' in input && input.version === '2.16.0') {
        const legacy = z.object({
            version: z.literal('2.16.0'),
            mode: z.literal('overwrite'),
            data: z.record(z.string(), z.unknown())
        }).strict().parse(input)
        if (Object.keys(legacy.data).some(key => key.startsWith('plugin'))) invalidBackup('plugin collections cannot use a legacy version')
        const data = addLegacyMenuIcons(legacy.data)
        for (const [key, rows] of Object.entries(data)) if (Array.isArray(rows)) for (const row of rows) parsePublicIdLegacyRow(key, row)
        input = {
            version: '2.21.0',
            mode: 'overwrite',
            data: {
                ...addPublicIdentifiers(data),
                pluginInstallations: [],
                pluginTables: [],
                pluginMigrations: [],
                pluginPointReceipts: [],
                pluginRows: []
            }
        }
    }
    if (sourceVersion === '2.17.0' || sourceVersion === '2.18.0' || sourceVersion === '2.19.0' || sourceVersion === '2.20.0') {
        const legacy = z.object({
            version: z.literal(sourceVersion),
            mode: z.literal('overwrite'),
            data: z.record(z.string(), z.unknown())
        }).strict().parse(input)
        const data = sourceVersion === '2.17.0' || sourceVersion === '2.18.0' ? addLegacyMenuIcons(legacy.data) : legacy.data
        for (const [key, rows] of Object.entries(data)) if (Array.isArray(rows)) for (const row of rows) parsePublicIdLegacyRow(key, row)
        input = {version: '2.21.0', mode: 'overwrite', data: addPublicIdentifiers(data)}
    }
    if (sourceVersion && RETIRED_CARD_SOURCE_VERSIONS.has(sourceVersion) && input && typeof input === 'object' && 'data' in input) input = {
        ...input,
        data: discardRetiredCardPayload(input.data as Record<string, unknown>)
    }
    const source = input as { data?: Record<string, unknown> }
    if (!source?.data || ACTIVE_BACKUP_COLLECTION_KEYS.some(key => !Array.isArray(source.data![key]))) invalidBackup('complete backup is missing a collection')
    if ((input as { version?: string }).version === '2.21.0') {
        const legacy = z.strictObject({
            version: z.literal('2.21.0'),
            mode: z.literal('overwrite'),
            data: markdownBackupDataSchema
        }).safeParse(input)
        if (!legacy.success) invalidBackup(legacy.error.issues[0]?.message ?? 'invalid Markdown backup')
        input = {version: DATABASE_BACKUP_VERSION, mode: 'overwrite', data: convertMarkdownPayload(legacy.data.data)}
    }
    const parsed = databaseImportPayloadSchema.safeParse(input)
    if (!parsed.success) invalidBackup(parsed.error.issues[0]?.message ?? 'invalid structure')
    for (const project of source.data.projects as Record<string, unknown>[]) {
        if (['readAccessMode', 'downloadAccessMode', 'readMembershipLevelIds', 'downloadMembershipLevelIds'].some(key => !Object.hasOwn(project, key) || project[key] === undefined)) invalidBackup('project access policy is missing')
    }
    for (const article of source.data.articles as Record<string, unknown>[]) if (!Object.hasOwn(article, 'allowedMembershipLevelIds')) invalidBackup('article access policy is missing')
    if (parsed.data.data.systemConfigs.some(item => item.configKey === RESTORE_COMMIT_CONFIG_KEY)) invalidBackup('restore control metadata cannot be imported')
    validateBackupRelations(parsed.data.data)
    return parsed.data
}
