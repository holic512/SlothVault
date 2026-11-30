/**
 * @file admin-content.ts
 * @project SlothVault
 * @module Admin Content Services
 * @description Owns homepage and project-menu persistence, nullable stable menu icon validation, transactions, and DTO mapping.
 * @logic Validate content commands and uploaded material before writes, enforce active project and two-level menu invariants, synchronize managed file references inside atomic mutations, invalidate affected public-project cache entries, and serialize database records for admin APIs.
 * @dependencies Prisma project content models, project-menu-icons, server/http/errors, admin-catalog helpers, public-project-cache, file-references
 * @index_tags admin,homepage,project-menu,system-homepage,transaction,dto,validation,cache
 * @author holic512
 */
import 'server-only'
import {assertManagedContentFiles, indexFileWrite} from './file-references'

import type {Prisma} from '@generated/prisma-postgresql/client'

import {parseStoredDocument} from '@/modules/document/core'
import {storedBody} from './document-body'
import {isProjectMenuIcon} from '@/lib/project-menu-icons'
import {HttpError} from '@/server/http/errors'
import {prisma} from '@/server/prisma'
import {invalidatePublicProjectCache} from '@/server/services/public-project-cache'
import {deleteTrashItem} from '@/server/services/admin-trash'
import {hasPrismaCode, integerValue, optionalIntegerValue, parseJsonDecimalId,} from '@/server/services/admin-catalog'

type ProjectHomeLike = {
    id: number
    projectId: number
    content: string
    status: number
    createdAt: Date
    updatedAt: Date
    isDeleted: boolean
}

type SystemHomepageLike = {
    id: number
    content: string
    status: number
    createdAt: Date
    updatedAt: Date
    isDeleted: boolean
}

type ProjectMenuLike = {
    id: number
    projectId: number
    parentId: number | null
    label: string
    icon: string | null
    url: string | null
    isExternal: boolean
    weight: number
    status: number
    createdAt: Date
    updatedAt: Date
    isDeleted: boolean
    children?: ProjectMenuLike[]
}

export type CreateProjectHomeInput = {
    content?: unknown
    status?: unknown
}

export type UpdateProjectHomeInput = {
    content?: unknown
    status?: unknown
    isDeleted?: unknown
}

export type ListProjectMenusInput = {
    projectId: number
    tree: boolean
}

export type CreateProjectMenuInput = {
    parentId?: unknown
    label?: unknown
    icon?: unknown
    url?: unknown
    isExternal?: unknown
    weight?: unknown
    status?: unknown
}

export type UpdateProjectMenuInput = CreateProjectMenuInput & {
    isDeleted?: unknown
}

export type CreateSystemHomepageInput = {
    content?: unknown
    status?: unknown
}

export type UpdateSystemHomepageInput = {
    content?: unknown
    status?: unknown
    isDeleted?: unknown
}


export function projectHomeDto(home: ProjectHomeLike) {
    return {
        id: home.id.toString(),
        projectId: home.projectId.toString(),
        content: parseStoredDocument(home.content),
        status: home.status,
        createdAt: home.createdAt,
        updatedAt: home.updatedAt,
        isDeleted: home.isDeleted,
    }
}

export function systemHomepageDto(homepage: SystemHomepageLike) {
    return {
        id: homepage.id.toString(),
        content: parseStoredDocument(homepage.content),
        status: homepage.status,
        createdAt: homepage.createdAt,
        updatedAt: homepage.updatedAt,
        isDeleted: homepage.isDeleted,
    }
}

export function projectMenuDto(menu: ProjectMenuLike): ReturnType<typeof projectMenuDtoBase> & {
    children: ReturnType<typeof projectMenuDto>[]
} {
    return {
        ...projectMenuDtoBase(menu),
        children: (menu.children || []).map(projectMenuDto),
    }
}

export function projectMenuDtoBase(menu: ProjectMenuLike) {
    return {
        id: menu.id.toString(),
        projectId: menu.projectId.toString(),
        parentId: menu.parentId?.toString() || null,
        label: menu.label,
        icon: menu.icon,
        url: menu.url,
        isExternal: menu.isExternal,
        weight: menu.weight,
        status: menu.status,
        createdAt: menu.createdAt,
        updatedAt: menu.updatedAt,
        isDeleted: menu.isDeleted,
    }
}

export async function requireActiveProject(tx: Prisma.TransactionClient, projectId: number) {
    const project = await tx.project.findFirst({
        where: {id: projectId, isDeleted: false},
        select: {id: true},
    })
    if (!project) throw new HttpError('Project not found', 404, 404)
}

export async function validateMenuParent(
    tx: Prisma.TransactionClient,
    options: { projectId: number; parentId: number; currentId?: number },
) {
    if (options.currentId === options.parentId) {
        throw new HttpError('Cannot set self as parent', 400, 400)
    }
    const parent = await tx.projectMenu.findFirst({
        where: {
            id: options.parentId,
            projectId: options.projectId,
            parentId: null,
            isDeleted: false,
        },
        select: {id: true},
    })
    if (!parent) throw new HttpError('Parent menu not found in this project', 400, 400)
}

export function normalizeMenuUrl(rawUrl: unknown, isExternal: boolean) {
    if (rawUrl === undefined) return undefined
    if (rawUrl === null) return null
    if (typeof rawUrl !== 'string') throw new HttpError('Invalid url', 400, 400)
    const url = rawUrl.trim()
    if (!url) return null
    if (url.length > 2048) throw new HttpError('URL is too long', 400, 400)

    if (isExternal) {
        let parsed: URL
        try {
            parsed = new URL(url)
        } catch {
            throw new HttpError('External URL must be an absolute HTTP(S) URL', 400, 400)
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            throw new HttpError('External URL must use HTTP(S)', 400, 400)
        }
        return parsed.toString()
    }

    if (!url.startsWith('/') || url.startsWith('//')) {
        throw new HttpError('Internal URL must start with a single slash', 400, 400)
    }
    return url
}

export async function getProjectHomeByProjectId(projectId: number) {
    const home = await prisma.projectHome.findUnique({where: {projectId}})
    if (!home) throw new HttpError('Not Found', 404, 404)
    return projectHomeDto(home)
}

export async function listProjectHomes(input: {
    page: number
    pageSize: number
    skip: number
    projectId?: number
}) {
    const where: Prisma.ProjectHomeWhereInput = {
        isDeleted: false,
        ...(input.projectId === undefined ? {} : {projectId: input.projectId}),
    }
    const [total, list] = await Promise.all([
        prisma.projectHome.count({where}),
        prisma.projectHome.findMany({
            where,
            skip: input.skip,
            take: input.pageSize,
            orderBy: [{updatedAt: 'desc'}, {id: 'desc'}],
        }),
    ])
    return {
        list: list.map(projectHomeDto),
        page: input.page,
        pageSize: input.pageSize,
        total,
    }
}

export async function createProjectHome(
    projectId: number,
    input: CreateProjectHomeInput,
) {
    const content = storedBody(input.content)
    try {
        const home = await prisma.$transaction(async (tx) => {
            await requireActiveProject(tx, projectId)
            await assertManagedContentFiles(tx, content)
            return indexFileWrite(tx, 'PROJECT_HOME', tx.projectHome.create({
                data: {
                    projectId,
                    content,
                    status: integerValue(input.status, 1),
                },
            }))
        })
        await invalidatePublicProjectCache(projectId)
        return projectHomeDto(home)
    } catch (error) {
        if (hasPrismaCode(error, 'P2002')) {
            throw new HttpError('Project homepage already exists', 409, 409)
        }
        throw error
    }
}

export async function createOrRestoreProjectHome(
    projectId: number,
    input: CreateProjectHomeInput,
) {
    const content = storedBody(input.content)

    const home = await prisma.$transaction(async (tx) => {
        await requireActiveProject(tx, projectId)
        const existing = await tx.projectHome.findUnique({where: {projectId}, select: {isDeleted: true}})
        if (existing?.isDeleted) throw new HttpError('Restore the project homepage from the trash', 409, 409)
        await assertManagedContentFiles(tx, content)
        return indexFileWrite(tx, 'PROJECT_HOME', tx.projectHome.upsert({
            where: {projectId},
            update: {
                content,
                status: integerValue(input.status, 1),
                updatedAt: new Date(),
            },
            create: {
                projectId,
                content,
                status: integerValue(input.status, 1),
            },
        }))
    })
    await invalidatePublicProjectCache(projectId)
    return projectHomeDto(home)
}

export async function getProjectHome(id: number) {
    const home = await prisma.projectHome.findUnique({where: {id}})
    if (!home) throw new HttpError('Not Found', 404, 404)
    return projectHomeDto(home)
}

export async function updateProjectHome(id: number, input: UpdateProjectHomeInput) {
    const existing = await prisma.projectHome.findUnique({where: {id}})
    if (!existing) throw new HttpError('Not Found', 404, 404)
    if (existing.isDeleted || input.isDeleted !== undefined) throw new HttpError('Restore the project homepage from the trash', 409, 409)

    const data: Prisma.ProjectHomeUpdateInput = {updatedAt: new Date()}
    const content = input.content === undefined ? undefined : storedBody(input.content)
    if (content !== undefined) data.content = content
    const status = optionalIntegerValue(input.status)
    if (status !== null) data.status = status
    if (Object.keys(data).length === 1) throw new HttpError('No fields to update', 400, 400)

    try {
        const home = await prisma.$transaction(async (fileTx) => {
            if (content !== undefined && content !== existing.content) await assertManagedContentFiles(fileTx, content)
            return indexFileWrite(fileTx, 'PROJECT_HOME', fileTx.projectHome.update({where: {id}, data}))
        })
        await invalidatePublicProjectCache(home.projectId)
        return projectHomeDto(home)
    } catch (error) {
        if (hasPrismaCode(error, 'P2025')) throw new HttpError('Not Found', 404, 404)
        throw error
    }
}

export async function deleteProjectHome(id: number) {
    await deleteTrashItem('home', id)
}

export async function listProjectMenus(input: ListProjectMenusInput) {
    const project = await prisma.project.findFirst({
        where: {id: input.projectId, isDeleted: false},
    })
    if (!project) throw new HttpError('Project not found', 404, 404)

    const baseWhere = {projectId: input.projectId, isDeleted: false}
    if (input.tree) {
        const list = await prisma.projectMenu.findMany({
            where: {...baseWhere, parentId: null},
            include: {
                children: {
                    where: {isDeleted: false},
                    orderBy: [{weight: 'desc'}, {id: 'asc'}],
                },
            },
            orderBy: [{weight: 'desc'}, {id: 'asc'}],
        })
        return list.map(projectMenuDto)
    }

    const list = await prisma.projectMenu.findMany({
        where: baseWhere,
        orderBy: [{weight: 'desc'}, {id: 'asc'}],
    })
    return list.map(projectMenuDtoBase)
}

function projectMenuIcon(value: unknown) {
    if (value === null || value === undefined) return null
    if (!isProjectMenuIcon(value)) throw new HttpError('Invalid icon', 400, 400)
    return value
}

export async function createProjectMenu(projectId: number, input: CreateProjectMenuInput) {
    const label = typeof input.label === 'string' ? input.label.trim() : ''
    if (!label) throw new HttpError('Missing label', 400, 400)
    if (label.length > 64) throw new HttpError('Label is too long', 400, 400)
    const isExternal = input.isExternal === true
    const parentId =
        input.parentId === undefined || input.parentId === null || input.parentId === ''
            ? null
            : parseJsonDecimalId(input.parentId, 'parentId')
    const url = normalizeMenuUrl(input.url, isExternal)
    const icon = projectMenuIcon(input.icon)

    const menu = await prisma.$transaction(async (tx) => {
        await requireActiveProject(tx, projectId)
        if (parentId) await validateMenuParent(tx, {projectId, parentId})
        return indexFileWrite(tx, 'PROJECT_MENU', tx.projectMenu.create({
            data: {
                projectId,
                parentId,
                label,
                icon,
                url,
                isExternal,
                weight: integerValue(input.weight, 0),
                status: integerValue(input.status, 1),
            },
        }))
    })
    await invalidatePublicProjectCache(projectId)
    return projectMenuDtoBase(menu)
}

export async function getProjectMenu(id: number) {
    const menu = await prisma.projectMenu.findUnique({
        where: {id},
        include: {
            children: {
                where: {isDeleted: false},
                orderBy: [{weight: 'desc'}, {id: 'asc'}],
            },
        },
    })
    if (!menu) throw new HttpError('Not Found', 404, 404)
    return projectMenuDto(menu)
}

export async function updateProjectMenu(id: number, input: UpdateProjectMenuInput) {
    if (input.isDeleted !== undefined) throw new HttpError('Restore the project menu from the trash', 409, 409)
    const menu = await prisma.$transaction(async (tx) => {
        const current = await tx.projectMenu.findUnique({where: {id}})
        if (!current) throw new HttpError('Not Found', 404, 404)
        const resultingExternal =
            typeof input.isExternal === 'boolean' ? input.isExternal : current.isExternal
        const resultingUrl =
            input.url !== undefined
                ? normalizeMenuUrl(input.url, resultingExternal)
                : input.isExternal !== undefined
                    ? normalizeMenuUrl(current.url, resultingExternal)
                    : undefined
        const data: Prisma.ProjectMenuUpdateInput = {updatedAt: new Date()}

        if (input.parentId !== undefined) {
            if (input.parentId === null || input.parentId === '') data.parent = {disconnect: true}
            else {
                const parentId = parseJsonDecimalId(input.parentId, 'parentId')
                const childCount = await tx.projectMenu.count({where: {parentId: id}})
                if (childCount > 0) {
                    throw new HttpError('A menu with children cannot become a child menu', 400, 400)
                }
                await validateMenuParent(tx, {
                    projectId: current.projectId,
                    parentId,
                    currentId: id,
                })
                data.parent = {connect: {id: parentId}}
            }
        }
        if (typeof input.label === 'string') {
            const label = input.label.trim()
            if (!label) throw new HttpError('Label cannot be empty', 400, 400)
            if (label.length > 64) throw new HttpError('Label is too long', 400, 400)
            data.label = label
        }
        if (resultingUrl !== undefined) data.url = resultingUrl
        if (input.icon !== undefined) data.icon = projectMenuIcon(input.icon)
        if (typeof input.isExternal === 'boolean') data.isExternal = input.isExternal
        if (input.weight !== undefined) data.weight = integerValue(input.weight, current.weight)
        if (input.status !== undefined) data.status = integerValue(input.status, current.status)
        if (Object.keys(data).length === 1) throw new HttpError('No fields to update', 400, 400)
        return indexFileWrite(tx, 'PROJECT_MENU', tx.projectMenu.update({where: {id}, data}))
    })
    await invalidatePublicProjectCache(menu.projectId)
    return projectMenuDtoBase(menu)
}

export async function deleteProjectMenu(id: number) {
    await deleteTrashItem('menu', id)
}

export async function getSystemHomepage() {
    const homepage = await prisma.systemHomepage.findFirst({
        where: {isDeleted: false},
        orderBy: {id: 'desc'},
    })
    if (!homepage) throw new HttpError('Not Found', 404, 404)
    return systemHomepageDto(homepage)
}

export async function createSystemHomepage(input: CreateSystemHomepageInput) {
    const content = storedBody(input.content)
    const homepage = await prisma.$transaction(async (fileTx) => {
        await assertManagedContentFiles(fileTx, content)
        return indexFileWrite(fileTx, 'SYSTEM_HOMEPAGE', fileTx.systemHomepage.create({
            data: {
                content,
                status: integerValue(input.status, 1)
            }
        }))
    })
    return systemHomepageDto(homepage)
}

export async function updateSystemHomepage(id: number, input: UpdateSystemHomepageInput) {
    const data: Prisma.SystemHomepageUpdateInput = {updatedAt: new Date()}
    const content = input.content === undefined ? undefined : storedBody(input.content)
    if (content !== undefined) data.content = content
    const status = optionalIntegerValue(input.status)
    if (status !== null) data.status = status
    if (typeof input.isDeleted === 'boolean') data.isDeleted = input.isDeleted
    if (Object.keys(data).length === 1) throw new HttpError('No fields to update', 400, 400)

    try {
        const homepage = await prisma.$transaction(async (fileTx) => {
            if (content !== undefined) {
                const current = await fileTx.systemHomepage.findUnique({where: {id}, select: {content: true}})
                if (current?.content !== content) await assertManagedContentFiles(fileTx, content)
            }
            return indexFileWrite(fileTx, 'SYSTEM_HOMEPAGE', fileTx.systemHomepage.update({where: {id}, data}))
        })
        return systemHomepageDto(homepage)
    } catch (error) {
        if (hasPrismaCode(error, 'P2025')) throw new HttpError('Not Found', 404, 404)
        throw error
    }
}
