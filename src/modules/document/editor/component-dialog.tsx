'use client'
/**
 * @file component-dialog.tsx
 * @project SlothVault
 * @module Document component editor
 * @description Stage visual settings beside the actual reading preview, outside the writing surface.
 * @logic Validate a local draft; only Apply hands a single node back to the editor transaction.
 * @dependencies DocumentView, document registry, chart and flow forms, Ant Design
 * @index_tags editor,modal,preview
 * @author holic512
 */
import {Button, Input, InputNumber, Modal, Select} from 'antd'
import {useDeferredValue, useMemo, useState} from 'react'
import {useTranslations} from 'next-intl'
import {type DocNode, documentSchema, effects} from '../core'
import type {ChartConfig} from '@/lib/markdown/contract'
import {DocumentView, type ReaderOptions} from '../reader/document-view'
import type {ObjectType} from './component-views'
import {ChartFields} from './chart-fields'
import {FlowFields} from './flow-fields'

export function newComponent(type: ObjectType, tab: string): DocNode {
    if (type === 'markdownFragment') return {type, attrs: {source: ''}}
    const attrs = {...effects[type].example},
        paragraph: DocNode = {type: 'paragraph'}
    if (!effects[type].content) return {type, attrs}
    let content: DocNode[] = [paragraph]
    if (type === 'tabs')
        content = [1, 2].map((i) => ({type: 'tab', attrs: {title: `${tab} ${i}`}, content: [paragraph]}))
    if (type === 'columns') content = [paragraph, paragraph]
    if (type === 'steps' || type === 'timeline')
        content = [
            {
                type: type === 'steps' ? 'orderedList' : 'bulletList',
                ...(type === 'steps' ? {attrs: {start: 1}} : {}),
                content: [{type: 'listItem', content: [paragraph]}],
            },
        ]
    return {type, attrs, content}
}
export function ComponentDialog({
    initial,
    label,
    options,
    cancel,
    apply,
}: {
    initial: DocNode
    label: string
    options: ReaderOptions
    cancel: () => void
    apply: (n: DocNode) => void
}) {
    const t = useTranslations('DocumentTools'),
        [draft, setDraft] = useState(initial),
        [result, setResult] = useState<'editing' | 'apply' | 'cancel'>('editing'),
        {type, content} = draft,
        attrs = draft.attrs || {}
    const valid = useMemo(
            () =>
                documentSchema.safeParse({
                    version: 1,
                    type: 'doc',
                    content: [draft.type === 'tab' ? {type: 'tabs', content: [draft]} : draft],
                }),
            [draft],
        ),
        preview = useDeferredValue(valid.success ? valid.data : null)
    const field = (key: string, value: unknown) => setDraft({...draft, attrs: {...attrs, [key]: value}})
    const tabTitle = (i: number, title: string) =>
        setDraft({...draft, content: content!.map((n, j) => (j === i ? {...n, attrs: {...n.attrs, title}} : n))})
    return (
        <Modal
            focusable={{focusTriggerAfterClose: false}}
            open={result === 'editing'}
            centered
            width={960}
            className="document-component-dialog"
            title={label}
            okText={t('apply')}
            cancelText={t('cancel')}
            okButtonProps={{disabled: !valid.success}}
            onOk={() => setResult('apply')}
            onCancel={() => setResult('cancel')}
            afterClose={() => (result === 'apply' ? apply(draft) : cancel())}
        >
            <div className="document-dialog-layout">
                <div className="document-form">
                    {type === 'echarts' ? (
                        <ChartFields value={attrs as ChartConfig} change={(attrs) => setDraft({...draft, attrs})} />
                    ) : type === 'mermaid' ? (
                        <FlowFields source={String(attrs.source)} change={(s) => field('source', s)} />
                    ) : type === 'markdownFragment' ? (
                        <label>
                            {t('source')}
                            <Input.TextArea
                                rows={10}
                                value={String(attrs.source)}
                                onChange={(e) => field('source', e.target.value)}
                            />
                        </label>
                    ) : (
                        <>
                            {type === 'tabs' && (
                                <fieldset>
                                    <legend>{t('tabNames')}</legend>
                                    {content!.map((n, i) => (
                                        <Input
                                            key={i}
                                            aria-label={`${t('tab')} ${i + 1}`}
                                            maxLength={100}
                                            value={String(n.attrs!.title)}
                                            onChange={(e) => tabTitle(i, e.target.value)}
                                        />
                                    ))}
                                    <Button
                                        size="small"
                                        type="text"
                                        onClick={() =>
                                            setDraft({
                                                ...draft,
                                                content: [
                                                    ...content!,
                                                    {
                                                        type: 'tab',
                                                        attrs: {title: `${t('tab')} ${content!.length + 1}`},
                                                        content: [{type: 'paragraph'}],
                                                    },
                                                ],
                                            })
                                        }
                                    >
                                        {t('addTab')}
                                    </Button>
                                </fieldset>
                            )}
                            {Object.keys({...effects[type as keyof typeof effects].example, ...attrs})
                                .filter((k) => k !== 'version')
                                .map((key) => {
                                    const v = attrs[key] ?? '',
                                        opts =
                                            key === 'tone'
                                                ? ['note', 'warning', 'success']
                                                : key === 'effect'
                                                  ? ['fade', 'fade-up', 'stagger']
                                                  : null
                                    return (
                                        <label key={key}>
                                            {t(key)}
                                            {opts ? (
                                                <Select
                                                    aria-label={t(key)}
                                                    value={String(v)}
                                                    options={opts.map((value) => ({value, label: t(value)}))}
                                                    onChange={(v) => field(key, v)}
                                                />
                                            ) : ['count', 'from', 'to', 'precision', 'duration', 'delay'].includes(
                                                  key,
                                              ) ? (
                                                <InputNumber
                                                    aria-label={t(key)}
                                                    value={Number(v)}
                                                    min={
                                                        key === 'count'
                                                            ? 2
                                                            : key === 'duration'
                                                              ? 100
                                                              : key === 'precision' || key === 'delay'
                                                                ? 0
                                                                : undefined
                                                    }
                                                    max={
                                                        key === 'count'
                                                            ? 3
                                                            : key === 'duration'
                                                              ? 2000
                                                              : key === 'precision'
                                                                ? 6
                                                                : key === 'delay'
                                                                  ? 1000
                                                                  : undefined
                                                    }
                                                    onChange={(v) => {
                                                        if (v !== null) field(key, v)
                                                    }}
                                                />
                                            ) : (
                                                <Input
                                                    value={String(v)}
                                                    onChange={(e) => field(key, e.target.value)}
                                                />
                                            )}
                                        </label>
                                    )
                                })}
                            {content && <small>{t('editBodyInline')}</small>}
                        </>
                    )}
                    {!valid.success && (
                        <small role="alert">
                            {t('invalid')}: {valid.error.issues[0].message}
                        </small>
                    )}
                </div>
                <section className="document-component-preview" aria-label={t('preview')}>
                    <small>{t('preview')}</small>
                    {preview && <DocumentView content={preview} {...options} />}
                </section>
            </div>
        </Modal>
    )
}
