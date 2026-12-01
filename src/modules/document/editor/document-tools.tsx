'use client'
/**
 * @file document-tools.tsx
 * @project SlothVault
 * @module Document writing toolbar
 * @description Selection-aware formatting, one searchable insert menu and isolated component dialogs.
 * @logic Keep the ProseMirror selection while dialogs are open; commit edits only on confirmation.
 * @dependencies DocumentController, ComponentDialog, Ant Design
 * @index_tags editor,commands,toolbar,keyboard
 * @author holic512
 */
import {useEffect, useId, useRef, useState, useSyncExternalStore} from 'react'
import {Button, Dropdown, Input, Modal, type InputRef} from 'antd'
import {
    Bold,
    Braces,
    Check,
    ChevronDown,
    Code2,
    Ellipsis,
    Italic,
    Link,
    Plus,
    Redo2,
    Search,
    Undo2,
} from 'lucide-react'
import {useTranslations} from 'next-intl'
import {type DocNode, effects} from '../core'
import {isEffect} from '../core/registry'
import type {ReaderOptions} from '../reader/document-view'
import type {ObjectType, ViewLabels} from './component-views'
import {ComponentDialog, newComponent} from './component-dialog'
import {toDocNode} from './schema'
import type {DocumentController} from './controller'

export type FileKind = 'image' | 'attachment' | 'markdown'
const structures = ['blockquote', 'bulletList', 'orderedList', 'codeBlock'] as const
export function DocumentTools({
    controller,
    disabled,
    labels,
    onFile,
    attachments,
    options,
}: {
    controller: DocumentController
    disabled: boolean
    labels: ViewLabels
    onFile: (kind: FileKind) => void
    attachments: boolean
    options: ReaderOptions
}) {
    const t = useTranslations('DocumentTools'),
        search = useRef<InputRef>(null),
        listId = useId()
    useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot)
    const [menu, setMenu] = useState(false),
        [query, setQuery] = useState(''),
        [active, setActive] = useState(0)
    const [object, setObject] = useState<{initial: DocNode; pos?: number} | null>(null),
        [json, setJson] = useState<string | null>(null),
        [link, setLink] = useState<string | null>(null),
        [error, setError] = useState('')
    const ready = !!controller.view && !disabled,
        style = controller.style(),
        focus = () => controller.view?.focus()
    function openMenu() {
        setQuery('')
        setActive(0)
        setMenu(true)
    }
    useEffect(() => controller.bindCommands(openMenu, (_type, pos) => {
        const node = controller.view?.state.doc.nodeAt(pos)
        if (node) setObject({initial: toDocNode(node), pos})
    }), [controller])
    const styles = ['paragraph', ...['1', '2', '3', '4', '5', '6'], ...structures],
        styleName = (id: string) => (/^\d$/.test(id) ? t('heading', {n: id}) : t(id))
    const commands = [
        ...styles.map((id) => ({id, label: styleName(id), search: /^\d$/.test(id) ? `h${id} heading` : id})),
        ...(['table', 'horizontalRule'] as const).map((id) => ({id, label: t(id), search: id})),
        ...Object.keys(effects)
            .filter((id) => id !== 'tab')
            .map((id) => ({id, label: labels.names[id as ObjectType], search: id})),
        ...['markdown', 'image', ...(attachments ? ['attachment'] : [])].map((id) => ({
            id,
            label: t(id),
            search: id,
        })),
    ]
    const filtered = commands.filter((c) =>
        `${c.label} ${c.search}`.toLowerCase().includes(query.trim().toLowerCase()),
    )
    function run(id: string) {
        setMenu(false)
        if (isEffect(id)) setObject({initial: newComponent(id, t('tab'))})
        else if (id === 'markdown' || id === 'image' || id === 'attachment') {
            focus()
            onFile(id)
        } else if (id === 'paragraph' || /^\d$/.test(id)) controller.heading(id === 'paragraph' ? 0 : Number(id))
        else controller.block(id as Parameters<DocumentController['block']>[0])
    }
    const openLink = () => {
            setError('')
            setLink(
                String(
                    controller.view?.state.selection.$from.marks().find((m) => m.type.name === 'link')?.attrs.href ||
                        '',
                ),
            )
        },
        cancel = () => {
            setObject(null)
            setJson(null)
            setLink(null)
            setMenu(false)
            focus()
        }
    const icon = (id: 'bold' | 'italic' | 'link', Icon: typeof Bold, action: () => void) => (
        <Button
            type="text"
            size="small"
            className="document-secondary"
            disabled={!ready}
            aria-label={t(id)}
            title={t(id)}
            aria-pressed={controller.marked(id)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={action}
            icon={<Icon size={15} />}
        />
    )
    return (
        <>
            <div className="document-tool-row" role="toolbar" aria-label={t('tools')}>
                <Dropdown
                    trigger={['click']}
                    disabled={!ready}
                    menu={{
                        selectable: true,
                        selectedKeys: [style],
                        items: styles.map((key) => ({key, label: styleName(key)})),
                        onClick: ({key}) => run(key),
                    }}
                >
                    <Button
                        type="text"
                        size="small"
                        aria-label={`${t('style')}: ${styleName(style)}`}
                        onMouseDown={(e) => e.preventDefault()}
                    >
                        {styleName(style)}
                        <ChevronDown size={12} />
                    </Button>
                </Dropdown>
                <span className="document-tool-separator" />
                {icon('bold', Bold, () => controller.format('bold'))}
                {icon('italic', Italic, () => controller.format('italic'))}
                {icon('link', Link, openLink)}
                <Button
                    type="text"
                    size="small"
                    disabled={!ready}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={openMenu}
                    icon={<Plus size={15} />}
                >
                    {t('insert')}
                </Button>
                <Dropdown
                    disabled={!ready}
                    trigger={['click']}
                    menu={{
                        items: [
                            {key: 'undo', label: t('undo'), icon: <Undo2 size={14} />},
                            {key: 'redo', label: t('redo'), icon: <Redo2 size={14} />},
                            ...(['bold', 'italic', 'link'] as const).map((key) => ({
                                key,
                                label: t(key),
                                className: 'document-overflow-format',
                            })),
                            {key: 'code', label: t('code'), icon: <Code2 size={14} />},
                            {key: 'json', label: t('documentJson'), icon: <Braces size={14} />},
                        ],
                        onClick: ({key}) => {
                            if (key === 'json') {
                                setError('')
                                setJson(JSON.stringify(controller.getJSON(), null, 2))
                            } else if (key === 'link') openLink()
                            else if (key === 'undo' || key === 'redo') controller.history(key === 'redo')
                            else controller.format(key as 'bold' | 'italic' | 'code')
                        },
                    }}
                >
                    <Button
                        type="text"
                        size="small"
                        aria-label={t('more')}
                        title={t('more')}
                        icon={<Ellipsis size={16} />}
                        onMouseDown={(e) => e.preventDefault()}
                    />
                </Dropdown>
            </div>
            <Modal
                open={menu}
                centered
                width={420}
                title={t('insert')}
                footer={null}
                onCancel={cancel}
                afterOpenChange={(open) => {
                    if (open) search.current?.focus()
                    else if (!object && !json && link === null && document.activeElement === document.body) focus()
                }}
                focusable={{focusTriggerAfterClose: false}}
            >
                <Input
                    ref={search}
                    autoFocus
                    prefix={<Search size={15} />}
                    role="combobox"
                    aria-label={t('findCommand')}
                    aria-expanded
                    aria-controls={listId}
                    aria-activedescendant={filtered[active] ? `${listId}-${active}` : undefined}
                    placeholder={t('findCommand')}
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value)
                        setActive(0)
                    }}
                    onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) {
                            e.stopPropagation()
                            return
                        }
                        if (e.key === 'Enter' && filtered[active]) {
                            e.preventDefault()
                            run(filtered[active].id)
                        }
                        if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && filtered.length) {
                            e.preventDefault()
                            const i = (active + (e.key === 'ArrowDown' ? 1 : -1) + filtered.length) % filtered.length
                            setActive(i)
                            document.getElementById(`${listId}-${i}`)?.scrollIntoView({block: 'nearest'})
                        }
                    }}
                />
                <div className="document-command-list" id={listId} role="listbox" aria-label={t('insert')}>
                    {filtered.map((c, i) => (
                        <button
                            key={c.id}
                            id={`${listId}-${i}`}
                            type="button"
                            role="option"
                            tabIndex={-1}
                            aria-selected={i === active}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => run(c.id)}
                        >
                            {c.label}
                            {i === active && <Check size={13} />}
                        </button>
                    ))}
                    {!filtered.length && <p>{t('noCommands')}</p>}
                </div>
            </Modal>
            {object && (
                <ComponentDialog
                    initial={object.initial}
                    label={labels.names[object.initial.type as ObjectType]}
                    options={options}
                    cancel={cancel}
                    apply={(n) => {
                        controller.applyObject(n.type as ObjectType, n.attrs || {}, n.content, object.pos)
                        setObject(null)
                    }}
                />
            )}
            <Modal
                focusable={{focusTriggerAfterClose: false}}
                open={link !== null || json !== null}
                centered
                title={link !== null ? t('link') : t('documentJson')}
                okText={t('apply')}
                cancelText={t('cancel')}
                onCancel={cancel}
                afterClose={focus}
                onOk={() => {
                    try {
                        if (link !== null) controller.link(link)
                        else controller.setJSON(JSON.parse(json!))
                        cancel()
                    } catch {
                        setError(t(link !== null ? 'invalidLink' : 'invalid'))
                    }
                }}
            >
                {link !== null ? (
                    <Input
                        autoFocus
                        aria-label={t('linkAddress')}
                        placeholder="https://"
                        value={link}
                        onChange={(e) => setLink(e.target.value)}
                    />
                ) : (
                    <Input.TextArea
                        aria-label={t('documentJson')}
                        rows={14}
                        value={json || ''}
                        onChange={(e) => setJson(e.target.value)}
                    />
                )}
                {error && <p role="alert">{error}</p>}
            </Modal>
        </>
    )
}
