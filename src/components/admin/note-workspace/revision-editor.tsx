/**
 * @file revision-editor.tsx
 * @project SlothVault
 * @module 笔记正文编辑
 * @description 负责单个正文修订的编辑、文件上传和自动保存。
 * @logic 保存期间保持已保存快照和当前草稿独立；切换路由前由工作台处理未保存确认。
 * @dependencies DocumentWorkspace, React, Ant Design, next-intl, api-client
 * @index_tags notes,revision,autosave,uploads
 * @author holic512
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { App, Button, Space, Tag, Typography } from 'antd'
import { Braces, Save } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'

import { formatAdminDate, formatAdminError } from '@/lib/admin-localization'
import { apiFetch } from '@/lib/api-client'
import { DocumentWorkspace } from '@/modules/document/editor/workspace'
import type { NoteContent } from './model'

type UploadedFile = { url: string }

export function RevisionEditor({ item, readOnly, onDirtyChange, onSaved, projectId }: {
  projectId?: string
  item: NoteContent
  readOnly: boolean
  onDirtyChange: (dirty: boolean) => void
  onSaved: (item: NoteContent) => void
}) {
  const contentT = useTranslations('AdminMM.notes.content')
  const documentT = useTranslations('DocumentEditor')
  const errorT = useTranslations('AdminMM.errors')
  const locale = useLocale()
  const { message } = App.useApp()
  const [draft, setDraft] = useState(item.content)
  const [savedDraft, setSavedDraft] = useState(item.content)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const uploadingRef = useRef(false)
  const handleUploadingChange = (active: boolean) => { uploadingRef.current = active; setUploading(active) }
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null)
  const draftRef = useRef(draft)
  const savedDraftRef = useRef(savedDraft)
  const savingRef = useRef(false)

  // 定时器和快捷键读取最新草稿；上传完成之前，正文不能引用尚未保存的文件。
  const save = useCallback(async (silent = false) => {
    const contentToSave = draftRef.current
    if (readOnly || uploadingRef.current || savingRef.current || contentToSave === savedDraftRef.current) {
      if (!silent && contentToSave === savedDraftRef.current) message.info(contentT('messages.noChanges'))
      return
    }
    savingRef.current = true
    setSaving(true)
    try {
      const updated = await apiFetch<NoteContent>(`/api/admin/mm/noteContent/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({ content: contentToSave }),
      })
      savedDraftRef.current = contentToSave
      setSavedDraft(contentToSave)
      setLastSavedAt(new Date())
      onSaved(updated)
      onDirtyChange(draftRef.current !== contentToSave)
      if (!silent) message.success(contentT('messages.saveSuccess'))
    } catch (error) {
      message.error(formatAdminError(error, errorT))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [contentT, errorT, item.id, message, onDirtyChange, onSaved, readOnly])

  useEffect(() => {
    if (readOnly || uploading || draft === savedDraft) return
    const timer = window.setTimeout(() => void save(true), 3000)
    return () => window.clearTimeout(timer)
  }, [draft, readOnly, save, savedDraft, uploading])
  useEffect(() => {
    const handleKeydown = (event: KeyboardEvent) => {
      if (!readOnly && (event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === 's') {
        event.preventDefault()
        void save(false)
      }
    }
    window.addEventListener('keydown', handleKeydown)
    return () => window.removeEventListener('keydown', handleKeydown)
  }, [readOnly, save])
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (draftRef.current === savedDraftRef.current) return
      event.preventDefault()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

  const uploadFiles = async (files: File[], businessType: 'NoteImage' | 'NoteAttachment') => {
    const formData = new FormData()
    files.forEach((file) => formData.append('file', file))
    try {
      const uploaded = await apiFetch<UploadedFile[]>(`/api/admin/mm/file?businessType=${businessType}`, { method: 'POST', body: formData })
      return uploaded.map((file) => file.url)
    } catch (error) {
      message.error(formatAdminError(error, errorT))
      return []
    }
  }

  return (
    <DocumentWorkspace
      projectId={projectId}
      fillContainer
      header={(
        <div className="note-writing-header">
          <div className="note-writing-version">
            <Tag color={item.isPrimary ? 'purple' : 'blue'}>{item.isPrimary ? contentT('setPrimary') : item.versionNote || contentT('unnamedVersion')}</Tag>
            {lastSavedAt ? <Typography.Text type="secondary">{contentT('saved')} {formatAdminDate(locale, lastSavedAt)}</Typography.Text> : null}
          </div>
          <span className="note-writing-divider" aria-hidden="true" />
          <div className="document-editor-mode">
            <span className="document-editor-mode-icon" aria-hidden="true"><Braces size={15} /></span>
            <span>
              <strong>{documentT('title')}</strong>
              <small>{documentT('description')}</small>
            </span>
          </div>
        </div>
      )}
      headerActions={(
        <Space size={6} className="note-writing-actions">
          <Typography.Text type="secondary">{contentT('saveHint')}</Typography.Text>
          <Button type="primary" icon={<Save size={14} />} loading={saving} disabled={readOnly || uploading || draft === savedDraft} onClick={() => void save(false)}>{contentT('save')}</Button>
        </Space>
      )}
      value={draft}
      onChange={(value) => {
        draftRef.current = value
        setDraft(value)
        onDirtyChange(value !== savedDraftRef.current)
      }}
      onUpload={(files) => uploadFiles(files, 'NoteImage')}
      onUploadAttachment={(files) => uploadFiles(files, 'NoteAttachment')}
      onUploadingChange={handleUploadingChange}
      readOnly={readOnly || saving}
    />
  )
}
