'use client'
/**
 * @file document-tools.tsx
 * @project SlothVault
 * @module Document tools
 * @description Desktop formatting, effect insertion and scoped selection inspector.
 * @logic Bind every action to the supplied controller; edit JSON in an isolated buffer until validation succeeds.
 * @dependencies DocumentController, chart fields, shared registry, Ant Design
 * @index_tags editor,tools,inspector,json
 * @author holic512
 */
import {type ReactNode, useState, useSyncExternalStore} from 'react'
import {Button, Input, Modal, Select, Space} from 'antd'
import {ArrowDown, ArrowUp, Bold, Code2, Copy, Italic, Link, Redo2, Trash2, Undo2} from 'lucide-react'
import {useTranslations} from 'next-intl'
import {type Attrs, type EffectId, effects} from '../core'
import {nodes} from '../core/registry'
import {DocumentController} from './controller'
import {ChartFields} from './chart-fields'
import {chartSchema} from '@/lib/markdown/contract'

export function DocumentTools({controller, disabled, children}: {
    controller: DocumentController;
    disabled: boolean;
    children?: ReactNode
}) {
    const t = useTranslations('DocumentTools'), preset = useTranslations('MarkdownExtensions.presets')
    useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot)
    const [json, setJson] = useState<string | null>(null), [link, setLink] = useState<string | null>(null), [error, setError] = useState('')
    const selected = controller.selected(), ready = Boolean(controller.view) && !disabled
    const name = selected?.node.type.name,
        attrs = selected ? Object.fromEntries(Object.entries(selected.node.attrs).filter(([, v]) => v !== null)) : undefined
    const label = (id: string) => id === 'echarts' ? 'ECharts' : id === 'mermaid' ? 'Mermaid' : preset(id)
    return <div className="document-tools">
        <div className="document-tool-row" role="group" aria-label={t('tools')}><Space size={4} wrap>
            {([[Undo2, 'undo', () => controller.history(false)], [Redo2, 'redo', () => controller.history(true)], [Bold, 'bold', () => controller.format('bold')], [Italic, 'italic', () => controller.format('italic')], [Code2, 'code', () => controller.format('code')]] as const).map(([Icon, key, fn]) =>
                <Button key={key} disabled={!ready} title={t(key)} aria-label={t(key)} icon={<Icon size={15}/>}
                        onMouseDown={e => e.preventDefault()} onClick={fn}/>)}
            <Button disabled={!ready} title={t('link')} aria-label={t('link')} icon={<Link size={15}/>}
                    onMouseDown={e => e.preventDefault()} onClick={() => {
                setError('');
                setLink('')
            }}/>
            <Select<string> aria-label={t('style')} placeholder={t('style')} value={undefined} disabled={!ready}
                            options={[
                                ...[0, 1, 2, 3, 4, 5, 6].map(i => ({
                                    value: String(i),
                                    label: i ? `H${i}` : t('paragraph')
                                })),
                                ...(['blockquote', 'bulletList', 'orderedList', 'codeBlock', 'horizontalRule', 'table'] as const).map(value => ({
                                    value,
                                    label: t(value)
                                })),
                            ]}
                            onChange={v => /^\d$/.test(v) ? controller.heading(Number(v)) : controller.block(v as Parameters<DocumentController['block']>[0])}/>
            <Select<EffectId> aria-label={t('insert')} placeholder={t('insert')} value={undefined} disabled={!ready}
                              options={Object.keys(effects).map(value => ({value, label: label(value)}))}
                              onChange={v => controller.insertEffect(v as EffectId)}/>
            {children}<Button disabled={!controller.view} onClick={() => {
            setError('');
            setJson(JSON.stringify(controller.getJSON(), null, 2))
        }}>JSON</Button>
        </Space></div>
        {selected && name && attrs && (Object.hasOwn(effects, name) || name === 'markdownFragment') &&
            <fieldset className="document-inspector" disabled={!ready}>
                <legend>{name === 'markdownFragment' ? t('fragment') : label(name)}</legend>
                <Space
                    size={4}>{([[ArrowUp, 'up'], [ArrowDown, 'down'], [Copy, 'duplicate'], [Trash2, 'delete']] as const).map(([Icon, id]) =>
                    <Button key={id} disabled={!ready} title={t(id)} aria-label={t(id)} icon={<Icon size={14}/>}
                            onClick={() => controller.action(id)}/>)}</Space>
                {name === 'echarts' ?
                    <ChartFields key={`${selected.pos}:${JSON.stringify(attrs)}`} initial={chartSchema.parse(attrs)}
                                 apply={a => controller.updateSelected(a)}/> :
                    <ObjectFields key={`${selected.pos}:${JSON.stringify(attrs)}`}
                                  name={name as EffectId | 'markdownFragment'} attrs={attrs}
                                  apply={a => controller.updateSelected(a)}/>}</fieldset>}
        <Modal open={link !== null} title={t('link')} onCancel={() => setLink(null)} okText={t('apply')}
               okButtonProps={{disabled: !ready}} onOk={() => {
            try {
                controller.link(link!);
                setLink(null)
            } catch {
                setError(t('invalidLink'))
            }
        }}>
            <Input aria-label={t('linkAddress')} placeholder="https://" value={link || ''} onChange={e => {
                setLink(e.target.value);
                setError('')
            }}/>{error && <p role="alert">{error}</p>}</Modal>
        <Modal open={json !== null} title={t('documentJson')} onCancel={() => setJson(null)} okText={t('apply')}
               okButtonProps={{disabled: !ready}} onOk={() => {
            try {
                controller.setJSON(JSON.parse(json!));
                setJson(null)
            } catch (e) {
                setError(e instanceof Error ? e.message : t('invalid'))
            }
        }} width={760}>
            <Input.TextArea aria-label={t('documentJson')} value={json || ''} readOnly={!ready} onChange={e => {
                setJson(e.target.value);
                setError('')
            }} autoSize={{minRows: 10, maxRows: 25}} spellCheck={false}/>{error &&
            <pre className="document-error" role="alert">{error}</pre>}</Modal></div>
}

function ObjectFields({name, attrs, apply}: {
    name: EffectId | 'markdownFragment';
    attrs: Attrs;
    apply: (attrs: Attrs) => void
}) {
    const t = useTranslations('DocumentTools'), [draft, setDraft] = useState<Attrs>(() => nodes[name].attrs.parse(attrs)), [error, setError] = useState('')
    const keys = name === 'counter' ? ['title', 'from', 'to', 'unit', 'precision', 'duration'] : name === 'callout' ? ['tone'] : name === 'details' ? ['title'] : ['source']
    return <div className="document-fields">{keys.map(k => <label key={k}>{t(k)}{k === 'tone' ?
        <Select value={String(draft[k] || 'note')}
                options={['note', 'success', 'warning'].map(v => ({label: t(v), value: v}))}
                onChange={v => setDraft({...draft, [k]: v})}/> : k === 'source' ?
            <Input.TextArea value={String(draft[k] || '')} rows={5}
                            onChange={e => setDraft({...draft, [k]: e.target.value})}/> :
            <Input value={String(draft[k] ?? '')} onChange={e => setDraft({
                ...draft,
                [k]: ['from', 'to', 'precision', 'duration'].includes(k) ? Number(e.target.value) : e.target.value
            })}/>}</label>)}<Button onClick={() => {
        const result = nodes[name].attrs.safeParse(draft);
        if (result.success) {
            setError('');
            apply(result.data)
        } else setError(result.error.issues[0].message)
    }}>{t('apply')}</Button>{error && <span role="alert">{error}</span>}</div>
}
