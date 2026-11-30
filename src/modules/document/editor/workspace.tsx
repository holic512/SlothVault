'use client'
/**
 * @file workspace.tsx
 * @project SlothVault
 * @module Document workspace
 * @description Shared authoring surface for articles, notes and both homepages.
 * @logic Scope editor, tools, uploads and preview to one controller; hosts retain their own saving and publishing policies.
 * @dependencies DocumentEditor, DocumentTools, DocumentView, upload constraints
 * @index_tags document,admin,workspace
 * @author holic512
 */
import {type ReactNode, useRef, useState} from 'react'
import {Button, Segmented} from 'antd'
import {ImagePlus, Paperclip} from 'lucide-react'
import {useTranslations} from 'next-intl'
import {validateDocumentUploads} from '@/lib/document-content'
import {DocumentEditor} from './document-editor'
import {DocumentTools} from './document-tools'
import {DocumentController} from './controller'
import {DocumentView, type ReaderOptions} from '../reader/document-view'
import type {DocumentV1} from '../core'
import '@/styles/document-workspace.css'

type Props = ReaderOptions & {
    value: DocumentV1;
    onChange: (v: DocumentV1) => void;
    onUpload: (files: File[]) => Promise<string[]>;
    onUploadAttachment?: (files: File[]) => Promise<string[]>;
    onUploadingChange?: (busy: boolean) => void;
    readOnly?: boolean;
    header?: ReactNode;
    headerActions?: ReactNode;
    fillContainer?: boolean
}

export function DocumentWorkspace({
                                      value,
                                      onChange,
                                      onUpload,
                                      onUploadAttachment,
                                      onUploadingChange,
                                      readOnly = false,
                                      header,
                                      headerActions,
                                      fillContainer,
                                      ...options
                                  }: Props) {
    const [controller] = useState(() => new DocumentController()), [mode, setMode] = useState<'edit' | 'preview'>('edit'), [busy, setBusy] = useState(false),
        busyRef = useRef(false), [error, setError] = useState(''), file = useRef<HTMLInputElement>(null),
        attachment = useRef(false), t = useTranslations('DocumentTools')

    async function upload(files: File[], asAttachment: boolean) {
        if (!files.length || busyRef.current || readOnly || mode !== 'edit') return
        const issue = validateDocumentUploads(files, asAttachment);
        if (issue) {
            setError(t('fileError', {issue: issue.code}));
            return
        }
        const action = asAttachment ? onUploadAttachment : onUpload;
        if (!action) return
        busyRef.current = true;
        setBusy(true);
        onUploadingChange?.(true);
        setError('')
        try {
            const urls = await action(files);
            if (!urls.length) return;
            if (urls.length !== files.length) throw new Error(t('partialUpload'));
            controller.insert(urls.map((url, i) => asAttachment ? {
                type: 'attachment',
                attrs: {href: url, label: files[i].name}
            } : {type: 'image', attrs: {src: url, alt: files[i].name}}))
        } catch (e) {
            setError(e instanceof Error ? e.message : t('invalid'))
        } finally {
            busyRef.current = false;
            setBusy(false);
            onUploadingChange?.(false)
        }
    }

    function pick(asAttachment: boolean) {
        attachment.current = asAttachment;
        if (file.current) {
            file.current.accept = asAttachment ? '' : 'image/png,image/jpeg,image/webp,image/gif';
            file.current.click()
        }
    }

    return <section className="document-workspace" data-fill={fillContainer || undefined}>
        <div className="document-workspace-header">{header}
            <div>{headerActions}<Segmented disabled={busy} aria-label={t('mode')}
                                           options={[{value: 'edit', label: t('edit')}, {
                                               value: 'preview',
                                               label: t('preview')
                                           }]} value={mode} onChange={v => setMode(v as typeof mode)}/></div>
        </div>
        <input type="file" multiple hidden ref={file} onChange={e => {
            void upload(Array.from(e.target.files || []), attachment.current);
            e.target.value = ''
        }}/>
        <div hidden={mode !== 'edit'} className="document-writing"><DocumentTools controller={controller}
                                                                                  disabled={busy || readOnly}><Button
            icon={<ImagePlus size={15}/>} title={t('image')} aria-label={t('image')} disabled={busy || readOnly}
            onClick={() => pick(false)}/>{onUploadAttachment &&
            <Button icon={<Paperclip size={15}/>} title={t('attachment')} aria-label={t('attachment')}
                    disabled={busy || readOnly} onClick={() => pick(true)}/>}</DocumentTools>
            <div className="document-paper" onPasteCapture={e => {
                if (e.clipboardData.files.length) {
                    e.preventDefault();
                    e.stopPropagation();
                    void upload(Array.from(e.clipboardData.files), false)
                }
            }} onDragOver={e => {
                if (e.dataTransfer.types.includes('Files')) e.preventDefault()
            }} onDropCapture={e => {
                if (e.dataTransfer.files.length) {
                    e.preventDefault();
                    e.stopPropagation();
                    void upload(Array.from(e.dataTransfer.files), false)
                }
            }}><DocumentEditor controller={controller} value={value} onChange={onChange} onInvalid={setError}
                               readOnly={readOnly} {...options} /></div>
        </div>
        {mode === 'preview' &&
            <div className="document-paper"><DocumentView content={value} {...options} /></div>}{error &&
        <p className="document-error" role="alert">{error}</p>}</section>
}
