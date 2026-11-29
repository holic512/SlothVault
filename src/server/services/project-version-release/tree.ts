/**
 * @file tree.ts
 * @project SlothVault
 * @module 项目版本
 * @description 读取文档树，执行发布预检及已发布清单的完整性和下载校验。
 * @logic 草稿复用发布校验；已发布版本按原始 v3/v4 格式重建清单并比对字节和哈希。
 * @dependencies Prisma, release-manifest, content-access, project-documentation
 * @index_tags project-version,publication,manifest,preflight,integrity
 * @author holic512
 */
import 'server-only'

import type { Prisma } from '@generated/prisma-postgresql/client'

import type { AccessViewer } from '@/lib/content-access'
import { readDocumentationState } from '@/lib/project-documentation'
import { HttpError } from '@/server/http/errors'
import { prisma } from '@/server/prisma'
import { requireProjectCapability, resolveProjectAccess } from '../content-access'
import {
  buildReleaseManifest, isReleaseManifestVersion, issue, issueCompare, parseReleaseManifest,
  SUPPORTED_MANIFEST_VERSIONS, type BuiltRelease, type ReleaseIssue, type ReleaseTreeSource,
} from '../release-manifest'

type DatabaseReader = Pick<Prisma.TransactionClient, 'projectVersion'>

export function inactiveProjectIssues(project: Pick<ReleaseTreeSource['project'], 'id' | 'status' | 'isDeleted'>) {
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

export function buildPublishableRelease(source: ReleaseTreeSource & { documentationStateJson?: string | null }): BuiltRelease {
  const documentationIssues: ReleaseIssue[] = []
  try {
    if (readDocumentationState(source.documentationStateJson).pending) {
      documentationIssues.push(issue('DOCUMENTATION_SYNC_INCOMPLETE', 'projectVersion', source.id, 'Documentation baseline is still pending'))
    }
  } catch {
    documentationIssues.push(issue('DOCUMENTATION_STATE_INVALID', 'projectVersion', source.id, 'Documentation metadata is invalid'))
  }
  const built = buildReleaseManifest(source)
  const issues = [...inactiveProjectIssues(source.project), ...built.issues, ...documentationIssues].sort(issueCompare)
  if (issues.length > 0) return { manifest: null, bytes: null, hash: null, issues }
  return built
}

export async function loadReleaseTree(
  reader: DatabaseReader,
  projectVersionId: number,
): Promise<(ReleaseTreeSource & { documentationStateJson?: string | null }) | null> {
  return reader.projectVersion.findUnique({
    where: { id: projectVersionId },
    select: {
      id: true,
      version: true,
      description: true,
      weight: true,
      publishedAt: true,
      documentationStateJson: true,
      isDeleted: true,
      project: { select: { id: true, projectName: true, status: true, isDeleted: true } },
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

export async function getProjectVersionIntegrity(projectVersionId: number) {
  const version = await prisma.projectVersion.findUnique({
    where: { id: projectVersionId },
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

  let built: BuiltRelease = { manifest: null, bytes: null, hash: null, issues: [] }
  if (metadataIssues.length === 0 && version.releaseId) {
    const source = await loadReleaseTree(prisma, projectVersionId)
    if (!source) throw new HttpError('ProjectVersion not found', 404, 404)
    try {
      // 校验使用发布时冻结的项目名和清单版本，不受显示元数据变更影响。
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
        manifestVersion: { in: SUPPORTED_MANIFEST_VERSIONS },
        isDeleted: false,
        status: 1,
        publishedAt: { not: null },
        project: { isDeleted: false, status: 1 },
      },
      select: { id: true },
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
