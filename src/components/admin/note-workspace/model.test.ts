import { describe, expect, it } from 'vitest'

import { filterNoteLibrary, type Category, type NoteInfo } from './model'

const categories: Category[] = [
  { id: '1', projectVersionId: '1', categoryName: 'Guides', weight: 0, status: 1, isDeleted: false },
  { id: '2', projectVersionId: '1', categoryName: 'Reference', weight: 0, status: 1, isDeleted: true },
  { id: '3', projectVersionId: '1', categoryName: 'Miscellaneous', weight: 0, status: 1, isDeleted: false },
]
const notes: NoteInfo[] = [
  { id: '1', categoryId: '1', noteTitle: 'Quickstart', tags: [], weight: 0, status: 1, isDeleted: false },
  { id: '2', categoryId: '2', noteTitle: 'Guide to options', tags: [], weight: 0, status: 1, isDeleted: true },
  { id: '3', categoryId: '1', noteTitle: 'Deployment', tags: [], weight: 0, status: 1, isDeleted: false },
  { id: '4', categoryId: '2', noteTitle: 'Limits', tags: [], weight: 0, status: 1, isDeleted: false },
]

describe('笔记工作台文档树筛选', () => {
  it('分类名命中时保留全部笔记，仅笔记名命中时隐藏同类未命中项', () => {
    expect(filterNoteLibrary(categories, notes, '  GUIDE ')).toEqual([
      { category: categories[0], notes: [notes[0], notes[2]] },
      { category: categories[1], notes: [notes[1]] },
    ])
  })

  it('空搜索保留空分类、回收站条目和原顺序', () => {
    expect(filterNoteLibrary(categories, notes, ' ')).toEqual([
      { category: categories[0], notes: [notes[0], notes[2]] },
      { category: categories[1], notes: [notes[1], notes[3]] },
      { category: categories[2], notes: [] },
    ])
  })
})
