/**
 * @file upload.ts
 * @project SlothVault
 * @module 托管文件
 * @description 处理文件上传、图片校验以及品牌衍生文件生成。
 * @logic 整批文件验证后才写盘；元数据在同一事务登记，失败时清理已写入的文件。
 * @dependencies Prisma, sharp, system-favicon, managed file storage
 * @index_tags admin,files,multipart,upload,sharp,compensation
 * @author holic512
 */
import 'server-only'

import { randomUUID } from 'node:crypto'
import { unlink, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import sharp from 'sharp'

import { allowedFileExtensions, BUSINESS_TYPE_CONFIG, IMAGE_EXTENSIONS, type BusinessType } from '@/lib/file-business-types'
import { HttpError } from '@/server/http/errors'
import { prisma } from '@/server/prisma'
import { createSystemFaviconIco, validateSystemFaviconIco } from '../system-favicon'
import { avatarFileDto, fileDto, uploadedFileDto, type FileRecordLike } from './dto'
import { assertContained, ensureContainedDirectory, extensionOf, nodeErrorHasCode, resolveWithinUploads, UPLOAD_ROOT } from './storage'

export const GENERAL_FILE_MAX_BYTES = 10 * 1024 * 1024
export const AVATAR_FILE_MAX_BYTES = 2 * 1024 * 1024
export const FAVICON_FILE_MAX_BYTES = 2 * 1024 * 1024
export const REQUEST_FILE_MAX_COUNT = 10
export const REQUEST_FILES_MAX_BYTES = 20 * 1024 * 1024
export const REQUEST_CONTENT_LENGTH_MAX_BYTES = 25 * 1024 * 1024

const IMAGE_PIXEL_LIMIT = 40_000_000
export const IMAGE_VALIDATION_MAX_CONCURRENCY = 1
export const IMAGE_VALIDATION_MAX_QUEUED_REQUESTS = 2

let activeImageValidations = 0
const queuedImageValidationStarts: Array<() => void> = []

type PreparedUpload = {
  originalName: string
  fileName: string
  filePath: string
  absolutePath: string
  buffer: Buffer
  businessType: BusinessType
}

function acquireImageValidationSlot() {
  return new Promise<() => void>((resolve, reject) => {
    const start = () => {
      activeImageValidations += 1
      let released = false
      resolve(() => {
        if (released) return
        released = true
        activeImageValidations -= 1
        queuedImageValidationStarts.shift()?.()
      })
    }

    if (activeImageValidations < IMAGE_VALIDATION_MAX_CONCURRENCY) {
      start()
      return
    }
    if (queuedImageValidationStarts.length >= IMAGE_VALIDATION_MAX_QUEUED_REQUESTS) {
      reject(
        new HttpError(
          'Image processing is busy, please retry',
          503,
          5034,
          { reason: 'IMAGE_VALIDATION_CAPACITY' },
        ),
      )
      return
    }
    queuedImageValidationStarts.push(start)
  })
}

export async function withImageValidationCapacity<T>(
  operation: () => Promise<T>,
) {
  const release = await acquireImageValidationSlot()
  try {
    return await operation()
  } finally {
    release()
  }
}

export type UploadFilesOptions = {
  businessType: BusinessType
  maxFiles?: number
}

function sanitizedOriginalName(rawName: string) {
  const originalName = basename(rawName.replaceAll('\\', '/'))
  if (
    !originalName ||
    originalName === '.' ||
    originalName === '..' ||
    originalName.includes('\0')
  ) {
    throw new HttpError('Invalid file name', 400, 400)
  }
  if (Array.from(originalName).length > 255) {
    throw new HttpError('File name exceeds 255 characters', 400, 400)
  }
  return originalName
}

async function validateImage(buffer: Buffer, extension: string, originalName: string) {
  return withImageValidationCapacity(async () => {
    const expectedFormat = extension === 'jpg' ? 'jpeg' : extension
    const options = {
      animated: true,
      failOn: 'warning' as const,
      limitInputPixels: IMAGE_PIXEL_LIMIT,
    }

    try {
      const metadata = await sharp(buffer, options).metadata()
      if (metadata.format !== expectedFormat) throw new Error('Image format mismatch')
      await sharp(buffer, options).toBuffer()
    } catch {
      throw new HttpError(`Invalid image file: ${originalName}`, 400, 400)
    }
  })
}

function assertContentLength(request: Request) {
  const rawLength = request.headers.get('content-length')
  if (rawLength === null) return

  const contentLength = Number(rawLength)
  if (Number.isFinite(contentLength) && contentLength > REQUEST_CONTENT_LENGTH_MAX_BYTES) {
    throw new HttpError('Request body is too large', 413, 413)
  }
}

async function readMultipartFiles(request: Request, maxFiles: number) {
  assertContentLength(request)
  const contentType = request.headers.get('content-type')?.toLowerCase() || ''
  if (!contentType.startsWith('multipart/form-data')) {
    throw new HttpError('Expected multipart/form-data', 400, 400)
  }

  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    throw new HttpError('Invalid multipart form data', 400, 400)
  }

  const files = Array.from(formData.values()).filter(
    (entry): entry is File => typeof entry !== 'string',
  )
  if (files.length === 0) throw new HttpError('未检测到上传文件', 400, 400)
  if (files.length > maxFiles) {
    throw new HttpError(`A maximum of ${maxFiles} files is allowed`, 400, 400)
  }
  return files
}

function createPreparedUpload(
  originalName: string,
  extension: string,
  businessType: BusinessType,
  buffer: Buffer,
): PreparedUpload {
  const fileName = `${randomUUID()}.${extension}`
  const filePath = `uploads/${BUSINESS_TYPE_CONFIG[businessType].dir}/${fileName}`
  return {
    originalName,
    fileName,
    filePath,
    absolutePath: resolveWithinUploads(BUSINESS_TYPE_CONFIG[businessType].dir, fileName),
    buffer,
    businessType,
  }
}

async function prepareUploads(files: File[], businessType: BusinessType) {
  const maxFileSize = businessType === 'SystemFavicon'
    ? FAVICON_FILE_MAX_BYTES
    : businessType === 'SystemLogo' || businessType === 'ProjectAvatar' || businessType === 'UserAvatar'
      ? AVATAR_FILE_MAX_BYTES
      : GENERAL_FILE_MAX_BYTES
  const allowedExtensions = allowedFileExtensions(businessType)
  let totalSize = 0
  const prepared: PreparedUpload[] = []

  for (const file of files) {
    const originalName = sanitizedOriginalName(file.name)
    if (file.size === 0) throw new HttpError(`File is empty: ${originalName}`, 400, 400)
    if (file.size > maxFileSize) {
      throw new HttpError(
        `文件 ${originalName} 超过最大限制 ${Math.round(maxFileSize / 1024 / 1024)}MB`,
        400,
        400,
      )
    }

    totalSize += file.size
    if (totalSize > REQUEST_FILES_MAX_BYTES) {
      throw new HttpError('Files exceed the 20MB request limit', 400, 400)
    }

    const extension = extensionOf(originalName)
    if (!extension || !allowedExtensions.has(extension)) {
      throw new HttpError(`File type is not allowed for ${businessType}: ${originalName}. Allowed: ${[...allowedExtensions].join(', ')}. Use ArticleAttachment or NoteAttachment for downloads.`, 400, 400, { reason: 'FILE_TYPE_NOT_ALLOWED', businessType, allowedExtensions: [...allowedExtensions] })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    if (buffer.length === 0) throw new HttpError(`File is empty: ${originalName}`, 400, 400)
    if (IMAGE_EXTENSIONS.has(extension)) {
      await validateImage(buffer, extension, originalName)
    }
    if (businessType === 'SystemFavicon') {
      validateSystemFaviconIco(buffer, originalName)
    }

    prepared.push(createPreparedUpload(originalName, extension, businessType, buffer))
  }

  return prepared
}

async function cleanupFiles(paths: string[]) {
  await Promise.all(
    paths.map(async (filePath) => {
      try {
        await unlink(assertContained(UPLOAD_ROOT, filePath))
      } catch (error) {
        if (!nodeErrorHasCode(error, 'ENOENT')) {
          console.error('[files] Failed to remove compensated upload', error)
        }
      }
    }),
  )
}

async function persistPreparedUploads(prepared: PreparedUpload[]) {
  if (!prepared.length) throw new HttpError('No files to upload', 400, 400)
  const writtenPaths: string[] = []

  try {
    const directories = Array.from(new Set(prepared.map((item) => (
      resolveWithinUploads(BUSINESS_TYPE_CONFIG[item.businessType].dir)
    ))))
    await Promise.all(directories.map((directory) => ensureContainedDirectory(directory)))
    for (const item of prepared) {
      try {
        await writeFile(item.absolutePath, item.buffer, { flag: 'wx' })
        writtenPaths.push(item.absolutePath)
      } catch (error) {
        if (!nodeErrorHasCode(error, 'EEXIST')) {
          await cleanupFiles([item.absolutePath])
        }
        throw error
      }
    }

    return await prisma.$transaction(async (tx) => {
      const records: FileRecordLike[] = []
      for (const item of prepared) {
        records.push(
          await tx.fileManagement.create({
            data: {
              originalName: item.originalName,
              fileName: item.fileName,
              filePath: item.filePath,
              fileSize: BigInt(item.buffer.length),
              businessType: item.businessType,
              status: 1,
            },
          }),
        )
      }
      return records
    })
  } catch (error) {
    // 文件系统无法随数据库事务回滚，只补偿本次已写入的文件。
    await cleanupFiles(writtenPaths)
    throw error
  }
}

export async function uploadFiles(request: Request, options: UploadFilesOptions) {
  const maxFiles = Math.min(
    REQUEST_FILE_MAX_COUNT,
    Math.max(1, options.maxFiles ?? REQUEST_FILE_MAX_COUNT),
  )
  return persistPreparedUploads(
    await prepareUploads(await readMultipartFiles(request, maxFiles), options.businessType),
  )
}

export async function uploadAdminFiles(request: Request, options: UploadFilesOptions) {
  return (await uploadFiles(request, {
    ...options,
    maxFiles:
      options.businessType === 'SystemLogo' || options.businessType === 'SystemFavicon'
        ? 1
        : options.maxFiles,
  })).map(uploadedFileDto)
}

export async function uploadAdminFileBuffer(input: {
  originalName: string
  businessType: BusinessType
  buffer: Buffer
}) {
  const file = new File([new Uint8Array(input.buffer)], input.originalName)
  const [record] = await persistPreparedUploads(
    await prepareUploads([file], input.businessType),
  )
  if (!record) throw new HttpError('File upload failed', 500, 500)
  return fileDto(record)
}

export async function uploadSystemLogo(
  request: Request,
  syncFavicon: boolean,
) {
  const [logo] = await prepareUploads(await readMultipartFiles(request, 1), 'SystemLogo')
  if (!logo) throw new HttpError('未检测到上传文件', 400, 400)

  const prepared = [logo]
  if (syncFavicon) {
    const originalName = `${logo.originalName.replace(/\.[^.]+$/, '') || 'favicon'}.ico`
    const ico = await createSystemFaviconIco(logo.buffer)
    prepared.push(createPreparedUpload(originalName, 'ico', 'SystemFavicon', ico))
  }

  const records = await persistPreparedUploads(prepared)
  const uploadedLogo = records.find((record) => record.businessType === 'SystemLogo')
  const uploadedFavicon = records.find((record) => record.businessType === 'SystemFavicon')
  if (!uploadedLogo) throw new HttpError('System logo upload failed', 500, 500)

  return {
    logo: uploadedFileDto(uploadedLogo),
    favicon: uploadedFavicon ? uploadedFileDto(uploadedFavicon) : null,
  }
}

export async function uploadAdminProjectAvatar(request: Request) {
  const [file] = await uploadFiles(request, {
    businessType: 'ProjectAvatar',
    maxFiles: 1,
  })
  return avatarFileDto(file)
}

export async function uploadUserAvatar(request: Request) {
  const [file] = await uploadFiles(request, {
    businessType: 'UserAvatar',
    maxFiles: 1,
  })
  return avatarFileDto(file)
}
