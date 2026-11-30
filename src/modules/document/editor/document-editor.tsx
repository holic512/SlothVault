'use client'
/**
 * @file document-editor.tsx
 * @project SlothVault
 * @module Document editor surface
 * @description Mount one bound ProseMirror view and render effect previews in its selectable nodes.
 * @logic External updates reset only distinct documents; React portals retain the reader's theme and locale providers.
 * @dependencies DocumentController, DocumentView, React portals
 * @index_tags editor,binding,preview
 * @author holic512
 */
import {useEffect, useLayoutEffect, useRef, useSyncExternalStore} from 'react'
import {createPortal} from 'react-dom'
import {useTranslations} from 'next-intl'
import type {DocumentV1} from '../core'
import {DocumentView, type ReaderOptions} from '../reader/document-view'
import type {DocumentController} from './controller'
import styles from '@/styles/modules/markdown.module.css'
import 'prosemirror-view/style/prosemirror.css'

export function DocumentEditor({controller, value, onChange, onInvalid, readOnly = false, ...options}: ReaderOptions & {
    controller: DocumentController;
    value: DocumentV1;
    onChange: (doc: DocumentV1) => void;
    onInvalid: (error: string) => void;
    readOnly?: boolean
}) {
    const mount = useRef<HTMLDivElement>(null), initial = useRef(value), last = useRef(value),
        t = useTranslations('DocumentEditor')
    const label = t('textareaLabel')
    useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot)
    useLayoutEffect(() => {
        controller.onChange = doc => {
            last.current = doc;
            onChange(doc)
        };
        controller.onInvalid = onInvalid;
        controller.readOnly = readOnly;
        controller.view?.setProps({editable: () => !readOnly})
    }, [controller, onChange, onInvalid, readOnly])
    useEffect(() => {
        controller.attach(mount.current!, initial.current, label);
        return () => controller.detach()
    }, [controller, label])
    useEffect(() => {
        if (value !== last.current) {
            controller.setJSON(value, true);
            last.current = value
        }
        ;initial.current = value
    }, [controller, value])
    return <>
        <div ref={mount} className={styles.root} data-presentation={options.presentation || 'reading'}/>
        {[...controller.portals.values()].map(p => createPortal(<DocumentView
            content={{version: 1, type: 'doc', content: [p.node]}} {...options} />, p.element, p.id))}</>
}
