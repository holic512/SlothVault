/**
 * @file project-version-release.ts
 * @project SlothVault
 * @module Project Version Release
 * @description Owns publication, content integrity, metadata locks, and atomic cloning into new or empty drafts.
 * @logic Serialize draft writes through a version revision lock, share publishability validation with non-mutating preflight, atomically save an immutable v4 publication snapshot, rebuild it using the frozen name and original v3/v4 format for verification, and clone published or explicitly revision-locked draft trees with remapped documentation identities.
 * @dependencies node:crypto, Prisma transactions, database unit-of-work, public project cache
 * @index_tags project-version,release,manifest,sha256,publication,preflight,integrity,clone,transaction
 * @author holic512
 */
import 'server-only'
import {frozenMarkdownSource, parseStoredDocument, serializeDocument} from '@/modules/document/core'
import {fromMarkdown} from '@/modules/document/interop/markdown'
import {enqueuePluginEvent} from '@/server/plugins/events'
import {readDocumentationState, remapDocumentationLinks, remapDocumentationState} from '@/lib/project-documentation'
import type {AccessViewer} from '@/lib/content-access'
import {requireProjectCapability, resolveProjectAccess} from './content-access'
import {indexFileWrite, syncFileReferences} from './file-references'

import {randomUUID} from 'node:crypto'

import type {Prisma} from '@generated/prisma-postgresql/client'

import {HttpError} from '@/server/http/errors'
import {unitOfWork} from '@/server/database/unit-of-work'
import {prisma} from '@/server/prisma'
import {invalidatePublicProjectCache} from '@/server/services/public-project-cache'

import {
    buildReleaseManifest,
    type BuiltRelease,
    canonicalReleaseManifest,
    isReleaseManifestVersion,
    issue,
    issueCompare,
    parseReleaseManifest,
    RELEASE_MANIFEST_VERSION,
    type ReleaseIssue,
    type ReleaseTreeSource,
    SUPPORTED_MANIFEST_VERSIONS,
} from './release-manifest'

export {RELEASE_MANIFEST_VERSION, buildReleaseManifest} from './release-manifest'
export type {ReleaseManifest, ReleaseTreeSource, BuiltRelease, ReleaseIssue} from './release-manifest'

const MAX_SERIALIZABLE_ATTEMPTS = 3

type DatabaseReader = Pick<Prisma.TransactionClient, 'projectVersion'>

export async function projectVersionIdForCategory(
    tx: Prisma.TransactionClient,
    categoryId: number,
) {
    const category = await tx.category.findUnique({
        where: {id: categoryId},
        select: {projectVersionId: true},
    })
    if (!category) throw new HttpError('Category not found', 404, 404)
    return category.projectVersionId
}

export async function projectVersionIdForNote(
    tx: Prisma.TransactionClient,
    noteInfoId: number,
) {
    const note = await tx.noteInfo.findUnique({
        where: {id: noteInfoId},
        select: {category: {select: {projectVersionId: true}}},
    })
    if (!note) throw new HttpError('NoteInfo not found', 404, 404)
    return note.category.projectVersionId
}

function inactiveProjectIssues(project: Pick<ReleaseTreeSource['project'], 'id' | 'status' | 'isDeleted'>) {
    if (!project.isDeleted && project.status === 1) return []
    return [
        issue(
            'PROJECT_INACTIVE',
            'project',
            project.id,
            'Parent project must be enabled and undeleted',
        ),
    ]
}

export function buildPublishableRelease(source: ReleaseTreeSource & {
    documentationStateJson?: string | null
}): BuiltRelease {
    const documentationIssues: ReleaseIssue[] = []
    try {
        if (readDocumentationState(source.documentationStateJson).pending) documentationIssues.push(issue('DOCUMENTATION_SYNC_INCOMPLETE', 'projectVersion', source.id, 'Documentation baseline is still pending'))
    } catch {
        documentationIssues.push(issue('DOCUMENTATION_STATE_INVALID', 'projectVersion', source.id, 'Documentation metadata is invalid'))
    }
    const built = buildReleaseManifest(source)
    const issues = [...inactiveProjectIssues(source.project), ...built.issues, ...documentationIssues].sort(issueCompare)
    if (issues.length > 0) return {manifest: null, bytes: null, hash: null, issues}
    return built
}

export async function loadReleaseTree(
    reader: DatabaseReader,
    projectVersionId: number,
): Promise<(ReleaseTreeSource & { documentationStateJson?: string | null }) | null> {
    return reader.projectVersion.findUnique({
        where: {id: projectVersionId},
        select: {
            id: true,
            version: true,
            description: true,
            weight: true,
            publishedAt: true,
            documentationStateJson: true,
            isDeleted: true,
            project: {select: {id: true, projectName: true, status: true, isDeleted: true}},
            categories: {
                select: {
                    id: true,
                    categoryName: true,
                    weight: true,
                    status: true,
                    isDeleted: true,
                    noteInfos: {
                        select: {
                            id: true,
                            noteTitle: true,
                            weight: true,
                            status: true,
                            isDeleted: true,
                            contents: {
                                select: {
                                    id: true,
                                    content: true,
                                    documentVersion: true,
                                    versionNote: true,
                                    isPrimary: true,
                                    status: true,
                                    isDeleted: true,
                                },
                            },
                        },
                    },
                },
            },
        },
    })
}

function hasPrismaCode(error: unknown, code: string) {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === code
}

export async function executeVersionWrite<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
) {
    for (let attempt = 1; attempt <= MAX_SERIALIZABLE_ATTEMPTS; attempt += 1) {
        try {
            return await unitOfWork.execute(operation, {
                mode: 'write',
                isolationLevel: 'Serializable',
            })
        } catch (error) {
            if (!hasPrismaCode(error, 'P2034')) throw error
            if (attempt === MAX_SERIALIZABLE_ATTEMPTS) {
                throw new HttpError('Version write conflict', 409, 409, {
                    reason: 'VERSION_WRITE_CONFLICT',
                })
            }
        }
    }
    throw new HttpError('Version write conflict', 409, 409, {
        reason: 'VERSION_WRITE_CONFLICT',
    })
}

export async function lockDraftProjectVersions(
    tx: Prisma.TransactionClient,
    projectVersionIds: number[],
) {
    const ids = [...new Set(projectVersionIds)].sort((left, right) => left - right)
    for (const id of ids) {
        const locked = await tx.projectVersion.updateMany({
            where: {id, isDeleted: false, publishedAt: null},
            data: {documentRevision: {increment: 1}, updatedAt: new Date()},
        })
        if (locked.count === 1) continue

        const version = await tx.projectVersion.findUnique({
            where: {id},
            select: {isDeleted: true, publishedAt: true},
        })
        if (!version || version.isDeleted) throw new HttpError('ProjectVersion not found', 404, 404)
        throw new HttpError('Published project version is frozen', 409, 409, {
            reason: 'VERSION_FROZEN',
            projectVersionId: String(id),
        })
    }
}

export async function lockProjectVersionMetadata(tx: Prisma.TransactionClient, id: number) {
    const locked = await tx.projectVersion.updateMany({
        where: {id, isDeleted: false, project: {isDeleted: false}},
        data: {documentRevision: {increment: 1}},
    })
    if (locked.count !== 1) throw new HttpError('ProjectVersion not found', 404, 404)
}

/** A draft is empty only if its tree has no undeleted record, including children in trash. */
export async function projectVersionEmptyStates(reader: Pick<Prisma.TransactionClient, 'category'>, ids: number[]) {
    if (!ids.length) return new Map<number, boolean>()
    const occupied = await reader.category.findMany({
        where: {
            projectVersionId: {in: ids},
            OR: [
                {isDeleted: false},
                {noteInfos: {some: {OR: [{isDeleted: false}, {contents: {some: {isDeleted: false}}}]}}},
            ],
        },
        select: {projectVersionId: true},
        distinct: ['projectVersionId'],
    })
    const nonempty = new Set(occupied.map((item) => item.projectVersionId))
    return new Map(ids.map((id) => [id, !nonempty.has(id)]))
}

export async function isProjectVersionEmpty(reader: Pick<Prisma.TransactionClient, 'category'>, id: number) {
    return (await projectVersionEmptyStates(reader, [id])).get(id)!
}

async function lockPublishedProjectVersion(tx: Prisma.TransactionClient, id: number) {
    const locked = await tx.projectVersion.updateMany({
        where: {id, isDeleted: false, publishedAt: {not: null}},
        data: {documentRevision: {increment: 1}, updatedAt: new Date()},
    })
    if (locked.count === 1) return

    const version = await tx.projectVersion.findUnique({
        where: {id},
        select: {isDeleted: true, publishedAt: true},
    })
    if (!version || version.isDeleted) throw new HttpError('ProjectVersion not found', 404, 404)
    throw new HttpError('Project version is not published', 409, 409, {
        reason: 'VERSION_NOT_PUBLISHED',
    })
}

type PublishedReleaseRecord = {
    id: number
    projectId: number
    status: number
    releaseId: string
    releaseHash: string
    manifestVersion: number
    publishedAt: Date
}

function requireCompleteReleaseFields(version: {
    id: number
    projectId: number
    status: number
    releaseId: string | null
    releaseHash: string | null
    manifestVersion: number | null
    publishedAt: Date | null
}): PublishedReleaseRecord {
    if (
        !version.releaseId ||
        !version.releaseHash ||
        version.manifestVersion === null ||
        !version.publishedAt
    ) {
        throw new HttpError('Published release metadata is incomplete', 409, 409, {
            reason: 'RELEASE_METADATA_INCOMPLETE',
        })
    }
    return version as PublishedReleaseRecord
}

function releaseDto(version: PublishedReleaseRecord) {
    return {
        projectVersionId: String(version.id),
        releaseId: version.releaseId,
        releaseHash: version.releaseHash,
        manifestVersion: version.manifestVersion,
        publishedAt: version.publishedAt,
        status: version.status,
    }
}

export async function publishProjectVersion(projectVersionId: number) {
    const result = await executeVersionWrite(async (tx) => {
        const initial = await tx.projectVersion.findUnique({
            where: {id: projectVersionId},
            select: {
                id: true,
                projectId: true,
                status: true,
                isDeleted: true,
                releaseId: true,
                releaseHash: true,
                manifestVersion: true,
                publishedAt: true,
                project: {select: {isDeleted: true, status: true}},
            },
        })
        if (!initial || initial.isDeleted) throw new HttpError('ProjectVersion not found', 404, 404)
        const anyReleaseMetadata =
            initial.publishedAt !== null ||
            initial.releaseId !== null ||
            initial.releaseHash !== null ||
            initial.manifestVersion !== null
        if (anyReleaseMetadata) return requireCompleteReleaseFields(initial)
        if (initial.project.isDeleted || initial.project.status !== 1) {
            throw new HttpError('Project version is not ready to publish', 422, 422, {
                reason: 'RELEASE_VALIDATION_FAILED',
                issues: inactiveProjectIssues({
                    id: initial.projectId,
                    status: initial.project.status,
                    isDeleted: initial.project.isDeleted,
                }),
            })
        }

        const locked = await tx.projectVersion.updateMany({
            where: {id: projectVersionId, isDeleted: false, publishedAt: null},
            data: {documentRevision: {increment: 1}, updatedAt: new Date()},
        })
        if (locked.count === 0) {
            const concurrent = await tx.projectVersion.findUnique({
                where: {id: projectVersionId},
                select: {
                    id: true,
                    projectId: true,
                    status: true,
                    isDeleted: true,
                    releaseId: true,
                    releaseHash: true,
                    manifestVersion: true,
                    publishedAt: true,
                },
            })
            if (!concurrent || concurrent.isDeleted) {
                throw new HttpError('ProjectVersion not found', 404, 404)
            }
            return requireCompleteReleaseFields(concurrent)
        }
        const activeProject = await tx.project.updateMany({
            where: {id: initial.projectId, isDeleted: false, status: 1},
            data: {updatedAt: new Date()},
        })
        if (activeProject.count === 0) {
            throw new HttpError('Project version is not ready to publish', 422, 422, {
                reason: 'RELEASE_VALIDATION_FAILED',
                issues: inactiveProjectIssues({
                    id: initial.projectId,
                    status: 0,
                    isDeleted: false,
                }),
            })
        }
        const source = await loadReleaseTree(tx, projectVersionId)
        if (!source) throw new HttpError('ProjectVersion not found', 404, 404)

        const releaseId = randomUUID()
        const built = buildPublishableRelease(source)
        if (!built.manifest || !built.hash) {
            throw new HttpError('Project version is not ready to publish', 422, 422, {
                reason: 'RELEASE_VALIDATION_FAILED',
                issues: built.issues,
            })
        }

        const publishedAt = new Date()
        for (const category of source.categories) {
            for (const note of category.noteInfos) {
                for (const content of note.contents) await syncFileReferences(tx, 'NOTE_CONTENT', content.id)
            }
        }
        try {
            const updated = await tx.projectVersion.update({
                where: {id: projectVersionId},
                data: {
                    releaseId,
                    releaseHash: built.hash,
                    releaseManifestJson: canonicalReleaseManifest(built.manifest),
                    manifestVersion: RELEASE_MANIFEST_VERSION,
                    publishedAt,
                    status: 1,
                    updatedAt: publishedAt,
                },
                select: {
                    id: true,
                    projectId: true,
                    status: true,
                    releaseId: true,
                    releaseHash: true,
                    manifestVersion: true,
                    publishedAt: true,
                },
            })
            await enqueuePluginEvent(tx, 'core.project-version.published', {
                projectVersionId,
                projectId: updated.projectId,
                releaseId: updated.releaseId
            })
            return requireCompleteReleaseFields(updated)
        } catch (error) {
            if (hasPrismaCode(error, 'P2002')) {
                throw new HttpError('Release identity conflict', 409, 409, {
                    reason: 'RELEASE_IDENTITY_CONFLICT',
                })
            }
            throw error
        }
    })
    await invalidatePublicProjectCache(result.projectId)
    return releaseDto(result)
}

export async function checkDraftProjectVersion(projectVersionId: number) {
    const source = await loadReleaseTree(prisma, projectVersionId)
    if (!source || source.isDeleted) {
        throw new HttpError('ProjectVersion not found', 404, 404)
    }
    if (source.publishedAt) {
        throw new HttpError('Published project version is frozen', 409, 409, {
            reason: 'VERSION_FROZEN',
            projectVersionId: String(projectVersionId),
        })
    }

    const built = buildPublishableRelease(source)
    return {
        projectVersionId: String(projectVersionId),
        ready: built.issues.length === 0,
        issues: built.issues,
    }
}

export async function setProjectVersionVisibility(projectVersionId: number, status: 0 | 1) {
    const result = await executeVersionWrite(async (tx) => {
        await lockPublishedProjectVersion(tx, projectVersionId)
        const updated = await tx.projectVersion.update({
            where: {id: projectVersionId},
            data: {status, updatedAt: new Date()},
            select: {
                id: true,
                projectId: true,
                status: true,
                releaseId: true,
                releaseHash: true,
                manifestVersion: true,
                publishedAt: true,
            },
        })
        return requireCompleteReleaseFields(updated)
    })
    await invalidatePublicProjectCache(result.projectId)
    return releaseDto(result)
}

export async function setProjectVersionsVisibility(
    projectVersionIds: number[],
    status: 0 | 1,
) {
    const ids = [...new Set(projectVersionIds)].sort((left, right) => left - right)
    const projectIds = await executeVersionWrite(async (tx) => {
        for (const id of ids) await lockPublishedProjectVersion(tx, id)
        const versions = await tx.projectVersion.findMany({
            where: {id: {in: ids}},
            select: {projectId: true},
        })
        await tx.projectVersion.updateMany({
            where: {id: {in: ids}, publishedAt: {not: null}},
            data: {status, updatedAt: new Date()},
        })
        return [...new Set(versions.map((version) => version.projectId))]
    })
    await Promise.all(projectIds.map((projectId) => invalidatePublicProjectCache(projectId)))
    return {count: ids.length}
}

export async function getProjectVersionIntegrity(projectVersionId: number) {
    const version = await prisma.projectVersion.findUnique({
        where: {id: projectVersionId},
        select: {
            id: true,
            isDeleted: true,
            releaseId: true,
            releaseHash: true,
            releaseManifestJson: true,
            manifestVersion: true,
            publishedAt: true,
        },
    })
    if (!version || version.isDeleted) throw new HttpError('ProjectVersion not found', 404, 404)
    if (!version.publishedAt) {
        throw new HttpError('Project version is not published', 409, 409, {
            reason: 'VERSION_NOT_PUBLISHED',
        })
    }

    const metadataIssues: ReleaseIssue[] = []
    if (!version.releaseId || !version.releaseHash || version.manifestVersion === null) {
        metadataIssues.push(
            issue(
                'RELEASE_METADATA_INCOMPLETE',
                'release',
                version.id,
                'Published release metadata is incomplete',
            ),
        )
    } else if (!isReleaseManifestVersion(version.manifestVersion)) {
        metadataIssues.push(
            issue(
                'MANIFEST_VERSION_UNSUPPORTED',
                'release',
                version.id,
                `Unsupported manifest version ${version.manifestVersion}`,
            ),
        )
    }

    let built: BuiltRelease = {manifest: null, bytes: null, hash: null, issues: []}
    if (metadataIssues.length === 0 && version.releaseId) {
        const source = await loadReleaseTree(prisma, projectVersionId)
        if (!source) throw new HttpError('ProjectVersion not found', 404, 404)
        try {
            const snapshot = parseReleaseManifest(version.releaseManifestJson, version.manifestVersion)
            built = buildReleaseManifest(source, snapshot.projectName, snapshot.schema)
            if (built.bytes && Buffer.from(built.bytes).toString('utf8') !== version.releaseManifestJson) {
                metadataIssues.push(issue('RELEASE_SNAPSHOT_MISMATCH', 'release', version.id, 'Publication snapshot differs from the frozen document tree'))
            }
        } catch {
            metadataIssues.push(issue('RELEASE_SNAPSHOT_INVALID', 'release', version.id, 'Publication manifest snapshot is missing or invalid'))
        }
    }
    const issues = [...metadataIssues, ...built.issues].sort(issueCompare)
    if (built.hash && version.releaseHash && built.hash !== version.releaseHash) {
        issues.push(
            issue(
                'RELEASE_HASH_MISMATCH',
                'release',
                version.id,
                'Stored release hash does not match the canonical manifest',
            ),
        )
    }

    return {
        releaseId: version.releaseId,
        storedHash: version.releaseHash,
        computedHash: built.hash,
        valid: issues.length === 0 && built.hash === version.releaseHash,
        manifestVersion: version.manifestVersion,
        publishedAt: version.publishedAt,
        issues,
        manifest: built.manifest,
        bytes: built.bytes,
    }
}

export async function getProjectVersionManifest(
    projectVersionId: number,
    options: { publicProjectId?: number; viewer?: AccessViewer } = {},
) {
    if (options.publicProjectId !== undefined) {
        const visible = await prisma.projectVersion.findFirst({
            where: {
                id: projectVersionId,
                projectId: options.publicProjectId,
                manifestVersion: {in: SUPPORTED_MANIFEST_VERSIONS},
                isDeleted: false,
                status: 1,
                publishedAt: {not: null},
                project: {isDeleted: false, status: 1},
            },
            select: {id: true},
        })
        if (!visible) throw new HttpError('Version not found', 404, 404)
        requireProjectCapability(await resolveProjectAccess(options.publicProjectId, options.viewer ?? null), 'download')
    }

    const integrity = await getProjectVersionIntegrity(projectVersionId)
    if (!integrity.valid || !integrity.bytes || !integrity.releaseId || !integrity.storedHash) {
        throw new HttpError('Release integrity verification failed', 409, 409, {
            reason: 'RELEASE_INTEGRITY_FAILED',
            issues: integrity.issues,
        })
    }
    return {
        bytes: integrity.bytes,
        releaseId: integrity.releaseId,
        releaseHash: integrity.storedHash,
    }
}

export async function cloneProjectVersion(
    projectVersionId: number,
    input: {
        version?: string;
        description?: string | null;
        weight?: number;
        targetVersionId?: number;
        allowDraftSource?: boolean;
        expectedSourceRevision?: number
    },
) {
    if (input.targetVersionId === projectVersionId) throw new HttpError('Clone target cannot be its source', 409, 409, {reason: 'CLONE_TARGET_IS_SOURCE'})
    const versionLabel = input.version?.trim()
    if (input.targetVersionId !== undefined ? input.version !== undefined || input.description !== undefined || input.weight !== undefined : !versionLabel) {
        throw new HttpError('Choose a new version or an existing empty draft', 400, 400)
    }

    return executeVersionWrite(async (tx) => {
        const initial = await tx.projectVersion.findUnique({
            where: {id: projectVersionId},
            select: {
                publishedAt: true,
                documentRevision: true,
                isDeleted: true,
                documentationStateJson: true,
                project: {select: {isDeleted: true}}
            }
        })
        if (!initial || initial.isDeleted || initial.project?.isDeleted) throw new HttpError('ProjectVersion not found', 404, 404)
        if (input.expectedSourceRevision !== undefined && initial.documentRevision !== input.expectedSourceRevision) throw new HttpError('Source version changed', 409, 409, {reason: 'VERSION_WRITE_CONFLICT'})
        if (!initial.publishedAt) {
            if (!input.allowDraftSource || input.expectedSourceRevision === undefined) throw new HttpError('Clone source is not published', 409, 409, {reason: 'VERSION_NOT_PUBLISHED'})
            if (readDocumentationState(initial.documentationStateJson).pending) throw new HttpError('Source documentation update is incomplete', 409, 409, {reason: 'SOURCE_DOCUMENTATION_SYNC_INCOMPLETE'})
            const locked = await tx.projectVersion.updateMany({
                where: {
                    id: projectVersionId,
                    isDeleted: false,
                    publishedAt: null,
                    documentRevision: input.expectedSourceRevision
                }, data: {documentRevision: {increment: 1}}
            })
            if (locked.count !== 1) throw new HttpError('Source version changed', 409, 409, {reason: 'VERSION_WRITE_CONFLICT'})
        } else await lockPublishedProjectVersion(tx, projectVersionId)
        const source = await tx.projectVersion.findUnique({
            where: {id: projectVersionId},
            include: {
                project: {select: {publicId: true, legacyUrlId: true}},
                categories: {
                    where: {isDeleted: false},
                    include: {
                        noteInfos: {
                            where: {isDeleted: false},
                            include: {contents: {where: {isDeleted: false}}},
                        },
                    },
                },
            },
        })
        if (!source || source.isDeleted || (!source.publishedAt && !input.allowDraftSource)) {
            throw new HttpError('Project version is not published', 409, 409, {
                reason: 'VERSION_NOT_PUBLISHED',
            })
        }

        let created
        if (input.targetVersionId !== undefined) {
            await lockDraftProjectVersions(tx, [input.targetVersionId])
            const target = await tx.projectVersion.findUnique({where: {id: input.targetVersionId}})
            if (!target || target.projectId !== source.projectId) {
                throw new HttpError('Clone target must belong to the source project', 409, 409, {reason: 'VERSION_PROJECT_MISMATCH'})
            }
            if (!(await isProjectVersionEmpty(tx, target.id))) {
                throw new HttpError('Target draft already contains documents', 409, 409, {
                    reason: 'TARGET_VERSION_NOT_EMPTY', projectVersionId: String(target.id),
                })
            }
            created = await tx.projectVersion.update({
                where: {id: target.id},
                data: {
                    releaseId: null,
                    releaseHash: null,
                    releaseManifestJson: null,
                    manifestVersion: null,
                    publishedAt: null,
                    status: 0
                }
            })
        } else {
            created = await tx.projectVersion.create({
                data: {
                    projectId: source.projectId,
                    version: versionLabel!,
                    description: input.description === undefined ? source.description : input.description,
                    weight: input.weight ?? source.weight,
                    status: 0,
                    releaseId: null,
                    releaseHash: null,
                    releaseManifestJson: null,
                    manifestVersion: null,
                    publishedAt: null,
                },
            })
        }

        const categoryIds = new Map<number, number>(), noteIds = new Map<number, number>()
        const publicRoutes = new Map<string, string>()
        const pendingContents: Array<{
            noteInfoId: number;
            contents: typeof source.categories[number]['noteInfos'][number]['contents']
        }> = []
        for (const category of source.categories) {
            const clonedCategory = await tx.category.create({
                data: {
                    projectVersionId: created.id,
                    categoryName: category.categoryName,
                    weight: category.weight,
                    status: category.status,
                },
            })
            categoryIds.set(category.id, clonedCategory.id)
            for (const note of category.noteInfos) {
                const clonedNote = await tx.noteInfo.create({
                    data: {
                        categoryId: clonedCategory.id,
                        authorId: note.authorId,
                        attributionJson: note.attributionJson,
                        noteTitle: note.noteTitle,
                        tagsJson: note.tagsJson,
                        weight: note.weight,
                        status: note.status,
                    },
                })
                noteIds.set(note.id, clonedNote.id)
                const destination = `/project/${source.project.publicId}/v/${created.publicId}/docs/${clonedNote.publicId}`
                publicRoutes.set(`/project/${source.project.publicId}/v/${source.publicId}/docs/${note.publicId}`, destination)
                publicRoutes.set(`/preview/project/${source.projectId}/v/${source.id}/docs/${note.id}`, destination)
                if (source.project.legacyUrlId !== null && source.legacyUrlId !== null && note.legacyUrlId !== null) {
                    publicRoutes.set(`/project/${source.project.legacyUrlId}/v/${source.legacyUrlId}/docs/${note.legacyUrlId}`, destination)
                    publicRoutes.set(`/preview/project/${source.project.legacyUrlId}/v/${source.legacyUrlId}/docs/${note.legacyUrlId}`, destination)
                }
                pendingContents.push({noteInfoId: clonedNote.id, contents: note.contents})
            }
        }
        for (const item of pendingContents) {
            for (const content of item.contents) {
                if (content.documentVersion !== 1) throw new HttpError('Unsupported source document version', 409, 409)
                let stored = content.content
                if (source.publishedAt && source.manifestVersion === 3) {
                    const original = frozenMarkdownSource(parseStoredDocument(stored))
                    if (original === null) throw new HttpError('Published v3 body is not sealed Markdown', 409, 409)
                    stored = serializeDocument(fromMarkdown(original))
                }
                const body = remapDocumentationLinks(stored, source.projectId, source.id, created.id, noteIds, publicRoutes)
                await indexFileWrite(tx, 'NOTE_CONTENT', tx.noteContent.create({
                    data: {
                        noteInfoId: item.noteInfoId,
                        content: body,
                        documentVersion: 1,
                        versionNote: content.versionNote,
                        isPrimary: content.isPrimary,
                        status: content.status
                    }
                }))
            }
        }
        const documentationStateJson = remapDocumentationState(source.documentationStateJson, categoryIds, noteIds, undefined, source.id)
        if (documentationStateJson !== null) await tx.projectVersion.update({
            where: {id: created.id},
            data: {documentationStateJson}
        })

        return {
            id: String(created.id),
            projectId: String(created.projectId),
            version: created.version,
            description: created.description,
            weight: created.weight,
            status: created.status,
            releaseId: null,
            releaseHash: null,
            releaseManifestJson: null,
            manifestVersion: null,
            publishedAt: null,
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
            isDeleted: created.isDeleted,
            isEmpty: false,
        }
    })
}
