'use client'

/**
 * @file note-content-editor.tsx
 * @project SlothVault
 * @module 笔记工作台
 * @description 协调项目、版本、分类、笔记和正文修订的选择及编辑。
 * @logic 正文版本在顶栏弹窗切换并保护未保存草稿；发布版只读，克隆沿用项目版本流程。
 * @dependencies React Query, Ant Design, Next navigation, note-workspace
 * @index_tags admin,notes,workspace,project-versions,categories,revisions
 * @author holic512
 */
import { useCallback, useMemo, useState } from 'react'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  App,
  Alert,
  Button,
  Dropdown,
  Empty,
  Input,
  InputNumber,
  Modal,
  Select,
  Skeleton,
  Space,
  Switch,
  Tag,
  Tree,
  Typography,
} from 'antd'
import {
  BookOpenText,
  ChevronRight,
  ChevronDown,
  CloudUpload,
  Clipboard,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  FilePenLine,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GitFork,
  Pencil,
  Plus,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter, useSearchParams } from 'next/navigation'

import { DocumentView } from '@/modules/document/reader/document-view'
import { emptyDocument } from '@/modules/document/core'
import { formatAdminDate, formatAdminError } from '@/lib/admin-localization'
import { noteTagsSchema } from '@/lib/note-tags'
import { apiFetch } from '@/lib/api-client'
import { renderContentTag } from '@/components/tags/content-tag-render'
import { getContentTagColor } from '@/theme/tag-colors'
import { changedFields, filterNoteLibrary, loadProjectVersions, type Category, type NoteContent, type NoteInfo, type ProjectVersion } from './note-workspace/model'
import { RevisionEditor } from './note-workspace/revision-editor'
import { getProjectVersionActions, useVersionActions } from './note-workspace/use-version-actions'

type Project = { id: string; projectName: string }
type EntityDialog = {
  kind: 'category' | 'note'
  tags?: string[]
  mode: 'create' | 'edit'
  id?: string
  name: string
  weight: number
  status: number
}
type RevisionDialog = {
  mode: 'create' | 'edit'
  id?: string
  versionNote: string
  status: number
}
type MobilePane = 'tree' | 'content'

function pageUrl(projectId: string, versionId: string, categoryId = '') {
  const params = new URLSearchParams()
  if (projectId) params.set('projectId', projectId)
  if (versionId) params.set('versionId', versionId)
  if (categoryId) params.set('categoryId', categoryId)
  const query = params.toString()
  return `/admin/mm/notes${query ? `?${query}` : ''}`
}

export function NoteContentEditor({ noteId }: { noteId?: string }) {
  const t = useTranslations('AdminMM.notes.workspace')
  const vt = useTranslations('AdminMM.projects.versionRelease')
  const contentT = useTranslations('AdminMM.notes.content')
  const errorT = useTranslations('AdminMM.errors')
  const locale = useLocale()
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const { message, modal } = App.useApp()
  const [projectId, setProjectId] = useState(searchParams.get('projectId') || '')
  const [versionId, setVersionId] = useState(searchParams.get('versionId') || '')
  const [selectedCategoryId, setSelectedCategoryId] = useState(searchParams.get('categoryId') || '')
  const [selectedNoteId, setSelectedNoteId] = useState(noteId || '')
  const [selectedContentId, setSelectedContentId] = useState('')
  const [keyword, setKeyword] = useState('')
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({})
  const [dirty, setDirty] = useState(false)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const [mobilePane, setMobilePane] = useState<MobilePane>(noteId ? 'content' : 'tree')
  const [entityDialog, setEntityDialog] = useState<EntityDialog | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [revisionDialog, setRevisionDialog] = useState<RevisionDialog | null>(null)
  const [busy, setBusy] = useState(false)

  const projectsQuery = useQuery({
    queryKey: ['admin-note-workspace-projects'],
    queryFn: () => apiFetch<{ list: Project[] }>('/api/admin/mm/project?pageSize=100'),
  })
  const deepNoteQuery = useQuery({
    queryKey: ['admin-note', noteId],
    enabled: Boolean(noteId),
    queryFn: () => apiFetch<NoteInfo>(`/api/admin/mm/note/${noteId}`),
  })
  const deepParent = deepNoteQuery.data?.category?.projectVersion
  const currentProjectId = deepParent?.projectId || projectId
  const currentCategoryId = deepNoteQuery.data?.categoryId || selectedCategoryId
  const versionsQuery = useQuery({
    queryKey: ['admin-note-workspace-versions', currentProjectId],
    enabled: Boolean(currentProjectId),
    queryFn: () => loadProjectVersions(currentProjectId),
  })

  const currentVersionId = deepParent?.id || versionId || versionsQuery.data?.list[0]?.id || ''
  const selectedVersion = versionsQuery.data?.list.find((item) => item.id === currentVersionId)
  const readOnly = Boolean(selectedVersion?.publishedAt || (deepParent?.id === currentVersionId && deepParent.publishedAt))

  const categoriesQuery = useQuery({
    queryKey: ['admin-note-workspace-categories', currentVersionId],
    enabled: Boolean(currentVersionId),
    queryFn: () => apiFetch<{ list: Category[] }>(
      `/api/admin/mm/category/byProjectVersion/${currentVersionId}?pageSize=100`,
    ),
  })
  const notesQuery = useQuery({
    queryKey: ['admin-note-workspace-notes', currentVersionId],
    enabled: Boolean(currentVersionId),
    queryFn: async () => {
      const result: NoteInfo[] = []
      for (let page = 1; page <= 50; page += 1) {
        const data = await apiFetch<{ list: NoteInfo[]; total: number }>(
          `/api/admin/mm/note?page=${page}&pageSize=100&projectVersionId=${currentVersionId}`,
        )
        result.push(...data.list)
        if (!data.list.length || result.length >= data.total) break
      }
      return result
    },
  })
  const selectedNote = notesQuery.data?.find((item) => item.id === selectedNoteId)
    || (deepNoteQuery.data?.id === selectedNoteId ? deepNoteQuery.data : undefined)
  const contentsQuery = useQuery({
    queryKey: ['admin-note-contents', selectedNoteId],
    enabled: Boolean(selectedNoteId && selectedNote && !selectedNote.isDeleted),
    queryFn: () => apiFetch<{ list: NoteContent[] }>(
      `/api/admin/mm/noteContent?noteInfoId=${selectedNoteId}`,
    ),
  })
  const contents = contentsQuery.data?.list || []
  const selectedContent = contents.find((item) => item.id === selectedContentId)
    || contents.find((item) => item.isPrimary && !item.isDeleted)
    || contents.find((item) => !item.isDeleted)
    || contents[0]
    || null

  const confirmDiscard = useCallback(() => new Promise<boolean>((resolve) => {
    if (!dirty) {
      resolve(true)
      return
    }
    setConfirmingDiscard(true)
    const finish = (discard: boolean) => {
      setConfirmingDiscard(false)
      resolve(discard)
    }
    modal.confirm({
      title: contentT('messages.unsavedConfirmTitle'),
      content: contentT('messages.unsavedConfirm'),
      okText: contentT('messages.discardButton'),
      cancelText: contentT('messages.cancelButton'),
      onOk: () => finish(true),
      onCancel: () => finish(false),
    })
  }), [contentT, dirty, modal])

  const moveContext = async (action: () => void) => {
    if (!(await confirmDiscard())) return
    setDirty(false)
    action()
  }
  const refreshWorkspace = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-projects'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-note-workspace-projects'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-note-workspace-versions'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-note-workspace-categories'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-note-workspace-notes'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-note-contents'] }),
    ])
  }

  const chooseProject = (nextProjectId: string) => void moveContext(() => {
    setProjectId(nextProjectId)
    setVersionId('')
    setSelectedCategoryId('')
    setSelectedNoteId('')
    setSelectedContentId('')
    router.push(pageUrl(nextProjectId, ''))
  })
  const chooseVersion = (nextVersionId: string) => void moveContext(() => {
    setVersionId(nextVersionId)
    setSelectedCategoryId('')
    setSelectedNoteId('')
    setSelectedContentId('')
    router.push(pageUrl(currentProjectId, nextVersionId))
  })
  const chooseCategory = (categoryId: string) => void moveContext(() => {
    setSelectedCategoryId(categoryId)
    setSelectedNoteId('')
    setSelectedContentId('')
    setMobilePane('tree')
    router.push(pageUrl(currentProjectId, currentVersionId, categoryId))
  })
  const chooseNote = (nextNoteId: string) => {
    if (nextNoteId === selectedNote?.id) { setMobilePane('content'); return }
    void moveContext(() => {
      setSelectedNoteId(nextNoteId)
      setSelectedContentId('')
      setMobilePane('content')
      router.push(`/admin/mm/notes/${nextNoteId}/content`)
    })
  }
  const chooseRevision = (id: string) => {
    if (id === selectedContent?.id) { setHistoryOpen(false); return }
    void moveContext(() => {
      setSelectedContentId(id)
      setMobilePane('content')
      setHistoryOpen(false)
    })
  }

  const openCategory = (category?: Category) => {
    if ((readOnly && !category) || !currentVersionId) return
    setEntityDialog({
      kind: 'category',
      mode: category ? 'edit' : 'create',
      id: category?.id,
      name: category?.categoryName || '',
      weight: category?.weight || 0,
      status: category?.status ?? 1,
    })
  }
  const openNote = (categoryId: string, note?: NoteInfo) => {
    if ((readOnly && !note) || !categoryId) return
    setSelectedCategoryId(categoryId)
    setEntityDialog({
      kind: 'note',
      mode: note ? 'edit' : 'create',
      id: note?.id,
      name: note?.noteTitle || '',
      tags: note?.tags ?? [],
      weight: note?.weight || 0,
      status: note?.status ?? 1,
    })
  }

  const saveEntity = async () => {
    if (!entityDialog || !entityDialog.name.trim()) return
    const tagResult = noteTagsSchema.safeParse(entityDialog.tags ?? [])
    if (entityDialog.kind === 'note' && !readOnly && !tagResult.success) {
      message.error(t('tagsInvalid'))
      return
    }
    setBusy(true)
    try {
      const editing = entityDialog.mode === 'edit'
      if (entityDialog.kind === 'category') {
        const data = changedFields({
          categoryName: entityDialog.name.trim(), weight: entityDialog.weight,
          ...(!readOnly ? { status: entityDialog.status } : {}),
          ...(editing ? {} : { projectVersionId: currentVersionId }),
        }, editing ? categoriesQuery.data?.list.find(item => item.id === entityDialog.id) : undefined)
        if (!Object.keys(data).length) { setEntityDialog(null); return }
        const saved = await apiFetch<Category>(
          editing ? `/api/admin/mm/category/${entityDialog.id}` : '/api/admin/mm/category',
          {
            method: editing ? 'PUT' : 'POST',
            body: JSON.stringify(data),
          },
        )
        await queryClient.invalidateQueries({ queryKey: ['admin-note-workspace-categories'] })
        setSelectedCategoryId(saved.id)
        router.replace(pageUrl(currentProjectId, currentVersionId, saved.id))
      } else {
        const data = changedFields({
          noteTitle: entityDialog.name.trim(), weight: entityDialog.weight,
          ...(!readOnly && tagResult.success ? { tags: tagResult.data } : {}),
          ...(!readOnly ? { status: entityDialog.status } : {}),
          ...(editing ? {} : { categoryId: currentCategoryId }),
        }, editing ? notesQuery.data?.find(item => item.id === entityDialog.id) : undefined)
        if (!Object.keys(data).length) { setEntityDialog(null); return }
        const saved = await apiFetch<NoteInfo>(
          editing ? `/api/admin/mm/note/${entityDialog.id}` : '/api/admin/mm/note',
          {
            method: editing ? 'PUT' : 'POST',
            body: JSON.stringify(data),
          },
        )
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['admin-note-workspace-notes'] }),
          queryClient.invalidateQueries({ queryKey: ['admin-note', saved.id] }),
        ])
        setSelectedNoteId(saved.id)
        setSelectedContentId('')
        setMobilePane('content')
        router.push(`/admin/mm/notes/${saved.id}/content`)
      }
      setEntityDialog(null)
      message.success(editing ? t('saved') : t('created'))
    } catch (error) {
      message.error(formatAdminError(error, errorT))
    } finally {
      setBusy(false)
    }
  }

  const toggleEntityDeleted = async (kind: 'category' | 'note', item: Category | NoteInfo) => {
    if (readOnly) return
    if ((kind === 'note' && item.id === selectedNoteId) && !(await confirmDiscard())) return
    const label = kind === 'category' ? (item as Category).categoryName : (item as NoteInfo).noteTitle
    const execute = async () => {
      try {
        await apiFetch(`/api/admin/mm/${kind}/${item.id}`, { method: 'DELETE' })
        setDirty(false)
        if (kind === 'category' && item.id === currentCategoryId) {
          setSelectedCategoryId('')
          setSelectedNoteId('')
          router.push(pageUrl(currentProjectId, currentVersionId))
        }
        if (kind === 'note' && item.id === selectedNoteId) {
          setSelectedNoteId('')
          router.push(pageUrl(currentProjectId, currentVersionId, currentCategoryId))
        }
        await refreshWorkspace()
        message.success(t('deleted'))
      } catch (error) {
        message.error(formatAdminError(error, errorT))
      }
    }
    modal.confirm({
      title: t('deleteTitle'),
      content: t('deleteDescription', { name: label }),
      okButtonProps: { danger: true },
      okText: t('delete'),
      cancelText: t('cancel'),
      onOk: execute,
    })
  }

  const selectVersionContext = (nextVersionId: string) => {
    setDirty(false)
    setVersionId(nextVersionId)
    setSelectedCategoryId('')
    setSelectedNoteId('')
    setSelectedContentId('')
    setMobilePane('tree')
    router.push(pageUrl(currentProjectId, nextVersionId))
  }

  const { versionDialog, setVersionDialog, openVersionDialog, saveProjectVersion, runVersionAction } = useVersionActions({
    currentProjectId,
    selectedVersion,
    versions: versionsQuery.data?.list,
    dirty,
    confirmDiscard,
    selectVersionContext,
    refreshWorkspace,
    setBusy,
  })

  const saveRevision = async () => {
    if (!revisionDialog || !selectedNoteId || (revisionDialog.mode === 'create' && !(await confirmDiscard()))) return
    setBusy(true)
    try {
      const editing = revisionDialog.mode === 'edit'
      const data = changedFields({
        ...(editing ? {} : { noteInfoId: selectedNoteId, content: emptyDocument() }),
        versionNote: revisionDialog.versionNote.trim() || null,
        ...(!readOnly ? { status: revisionDialog.status } : {}),
      }, editing ? contents.find(item => item.id === revisionDialog.id) : undefined)
      if (!Object.keys(data).length) { setRevisionDialog(null); return }
      const saved = await apiFetch<NoteContent>(
        editing ? `/api/admin/mm/noteContent/${revisionDialog.id}` : '/api/admin/mm/noteContent',
        {
          method: editing ? 'PUT' : 'POST',
          body: JSON.stringify(data),
        },
      )
      setRevisionDialog(null)
      if (!editing) {
        setDirty(false)
        setSelectedContentId(saved.id)
        setMobilePane('content')
        setHistoryOpen(false)
      }
      await queryClient.invalidateQueries({ queryKey: ['admin-note-contents', selectedNoteId] })
      message.success(editing ? t('saved') : t('revisionCreated'))
    } catch (error) {
      message.error(formatAdminError(error, errorT))
    } finally {
      setBusy(false)
    }
  }

  const updateRevision = async (item: NoteContent, data: Record<string, unknown>) => {
    try {
      if (selectedContent) setSelectedContentId(selectedContent.id)
      await apiFetch(`/api/admin/mm/noteContent/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      })
      await queryClient.invalidateQueries({ queryKey: ['admin-note-contents', selectedNoteId] })
      message.success(t('saved'))
    } catch (error) {
      message.error(formatAdminError(error, errorT))
    }
  }
  const toggleRevisionDeleted = async (item: NoteContent) => {
    if (item.id === selectedContent?.id && !(await confirmDiscard())) return
    modal.confirm({
      title: t('deleteTitle'),
      content: t('deleteDescription', { name: item.versionNote || contentT('unnamedVersion') }),
      okText: t('delete'),
      cancelText: t('cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        await apiFetch(`/api/admin/mm/noteContent/${item.id}`, { method: 'DELETE' })
        if (item.id === selectedContent?.id) { setDirty(false); setSelectedContentId('') }
        await queryClient.invalidateQueries({ queryKey: ['admin-note-contents', selectedNoteId] })
        message.success(t('deleted'))
      },
    })
  }

  const visibleCategories = useMemo(
    () => filterNoteLibrary(categoriesQuery.data?.list || [], notesQuery.data || [], keyword),
    [categoriesQuery.data?.list, keyword, notesQuery.data],
  )

  const expandedCategoryKeys = visibleCategories
    .filter(({ category }) => keyword.trim() || !collapsedCategories[`${currentVersionId}:${category.id}`])
    .map(({ category }) => `category:${category.id}`)

  const renderTreeActions = (category: Category, note?: NoteInfo) => {
    const item = note || category
    const kind = note ? 'note' : 'category'
    return (
      <span className="note-tree-actions" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
        {!readOnly && !note && !item.isDeleted ? <Button type="text" size="small" title={t('createNote')} aria-label={t('createNote')} icon={<Plus size={14} />} onClick={() => openNote(category.id)} /> : null}
        {!item.isDeleted ? <Button type="text" size="small" title={t(`entityDialog.${kind}.edit`)} aria-label={t(`entityDialog.${kind}.edit`)} icon={<Pencil size={14} />} onClick={() => note ? openNote(category.id, note) : openCategory(category)} /> : null}
        <Button type="text" size="small" title={t('delete')} aria-label={t('delete')} danger disabled={readOnly} icon={<Trash2 size={14} />} onClick={() => void toggleEntityDeleted(kind, item)} />
      </span>
    )
  }

  const treeData = visibleCategories.map(({ category, notes: categoryNotes }) => {
    const expanded = expandedCategoryKeys.includes(`category:${category.id}`)
    return {
      key: `category:${category.id}`,
      className: category.isDeleted ? 'is-deleted' : '',
      title: (
        <span className="note-tree-node-title">
          {expanded ? <FolderOpen size={16} /> : <Folder size={16} />}
          <span className="note-tree-label" title={category.categoryName}>{category.categoryName}</span>
          <span className="note-tree-count">{categoryNotes.length}</span>
          {renderTreeActions(category)}
        </span>
      ),
      children: categoryNotes.length ? categoryNotes.map((note) => ({
        key: `note:${note.id}`,
        isLeaf: true,
        selectable: !note.isDeleted,
        className: note.isDeleted ? 'is-deleted' : '',
        title: (
          <span className="note-tree-node-title">
            <FilePenLine size={15} />
            <span className="note-tree-label" title={note.noteTitle}>{note.noteTitle}</span>
            <span className="note-tree-count" title={t('revisions')}>{note.contentCount || 0}</span>
            {renderTreeActions(category, note)}
          </span>
        ),
      })) : !category.isDeleted && !readOnly ? [{
        key: `create:${category.id}`,
        isLeaf: true,
        selectable: false,
        title: <button className="note-tree-inline-create" type="button" onClick={(event) => { event.stopPropagation(); openNote(category.id) }}><Plus size={14} />{t('createNote')}</button>,
      }] : [],
    }
  })

  const loadingDeepLink = Boolean(noteId && deepNoteQuery.isLoading && !currentVersionId)
  if (loadingDeepLink || projectsQuery.isLoading) {
    return <div className="admin-editor-loading"><Skeleton active paragraph={{ rows: 12 }} /></div>
  }
  if (deepNoteQuery.isError) {
    return <Alert showIcon type="error" title={contentT('messages.fetchNoteFailed')} description={formatAdminError(deepNoteQuery.error, errorT)} />
  }

  const emptyStep = !currentProjectId
    ? { icon: <FolderTree size={32} />, text: t('empty.project'), action: t('empty.manageProjects'), run: () => router.push('/admin/mm/projects'), disabled: false }
    : !currentVersionId
      ? { icon: <FolderTree size={32} />, text: t('empty.version'), action: t('empty.createVersion'), run: () => openVersionDialog('create'), disabled: false }
      : !(categoriesQuery.data?.list || []).some((item) => !item.isDeleted)
        ? { icon: <FolderPlus size={32} />, text: t('empty.category'), action: t('empty.createCategory'), run: () => openCategory(), disabled: readOnly }
        : !currentCategoryId
          ? { icon: <FolderTree size={32} />, text: t('empty.selectCategory'), action: t('empty.selectFromTree'), run: () => setMobilePane('tree'), disabled: false }
          : !(notesQuery.data || []).some((item) => item.categoryId === currentCategoryId && !item.isDeleted)
            ? { icon: <BookOpenText size={32} />, text: t('empty.note'), action: t('empty.createNote'), run: () => openNote(currentCategoryId), disabled: readOnly }
            : !selectedNote
              ? { icon: <BookOpenText size={32} />, text: t('empty.selectNote'), action: t('empty.selectFromTree'), run: () => setMobilePane('tree'), disabled: false }
              : !selectedContent
                ? { icon: <CloudUpload size={32} />, text: t('empty.revision'), action: t('empty.createRevision'), run: () => setRevisionDialog({ mode: 'create', versionNote: '', status: 1 }), disabled: readOnly || selectedNote.isDeleted }
                : null

  const actionIcons = {
    create: <Plus size={14} />,
    edit: <Pencil size={14} />,
    publish: <Rocket size={14} />,
    delete: <Trash2 size={14} />,
    clone: <GitFork size={14} />,
    hide: <EyeOff size={14} />,
    show: <Eye size={14} />,
    copyHash: <Clipboard size={14} />,
    manifest: <Download size={14} />,
    integrity: <ShieldCheck size={14} />,
  }
  const versionTag = (version: ProjectVersion) => (
    <span className="note-version-tags" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }} title={version.publishedAt ? contentT('releasedReadOnly') : undefined}>
      <Tag style={{ marginInlineEnd: 0 }} color={version.publishedAt ? 'success' : 'warning'}>{vt(version.publishedAt ? 'status.published' : 'status.draft')}</Tag>
      {version.publishedAt && version.status !== 1 ? <Tag style={{ marginInlineEnd: 0 }} color="warning">{vt('status.hidden')}</Tag> : null}
    </span>
  )

  return (
    <div className="note-editor-page">
      <div className="note-editor-topbar">
        <div className="note-context-selectors">
          <Select
            showSearch
            value={currentProjectId || undefined}
            aria-label={t('selectProject')}
            placeholder={t('selectProject')}
            optionFilterProp="label"
            options={(projectsQuery.data?.list || []).map((item) => ({ value: item.id, label: item.projectName }))}
            onChange={chooseProject}
          />
          <ChevronRight size={14} />
          <Select
            showSearch
            disabled={!currentProjectId}
            value={selectedVersion?.id}
            aria-label={t('selectVersion')}
            placeholder={t('selectVersion')}
            optionFilterProp="label"
            options={(versionsQuery.data?.list || []).map((item) => ({
              value: item.id,
              label: item.version,
            }))}
            optionRender={(option) => {
              const version = versionsQuery.data?.list.find((item) => item.id === option.value)
              return <span className="note-version-option" style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}><span>{option.label}</span>{version ? versionTag(version) : null}</span>
            }}
            onChange={chooseVersion}
          />
          {selectedNote && <Button className="document-version-trigger" onClick={() => setHistoryOpen(true)} aria-haspopup="dialog">
            <span>{t('bodyRevision')}: {selectedContent ? selectedContent.versionNote || contentT('unnamedVersion') : '—'}</span><ChevronDown size={13} />
          </Button>}
          <Dropdown menu={{ items: getProjectVersionActions(currentProjectId, selectedVersion).map((action) => ({
            key: action,
            icon: actionIcons[action],
            danger: action === 'delete',
            disabled: action === 'copyHash' && !selectedVersion?.releaseHash,
            label: action === 'create' ? t('newBlankDraft') : vt(`actions.${action}`),
            onClick: () => runVersionAction(action),
          })) }} disabled={!currentProjectId}>
            <Button icon={<Ellipsis size={15} />}>{t('versionActions')}</Button>
          </Dropdown>
        </div>
        <Space wrap className="note-version-status">
          {dirty ? <Tag color="warning">{contentT('unsaved')}</Tag> : null}
          <Button icon={<Eye size={15} />} disabled={!selectedVersion || selectedVersion.isDeleted} onClick={() => {
            if (dirty) { message.warning(t('saveBeforePreview')); return }
            window.open(`/preview/project/${currentProjectId}/v/${currentVersionId}/docs`, '_blank', 'noopener,noreferrer')
          }}>{t('previewVersion')}</Button>
          <Button icon={<RefreshCw size={15} />} onClick={() => void refreshWorkspace()}>{t('refresh')}</Button>
          {selectedVersion ? versionTag(selectedVersion) : null}
        </Space>
      </div>

      <div className="note-mobile-tabs" role="tablist" aria-label={t('mobileNavigation')}>
        {(['tree', 'content'] as MobilePane[]).map((pane) => (
          <button key={pane} type="button" role="tab" aria-selected={mobilePane === pane} className={mobilePane === pane ? 'is-active' : ''} onClick={() => setMobilePane(pane)}>
            {t(`mobile.${pane}`)}
          </button>
        ))}
      </div>

      <div className="note-editor-workspace" data-mobile-pane={mobilePane}>
        <aside className="note-library-panel">
          <div className="note-panel-header">
            <Typography.Text strong>{t('structure')}</Typography.Text>
            <Button type="text" size="small" icon={<FolderPlus size={14} />} disabled={!currentVersionId || readOnly} onClick={() => openCategory()}>{t('category')}</Button>
          </div>
          <div className="note-library-controls">
            <Input.Search allowClear value={keyword} placeholder={t('search')} onChange={(event) => setKeyword(event.target.value)} />
          </div>
          <div className="note-tree-scroll">
            {visibleCategories.length ? (
              <Tree
                className="note-library-tree"
                aria-label={t('structure')}
                blockNode
                virtual={false}
                treeData={treeData}
                expandedKeys={expandedCategoryKeys}
                selectedKeys={selectedNoteId ? [`note:${selectedNoteId}`] : currentCategoryId ? [`category:${currentCategoryId}`] : []}
                onExpand={(keys) => setCollapsedCategories((previous) => ({
                  ...previous,
                  ...Object.fromEntries(visibleCategories.map(({ category }) => [
                    `${currentVersionId}:${category.id}`,
                    !keys.includes(`category:${category.id}`),
                  ])),
                }))}
                onSelect={(_, { node }) => {
                  const [kind, id] = String(node.key).split(':')
                  if (kind === 'category') chooseCategory(id)
                  if (kind === 'note') chooseNote(id)
                }}
              />
            ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={currentVersionId ? t('empty.category') : t('empty.version')} />}
          </div>
        </aside>

        <main className="note-writing-panel">
          {selectedNote?.tags?.length ? <div className="note-tags" aria-label={t('tags')}>
            {selectedNote.tags.map((tag) => <Tag key={tag} color={getContentTagColor(tag)}>{tag}</Tag>)}
          </div> : null}
          {selectedContent && !selectedContent.isDeleted ? readOnly ? (
            <div className="document-readonly">
              <div className="document-readonly-actions">
                <span>{contentT('releasedReadOnly')}</span>
                <Button size="small" disabled={!selectedVersion} icon={<GitFork size={14} />} onClick={() => openVersionDialog('clone', selectedVersion)}>
                  {t('cloneForEditing')}
                </Button>
              </div>
              <div className="document-paper"><DocumentView projectId={currentProjectId} content={selectedContent.content} /></div>
            </div>
          ) : (
            <RevisionEditor
              key={`${selectedNoteId}:${selectedContent.id}`}
              title={selectedNote?.noteTitle}
              item={selectedContent}
              projectId={currentProjectId}
              readOnly={readOnly}
              suspendSaving={historyOpen || confirmingDiscard}
              onDirtyChange={setDirty}
              onSaved={(updated) => queryClient.setQueryData<{ list: NoteContent[] }>(
                ['admin-note-contents', selectedNoteId],
                (current) => ({ list: (current?.list || []).map((item) => item.id === updated.id ? updated : item) }),
              )}
            />
          ) : emptyStep ? (
            <div className="note-editor-empty">
              {emptyStep.icon}
              <Typography.Text>{emptyStep.text}</Typography.Text>
              <Button type="primary" disabled={emptyStep.disabled} onClick={emptyStep.run}>{emptyStep.action}</Button>
            </div>
          ) : null}
        </main>
      </div>

      <Modal open={historyOpen} centered title={t('bodyRevision')} onCancel={()=>setHistoryOpen(false)} footer={null}>
          {!readOnly && <div className="document-version-actions">
            <Button type="primary" size="small" icon={<FilePlus2 size={13} />} disabled={!selectedNote || selectedNote.isDeleted || readOnly} onClick={() => setRevisionDialog({ mode: 'create', versionNote: '', status: 1 })}>{t('newRevision')}</Button>
          </div>}
          <div className="document-revisions">
            {contents.length ? contents.map((item) => (
              <div key={item.id} className={`document-revision-row ${selectedContent?.id === item.id ? 'is-active' : ''} ${item.isDeleted ? 'is-deleted' : ''}`}>
                <button type="button" className="document-revision-choice" aria-pressed={selectedContent?.id === item.id} onClick={() => chooseRevision(item.id)}>
                  <strong>{item.isPrimary ? <small>{t('primaryVersion')}</small> : null}{item.versionNote || contentT('unnamedVersion')}</strong>
                  <small>{item.status === 1 ? t('enabled') : t('disabled')} · {formatAdminDate(locale, item.updatedAt)}</small>
                </button>
                <span className="document-revision-actions">
                  {!item.isDeleted ? <Button type="text" size="small" aria-label={t('revisionDialog.edit')} icon={<Pencil size={12} />} onClick={() => setRevisionDialog({ mode: 'edit', id: item.id, versionNote: item.versionNote || '', status: item.status })} /> : null}
                  {!readOnly && !item.isDeleted && !item.isPrimary ? <Button type="text" size="small" aria-label={contentT('setPrimary')} icon={<Star size={12} />} disabled={readOnly} onClick={() => void updateRevision(item, { isPrimary: true })} /> : null}
                  {!readOnly && <Button type="text" size="small" aria-label={t('delete')} danger icon={<Trash2 size={12} />} disabled={readOnly} onClick={() => void toggleRevisionDeleted(item)} />}
                </span>
              </div>
            )) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={selectedNote ? t('empty.revision') : t('empty.selectNote')} />}
          </div>
      </Modal>

      <Modal open={Boolean(versionDialog)} title={versionDialog?.mode === 'edit' ? vt('form.editTitle') : versionDialog?.mode === 'clone' ? vt('clone.title', { version: selectedVersion?.version || '' }) : t('versionDialog.title')} okText={versionDialog?.mode === 'create' ? t('create') : t('save')} cancelText={t('cancel')} confirmLoading={busy} okButtonProps={{ disabled: !versionDialog?.targetVersionId && !versionDialog?.version.trim() }} onCancel={() => setVersionDialog(null)} onOk={() => void saveProjectVersion()}>
        {versionDialog ? <div className="note-dialog-fields">
          {versionDialog.mode === 'clone' ? <label><span>{vt('clone.destination')}</span><Select value={versionDialog.targetVersionId || ''} options={[
            { value: '', label: vt('clone.newDraft') },
            ...(versionsQuery.data?.list || []).filter((item) => !item.publishedAt && !item.isDeleted && item.isEmpty).map((item) => ({ value: item.id, label: item.version })),
          ]} onChange={(value) => setVersionDialog({ ...versionDialog, targetVersionId: value || undefined })} /></label> : null}
          {!versionDialog.targetVersionId ? <>
            <label><span>{vt('form.version')}</span><Input disabled={versionDialog.mode === 'edit' && readOnly} value={versionDialog.version} maxLength={64} placeholder={t('versionDialog.placeholder')} onChange={(event) => setVersionDialog({ ...versionDialog, version: event.target.value })} /></label>
            <label><span>{vt('form.description')}</span><Input.TextArea rows={3} value={versionDialog.description} onChange={(event) => setVersionDialog({ ...versionDialog, description: event.target.value })} /></label>
            <label><span>{vt('form.weight')}</span><InputNumber value={versionDialog.weight} min={0} onChange={(value) => setVersionDialog({ ...versionDialog, weight: value ?? 0 })} /></label>
          </> : null}
        </div> : null}
      </Modal>
      <Modal open={Boolean(entityDialog)} title={entityDialog ? t(`entityDialog.${entityDialog.kind}.${entityDialog.mode}`) : ''} okText={t('save')} cancelText={t('cancel')} confirmLoading={busy} okButtonProps={{ disabled: !entityDialog?.name.trim() }} onCancel={() => setEntityDialog(null)} onOk={() => void saveEntity()}>
        {entityDialog ? <div className="note-dialog-fields">
          <label><span>{entityDialog.kind === 'category' ? t('categoryName') : t('noteTitle')}</span><Input disabled={readOnly} value={entityDialog.name} maxLength={entityDialog.kind === 'category' ? 64 : 255} onChange={(event) => setEntityDialog({ ...entityDialog, name: event.target.value })} /></label>
          {entityDialog.kind === 'note' ? <label><span>{t('tags')}</span><Select mode="tags" tagRender={(props) => renderContentTag(props, readOnly)} value={entityDialog.tags ?? []} disabled={readOnly} placeholder={t('tagsPlaceholder')} aria-label={t('tags')} onChange={(tags: string[]) => setEntityDialog({ ...entityDialog, tags })} /><small>{readOnly ? t('tagsReadOnly') : t('tagsHint')}</small></label> : null}
          <label><span>{t('weight')}</span><InputNumber value={entityDialog.weight} onChange={(value) => setEntityDialog({ ...entityDialog, weight: value || 0 })} /></label>
          <label className="note-dialog-switch"><span>{t('enabled')}</span><Switch disabled={readOnly} checked={entityDialog.status === 1} onChange={(checked) => setEntityDialog({ ...entityDialog, status: checked ? 1 : 0 })} /></label>
        </div> : null}
      </Modal>
      <Modal open={Boolean(revisionDialog)} title={revisionDialog ? t(`revisionDialog.${revisionDialog.mode}`) : ''} okText={t('save')} cancelText={t('cancel')} confirmLoading={busy} onCancel={() => setRevisionDialog(null)} onOk={() => void saveRevision()}>
        {revisionDialog ? <div className="note-dialog-fields">
          <label><span>{t('revisionNote')}</span><Input value={revisionDialog.versionNote} maxLength={255} onChange={(event) => setRevisionDialog({ ...revisionDialog, versionNote: event.target.value })} /></label>
          <label className="note-dialog-switch"><span>{t('enabled')}</span><Switch disabled={readOnly} checked={revisionDialog.status === 1} onChange={(checked) => setRevisionDialog({ ...revisionDialog, status: checked ? 1 : 0 })} /></label>
        </div> : null}
      </Modal>
    </div>
  )
}
