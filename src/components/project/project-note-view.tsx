/**
 * @file project-note-view.tsx
 * @project SlothVault
 * @module Public Project Document Reader
 * @description Renders public project documents and saved administrator previews with navigation, protected document bodies and metadata.
 * @logic Render titles and note tags for locked readers, require independent reading and download capabilities, keep publication evidence in the project navigation, and navigate rendered Markdown headings through the document outline.
 * @dependencies Ant Design Typography, next-intl/server, ProjectDocumentContent
 * @index_tags project,document,reader,release,evidence,transaction,public
 * @author holic512
 */
import type {DocumentV1} from '@/modules/document/core'
import Tag from 'antd/es/tag'
import TypographyText from 'antd/es/typography/Text'
import TypographyTitle from 'antd/es/typography/Title'
import {getLocale, getTranslations} from 'next-intl/server'
import Link from 'next/link'

import type {ProjectAccess} from '@/lib/content-access'
import {getContentTagColor} from '@/theme/tag-colors'
import {ProjectAccessNotice} from './project-access-notice'
import {ProjectDocumentContent} from '@/components/project/project-document-content'

export type SidebarCategory = {
    key: string
    categoryName: string
    weight: number
    notes: Array<{ id: string; noteTitle: string; weight: number }>
}

type NoteData = {
    noteId: string
    noteTitle: string
    content: DocumentV1
    versionNote: string | null
    updatedAt: string

}

export async function ProjectNoteView({
                                          projectId,
                                          versionId,
                                          noteId,
                                          sidebar,
                                          note,
                                          noteTitle,
                                          tags,
                                          access,
                                          previewBase,
                                          fileProjectId,
                                      }: {
    projectId: string
    versionId: string
    noteId: string
    sidebar: SidebarCategory[]
    note: NoteData | null
    noteTitle: string
    tags: string[]
    access: ProjectAccess
    previewBase?: string
    fileProjectId?: string
}) {
    const [locale, t] = await Promise.all([getLocale(), getTranslations('ProjectDocument')])

    return (
        <main className="docs-reader">
            <aside className="docs-sidebar">
                {sidebar.map((category) => (
                    <section key={category.key} className="docs-category">
                        <TypographyText>{category.categoryName}</TypographyText>
                        <nav>
                            {category.notes.map((note) => (
                                <Link
                                    key={note.id}
                                    className={note.id === noteId ? 'is-active' : ''}
                                    href={`${previewBase || `/project/${projectId}/v/${versionId}`}/docs/${note.id}`}
                                >
                                    {note.noteTitle}
                                </Link>
                            ))}
                        </nav>
                    </section>
                ))}
            </aside>
            <article className="docs-article">
                <header className="docs-article-header">
                    <div className="docs-article-meta">
                        {note ? <span>
              {t('updated', {
                  date: new Date(note.updatedAt).toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US'),
              })}
            </span> : null}
                    </div>
                    <TypographyTitle>{noteTitle}</TypographyTitle>
                    {tags.length ? <div className="docs-note-tags" aria-label={t('tags')}>
                        {tags.map((tag) => <Tag key={tag} color={getContentTagColor(tag)}>{tag}</Tag>)}
                    </div> : null}
                    <ProjectAccessNotice access={access} capability={note ? 'download' : 'read'}/>
                </header>
                {note ? <ProjectDocumentContent key={note.noteId} content={note.content} outlineLabel={t('outline')}
                                                projectId={fileProjectId || projectId} canDownload={access.canDownload}
                                                downloadMessage={t('permissions.downloadUnavailable')}/> : null}
            </article>
        </main>
    )
}
