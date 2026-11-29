/**
 * @file write.ts
 * @project SlothVault
 * @module 项目版本
 * @description 集中管理版本写事务、版本锁和空草稿判断。
 * @logic 按版本 ID 取锁并推进文档修订号；仅重试数据库序列化冲突。
 * @dependencies Prisma, unit-of-work
 * @index_tags project-version,transaction,revision,draft
 * @author holic512
 */
import 'server-only'

import type { Prisma } from '@generated/prisma-postgresql/client'

import { hasPrismaCode } from '@/server/database/prisma-error'
import { unitOfWork } from '@/server/database/unit-of-work'
import { HttpError } from '@/server/http/errors'

const MAX_SERIALIZABLE_ATTEMPTS = 3

export async function projectVersionIdForCategory(
  tx: Prisma.TransactionClient,
  categoryId: number,
) {
  const category = await tx.category.findUnique({
    where: { id: categoryId },
    select: { projectVersionId: true },
  })
  if (!category) throw new HttpError('Category not found', 404, 404)
  return category.projectVersionId
}

export async function projectVersionIdForNote(
  tx: Prisma.TransactionClient,
  noteInfoId: number,
) {
  const note = await tx.noteInfo.findUnique({
    where: { id: noteInfoId },
    select: { category: { select: { projectVersionId: true } } },
  })
  if (!note) throw new HttpError('NoteInfo not found', 404, 404)
  return note.category.projectVersionId
}

export async function executeVersionWrite<T>(
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  for (let attempt = 1; ; attempt += 1) {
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
}

export async function lockDraftProjectVersions(
  tx: Prisma.TransactionClient,
  projectVersionIds: number[],
) {
  // 多个版本按固定顺序取锁，避免移动分类或笔记时相互等待。
  const ids = [...new Set(projectVersionIds)].sort((left, right) => left - right)
  for (const id of ids) {
    const locked = await tx.projectVersion.updateMany({
      where: { id, isDeleted: false, publishedAt: null },
      data: { documentRevision: { increment: 1 }, updatedAt: new Date() },
    })
    if (locked.count === 1) continue

    const version = await tx.projectVersion.findUnique({
      where: { id },
      select: { isDeleted: true, publishedAt: true },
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
    where: { id, isDeleted: false, project: { isDeleted: false } },
    data: { documentRevision: { increment: 1 } },
  })
  if (locked.count !== 1) throw new HttpError('ProjectVersion not found', 404, 404)
}

// 即使上层已进回收站，仍有未删除的子项也不能视作空草稿。
export async function projectVersionEmptyStates(reader: Pick<Prisma.TransactionClient, 'category'>, ids: number[]) {
  if (!ids.length) return new Map<number, boolean>()
  const occupied = await reader.category.findMany({
    where: {
      projectVersionId: { in: ids },
      OR: [
        { isDeleted: false },
        { noteInfos: { some: { OR: [{ isDeleted: false }, { contents: { some: { isDeleted: false } } }] } } },
      ],
    },
    select: { projectVersionId: true },
    distinct: ['projectVersionId'],
  })
  const nonempty = new Set(occupied.map((item) => item.projectVersionId))
  return new Map(ids.map((id) => [id, !nonempty.has(id)]))
}

export async function isProjectVersionEmpty(reader: Pick<Prisma.TransactionClient, 'category'>, id: number) {
  return (await projectVersionEmptyStates(reader, [id])).get(id)!
}

export async function lockPublishedProjectVersion(tx: Prisma.TransactionClient, id: number) {
  const locked = await tx.projectVersion.updateMany({
    where: { id, isDeleted: false, publishedAt: { not: null } },
    data: { documentRevision: { increment: 1 }, updatedAt: new Date() },
  })
  if (locked.count === 1) return

  const version = await tx.projectVersion.findUnique({
    where: { id },
    select: { isDeleted: true, publishedAt: true },
  })
  if (!version || version.isDeleted) throw new HttpError('ProjectVersion not found', 404, 404)
  throw new HttpError('Project version is not published', 409, 409, {
    reason: 'VERSION_NOT_PUBLISHED',
  })
}
