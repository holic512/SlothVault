/**
 * @file admin-notes.ts
 * @project SlothVault
 * @module Admin Notes
 * @description Owns transaction-reusable primary content writes, note metadata and draft-only tags, and frozen published bodies, full or lightweight NoteContent queries, and serialized primary-version mutations for administration APIs and MCP.
 * @logic Validate uploaded material before new body writes and synchronize managed file references and parent moves; Keep history listings free of Markdown payloads, lock every owning project version before writes, lock cross-version moves in stable order, increment note revisions, and normalize undeleted contents to exactly one primary in the same serializable transaction.
 * @dependencies server/prisma, admin-catalog parsing, Prisma NoteInfo/NoteContent models, server/http/errors, project-version release service
 * @index_tags admin,mcp,notes,note-content,service,transaction,revision-lock,primary-version
 * @author holic512
 */
import 'server-only'
import {SUPPORTED_MANIFEST_VERSIONS} from '@/server/services/release-manifest'
import {assertManagedContentFiles, indexFileWrite, syncFileReferences} from './file-references'

import type {Prisma} from '@generated/prisma-postgresql/client'

import {noteTagsSchema, readNoteTags} from '@/lib/note-tags'
import {emptyDocument, parseStoredDocument, serializeDocument} from '@/modules/document/core'
import {storedBody} from './document-body'
import {HttpError} from '@/server/http/errors'
import {prisma} from '@/server/prisma'
import {invalidatePublicProjectCache} from '@/server/services/public-project-cache'
import {deleteTrashItem} from '@/server/services/admin-trash'
import {
    databaseTextContains,
    hasPrismaCode,
    integerValue,
    optionalIntegerValue,
    parseJsonDecimalId,
} from '@/server/services/admin-catalog'
import {
    executeVersionWrite,
    lockDraftProjectVersions,
    lockProjectVersionMetadata,
    projectVersionIdForCategory,
    projectVersionIdForNote,
} from '@/server/services/project-version-release'

type NoteInfoLike = {
    id: number
    categoryId: number
    authorId?: number | null
    noteTitle: string
    tagsJson?: string | null
    weight: number
    status: number
    createdAt: Date
    updatedAt: Date
    isDeleted: boolean
    category?:
        | {
        id: number
        categoryName: string
        projectVersionId: number
        projectVersion?:
            | {
            id: number
            version: string
            projectId: number
            publishedAt?: Date | null
            project?: { id: number; projectName: string } | null
        }
            | null
    }
        | null
    _count?: { contents: number }
}

type NoteContentLike = {
    id: number
    noteInfoId: number
    content: string
    versionNote: string | null
    isPrimary: boolean
    status: number
    createdAt: Date
    updatedAt: Date
    isDeleted: boolean
}

type NoteContentVersionLike = Omit<NoteContentLike, 'content'>

export type CreateNoteContentInput = {
    noteInfoId: number
    content: string
    versionNote: string | null
    isPrimary: boolean
    status: number
}

export type UpdateNoteContentInput = {
    content?: string
    versionNote?: string | null
    isPrimary?: boolean
    status?: number
}

function optionalDocumentContent(value: unknown) {
    return value === undefined ? undefined : storedBody(value)
}

export function noteDto(note: NoteInfoLike) {
    const category = note.category
    return {
        id: note.id.toString(),
        categoryId: note.categoryId.toString(),
        authorId: note.authorId?.toString() ?? null,
        noteTitle: note.noteTitle,
        tags: readNoteTags(note.tagsJson),
        weight: note.weight,
        status: note.status,
        createdAt: note.createdAt,
        updatedAt: note.updatedAt,
        isDeleted: note.isDeleted,
        category: category
            ? {
                id: category.id.toString(),
                categoryName: category.categoryName,
                projectVersionId: category.projectVersionId.toString(),
                ...(category.projectVersion !== undefined
                    ? {
                        projectVersion: category.projectVersion
                            ? {
                                id: category.projectVersion.id.toString(),
                                version: category.projectVersion.version,
                                projectId: category.projectVersion.projectId.toString(),
                                publishedAt: category.projectVersion.publishedAt ?? null,
                                ...(category.projectVersion.project !== undefined
                                    ? {
                                        project: category.projectVersion.project
                                            ? {
                                                id: category.projectVersion.project.id.toString(),
                                                projectName: category.projectVersion.project.projectName,
                                            }
                                            : null,
                                    }
                                    : {}),
                            }
                            : null,
                    }
                    : {}),
            }
            : null,
        ...(note._count !== undefined ? {contentCount: note._count.contents} : {}),
    }
}

export function noteContentDto(item: NoteContentLike) {
    return {
        id: item.id.toString(),
        noteInfoId: item.noteInfoId.toString(),
        content: parseStoredDocument(item.content),
        versionNote: item.versionNote,
        isPrimary: item.isPrimary,
        status: item.status,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        isDeleted: item.isDeleted,
    }
}

export function noteContentVersionDto(item: NoteContentVersionLike) {
    return {
        id: item.id.toString(),
        noteInfoId: item.noteInfoId.toString(),
        versionNote: item.versionNote,
        isPrimary: item.isPrimary,
        status: item.status,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        isDeleted: item.isDeleted,
    }
}

type NoteOrderField =
    | 'id'
    | 'noteTitle'
    | 'weight'
    | 'status'
    | 'createdAt'
    | 'updatedAt'

export type NoteListQuery = {
    page: number
    pageSize: number
    skip: number
    keyword: string
    status?: number
    categoryId?: number
    projectVersionId?: number
    projectId?: number
    publishedOnly?: boolean
    orderByField: NoteOrderField
    order: 'asc' | 'desc'
}

export async function listAdminNotes(query: NoteListQuery) {
    const where: Prisma.NoteInfoWhereInput = {
        isDeleted: false,
        category: {isDeleted: false, projectVersion: {isDeleted: false, project: {isDeleted: false}}}
    }
    if (query.keyword) where.noteTitle = databaseTextContains(query.keyword)
    if (Number.isFinite(query.status)) where.status = query.status
    if (query.categoryId !== undefined) where.categoryId = query.categoryId

    const categoryWhere: Prisma.CategoryWhereInput = {
        isDeleted: false,
        projectVersion: {isDeleted: false, project: {isDeleted: false}}
    }
    if (query.projectVersionId !== undefined) {
        categoryWhere.projectVersionId = query.projectVersionId
    }
    if (query.projectId !== undefined) {
        categoryWhere.projectVersion = {projectId: query.projectId, isDeleted: false, project: {isDeleted: false}}
    }
    if (query.publishedOnly) {
        const releaseWhere: Prisma.ProjectVersionWhereInput = {
            isDeleted: false,
            project: {isDeleted: false},
            status: 1,
            publishedAt: {not: null},
            releaseId: {not: null},
            releaseHash: {not: null},
            manifestVersion: {in: SUPPORTED_MANIFEST_VERSIONS},
        }
        categoryWhere.projectVersion = query.projectId === undefined
            ? releaseWhere
            : {...releaseWhere, projectId: query.projectId, project: {isDeleted: false}}
        where.contents = {some: {isDeleted: false, status: 1, isPrimary: true}}
        categoryWhere.isDeleted = false
        categoryWhere.status = 1
    }
    where.category = categoryWhere

    const [total, list] = await Promise.all([
        prisma.noteInfo.count({where}),
        prisma.noteInfo.findMany({
            where,
            skip: query.skip,
            take: query.pageSize,
            orderBy: {[query.orderByField]: query.order},
            include: {
                category: {
                    include: {
                        projectVersion: {include: {project: true}},
                    },
                },
                _count: {select: {contents: true}},
            },
        }),
    ])

    return {
        list: list.map(noteDto),
        page: query.page,
        pageSize: query.pageSize,
        total,
    }
}

function parseNoteTags(value: unknown) {
    const result = noteTagsSchema.safeParse(value)
    if (!result.success) throw new HttpError('Invalid tags: use at most 10 tags, each at most 30 characters', 400, 400)
    return JSON.stringify(result.data)
}

export async function createAdminNote(input: {
    categoryId?: unknown
    authorId: number
    noteTitle?: unknown
    tags?: unknown
    weight?: unknown
    status?: unknown
}) {
    const categoryId = parseJsonDecimalId(input.categoryId, 'categoryId')
    const noteTitle = typeof input.noteTitle === 'string' ? input.noteTitle.trim() : ''
    if (!noteTitle) throw new HttpError('Missing noteTitle', 400, 400)
    const tagsJson = parseNoteTags(input.tags === undefined ? [] : input.tags)

    const note = await executeVersionWrite(async (tx) => {
        const projectVersionId = await projectVersionIdForCategory(tx, categoryId)
        await lockDraftProjectVersions(tx, [projectVersionId])
        const category = await tx.category.findFirst({
            where: {id: categoryId, isDeleted: false},
            select: {id: true, projectVersionId: true},
        })
        if (!category) throw new HttpError('Category not found', 404, 404)
        if (category.projectVersionId !== projectVersionId) {
            throw new HttpError('Category parent changed during create', 409, 409, {
                reason: 'VERSION_WRITE_CONFLICT',
            })
        }
        return tx.noteInfo.create({
            data: {
                categoryId,
                authorId: input.authorId,
                noteTitle,
                tagsJson,
                weight: integerValue(input.weight, 0),
                status: integerValue(input.status, 1),
            },
            include: {category: true},
        })
    })
    return noteDto(note)
}

export async function getAdminNote(id: number) {
    const note = await prisma.noteInfo.findUnique({
        where: {id},
        include: {
            category: {
                include: {projectVersion: {include: {project: true}}},
            },
            _count: {select: {contents: true}},
        },
    })
    if (!note) throw new HttpError('Not Found', 404, 404)
    return noteDto(note)
}

export async function updateAdminNote(
    id: number,
    input: {
        categoryId?: unknown
        noteTitle?: unknown
        tags?: unknown
        weight?: unknown
        status?: unknown
        isDeleted?: unknown
    },
) {
    const current = await prisma.noteInfo.findFirst({
        where: {id, category: {isDeleted: false}},
        select: {id: true, categoryId: true, category: {select: {projectVersionId: true}}},
    })
    if (!current) throw new HttpError('Not Found', 404, 404)

    const data: Prisma.NoteInfoUncheckedUpdateInput = {updatedAt: new Date()}
    let targetCategoryId = current.categoryId
    let targetVersionId = current.category.projectVersionId
    if (input.categoryId !== undefined) {
        const categoryId = parseJsonDecimalId(input.categoryId, 'categoryId')
        const target = await prisma.category.findFirst({
            where: {id: categoryId, isDeleted: false},
            select: {projectVersionId: true},
        })
        if (!target) throw new HttpError('Category not found', 404, 404)
        targetCategoryId = categoryId
        targetVersionId = target.projectVersionId
        data.categoryId = categoryId
    }
    if (typeof input.noteTitle === 'string') {
        const noteTitle = input.noteTitle.trim()
        if (!noteTitle) throw new HttpError('Invalid noteTitle', 400, 400)
        data.noteTitle = noteTitle
    }
    if (input.tags !== undefined) data.tagsJson = parseNoteTags(input.tags)
    const weight = optionalIntegerValue(input.weight)
    if (weight !== null) data.weight = weight
    const status = optionalIntegerValue(input.status)
    if (status !== null) data.status = status
    if (input.isDeleted !== undefined) throw new HttpError('Restore from the trash', 409, 409)
    if (Object.keys(data).length === 1) throw new HttpError('No fields to update', 400, 400)

    try {
        const note = await executeVersionWrite(async (tx) => {
            for (const versionId of [...new Set([current.category.projectVersionId, targetVersionId])].sort((a, b) => a - b)) await lockProjectVersionMetadata(tx, versionId)
            const before = await tx.noteInfo.findUniqueOrThrow({where: {id}})
            if ((data.noteTitle !== undefined && data.noteTitle !== before.noteTitle) || input.tags !== undefined || targetCategoryId !== current.categoryId || (data.status !== undefined && data.status !== before.status)) {
                await lockDraftProjectVersions(tx, [current.category.projectVersionId, targetVersionId])
            }
            const fresh = await tx.noteInfo.findUnique({
                where: {id},
                select: {
                    categoryId: true,
                    category: {select: {projectVersionId: true}},
                },
            })
            if (
                !fresh ||
                fresh.categoryId !== current.categoryId ||
                fresh.category.projectVersionId !== current.category.projectVersionId
            ) {
                throw new HttpError('Note parent changed during update', 409, 409, {
                    reason: 'VERSION_WRITE_CONFLICT',
                })
            }
            const target = await tx.category.findFirst({
                where: {id: targetCategoryId, isDeleted: false},
                select: {id: true, projectVersionId: true},
            })
            if (!target) throw new HttpError('Category not found', 404, 404)
            if (target.projectVersionId !== targetVersionId) {
                throw new HttpError('Target category parent changed during update', 409, 409, {
                    reason: 'VERSION_WRITE_CONFLICT',
                })
            }
            const updated = await tx.noteInfo.update({
                where: {id},
                data,
                include: {category: true},
            })
            if (targetCategoryId !== current.categoryId) {
                const contents = await tx.noteContent.findMany({where: {noteInfoId: id}, select: {id: true}})
                for (const content of contents) await syncFileReferences(tx, 'NOTE_CONTENT', content.id)
            }
            return updated
        })
        await invalidatePublicProjectCache()
        return noteDto(note)
    } catch (error) {
        if (hasPrismaCode(error, 'P2025')) throw new HttpError('Not Found', 404, 404)
        throw error
    }
}

export async function deleteAdminNote(id: number) {
    await deleteTrashItem('note', id)
}

export async function requireActiveCategory(categoryId: number) {
    const category = await prisma.category.findFirst({
        where: {id: categoryId, isDeleted: false, projectVersion: {isDeleted: false, project: {isDeleted: false}}},
    })
    if (!category) throw new HttpError('Category not found', 404, 404)
    return category
}

export async function requireActiveNoteInfo(noteInfoId: number) {
    const noteInfo = await prisma.noteInfo.findFirst({
        where: {
            id: noteInfoId,
            isDeleted: false,
            category: {isDeleted: false, projectVersion: {isDeleted: false, project: {isDeleted: false}}},
        },
    })
    if (!noteInfo) throw new HttpError('NoteInfo not found', 404, 404)
    return noteInfo
}

async function lockActiveNoteInfo(tx: Prisma.TransactionClient, noteInfoId: number) {
    const locked = await tx.noteInfo.updateMany({
        where: {id: noteInfoId, isDeleted: false},
        data: {
            contentRevision: {increment: 1},
            updatedAt: new Date(),
        },
    })
    if (locked.count === 0) {
        throw new HttpError('NoteInfo not found', 404, 404)
    }

    const noteInfo = await tx.noteInfo.findFirst({
        where: {
            id: noteInfoId,
            isDeleted: false,
            category: {isDeleted: false},
        },
        select: {id: true},
    })
    if (!noteInfo) throw new HttpError('NoteInfo not found', 404, 404)
}

export async function normalizePrimaryContent(
    tx: Prisma.TransactionClient,
    noteInfoId: number,
    options: { preferredId?: number; forceLatest?: boolean } = {},
) {
    const activeContents = await tx.noteContent.findMany({
        where: {noteInfoId, isDeleted: false},
        select: {
            id: true,
            isPrimary: true,
            updatedAt: true,
            createdAt: true,
        },
        orderBy: [{updatedAt: 'desc'}, {createdAt: 'desc'}, {id: 'desc'}],
    })

    if (activeContents.length === 0) {
        await tx.noteContent.updateMany({
            where: {noteInfoId, isPrimary: true},
            data: {isPrimary: false, updatedAt: new Date()},
        })
        return
    }

    const preferred = options.preferredId
        ? activeContents.find((item) => item.id === options.preferredId)
        : undefined
    const existingPrimary = activeContents.find((item) => item.isPrimary)
    const selected = preferred ?? (options.forceLatest ? activeContents[0] : existingPrimary) ?? activeContents[0]
    const now = new Date()

    await tx.noteContent.updateMany({
        where: {
            noteInfoId,
            isPrimary: true,
            id: {not: selected.id},
        },
        data: {isPrimary: false, updatedAt: now},
    })

    if (!selected.isPrimary) {
        await indexFileWrite(tx, 'NOTE_CONTENT', tx.noteContent.update({
            where: {id: selected.id},
            data: {isPrimary: true, updatedAt: now},
        }))
    }
}

/** The caller must hold the owning draft version lock. */
export async function writeDraftPrimaryContent(tx: Prisma.TransactionClient, noteInfoId: number, input: {
    content: string;
    versionNote?: string | null
}) {
    const primary = await tx.noteContent.findFirst({where: {noteInfoId, isDeleted: false, isPrimary: true}})
    if (primary && primary.content === input.content && (input.versionNote === undefined || primary.versionNote === input.versionNote)) return primary
    await lockActiveNoteInfo(tx, noteInfoId)
    await assertManagedContentFiles(tx, input.content)
    const written = primary
        ? await indexFileWrite(tx, 'NOTE_CONTENT', tx.noteContent.update({
            where: {id: primary.id},
            data: {content: input.content, ...(input.versionNote !== undefined ? {versionNote: input.versionNote} : {})}
        }))
        : await indexFileWrite(tx, 'NOTE_CONTENT', tx.noteContent.create({
            data: {
                noteInfoId,
                content: input.content,
                versionNote: input.versionNote ?? null,
                isPrimary: false,
                status: 1
            }
        }))
    await normalizePrimaryContent(tx, noteInfoId, {preferredId: written.id})
    return tx.noteContent.findUniqueOrThrow({where: {id: written.id}})
}

export async function createNoteContent(input: CreateNoteContentInput) {
    return executeVersionWrite(async (tx) => {
        const projectVersionId = await projectVersionIdForNote(tx, input.noteInfoId)
        await lockDraftProjectVersions(tx, [projectVersionId])
        if (await projectVersionIdForNote(tx, input.noteInfoId) !== projectVersionId) {
            throw new HttpError('Note parent changed during content create', 409, 409, {
                reason: 'VERSION_WRITE_CONFLICT',
            })
        }
        await lockActiveNoteInfo(tx, input.noteInfoId)

        await assertManagedContentFiles(tx, input.content)
        const created = await indexFileWrite(tx, 'NOTE_CONTENT', tx.noteContent.create({
            data: {
                noteInfoId: input.noteInfoId,
                content: input.content,
                versionNote: input.versionNote,
                isPrimary: false,
                status: input.status,
            },
        }))

        await normalizePrimaryContent(
            tx,
            input.noteInfoId,
            {preferredId: input.isPrimary ? created.id : undefined},
        )

        return tx.noteContent.findUniqueOrThrow({where: {id: created.id}})
    })
}

export async function updateNoteContent(id: number, input: UpdateNoteContentInput) {
    const reference = await prisma.noteContent.findUnique({
        where: {id},
        select: {noteInfoId: true},
    })
    if (!reference) throw new HttpError('Not Found', 404, 404)

    const result = await executeVersionWrite(async (tx) => {
        const projectVersionId = await projectVersionIdForNote(tx, reference.noteInfoId)
        await lockProjectVersionMetadata(tx, projectVersionId)
        if (await projectVersionIdForNote(tx, reference.noteInfoId) !== projectVersionId) {
            throw new HttpError('Note parent changed during content update', 409, 409, {
                reason: 'VERSION_WRITE_CONFLICT',
            })
        }
        await lockActiveNoteInfo(tx, reference.noteInfoId)

        const current = await tx.noteContent.findUnique({where: {id}})
        if (!current) throw new HttpError('Not Found', 404, 404)
        if (current.noteInfoId !== reference.noteInfoId) {
            throw new HttpError('NoteContent parent changed during update', 409, 409)
        }

        if (current.isDeleted) throw new HttpError('Restore from the trash', 409, 409)

        const changesBody = (input.content !== undefined && input.content !== current.content) ||
            (input.status !== undefined && input.status !== current.status) ||
            (input.isPrimary !== undefined && input.isPrimary !== current.isPrimary)
        if (changesBody) await lockDraftProjectVersions(tx, [projectVersionId])

        const data: Prisma.NoteContentUpdateInput = {updatedAt: new Date()}
        if (input.content !== undefined) data.content = input.content
        if (input.versionNote !== undefined) data.versionNote = input.versionNote
        if (input.status !== undefined) data.status = input.status

        if (input.content !== undefined && input.content !== current.content) await assertManagedContentFiles(tx, input.content)
        await indexFileWrite(tx, 'NOTE_CONTENT', tx.noteContent.update({where: {id}, data}))
        if (changesBody) await normalizePrimaryContent(
            tx,
            current.noteInfoId,
            {
                preferredId: input.isPrimary === true ? current.id : undefined,
            },
        )

        return tx.noteContent.findUniqueOrThrow({where: {id}})
    })
    await invalidatePublicProjectCache()
    return result
}

export async function deleteNoteContent(id: number) {
    await deleteTrashItem('content', id)
}

export async function listAdminNoteContents(noteInfoId: number) {
    await requireActiveNoteInfo(noteInfoId)
    const where: Prisma.NoteContentWhereInput = {noteInfoId}
    where.isDeleted = false
    const list = await prisma.noteContent.findMany({
        where,
        orderBy: [{isPrimary: 'desc'}, {createdAt: 'desc'}],
    })
    return {list: list.map(noteContentDto)}
}

export async function listAdminNoteContentVersions(noteInfoId: number) {
    await requireActiveNoteInfo(noteInfoId)
    const list = await prisma.noteContent.findMany({
        where: {noteInfoId, isDeleted: false},
        select: {
            id: true,
            noteInfoId: true,
            versionNote: true,
            isPrimary: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            isDeleted: true,
        },
        orderBy: [{isPrimary: 'desc'}, {createdAt: 'desc'}],
    })
    return {list: list.map(noteContentVersionDto)}
}

export async function getAdminNoteContent(id: number) {
    const item = await prisma.noteContent.findUnique({where: {id}})
    if (!item) throw new HttpError('Not Found', 404, 404)
    return noteContentDto(item)
}

export async function createAdminNoteContent(input: {
    noteInfoId?: unknown
    content?: unknown
    versionNote?: unknown
    isPrimary?: unknown
    status?: unknown
}) {
    const content = optionalDocumentContent(input.content)
    const item = await createNoteContent({
        noteInfoId: parseJsonDecimalId(input.noteInfoId, 'noteInfoId'),
        content: content ?? serializeDocument(emptyDocument()),
        versionNote:
            typeof input.versionNote === 'string' ? input.versionNote.trim() || null : null,
        isPrimary: input.isPrimary === true,
        status: integerValue(input.status, 1),
    })
    return noteContentDto(item)
}

export async function updateAdminNoteContent(
    id: number,
    input: {
        content?: unknown
        versionNote?: unknown
        isPrimary?: unknown
        status?: unknown
        isDeleted?: unknown
    },
) {
    const update: UpdateNoteContentInput = {}
    const content = optionalDocumentContent(input.content)
    if (content !== undefined) update.content = content
    if (input.versionNote !== undefined) {
        update.versionNote =
            typeof input.versionNote === 'string' ? input.versionNote.trim() || null : null
    }
    const status = optionalIntegerValue(input.status)
    if (status !== null) update.status = status
    if (input.isDeleted !== undefined) throw new HttpError('Restore from the trash', 409, 409)
    if (input.isPrimary === true) update.isPrimary = true
    if (Object.keys(update).length === 0) {
        throw new HttpError('No fields to update', 400, 400)
    }

    return noteContentDto(await updateNoteContent(id, update))
}

export async function deleteAdminNoteContent(id: number) {
    await deleteNoteContent(id)
}
