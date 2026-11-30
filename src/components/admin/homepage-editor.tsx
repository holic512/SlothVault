'use client'

/**
 * @file homepage-editor.tsx
 * @project SlothVault
 * @module Homepage Administration
 * @description Provides one Markdown editing workflow for system and project homepages, with separate system homepage cover settings.
 * @logic Keep each homepage editor mounted while creating its record, debounce body updates, guard browser exits, pause saves during embedded-image uploads, and keep cover drafts independent from body autosave.
 * @dependencies React Query, Ant Design, React MD Editor wrapper, HomepageCoverSettings, next-intl, api-client
 * @index_tags admin,homepage,project-home,markdown,autosave,cover
 * @author holic512
 */
import {useCallback, useEffect, useRef, useState} from 'react'

import {useQuery, useQueryClient} from '@tanstack/react-query'
import {Alert, App, Button, Skeleton, Space, Tag, Typography} from 'antd'
import {ArrowLeft, Save} from 'lucide-react'
import {useLocale, useTranslations} from 'next-intl'
import {useRouter} from 'next/navigation'
import Link from 'next/link'

import {AdminPage} from '@/components/admin/admin-page'
import {HomepageCoverSettings} from '@/components/admin/homepage-cover-settings'
import {DocumentWorkspace} from '@/modules/document/editor/workspace'
import {type DocumentV1, emptyDocument} from '@/modules/document/core'
import {formatAdminDate, formatAdminError} from '@/lib/admin-localization'
import {ApiClientError, apiFetch} from '@/lib/api-client'

type HomepageDto = {
    id: string
    projectId?: string
    content: DocumentV1
    status: number
    createdAt: string
    updatedAt: string
    isDeleted: boolean
}
type ProjectDto = { id: string; projectName: string }
type UploadedFile = { url: string }

export function HomepageEditor({projectId}: { projectId?: string }) {
    const t = useTranslations('AdminMM.homepage')
    const errorT = useTranslations('AdminMM.errors')
    const projectQuery = useQuery({
        queryKey: ['admin-project-home-project', projectId],
        enabled: Boolean(projectId),
        queryFn: () => apiFetch<ProjectDto>(`/api/admin/mm/project/${projectId}`),
    })
    const resourceQuery = useQuery({
        queryKey: ['admin-homepage-editor', projectId || 'system'],
        queryFn: async () => {
            try {
                return await apiFetch<HomepageDto>(
                    projectId
                        ? `/api/admin/mm/home?projectId=${projectId}`
                        : '/api/admin/mm/systemHomepage',
                )
            } catch (error) {
                if (error instanceof ApiClientError && error.status === 404) return null
                throw error
            }
        },
    })

    if (resourceQuery.isLoading || (projectId && projectQuery.isLoading)) {
        return (
            <AdminPage>
                <div className="admin-editor-loading"><Skeleton active paragraph={{rows: 12}}/></div>
            </AdminPage>
        )
    }
    if (resourceQuery.isError || projectQuery.isError) {
        return (
            <AdminPage>
                <Alert
                    showIcon
                    type="error"
                    title={t('messages.loadFailed')}
                    description={formatAdminError(resourceQuery.error || projectQuery.error, errorT)}
                />
            </AdminPage>
        )
    }

    if (projectId && resourceQuery.data?.isDeleted) {
        return <AdminPage><Alert showIcon type="warning" title={t('messages.deletedHome')} description={<Link
            href="/admin/mm/trash">{t('messages.openTrash')}</Link>}/></AdminPage>
    }

    return (
        <HomepageDraft
            key={projectId || 'system'}
            projectId={projectId}
            projectName={projectQuery.data?.projectName}
            initialResource={resourceQuery.data || null}
        />
    )
}

function HomepageDraft({
                           projectId,
                           projectName,
                           initialResource,
                       }: {
    projectId?: string
    projectName?: string
    initialResource: HomepageDto | null
}) {
    const t = useTranslations('AdminMM.homepage')
    const errorT = useTranslations('AdminMM.errors')
    const locale = useLocale()
    const tDocument = useTranslations('DocumentEditor')
    const router = useRouter()
    const queryClient = useQueryClient()
    const {message} = App.useApp()
    const [resource, setResource] = useState(initialResource)
    const [draft, setDraft] = useState(() => initialResource?.content ?? emptyDocument())
    const [savedDraft, setSavedDraft] = useState(draft)
    const [saving, setSaving] = useState(false)
    const [uploading, setUploading] = useState(false)
    const uploadingRef = useRef(false)
    const handleUploadingChange = (active: boolean) => {
        uploadingRef.current = active;
        setUploading(active)
    }
    const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null)
    const draftRef = useRef(draft)
    const savingRef = useRef(false)

    const save = useCallback(
        async (silent = false) => {
            const contentToSave = draftRef.current
            if (uploadingRef.current || savingRef.current || contentToSave === savedDraft) {
                if (!silent && contentToSave === savedDraft) message.info(t('messages.noChanges'))
                return
            }
            savingRef.current = true
            setSaving(true)
            try {
                const base = projectId ? '/api/admin/mm/home' : '/api/admin/mm/systemHomepage'
                const nextResource = await apiFetch<HomepageDto>(resource ? `${base}/${resource.id}` : base, {
                    method: resource ? 'PUT' : 'POST',
                    body: JSON.stringify(
                        resource
                            ? {content: contentToSave, status: 1}
                            : {content: contentToSave, status: 1, ...(projectId ? {projectId} : {})},
                    ),
                })
                setResource(nextResource)
                setSavedDraft(contentToSave)
                setLastSavedAt(new Date())
                queryClient.setQueryData(
                    ['admin-homepage-editor', projectId || 'system'],
                    nextResource,
                )
                if (!silent) message.success(t('messages.saveSuccess'))
            } catch (error) {
                message.error(formatAdminError(error, errorT))
            } finally {
                savingRef.current = false
                setSaving(false)
            }
        },
        [errorT, message, projectId, queryClient, resource, savedDraft, t],
    )

    useEffect(() => {
        if (uploading || draft === savedDraft) return
        const timer = window.setTimeout(() => void save(true), 3000)
        return () => window.clearTimeout(timer)
    }, [draft, save, savedDraft, uploading])

    useEffect(() => {
        const handleKeydown = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === 's') {
                event.preventDefault()
                void save(false)
            }
        }
        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            if (draftRef.current === savedDraft) return
            event.preventDefault()
        }
        window.addEventListener('keydown', handleKeydown)
        window.addEventListener('beforeunload', handleBeforeUnload)
        return () => {
            window.removeEventListener('keydown', handleKeydown)
            window.removeEventListener('beforeunload', handleBeforeUnload)
        }
    }, [save, savedDraft])

    const uploadImages = async (files: File[]) => {
        const formData = new FormData()
        files.forEach((file) => formData.append('file', file))
        try {
            const uploaded = await apiFetch<UploadedFile[]>('/api/admin/mm/file?businessType=Markdown', {
                method: 'POST',
                body: formData,
            })
            return uploaded.map((file) => file.url)
        } catch (error) {
            message.error(formatAdminError(error, errorT))
            return []
        }
    }

    const dirty = draft !== savedDraft
    return (
        <div className="managed-markdown-page">
            <DocumentWorkspace
                presentation="landing"
                projectId={projectId || undefined}
                value={draft}
                onChange={(value) => {
                    draftRef.current = value
                    setDraft(value)
                }}
                onUpload={uploadImages}
                onUploadingChange={handleUploadingChange}
                readOnly={saving}
                fillContainer
                header={(
                    <div className="managed-markdown-heading">
                        {projectId ? (
                            <Button
                                type="text"
                                icon={<ArrowLeft size={16}/>}
                                onClick={() => router.push('/admin/mm/projects')}
                            />
                        ) : null}
                        <div>
                            <Typography.Title level={4}>{projectName || t('title')}</Typography.Title>
                            <Typography.Text type="secondary">{tDocument('title')}</Typography.Text>
                        </div>
                    </div>
                )}
                headerActions={(
                    <Space size={6}>
                        {!projectId ? <HomepageCoverSettings/> : null}
                        {dirty ? <Tag color="warning">{t('messages.unsaved')}</Tag> : null}
                        {lastSavedAt ? (
                            <Typography.Text type="secondary">{formatAdminDate(locale, lastSavedAt)}</Typography.Text>
                        ) : null}
                        <Typography.Text type="secondary">{t('messages.saveShortcut')}</Typography.Text>
                        <Button
                            type="primary"
                            icon={<Save size={14}/>}
                            loading={saving}
                            disabled={uploading || !dirty}
                            onClick={() => void save(false)}
                        >
                            {t('actions.save')}
                        </Button>
                    </Space>
                )}
            />
        </div>
    )
}
