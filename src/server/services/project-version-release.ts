/**
 * @file project-version-release.ts
 * @project SlothVault
 * @module 项目版本发布
 * @description 原子发布项目版本、管理发布可见性，并提供项目版本服务入口。
 * @logic 发布前锁定版本与所属项目；保存不可变清单后再失效公共缓存。
 * @dependencies Prisma, release-manifest, file-references, public-project-cache, plugin-events
 * @index_tags project-version,release,publication,visibility,transaction
 * @author holic512
 */
import 'server-only'

import { randomUUID } from 'node:crypto'

import { hasPrismaCode } from '@/server/database/prisma-error'
import { HttpError } from '@/server/http/errors'
import { enqueuePluginEvent } from '@/server/plugins/events'
import { syncFileReferences } from './file-references'
import { invalidatePublicProjectCache } from './public-project-cache'
import { canonicalReleaseManifest, RELEASE_MANIFEST_VERSION } from './release-manifest'
import { buildPublishableRelease, inactiveProjectIssues, loadReleaseTree } from './project-version-release/tree'
import { executeVersionWrite, lockPublishedProjectVersion } from './project-version-release/write'

export { RELEASE_MANIFEST_VERSION, buildReleaseManifest } from './release-manifest'
export type { ReleaseManifest, ReleaseTreeSource, BuiltRelease, ReleaseIssue } from './release-manifest'
export { cloneProjectVersion } from './project-version-release/clone'
export {
  buildPublishableRelease, checkDraftProjectVersion, getProjectVersionIntegrity, getProjectVersionManifest, loadReleaseTree,
} from './project-version-release/tree'
export {
  executeVersionWrite, isProjectVersionEmpty, lockDraftProjectVersions, lockProjectVersionMetadata,
  projectVersionEmptyStates, projectVersionIdForCategory, projectVersionIdForNote,
} from './project-version-release/write'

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
      where: { id: projectVersionId },
      select: {
        id: true,
        projectId: true,
        status: true,
        isDeleted: true,
        releaseId: true,
        releaseHash: true,
        manifestVersion: true,
        publishedAt: true,
        project: { select: { isDeleted: true, status: true } },
      },
    })
    if (!initial || initial.isDeleted) throw new HttpError('ProjectVersion not found', 404, 404)
    const anyReleaseMetadata =
      initial.publishedAt !== null ||
      initial.releaseId !== null ||
      initial.releaseHash !== null ||
      initial.manifestVersion !== null
    // 发布可重试；已发布时返回原结果，不能重新生成发布标识。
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
      where: { id: projectVersionId, isDeleted: false, publishedAt: null },
      data: { documentRevision: { increment: 1 }, updatedAt: new Date() },
    })
    if (locked.count === 0) {
      const concurrent = await tx.projectVersion.findUnique({
        where: { id: projectVersionId },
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
      where: { id: initial.projectId, isDeleted: false, status: 1 },
      data: { updatedAt: new Date() },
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
        where: { id: projectVersionId },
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
      await enqueuePluginEvent(tx, 'core.project-version.published', { projectVersionId, projectId: updated.projectId, releaseId: updated.releaseId })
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

export async function setProjectVersionVisibility(projectVersionId: number, status: 0 | 1) {
  const result = await executeVersionWrite(async (tx) => {
    await lockPublishedProjectVersion(tx, projectVersionId)
    const updated = await tx.projectVersion.update({
      where: { id: projectVersionId },
      data: { status, updatedAt: new Date() },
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
      where: { id: { in: ids } },
      select: { projectId: true },
    })
    await tx.projectVersion.updateMany({
      where: { id: { in: ids }, publishedAt: { not: null } },
      data: { status, updatedAt: new Date() },
    })
    return [...new Set(versions.map((version) => version.projectId))]
  })
  await Promise.all(projectIds.map((projectId) => invalidatePublicProjectCache(projectId)))
  return { count: ids.length }
}
