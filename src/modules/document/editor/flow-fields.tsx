'use client'
import {Button, Input, Select} from 'antd'
import {Minus, Plus} from 'lucide-react'
import {useTranslations} from 'next-intl'
import {useState} from 'react'
import {flowSource, parseFlow, type Flow, type FlowNode} from './flowchart'

export function FlowFields({source, change}: {source: string; change: (v: string) => void}) {
    const t = useTranslations('DocumentTools'),
        [asSource, setAsSource] = useState(false),
        graph = parseFlow(source)
    if (!graph || asSource)
        return (
            <div className="document-form">
                <label>
                    {t('source')}
                    <Input.TextArea
                        autoSize={{minRows: 9, maxRows: 24}}
                        value={source}
                        onChange={(e) => change(e.target.value)}
                    />
                </label>
                {graph ? (
                    <Button type="text" onClick={() => setAsSource(false)}>
                        {t('visual')}
                    </Button>
                ) : (
                    <small>{t('complexFlow')}</small>
                )}
            </div>
        )
    const set = (fields: Partial<Flow>) => change(flowSource({...graph, ...fields})),
        options = graph.nodes.map((n) => ({value: n.id, label: n.label || n.id}))
    const patchNode = (i: number, patch: Partial<FlowNode>) =>
        set({nodes: graph.nodes.map((n, j) => (i === j ? {...n, ...patch} : n))})
    const patchEdge = (i: number, patch: Partial<Flow['edges'][number]>) =>
        set({edges: graph.edges.map((e, j) => (i === j ? {...e, ...patch} : e))})
    return (
        <div className="document-form">
            <label>
                {t('direction')}
                <Select
                    aria-label={t('direction')}
                    value={graph.direction}
                    options={['LR', 'RL', 'TB', 'BT', ...(graph.direction === 'TD' ? ['TD'] : [])].map((value) => ({
                        value,
                        label: t(`dir${value === 'TD' ? 'TB' : value}`),
                    }))}
                    onChange={(direction) => set({direction})}
                />
            </label>
            <fieldset>
                <legend>{t('nodes')}</legend>
                {graph.nodes.map((n, i) => (
                    <div className="document-data-row" key={n.id}>
                        <Input
                            aria-label={`${t('node')} ${i + 1}`}
                            value={n.label}
                            onChange={(e) => patchNode(i, {label: e.target.value})}
                        />
                        <Select
                            aria-label={t('shape')}
                            value={n.shape}
                            options={(['rect', 'rounded', 'diamond'] as const).map((value) => ({
                                value,
                                label: t(value),
                            }))}
                            onChange={(shape) => patchNode(i, {shape})}
                        />
                        <Button
                            type="text"
                            aria-label={`${t('remove')} ${n.id}`}
                            icon={<Minus size={14} />}
                            onClick={() =>
                                set({
                                    nodes: graph.nodes.filter((x) => x !== n),
                                    edges: graph.edges.filter((e) => e.from !== n.id && e.to !== n.id),
                                })
                            }
                        />
                    </div>
                ))}
                <Button
                    type="text"
                    size="small"
                    icon={<Plus size={14} />}
                    onClick={() => {
                        let id = 1
                        while (graph.nodes.some((n) => n.id === `N${id}`)) id++
                        set({nodes: [...graph.nodes, {id: `N${id}`, label: `${t('node')} ${id}`, shape: 'rect'}]})
                    }}
                >
                    {t('addNode')}
                </Button>
            </fieldset>
            <fieldset>
                <legend>{t('edges')}</legend>
                {graph.edges.map((e, i) => (
                    <div className="document-data-row" key={i}>
                        <Select
                            aria-label={t('edgeFrom')}
                            value={e.from}
                            options={options}
                            onChange={(from) => patchEdge(i, {from})}
                        />
                        <span>→</span>
                        <Select
                            aria-label={t('edgeTo')}
                            value={e.to}
                            options={options}
                            onChange={(to) => patchEdge(i, {to})}
                        />
                        <Input
                            placeholder={t('edgeLabel')}
                            aria-label={t('edgeLabel')}
                            value={e.label}
                            onChange={(v) => patchEdge(i, {label: v.target.value})}
                        />
                        <Button
                            type="text"
                            aria-label={t('remove')}
                            icon={<Minus size={14} />}
                            onClick={() => set({edges: graph.edges.filter((_, j) => i !== j)})}
                        />
                    </div>
                ))}
                <Button
                    type="text"
                    size="small"
                    disabled={!graph.nodes.length}
                    icon={<Plus size={14} />}
                    onClick={() =>
                        set({
                            edges: [...graph.edges, {from: graph.nodes[0].id, to: graph.nodes.at(-1)!.id, label: ''}],
                        })
                    }
                >
                    {t('addEdge')}
                </Button>
            </fieldset>
            <Button size="small" type="text" onClick={() => setAsSource(true)}>
                {t('source')}
            </Button>
        </div>
    )
}
