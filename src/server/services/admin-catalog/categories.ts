/**
 * @file categories.ts
 * @project SlothVault
 * @module Admin Category Administration
 * @description Implements category listing and draft-only mutations for project versions.
 * @logic Resolve source and target versions, lock them in stable order inside a serializable transaction, recheck parent relationships, synchronize file project associations on moves, and reject every mutation beneath a published release.
 * @dependencies server/prisma, server/http/errors, catalog values, catalog DTOs, project-version release service
 * @index_tags admin,catalog,category,crud,project-version
 * @author holic512
 */
import 'server-only'

import type {Prisma} from '@generated/prisma-postgresql/client'

import {HttpError} from '@/server/http/errors'
import {prisma} from '@/server/prisma'
import {invalidatePublicProjectCache} from '@/server/services/public-project-cache'
import {deleteTrashItem} from '@/server/services/admin-trash'
import {syncFileReferences} from '@/server/services/file-references'
import {
    executeVersionWrite,
    lockDraftProjectVersions,
    lockProjectVersionMetadata,
} from '@/server/services/project-version-release'

import {databaseTextContains, hasPrismaCode, integerValue, optionalIntegerValue, parseJsonDecimalId,} from './values'
import {categoryBaseDto, categoryDto, projectVersionBaseDto,} from './dtos'
import type {CategoryByProjectVersionQuery, CategoryListQuery,} from './query-types'

async function requireActiveProjectVersion(
    projectVersionId: number,
    reader: Pick<Prisma.TransactionClient, 'projectVersion'> = prisma,
) {
    const projectVersion = await reader.projectVersion.findFirst({
        where: {id: projectVersionId, isDeleted: false},
        select: {id: true},
    })
    if (!projectVersion) throw new HttpError('ProjectVersion not found', 404, 404)
}

export async function listAdminCategories(query: CategoryListQuery) {
    const where: Prisma.CategoryWhereInput = {
        isDeleted: false,
        projectVersion: {isDeleted: false, project: {isDeleted: false}}
    }
    if (query.keyword) where.categoryName = databaseTextContains(query.keyword)
    if (Number.isFinite(query.status)) where.status = query.status
    if (query.projectVersionId !== undefined) where.projectVersionId = query.projectVersionId
    if (query.projectId !== undefined) where.projectVersion = {
        projectId: query.projectId,
        isDeleted: false,
        project: {isDeleted: false}
    }

    const [total, list] = await Promise.all([
        prisma.category.count({where}),
        prisma.category.findMany({
            where,
            skip: query.skip,
            take: query.pageSize,
            orderBy: {[query.orderByField]: query.order},
            include: query.includeProjectVersion
                ? {projectVersion: {include: {project: true}}}
                : undefined,
        }),
    ])
    return {
        list: list.map(categoryDto),
        page: query.page,
        pageSize: query.pageSize,
        total,
    }
}

export async function createAdminCategory(input: {
    projectVersionId?: unknown
    categoryName?: unknown
    weight?: unknown
    status?: unknown
}) {
    const projectVersionId = parseJsonDecimalId(input.projectVersionId, 'projectVersionId')
    const categoryName = typeof input.categoryName === 'string' ? input.categoryName.trim() : ''
    if (!categoryName) throw new HttpError('Missing categoryName', 400, 400)
    const category = await executeVersionWrite(async (tx) => {
        await lockDraftProjectVersions(tx, [projectVersionId])
        await requireActiveProjectVersion(projectVersionId, tx)
        return tx.category.create({
            data: {
                projectVersionId,
                categoryName,
                weight: integerValue(input.weight, 0),
                status: integerValue(input.status, 1),
            },
            include: {projectVersion: true},
        })
    })
    return categoryDto(category)
}

export async function updateAdminCategory(
    id: number,
    input: {
        projectVersionId?: unknown
        categoryName?: unknown
        weight?: unknown
        status?: unknown
        isDeleted?: unknown
    },
) {
    const current = await prisma.category.findUnique({
        where: {id},
        select: {projectVersionId: true},
    })
    if (!current) throw new HttpError('Not Found', 404, 404)

    const data: Prisma.CategoryUncheckedUpdateInput = {updatedAt: new Date()}
    let targetVersionId = current.projectVersionId
    if (input.projectVersionId !== undefined) {
        const projectVersionId = parseJsonDecimalId(input.projectVersionId, 'projectVersionId')
        targetVersionId = projectVersionId
        data.projectVersionId = projectVersionId
    }
    if (typeof input.categoryName === 'string') {
        const categoryName = input.categoryName.trim()
        if (!categoryName) throw new HttpError('Invalid categoryName', 400, 400)
        data.categoryName = categoryName
    }
    const weight = optionalIntegerValue(input.weight)
    if (weight !== null) data.weight = weight
    const status = optionalIntegerValue(input.status)
    if (status !== null) data.status = status
    if (input.isDeleted !== undefined) throw new HttpError('Restore from the trash', 409, 409)
    if (Object.keys(data).length === 1) throw new HttpError('No fields to update', 400, 400)

    try {
        const category = await executeVersionWrite(async (tx) => {
            for (const versionId of [...new Set([current.projectVersionId, targetVersionId])].sort((a, b) => a - b)) await lockProjectVersionMetadata(tx, versionId)
            const before = await tx.category.findUniqueOrThrow({where: {id}})
            if ((data.categoryName !== undefined && data.categoryName !== before.categoryName) || targetVersionId !== current.projectVersionId || (data.status !== undefined && data.status !== before.status)) {
                await lockDraftProjectVersions(tx, [current.projectVersionId, targetVersionId])
            }
            const fresh = await tx.category.findUnique({
                where: {id},
                select: {projectVersionId: true},
            })
            if (!fresh || fresh.projectVersionId !== current.projectVersionId) {
                throw new HttpError('Category parent changed during update', 409, 409, {
                    reason: 'VERSION_WRITE_CONFLICT',
                })
            }
            await requireActiveProjectVersion(targetVersionId, tx)
            const updated = await tx.category.update({
                where: {id},
                data,
                include: {projectVersion: true},
            })
            if (targetVersionId !== current.projectVersionId) {
                const contents = await tx.noteContent.findMany({
                    where: {noteInfo: {categoryId: id}},
                    select: {id: true}
                })
                for (const content of contents) await syncFileReferences(tx, 'NOTE_CONTENT', content.id)
            }
            return updated
        })
        await invalidatePublicProjectCache()
        return categoryDto(category)
    } catch (error) {
        if (hasPrismaCode(error, 'P2025')) throw new HttpError('Not Found', 404, 404)
        throw error
    }
}

export async function deleteAdminCategory(id: number) {
    await deleteTrashItem('category', id)
}

export async function listAdminCategoriesByProjectVersion(
    query: CategoryByProjectVersionQuery,
) {
    const projectVersion = await prisma.projectVersion.findUnique({
        where: {id: query.projectVersionId},
    })
    if (!projectVersion) throw new HttpError('ProjectVersion not found', 404, 404)

    const where: Prisma.CategoryWhereInput = {
        projectVersionId: query.projectVersionId,
        isDeleted: false,
        projectVersion: {isDeleted: false, project: {isDeleted: false}}
    }
    const [total, list] = await Promise.all([
        prisma.category.count({where}),
        prisma.category.findMany({
            where,
            skip: query.skip,
            take: query.pageSize,
            orderBy: {[query.orderByField]: query.order},
        }),
    ])

    return {
        list: list.map(categoryBaseDto),
        page: query.page,
        pageSize: query.pageSize,
        total,
        ...(query.includeProjectVersionInfo
            ? {projectVersion: projectVersionBaseDto(projectVersion)}
            : {}),
    }
}
