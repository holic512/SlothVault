/**
 * @file storage.ts
 * @project SlothVault
 * @module 托管文件
 * @description 集中管理上传根目录、路径边界和可公开读取的文件属性。
 * @logic 拒绝越界与非托管路径，检查真实路径后提供 MIME 类型及读取接口。
 * @dependencies node:fs/promises, node:path, file-business-types
 * @index_tags admin,files,storage,containment,mime
 * @author holic512
 */
import 'server-only'

import { mkdir, readFile, realpath, stat } from 'node:fs/promises'
import { basename, extname, isAbsolute, relative, resolve, sep } from 'node:path'

import { BUSINESS_TYPE_CONFIG, IMAGE_EXTENSIONS } from '@/lib/file-business-types'
import { HttpError } from '@/server/http/errors'

const configuredUploadRoot = process.env.UPLOAD_STORAGE_PATH?.trim()
export const UPLOAD_ROOT = configuredUploadRoot
  ? resolve(/* turbopackIgnore: true */ process.cwd(), configuredUploadRoot)
  : resolve(/* turbopackIgnore: true */ process.cwd(), 'data', 'uploads')

const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  json: 'application/json; charset=utf-8',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

export function nodeErrorHasCode(error: unknown, code: string) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  )
}

export function assertContained(root: string, candidate: string) {
  const relativePath = relative(root, candidate)
  const isWithinRoot =
    relativePath === '' ||
    (!isAbsolute(relativePath) &&
      relativePath !== '..' &&
      !relativePath.startsWith(`..${sep}`))

  if (!isWithinRoot) throw new HttpError('Access denied', 403, 403)
  return candidate
}

export function resolveWithinUploads(...segments: string[]) {
  return assertContained(UPLOAD_ROOT, resolve(UPLOAD_ROOT, ...segments))
}

export function resolveStoredUploadPath(filePath: string) {
  if (
    !filePath ||
    filePath.includes('\0') ||
    filePath.includes('\\') ||
    !filePath.startsWith('uploads/')
  ) {
    throw new HttpError('Access denied', 403, 403)
  }

  const storagePath = filePath.slice('uploads/'.length)
  const segments = storagePath.split('/')
  if (
    segments.length === 0 ||
    segments.some(
      (segment) =>
        !segment || segment === '.' || segment === '..' || segment.startsWith('.'),
    )
  ) {
    throw new HttpError('Access denied', 403, 403)
  }
  return resolveWithinUploads(...segments)
}

function decodePublicSegment(rawSegment: string) {
  let segment = rawSegment
  for (let index = 0; index < 3; index += 1) {
    let decoded: string
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      throw new HttpError('Access denied', 403, 403)
    }
    if (decoded === segment) break
    segment = decoded
  }

  if (
    !segment ||
    segment.includes('\0') ||
    segment.includes('/') ||
    segment.includes('\\') ||
    segment === '.' ||
    segment === '..' ||
    segment.startsWith('.')
  ) {
    throw new HttpError('Access denied', 403, 403)
  }
  return segment
}

export function extensionOf(fileName: string) {
  return extname(fileName).slice(1).toLowerCase()
}

export async function ensureContainedDirectory(directory: string) {
  await mkdir(UPLOAD_ROOT, { recursive: true })
  await mkdir(directory, { recursive: true })

  const [realUploadRoot, realDirectory] = await Promise.all([
    realpath(UPLOAD_ROOT),
    realpath(directory),
  ])
  assertContained(realUploadRoot, realDirectory)
}

export function managedFileContentType(fileName: string) {
  return CONTENT_TYPES[extensionOf(fileName)] || 'application/octet-stream'
}

export async function inspectPublicUpload(pathSegments: string[]) {
  if (!Array.isArray(pathSegments) || pathSegments.length === 0) {
    throw new HttpError('File path is required', 400, 400)
  }

  const safeSegments = pathSegments.map(decodePublicSegment)
  if (!Object.values(BUSINESS_TYPE_CONFIG).some(({ dir }) => dir === safeSegments[0])) {
    throw new HttpError('Access denied', 403, 403)
  }
  const candidate = resolveWithinUploads(...safeSegments)

  let realUploadRoot: string
  let realCandidate: string
  try {
    [realUploadRoot, realCandidate] = await Promise.all([
      realpath(UPLOAD_ROOT),
      realpath(candidate),
    ])
  } catch (error) {
    if (nodeErrorHasCode(error, 'ENOENT')) throw new HttpError('File not found', 404, 404)
    throw error
  }

  // 校验解析后的真实路径，符号链接不能越过上传根目录。
  const absolutePath = assertContained(realUploadRoot, realCandidate)
  let fileStats: Awaited<ReturnType<typeof stat>>
  try {
    fileStats = await stat(absolutePath)
  } catch (error) {
    if (nodeErrorHasCode(error, 'ENOENT')) throw new HttpError('File not found', 404, 404)
    throw error
  }
  if (!fileStats.isFile()) throw new HttpError('Access denied', 403, 403)

  const fileName = basename(absolutePath)
  const extension = extensionOf(fileName)
  const contentType = CONTENT_TYPES[extension] || 'application/octet-stream'
  const inline = IMAGE_EXTENSIONS.has(extension) || extension === 'ico' || extension === 'pdf' || extension === 'txt' || extension === 'md'

  return {
    absolutePath,
    fileName,
    stats: fileStats,
    contentType,
    attachment: !inline,
  }
}

export async function readPublicUpload(absolutePath: string) {
  try {
    const realUploadRoot = await realpath(UPLOAD_ROOT)
    return await readFile(assertContained(realUploadRoot, absolutePath))
  } catch (error) {
    if (nodeErrorHasCode(error, 'ENOENT')) throw new HttpError('File not found', 404, 404)
    throw error
  }
}
