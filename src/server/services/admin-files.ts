/**
 * @file admin-files.ts
 * @project SlothVault
 * @module 托管文件
 * @description 保留托管文件服务入口，管理查询、状态更新和删除。
 * @logic 上传和存储职责分别由子模块负责；硬删除通过暂存与补偿协调文件系统和数据库。
 * @dependencies Prisma, admin-files storage/upload/dto, node:fs/promises
 * @index_tags admin,files,metadata,trash,hard-delete
 * @author holic512
 */
import 'server-only'

import { randomUUID } from 'node:crypto'
import { lstat, readFile, rename, unlink } from 'node:fs/promises'

import type { Prisma } from '@generated/prisma-postgresql/client'
import { BUSINESS_TYPE_CONFIG, type BusinessType } from '@/lib/file-business-types'
import { hasPrismaCode } from '@/server/database/prisma-error'
import { HttpError } from '@/server/http/errors'
import { prisma } from '@/server/prisma'
import { databaseTextContains } from './admin-catalog/values'
import { fileDto } from './admin-files/dto'
import { ensureContainedDirectory, nodeErrorHasCode, resolveStoredUploadPath, resolveWithinUploads } from './admin-files/storage'

export { BUSINESS_TYPE_CONFIG, VALID_BUSINESS_TYPES, type BusinessType } from '@/lib/file-business-types'
export { avatarFileDto, fileDto, uploadedFileDto } from './admin-files/dto'
export { inspectPublicUpload, managedFileContentType, readPublicUpload, resolveStoredUploadPath, UPLOAD_ROOT } from './admin-files/storage'
export {
  AVATAR_FILE_MAX_BYTES, FAVICON_FILE_MAX_BYTES, GENERAL_FILE_MAX_BYTES, IMAGE_VALIDATION_MAX_CONCURRENCY,
  IMAGE_VALIDATION_MAX_QUEUED_REQUESTS, REQUEST_CONTENT_LENGTH_MAX_BYTES, REQUEST_FILE_MAX_COUNT, REQUEST_FILES_MAX_BYTES,
  uploadAdminFileBuffer, uploadAdminFiles, uploadAdminProjectAvatar, uploadFiles, uploadSystemLogo, uploadUserAvatar,
  withImageValidationCapacity, type UploadFilesOptions,
} from './admin-files/upload'

const TRASH_DIRECTORY = '.trash'

export function isBusinessType(value: unknown): value is BusinessType {
  return typeof value === 'string' && Object.hasOwn(BUSINESS_TYPE_CONFIG, value)
}

type FileOrderField =
  | 'id'
  | 'originalName'
  | 'fileSize'
  | 'businessType'
  | 'createTime'

export type FileListQuery = {
  page: number
  pageSize: number
  skip: number
  keyword: string
  businessType?: string
  includeDeleted: boolean
  status?: number
  orderByField: FileOrderField
  order: 'asc' | 'desc'
}

export async function listAdminFiles(query: FileListQuery) {
  const where: Prisma.FileManagementWhereInput = {}
  if (!query.includeDeleted) where.status = 1
  else if (Number.isFinite(query.status)) where.status = query.status
  if (query.keyword) where.originalName = databaseTextContains(query.keyword)
  if (query.businessType) where.businessType = query.businessType

  const [total, list] = await Promise.all([
    prisma.fileManagement.count({ where }),
    prisma.fileManagement.findMany({
      where,
      skip: query.skip,
      take: query.pageSize,
      orderBy: { [query.orderByField]: query.order },
    }),
  ])
  return {
    list: list.map(fileDto),
    page: query.page,
    pageSize: query.pageSize,
    total,
  }
}

export async function getAdminFile(id: number) {
  const file = await prisma.fileManagement.findUnique({ where: { id } })
  if (!file) throw new HttpError('Not Found', 404, 404)
  return fileDto(file)
}

export async function readManagedFile(id: number) {
  const file = await prisma.fileManagement.findFirst({
    where: { id, status: 1 },
  })
  if (!file) throw new HttpError('Managed file not found', 404, 404)
  try {
    return {
      file,
      buffer: await readFile(resolveStoredUploadPath(file.filePath)),
    }
  } catch (error) {
    if (nodeErrorHasCode(error, 'ENOENT')) {
      throw new HttpError('Managed file content is missing', 409, 409)
    }
    throw error
  }
}

export async function updateFileBusinessType(id: number, businessType: BusinessType) {
  try {
    return await prisma.fileManagement.update({
      where: { id },
      data: { businessType },
    })
  } catch (error) {
    if (hasPrismaCode(error, 'P2025')) throw new HttpError('Not Found', 404, 404)
    throw error
  }
}

export async function softDeleteFile(id: number) {
  try {
    return await prisma.fileManagement.update({
      where: { id },
      data: { status: 0 },
    })
  } catch (error) {
    if (hasPrismaCode(error, 'P2025')) throw new HttpError('Not Found', 404, 404)
    throw error
  }
}

async function restoreStagedFile(stagedPath: string, originalPath: string) {
  try {
    await lstat(originalPath)
    console.error('[files] Hard-delete rollback skipped because the original path exists')
    return
  } catch (error) {
    if (!nodeErrorHasCode(error, 'ENOENT')) throw error
  }
  await rename(stagedPath, originalPath)
}

export async function hardDeleteFile(id: number) {
  const file = await prisma.fileManagement.findUnique({ where: { id } })
  if (!file) throw new HttpError('Not Found', 404, 404)

  const originalPath = resolveStoredUploadPath(file.filePath)
  let stagedPath: string | null = null

  try {
    const fileStats = await lstat(originalPath)
    if (fileStats.isDirectory()) throw new HttpError('Access denied', 403, 403)

    const trashDirectory = resolveWithinUploads(TRASH_DIRECTORY)
    await ensureContainedDirectory(trashDirectory)
    const trashPath = resolveWithinUploads(TRASH_DIRECTORY, randomUUID())
    // 先移到回收目录；数据库删除失败时可恢复原文件。
    await rename(originalPath, trashPath)
    stagedPath = trashPath
  } catch (error) {
    if (!nodeErrorHasCode(error, 'ENOENT')) throw error
  }

  try {
    await prisma.fileManagement.delete({ where: { id } })
  } catch (error) {
    if (stagedPath) {
      try {
        await restoreStagedFile(stagedPath, originalPath)
      } catch (restoreError) {
        console.error('[files] Failed to restore staged hard-delete file', restoreError)
      }
    }
    if (hasPrismaCode(error, 'P2025')) throw new HttpError('Not Found', 404, 404)
    throw error
  }

  if (stagedPath) {
    try {
      await unlink(stagedPath)
    } catch (error) {
      if (!nodeErrorHasCode(error, 'ENOENT')) {
        console.error('[files] Failed to remove committed hard-delete trash file', error)
      }
    }
  }
}

export async function batchSoftDelete(ids: number[]) {
  return prisma.fileManagement.updateMany({
    where: { id: { in: ids } },
    data: { status: 0 },
  })
}

export async function updateAdminFileBusinessType(
  id: number,
  businessType: BusinessType,
) {
  return fileDto(await updateFileBusinessType(id, businessType))
}

export async function deleteAdminFile(id: number, hard: boolean) {
  if (hard) await hardDeleteFile(id)
  else await softDeleteFile(id)
}

export async function batchDeleteAdminFiles(ids: number[]) {
  const result = await batchSoftDelete(ids)
  return { affected: result.count }
}
