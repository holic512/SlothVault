/**
 * @file clone.ts
 * @project SlothVault
 * @module 项目版本
 * @description 将发布版或指定修订的草稿复制到同项目的草稿。
 * @logic 在同一事务内验证源和目标，重新映射分类、笔记和托管文件引用。
 * @dependencies Prisma, document, project-documentation, file-references, write
 * @index_tags project-version,clone,draft,transaction,document-links
 * @author holic512
 */
import 'server-only'

import { frozenMarkdownSource, parseStoredDocument, serializeDocument } from '@/modules/document/core'
import { fromMarkdown } from '@/modules/document/interop/markdown'
import { readDocumentationState, remapDocumentationLinks, remapDocumentationState } from '@/lib/project-documentation'
import { HttpError } from '@/server/http/errors'
import { indexFileWrite } from '../file-references'
import { executeVersionWrite, isProjectVersionEmpty, lockDraftProjectVersions, lockPublishedProjectVersion } from './write'

export async function cloneProjectVersion(
  projectVersionId: number,
  input: { version?: string; description?: string | null; weight?: number; targetVersionId?: number; allowDraftSource?: boolean; expectedSourceRevision?: number },
) {
  if (input.targetVersionId === projectVersionId) throw new HttpError('Clone target cannot be its source', 409, 409, { reason: 'CLONE_TARGET_IS_SOURCE' })
  const versionLabel = input.version?.trim()
  if (input.targetVersionId !== undefined ? input.version !== undefined || input.description !== undefined || input.weight !== undefined : !versionLabel) {
    throw new HttpError('Choose a new version or an existing empty draft', 400, 400)
  }

  return executeVersionWrite(async (tx) => {
    const initial = await tx.projectVersion.findUnique({ where: { id: projectVersionId }, select: { publishedAt: true, documentRevision: true, isDeleted: true, documentationStateJson: true, project: { select: { isDeleted: true } } } })
    if (!initial || initial.isDeleted || initial.project?.isDeleted) throw new HttpError('ProjectVersion not found', 404, 404)
    if (input.expectedSourceRevision !== undefined && initial.documentRevision !== input.expectedSourceRevision) throw new HttpError('Source version changed', 409, 409, { reason: 'VERSION_WRITE_CONFLICT' })
    if (!initial.publishedAt) {
      if (!input.allowDraftSource || input.expectedSourceRevision === undefined) throw new HttpError('Clone source is not published', 409, 409, { reason: 'VERSION_NOT_PUBLISHED' })
      if (readDocumentationState(initial.documentationStateJson).pending) throw new HttpError('Source documentation update is incomplete', 409, 409, { reason: 'SOURCE_DOCUMENTATION_SYNC_INCOMPLETE' })
      const locked = await tx.projectVersion.updateMany({ where: { id: projectVersionId, isDeleted: false, publishedAt: null, documentRevision: input.expectedSourceRevision }, data: { documentRevision: { increment: 1 } } })
      if (locked.count !== 1) throw new HttpError('Source version changed', 409, 409, { reason: 'VERSION_WRITE_CONFLICT' })
    } else await lockPublishedProjectVersion(tx, projectVersionId)
    const source = await tx.projectVersion.findUnique({
      where: { id: projectVersionId },
      include: {
        project: { select: { publicId: true, legacyUrlId: true } },
        categories: {
          where: { isDeleted: false },
          include: {
            noteInfos: {
              where: { isDeleted: false },
              include: { contents: { where: { isDeleted: false } } },
            },
          },
        },
      },
    })
    if (!source || source.isDeleted || (!source.publishedAt && !input.allowDraftSource)) {
      throw new HttpError('Project version is not published', 409, 409, {
        reason: 'VERSION_NOT_PUBLISHED',
      })
    }

    let created
    if (input.targetVersionId !== undefined) {
      await lockDraftProjectVersions(tx, [input.targetVersionId])
      const target = await tx.projectVersion.findUnique({ where: { id: input.targetVersionId } })
      if (!target || target.projectId !== source.projectId) {
        throw new HttpError('Clone target must belong to the source project', 409, 409, { reason: 'VERSION_PROJECT_MISMATCH' })
      }
      if (!(await isProjectVersionEmpty(tx, target.id))) {
        throw new HttpError('Target draft already contains documents', 409, 409, {
          reason: 'TARGET_VERSION_NOT_EMPTY', projectVersionId: String(target.id),
        })
      }
      created = await tx.projectVersion.update({ where: { id: target.id }, data: { releaseId: null, releaseHash: null, releaseManifestJson: null, manifestVersion: null, publishedAt: null, status: 0 } })
    } else {
      created = await tx.projectVersion.create({
        data: {
          projectId: source.projectId,
          version: versionLabel!,
          description: input.description === undefined ? source.description : input.description,
          weight: input.weight ?? source.weight,
          status: 0,
          releaseId: null,
          releaseHash: null,
          releaseManifestJson: null,
          manifestVersion: null,
          publishedAt: null,
        },
      })
    }

    // 先为整棵树分配新 ID，再复制正文并重写跨笔记链接。
    const categoryIds = new Map<number, number>()
    const noteIds = new Map<number, number>()
    const publicRoutes = new Map<string, string>()
    const pendingContents: Array<{ noteInfoId: number; contents: typeof source.categories[number]['noteInfos'][number]['contents'] }> = []
    for (const category of source.categories) {
      const clonedCategory = await tx.category.create({
        data: {
          projectVersionId: created.id,
          categoryName: category.categoryName,
          weight: category.weight,
          status: category.status,
        },
      })
      categoryIds.set(category.id, clonedCategory.id)
      for (const note of category.noteInfos) {
        const clonedNote = await tx.noteInfo.create({
          data: {
            categoryId: clonedCategory.id,
            authorId: note.authorId,
            attributionJson: note.attributionJson,
            noteTitle: note.noteTitle,
            tagsJson: note.tagsJson,
            weight: note.weight,
            status: note.status,
          },
        })
        noteIds.set(note.id, clonedNote.id)
        const destination = `/project/${source.project.publicId}/v/${created.publicId}/docs/${clonedNote.publicId}`
        publicRoutes.set(`/project/${source.project.publicId}/v/${source.publicId}/docs/${note.publicId}`, destination)
        publicRoutes.set(`/preview/project/${source.projectId}/v/${source.id}/docs/${note.id}`, destination)
        if (source.project.legacyUrlId !== null && source.legacyUrlId !== null && note.legacyUrlId !== null) {
          publicRoutes.set(`/project/${source.project.legacyUrlId}/v/${source.legacyUrlId}/docs/${note.legacyUrlId}`, destination)
          publicRoutes.set(`/preview/project/${source.project.legacyUrlId}/v/${source.legacyUrlId}/docs/${note.legacyUrlId}`, destination)
        }
        pendingContents.push({ noteInfoId: clonedNote.id, contents: note.contents })
      }
    }
    for (const item of pendingContents) {
      for (const content of item.contents) {
        if (content.documentVersion !== 1) throw new HttpError('Unsupported source document version', 409, 409)
        let stored = content.content
        if (source.publishedAt && source.manifestVersion === 3) {
          const original = frozenMarkdownSource(parseStoredDocument(stored))
          if (original === null) throw new HttpError('Published v3 body is not sealed Markdown', 409, 409)
          stored = serializeDocument(fromMarkdown(original))
        }
        const body = remapDocumentationLinks(stored, source.projectId, source.id, created.id, noteIds, publicRoutes)
        await indexFileWrite(tx, 'NOTE_CONTENT', tx.noteContent.create({ data: { noteInfoId: item.noteInfoId, content: body, documentVersion: 1, versionNote: content.versionNote, isPrimary: content.isPrimary, status: content.status } }))
      }
    }
    const documentationStateJson = remapDocumentationState(source.documentationStateJson, categoryIds, noteIds, undefined, source.id)
    if (documentationStateJson !== null) await tx.projectVersion.update({ where: { id: created.id }, data: { documentationStateJson } })

    return {
      id: String(created.id),
      projectId: String(created.projectId),
      version: created.version,
      description: created.description,
      weight: created.weight,
      status: created.status,
      releaseId: null,
      releaseHash: null,
      releaseManifestJson: null,
      manifestVersion: null,
      publishedAt: null,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
      isDeleted: created.isDeleted,
      isEmpty: false,
    }
  })
}
