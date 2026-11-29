/**
 * @file model.ts
 * @project SlothVault
 * @module 笔记工作台
 * @description 维护工作台使用的 API 模型、局部更新和文档树筛选。
 * @logic 版本选择读取完整分页；筛选保留分类和笔记顺序及回收站条目。
 * @dependencies document/core, api-client
 * @index_tags notes,workspace,project-versions,search
 * @author holic512
 */
import { apiFetch } from '@/lib/api-client'
import type { DocumentV1 } from '@/modules/document/core'

export type ProjectVersion = {
  id: string
  projectId: string
  version: string
  description: string | null
  weight: number
  status: number
  releaseId: string | null
  releaseHash: string | null
  isEmpty?: boolean
  publishedAt: string | null
  isDeleted: boolean
}
export type Category = {
  id: string
  projectVersionId: string
  categoryName: string
  weight: number
  status: number
  isDeleted: boolean
}
export type NoteInfo = {
  id: string
  categoryId: string
  noteTitle: string
  tags: string[]
  weight: number
  status: number
  isDeleted: boolean
  contentCount?: number
  category?: {
    id: string
    categoryName: string
    projectVersionId: string
    projectVersion?: {
      id: string
      version: string
      projectId: string
      publishedAt: string | null
      project?: { id: string; projectName: string } | null
    } | null
  } | null
}
export type NoteContent = {
  id: string
  noteInfoId: string
  content: DocumentV1
  versionNote: string | null
  isPrimary: boolean
  status: number
  createdAt: string
  updatedAt: string
  isDeleted: boolean
}

export function changedFields(values: Record<string, unknown>, current?: object) {
  if (!current) return values
  // tags 保留顺序，按内容而非对象引用判断是否变化。
  const before = current as Record<string, unknown>
  return Object.fromEntries(Object.entries(values).filter(([key, value]) => key === 'tags' ? JSON.stringify(value) !== JSON.stringify(before[key] ?? []) : value !== before[key]))
}

export async function loadProjectVersions(projectId: string) {
  const list: ProjectVersion[] = []
  for (let page = 1; ; page += 1) {
    const data = await apiFetch<{ list: ProjectVersion[]; total: number }>(
      `/api/admin/mm/projectVersion/byProject/${projectId}?page=${page}&pageSize=100&orderBy=publishedAt&order=desc`,
    )
    list.push(...data.list)
    if (!data.list.length || list.length >= data.total) return { list }
  }
}

export function filterNoteLibrary(categories: Category[], notes: NoteInfo[], keyword: string) {
  const notesByCategory = new Map<string, NoteInfo[]>()
  for (const note of notes) {
    const siblings = notesByCategory.get(note.categoryId)
    if (siblings) siblings.push(note)
    else notesByCategory.set(note.categoryId, [note])
  }

  const query = keyword.trim().toLocaleLowerCase()
  return categories.flatMap((category) => {
    const notes = notesByCategory.get(category.id) ?? []
    // 匹配分类名时展示分类下所有笔记；否则只保留命中的笔记。
    if (!query || category.categoryName.toLocaleLowerCase().includes(query)) return [{ category, notes }]
    const matching = notes.filter((note) => note.noteTitle.toLocaleLowerCase().includes(query))
    return matching.length ? [{ category, notes: matching }] : []
  })
}
