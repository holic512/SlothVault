'use client'

import type {ClipboardEvent, DragEvent, ReactNode} from 'react'
/**
 * @file markdown-content-editor.tsx
 * @project SlothVault
 * @module Mixed Document Editing Surface
 * @description Provides a fast Markdown workflow with shared extension presets, exact public-preview rendering, separate image and attachment uploads, chart and animation insertion, translated controls, visible content constraints, optional host toolbar content, and an optional container-fill layout.
 * @logic Keep the editor controlled, insert validated presets and uploads, match the public presentation, and support host-selected preview modes and full-height layouts.
 * @dependencies @uiw/react-md-editor, next/dynamic, next-intl, app-theme-context, lucide-react, MarkdownView
 * @index_tags markdown,html,editor,preview,upload,validation,accessibility
 * @author holic512
 */
import {useId, useMemo, useRef, useState} from 'react'

import type {ICommand} from '@uiw/react-md-editor'
import {commands, TextAreaTextApi} from '@uiw/react-md-editor'
import {Blocks, Braces, CircleHelp, ImageUp, Paperclip, ShieldCheck,} from 'lucide-react'
import dynamic from 'next/dynamic'
import {useLocale, useTranslations} from 'next-intl'

import {MarkdownInsertDialog} from './markdown-insert-dialog'
import {type MarkdownPresentation, MarkdownView} from '@/components/markdown/markdown-view'
import {useResolvedAppTheme} from '@/components/providers/app-theme-context'
import {formatAdminError} from '@/lib/admin-localization'
import {
    DOCUMENT_CONTENT_MAX_CHARACTERS,
    type DocumentImageConstraintIssue,
    getDocumentContentStats,
    validateDocumentUploads,
} from '@/lib/document-content'

import {localizeEditorCommand} from '@/lib/markdown-editor-commands'
import {SAFE_FILE_EXTENSIONS} from '@/lib/file-business-types'

const MDEditor = dynamic(() => import('@uiw/react-md-editor'), {ssr: false})
const MEGABYTE = 1024 * 1024

function escapeMarkdownAlt(fileName: string, fallback: string) {
    const nameWithoutExtension = fileName.replace(/\.[^.]+$/, '').trim()
    return (nameWithoutExtension || fallback).replace(/[\[\]\\]/g, '').slice(0, 80)
}

function insertBlock(api: TextAreaTextApi, value: string) {
    api.replaceSelection(`\n\n${value.trim()}\n\n`)
}

export function MarkdownContentEditor({
                                          value,
                                          onChange,
                                          onUpload,
                                          onUploadAttachment,
                                          onUploadingChange,
                                          readOnly = false,
                                          fillContainer = false,
                                          defaultPreview = 'live',
                                          header,
                                          headerActions,
                                          presentation = 'reading',
                                          projectId, canDownload = true, downloadMessage,
                                      }: {
    value: string
    onChange: (value: string) => void
    onUpload: (files: File[]) => Promise<string[]>
    onUploadAttachment?: (files: File[]) => Promise<string[]>
    onUploadingChange?: (uploading: boolean) => void
    readOnly?: boolean
    fillContainer?: boolean
    defaultPreview?: 'edit' | 'live'
    header?: ReactNode
    headerActions?: ReactNode
    presentation?: MarkdownPresentation
    projectId?: string
    canDownload?: boolean
    downloadMessage?: string
}) {
    const t = useTranslations('DocumentEditor')
    const errorT = useTranslations('AdminMM.errors')
    const locale = useLocale()
    const resolvedTheme = useResolvedAppTheme()
    const inputRef = useRef<HTMLInputElement>(null)
    const attachmentInputRef = useRef<HTMLInputElement>(null)
    const uploadingRef = useRef(false)
    const textApiRef = useRef<TextAreaTextApi | null>(null)
    const [uploading, setUploading] = useState(false)
    const [insertion, setInsertion] = useState<{ selection: string; start: number; end: number } | null>(null)
    const extensionT = useTranslations('MarkdownExtensions')
    const [guideOpen, setGuideOpen] = useState(false)
    const [notice, setNotice] = useState<{ tone: 'error' | 'warning'; text: string } | null>(null)
    const editorId = useId().replace(/:/g, '')
    const guideId = `${editorId}-guide`
    const statusId = `${editorId}-status`
    const stats = useMemo(() => getDocumentContentStats(value), [value])
    const numberFormatter = useMemo(() => new Intl.NumberFormat(locale), [locale])

    const fileIssueMessage = (issue: DocumentImageConstraintIssue, attachment: boolean) => {
        if (attachment) return t('messages.attachmentInvalid', {
            name: 'fileName' in issue ? issue.fileName : '',
            maximum: 10,
            count: 10,
            total: 20
        })
        switch (issue.code) {
            case 'too-many-files':
                return t('messages.tooManyFiles', {maximum: issue.maximum})
            case 'empty-file':
                return t('messages.emptyFile', {name: issue.fileName})
            case 'unsupported-type':
                return t('messages.unsupportedType', {name: issue.fileName})
            case 'file-too-large':
                return t('messages.fileTooLarge', {
                    name: issue.fileName,
                    maximum: Math.round(issue.maximumBytes / MEGABYTE),
                })
            case 'batch-too-large':
                return t('messages.batchTooLarge', {
                    maximum: Math.round(issue.maximumBytes / MEGABYTE),
                })
        }
    }

    const handleFiles = async (files: File[], api = textApiRef.current, attachment = false) => {
        if (!files.length || !api || uploadingRef.current || readOnly) return
        const upload = attachment ? onUploadAttachment : onUpload
        if (!upload) return
        const issue = validateDocumentUploads(files, attachment)
        if (issue) {
            setNotice({tone: 'error', text: fileIssueMessage(issue, attachment)})
            return
        }
        if (value.length + files.length * 4_096 > DOCUMENT_CONTENT_MAX_CHARACTERS) {
            setNotice({tone: 'error', text: t('messages.uploadWouldExceedLimit')})
            return
        }

        textApiRef.current = api
        setNotice(null)
        uploadingRef.current = true
        setUploading(true)
        onUploadingChange?.(true)
        try {
            const urls = await upload(files)
            if (urls.length !== files.length || urls.some((url) => !url)) {
                setNotice({tone: 'error', text: t('messages.uploadFailed')})
                return
            }

            const uploadedLinks = urls
                .map((url, index) => {
                    const file = files[index]
                    const alt = attachment ? (file?.name || '').replace(/[\[\]\\]/g, '').replace(/[\r\n]/g, ' ') : escapeMarkdownAlt(file?.name || '', t('imageFallbackAlt', {index: index + 1}))
                    const destination = encodeURI(url).replace(/[()\\]/g, '\\$&')
                    return `${attachment ? '' : '!'}[${alt}](${destination})`
                })
                .join('\n\n')
            const insertion = attachment ? `\n\n${uploadedLinks}\n\n` : uploadedLinks
            const selectedLength = api.textArea.selectionEnd - api.textArea.selectionStart
            if (api.textArea.value.length - selectedLength + insertion.length > DOCUMENT_CONTENT_MAX_CHARACTERS) {
                setNotice({tone: 'error', text: t('messages.uploadedButNotInserted')})
                return
            }
            api.replaceSelection(insertion)
        } catch (error) {
            setNotice({tone: 'error', text: formatAdminError(error, errorT)})
        } finally {
            uploadingRef.current = false
            setUploading(false)
            onUploadingChange?.(false)
            if (attachmentInputRef.current) attachmentInputRef.current.value = ''
            if (inputRef.current) inputRef.current.value = ''
        }
    }

    const uploadCommand = useMemo<ICommand>(
        () => ({
            name: 'upload-image',
            keyCommand: 'upload-image',
            icon: <ImageUp size={13}/>,
            buttonProps: {
                'aria-label': uploading ? t('uploading') : t('uploadImage'),
                title: uploading ? t('uploading') : t('uploadImage'),
                disabled: uploading,
            },
            execute: (_state, api) => {
                textApiRef.current = api
                inputRef.current?.click()
            },
        }),
        [t, uploading],
    )

    const attachmentCommand = useMemo<ICommand>(() => ({
        name: 'upload-attachment',
        keyCommand: 'upload-attachment',
        icon: <Paperclip size={13}/>,
        buttonProps: {'aria-label': t('uploadAttachment'), title: t('uploadAttachment'), disabled: uploading},
        execute: (_state, api) => {
            textApiRef.current = api;
            attachmentInputRef.current?.click()
        },
    }), [t, uploading])

    const commandLabels = useMemo(() => ({
        bold: t('toolbar.bold'),
        italic: t('toolbar.italic'),
        strikethrough: t('toolbar.strikethrough'),
        heading: t('toolbar.heading'),
        heading1: t('toolbar.heading1'),
        heading2: t('toolbar.heading2'),
        heading3: t('toolbar.heading3'),
        heading4: t('toolbar.heading4'),
        heading5: t('toolbar.heading5'),
        heading6: t('toolbar.heading6'),
        quote: t('toolbar.quote'),
        'unordered-list': t('toolbar.unorderedList'),
        'ordered-list': t('toolbar.orderedList'),
        'checked-list': t('toolbar.checkedList'),
        code: t('toolbar.code'),
        codeBlock: t('toolbar.codeBlock'),
        link: t('toolbar.link'),
        table: t('toolbar.table'),
        hr: t('toolbar.hr'),
        edit: t('toolbar.edit'),
        live: t('toolbar.live'),
        preview: t('toolbar.preview'),
        fullscreen: t('toolbar.fullscreen'),
    }), [t])

    const insertCommand = useMemo<ICommand>(() => ({
        name: 'insert-content', keyCommand: 'insert-content', icon: <Blocks size={13}/>,
        buttonProps: {
            'aria-label': extensionT('insertTitle'),
            title: extensionT('insertTitle'),
            disabled: uploading || readOnly
        },
        execute: (state, api) => {
            textApiRef.current = api;
            setInsertion({
                selection: state.selectedText,
                start: api.textArea.selectionStart,
                end: api.textArea.selectionEnd
            })
        },
    }), [extensionT, uploading, readOnly])

    const editorCommands = useMemo<ICommand[]>(
        () => [
            ...[
                commands.bold, commands.italic, commands.strikethrough, commands.divider,
                commands.group([commands.heading1, commands.heading2, commands.heading3, commands.heading4, commands.heading5, commands.heading6], {
                    name: 'heading', groupName: 'heading', icon: commands.heading.icon,
                    buttonProps: {title: t('toolbar.heading'), 'aria-label': t('toolbar.heading')},
                }),
                commands.quote, commands.unorderedListCommand, commands.orderedListCommand, commands.checkedListCommand,
                commands.divider, commands.code, commands.codeBlock, commands.link,
            ].map((command) => localizeEditorCommand(command, commandLabels, uploading)),
            uploadCommand,
            ...(onUploadAttachment ? [attachmentCommand] : []),
            localizeEditorCommand(commands.table, commandLabels, uploading),
            insertCommand,
            localizeEditorCommand(commands.hr, commandLabels, uploading),
        ],
        [attachmentCommand, commandLabels, insertCommand, onUploadAttachment, t, uploadCommand, uploading],
    )

    const rememberTextApi = (target: HTMLTextAreaElement) => {
        textApiRef.current = new TextAreaTextApi(target)
    }
    const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
        const files = Array.from(event.clipboardData.files)
        if (!files.length) return
        event.preventDefault()
        const api = new TextAreaTextApi(event.currentTarget)
        void handleFiles(files, api)
    }
    const handleDrop = (event: DragEvent<HTMLTextAreaElement>) => {
        const files = Array.from(event.dataTransfer.files)
        if (!files.length) return
        event.preventDefault()
        const api = new TextAreaTextApi(event.currentTarget)
        void handleFiles(files, api)
    }
    const handleValueChange = (nextValue: string) => {
        if (
            nextValue.length > DOCUMENT_CONTENT_MAX_CHARACTERS &&
            !(value.length > DOCUMENT_CONTENT_MAX_CHARACTERS && nextValue.length <= value.length)
        ) {
            setNotice({tone: 'error', text: t('messages.contentLimitReached')})
            return
        }
        setNotice(null)
        onChange(nextValue)
    }

    const overLimit = stats.characters > DOCUMENT_CONTENT_MAX_CHARACTERS
    const nearLimit = stats.characters >= DOCUMENT_CONTENT_MAX_CHARACTERS * 0.9
    const statusTone = notice?.tone || (overLimit ? 'error' : nearLimit ? 'warning' : 'neutral')
    let statusText = t('ready')
    if (nearLimit) statusText = t('messages.nearContentLimit')
    if (overLimit) statusText = t('messages.existingContentTooLarge')
    if (notice) statusText = notice.text
    if (uploading) statusText = t('uploading')

    return (
        <div
            className={`markdown-editor-shell ${fillContainer ? 'markdown-editor-shell--container-fill' : 'markdown-editor-shell--fill'}`}
            data-color-mode={resolvedTheme === 'light' ? 'light' : 'dark'}
            data-uploading={uploading || undefined}
        >
            <input
                ref={inputRef}
                className="visually-hidden"
                type="file"
                accept="image/gif,image/jpeg,image/png,image/webp"
                multiple
                disabled={readOnly || uploading}
                onChange={(event) => void handleFiles(Array.from(event.target.files || []))}
            />

            {onUploadAttachment ? <input
                ref={attachmentInputRef}
                className="visually-hidden"
                type="file"
                accept={[...SAFE_FILE_EXTENSIONS].map((extension) => `.${extension}`).join(',')}
                multiple
                disabled={readOnly || uploading}
                onChange={(event) => void handleFiles(Array.from(event.target.files || []), textApiRef.current, true)}
            /> : null}

            <div className="document-editor-intro">
                {header || (
                    <div className="document-editor-mode">
                        <span className="document-editor-mode-icon" aria-hidden="true"><Braces size={15}/></span>
                        <span>
              <strong>{t('title')}</strong>
              <small>{t('description')}</small>
            </span>
                    </div>
                )}
                <div className="document-editor-intro-actions">
                    {headerActions}
                    <button
                        className="document-editor-guide-toggle"
                        type="button"
                        aria-expanded={guideOpen}
                        aria-controls={guideId}
                        onClick={() => setGuideOpen((current) => !current)}
                    >
                        <CircleHelp size={14}/>
                        {guideOpen ? t('hideGuide') : t('showGuide')}
                    </button>
                </div>
            </div>

            {guideOpen ? (
                <div className="document-editor-guide" id={guideId}>
                    <div>
                        <strong>{t('guide.fastTitle')}</strong>
                        <span>{t('guide.fastDescription')}</span>
                    </div>
                    <div>
                        <strong>{t('guide.layoutTitle')}</strong>
                        <span>{t('guide.layoutDescription')}</span>
                    </div>
                    <div>
                        <strong><ShieldCheck size={13}/> {t('guide.safetyTitle')}</strong>
                        <span>{t('guide.safetyDescription')}</span>
                    </div>
                </div>
            ) : null}

            {insertion && <MarkdownInsertDialog selection={insertion.selection} disabled={uploading || readOnly}
                                                presentation={presentation} projectId={projectId}
                                                canDownload={canDownload} downloadMessage={downloadMessage}
                                                onClose={() => setInsertion(null)} onInsert={source => {
                const api = textApiRef.current
                if (!api || readOnly || uploadingRef.current) return extensionT('unavailable')
                const nextLength = api.textArea.value.length - (insertion.end - insertion.start) + source.trim().length + 4
                if (nextLength > DOCUMENT_CONTENT_MAX_CHARACTERS) return t('messages.contentLimitReached')
                requestAnimationFrame(() => {
                    api.textArea.focus()
                    api.textArea.setSelectionRange(insertion.start, insertion.end)
                    insertBlock(api, source)
                })
            }}/>}
            <MDEditor
                value={value}
                onChange={(nextValue) => handleValueChange(nextValue || '')}
                height={fillContainer ? '100%' : 680}
                preview={defaultPreview}
                visibleDragbar={false}
                commands={readOnly ? [] : editorCommands}
                extraCommands={(readOnly ? [commands.codePreview, commands.fullscreen] : [commands.codeEdit, commands.codeLive, commands.codePreview, commands.fullscreen]).map((command) => localizeEditorCommand(command, commandLabels))}
                components={{
                    preview: (source) => (
                        <MarkdownView content={source} className="markdown-editor-preview-content"
                                      presentation={presentation} projectId={projectId} canDownload={canDownload}
                                      downloadMessage={downloadMessage}/>
                    ),
                }}
                textareaProps={{
                    'aria-label': t('textareaLabel'),
                    'aria-describedby': `${guideOpen ? `${guideId} ` : ''}${statusId}`,
                    readOnly: uploading || readOnly,
                    spellCheck: true,
                    onClick: (event) => rememberTextApi(event.currentTarget),
                    onKeyUp: (event) => rememberTextApi(event.currentTarget),
                    onSelect: (event) => rememberTextApi(event.currentTarget),
                    onPaste: handlePaste,
                    onDrop: handleDrop,
                    onDragOver: (event) => {
                        if (event.dataTransfer.types.includes('Files')) event.preventDefault()
                    },
                }}
            />

            <div className="document-editor-status" id={statusId} data-tone={statusTone} role="status"
                 aria-live="polite">
                <span>{statusText}</span>
                <span>
          {t('stats', {
              characters: numberFormatter.format(stats.characters),
              limit: numberFormatter.format(DOCUMENT_CONTENT_MAX_CHARACTERS),
              lines: numberFormatter.format(stats.lines),
          })}
        </span>
            </div>
        </div>
    )
}
