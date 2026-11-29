/**
 * @file use-version-actions.tsx
 * @project SlothVault
 * @module 笔记工作台版本操作
 * @description 维护项目版本操作菜单、发布校验提示及创建、编辑和克隆流程。
 * @logic 执行修改前检查未保存正文；请求成功后刷新工作台并同步版本选择。
 * @dependencies React, Ant Design, next-intl, api-client, note-workspace model
 * @index_tags notes,workspace,project-versions,publication,clone
 * @author holic512
 */
import { useState } from 'react'

import { App } from 'antd'
import { useTranslations } from 'next-intl'

import { formatAdminError } from '@/lib/admin-localization'
import { apiFetch, ApiClientError } from '@/lib/api-client'
import { changedFields, type ProjectVersion } from './model'

type VersionDialog = {
  mode: 'create' | 'edit' | 'clone'
  sourceId?: string
  targetVersionId?: string
  version: string
  description: string
  weight: number
}
type VersionAction = 'create' | 'edit' | 'publish' | 'delete' | 'clone' | 'hide' | 'show' | 'copyHash' | 'manifest' | 'integrity'
const releaseIssueKeys = {
  PROJECT_INACTIVE: 'projectInactive',
  NO_ENABLED_CATEGORY: 'noEnabledCategory',
  CATEGORY_NO_ENABLED_NOTE: 'categoryNoEnabledNote',
  NOTE_PRIMARY_COUNT: 'notePrimaryCount',
  NOTE_PRIMARY_DISABLED: 'notePrimaryDisabled',
  NOTE_PRIMARY_EMPTY: 'notePrimaryEmpty',
  RELEASE_METADATA_INCOMPLETE: 'metadataIncomplete',
  MANIFEST_VERSION_UNSUPPORTED: 'manifestUnsupported',
  RELEASE_HASH_MISMATCH: 'hashMismatch',
} as const

export function getProjectVersionActions(projectId: string, version?: Pick<ProjectVersion, 'publishedAt' | 'status'>): VersionAction[] {
  if (!projectId) return []
  if (!version) return ['create']
  return version.publishedAt
    ? ['create', 'edit', 'clone', version.status === 1 ? 'hide' : 'show', 'copyHash', 'manifest', 'integrity']
    : ['create', 'edit', 'publish', 'delete']
}

type VersionActionOptions = {
  currentProjectId: string
  selectedVersion?: ProjectVersion
  versions?: ProjectVersion[]
  dirty: boolean
  confirmDiscard: () => Promise<boolean>
  selectVersionContext: (id: string) => void
  refreshWorkspace: () => Promise<void>
  setBusy: (busy: boolean) => void
}

export function useVersionActions({
  currentProjectId, selectedVersion, versions, dirty, confirmDiscard, selectVersionContext, refreshWorkspace, setBusy,
}: VersionActionOptions) {
  const t = useTranslations('AdminMM.notes.workspace')
  const vt = useTranslations('AdminMM.projects.versionRelease')
  const errorT = useTranslations('AdminMM.errors')
  const { message, modal } = App.useApp()
  const [versionDialog, setVersionDialog] = useState<VersionDialog | null>(null)

  const openVersionDialog = (mode: VersionDialog['mode'], source?: ProjectVersion) => {
    setVersionDialog({
      mode,
      sourceId: source?.id,
      version: mode === 'clone' ? `${source?.version || ''}-next` : mode === 'edit' ? source?.version || '' : '',
      description: mode === 'create' ? '' : source?.description || '',
      weight: mode === 'create' ? 0 : source?.weight || 0,
    })
  }

  const saveProjectVersion = async () => {
    if (!versionDialog || !currentProjectId || (!versionDialog.targetVersionId && !versionDialog.version.trim())) return
    if (versionDialog.mode !== 'edit' && !(await confirmDiscard())) return
    setBusy(true)
    try {
      const { mode, sourceId } = versionDialog
      const data = mode === 'clone' && versionDialog.targetVersionId ? { targetVersionId: versionDialog.targetVersionId } : changedFields({
        ...(mode === 'create' ? { projectId: currentProjectId } : {}),
        version: versionDialog.version.trim(), description: versionDialog.description.trim() || null,
        weight: versionDialog.weight,
      }, mode === 'edit' ? versions?.find((item) => item.id === sourceId) : undefined)
      if (!Object.keys(data).length) { setVersionDialog(null); return }
      const saved = await apiFetch<ProjectVersion>(
        mode === 'create' ? '/api/admin/mm/projectVersion'
          : mode === 'clone' ? `/api/admin/mm/projectVersion/${sourceId}/clone`
            : `/api/admin/mm/projectVersion/${sourceId}`,
        {
          method: mode === 'edit' ? 'PUT' : 'POST',
          body: JSON.stringify(data),
        },
      )
      setVersionDialog(null)
      if (mode !== 'edit') {
        selectVersionContext(saved.id)
      }
      await refreshWorkspace()
      message.success(mode === 'create' ? t('versionCreated') : mode === 'clone' ? vt('messages.cloned') : vt('messages.saved'))
    } catch (error) {
      message.error(formatAdminError(error, errorT))
    } finally {
      setBusy(false)
    }
  }

  const renderReleaseIssues = (issues: Array<{ code: string }>) => (
    <ul>{issues.map((issue, index) => (
      <li key={`${issue.code}:${index}`}>{vt(`validation.${releaseIssueKeys[issue.code as keyof typeof releaseIssueKeys] || 'unknown'}`)}</li>
    ))}</ul>
  )

  const showReleaseIssues = (error: unknown) => {
    const issues = error instanceof ApiClientError && error.data && typeof error.data === 'object' && 'issues' in error.data
      ? (error.data as { issues?: Array<{ code: string }> }).issues || []
      : []
    if (!issues.length) {
      message.error(formatAdminError(error, errorT))
      return
    }
    modal.error({
      title: vt('messages.publishValidationFailed'),
      content: renderReleaseIssues(issues),
    })
  }

  const runVersionAction = (action: VersionAction) => {
    if (action === 'create') {
      openVersionDialog('create')
      return
    }
    // 操作绑定点击时选中的版本，不依赖列表顺序或后续刷新。
    const version = selectedVersion
    if (!version) return
    if (action === 'edit' || action === 'clone') {
      openVersionDialog(action, version)
      return
    }
    if (action === 'publish' || action === 'delete') {
      if (dirty) {
        message.warning(t('saveBeforeVersionAction'))
        return
      }
      modal.confirm({
        title: action === 'publish' ? t('publishConfirm', { version: version.version }) : vt('deleteConfirm', { version: version.version }),
        content: action === 'publish' ? t('publishImmutable') : t('versionDeleteDescription'),
        okText: action === 'publish' ? vt('actions.publish') : vt('actions.delete'),
        okButtonProps: { danger: action === 'delete' },
        onOk: async () => {
          try {
            await apiFetch(`/api/admin/mm/projectVersion/${version.id}${action === 'publish' ? '/publish' : ''}`, {
              method: action === 'publish' ? 'POST' : 'DELETE',
            })
            if (action === 'delete') selectVersionContext('')
            await refreshWorkspace()
            message.success(action === 'publish' ? vt('messages.published') : t('deleted'))
          } catch (error) {
            if (action === 'publish') showReleaseIssues(error)
            else message.error(formatAdminError(error, errorT))
          }
        },
      })
      return
    }
    void (async () => {
      try {
        if (action === 'hide' || action === 'show') {
          await apiFetch(`/api/admin/mm/projectVersion/${version.id}`, {
            method: 'PUT',
            body: JSON.stringify({ status: action === 'show' ? 1 : 0 }),
          })
          await refreshWorkspace()
          message.success(vt(action === 'show' ? 'messages.restored' : 'messages.hidden'))
        } else if (action === 'copyHash') {
          await navigator.clipboard.writeText(version.releaseHash || '')
          message.success(vt('messages.hashCopied'))
        } else if (action === 'manifest') {
          const response = await fetch(`/api/admin/mm/projectVersion/${version.id}/manifest`, { credentials: 'same-origin' })
          if (!response.ok) throw new Error(vt('messages.manifestFailed'))
          const url = URL.createObjectURL(await response.blob())
          const anchor = document.createElement('a')
          anchor.href = url
          anchor.download = `slothvault-${version.releaseId}.manifest.json`
          anchor.click()
          URL.revokeObjectURL(url)
        } else if (action === 'integrity') {
          const result = await apiFetch<{ valid: boolean; computedHash: string | null; issues: Array<{ code: string }> }>(
            `/api/admin/mm/projectVersion/${version.id}/integrity`,
          )
          modal[result.valid ? 'success' : 'error']({
            title: vt(result.valid ? 'messages.integrityVerified' : 'messages.integrityFailed'),
            content: result.valid
              ? <code className="release-hash-block">{result.computedHash}</code>
              : renderReleaseIssues(result.issues),
          })
        }
      } catch (error) {
        message.error(action === 'copyHash' ? vt('messages.copyFailed') : formatAdminError(error, errorT))
      }
    })()
  }

  return { versionDialog, setVersionDialog, openVersionDialog, saveProjectVersion, runVersionAction }
}
