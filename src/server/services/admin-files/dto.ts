/**
 * @file dto.ts
 * @project SlothVault
 * @module 托管文件
 * @description 将文件数据库记录转换为列表、上传和头像接口返回值。
 * @logic 保留不同接口的字段集，将 BigInt 文件大小和记录 ID 序列化为字符串。
 * @dependencies file-business-types
 * @index_tags admin,files,dto,serialization
 * @author holic512
 */
import 'server-only'

import { BUSINESS_TYPE_CONFIG } from '@/lib/file-business-types'

export type FileRecordLike = {
  id: number
  originalName: string
  fileName: string
  filePath: string
  fileSize: bigint
  businessType: string
  status: number
  createTime: Date
}

export function fileDto(file: FileRecordLike) {
  return {
    id: file.id.toString(),
    originalName: file.originalName,
    fileName: file.fileName,
    filePath: file.filePath,
    fileSize: file.fileSize.toString(),
    businessType: file.businessType,
    status: file.status,
    createTime: file.createTime,
    url: Object.hasOwn(BUSINESS_TYPE_CONFIG, file.businessType) ? `/${file.filePath}` : null,
  }
}

export function uploadedFileDto(file: FileRecordLike) {
  return {
    id: file.id.toString(),
    url: Object.hasOwn(BUSINESS_TYPE_CONFIG, file.businessType) ? `/${file.filePath}` : null,
    originalName: file.originalName,
    fileName: file.fileName,
    filePath: file.filePath,
    fileSize: file.fileSize.toString(),
    businessType: file.businessType,
  }
}

export function avatarFileDto(file: FileRecordLike) {
  return {
    id: file.id.toString(),
    url: `/${file.filePath}`,
    originalName: file.originalName,
    fileName: file.fileName,
    filePath: file.filePath,
    fileSize: file.fileSize.toString(),
  }
}
