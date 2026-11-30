'use client'
import {useState} from 'react'
import {useTranslations} from 'next-intl'
import {Button, Input, InputNumber, Select} from 'antd'
import {chartPresets} from '../blocks/echarts'
import {type ChartConfig, chartSchema} from '@/lib/markdown/contract'

type Series = Record<string, unknown> & { data?: unknown[] }

function dataCells(series: unknown): string[] {
    const data = (series as Series | undefined)?.data
    return Array.isArray(data) ? data.map(v => JSON.stringify(v)) : []
}

export function ChartFields({initial, apply}: { initial: ChartConfig; apply: (a: ChartConfig) => void }) {
    const t = useTranslations('DocumentTools'), p = useTranslations('MarkdownExtensions.presets')
    const [draft, setDraft] = useState(initial), [seriesIndex, setIndex] = useState(0), [error, setError] = useState('')
    const all: Series[] = Array.isArray(draft.option.series) ? draft.option.series : draft.option.series ? [draft.option.series as Series] : [],
        series = all[seriesIndex], rows = series?.data
    const [cells, setCells] = useState<string[]>(() => dataCells(Array.isArray(initial.option.series) ? initial.option.series[0] : initial.option.series))
    const selectDraft = (next: ChartConfig, index: number) => {
        const raw = next.option.series, item = (Array.isArray(raw) ? raw[index] : raw) as Series | undefined;
        setDraft(next);
        setIndex(index);
        setCells(dataCells(item));
        setError('')
    }

    function materialize(): ChartConfig {
        if (!Array.isArray(rows)) return draft
        const copy = all.map((item, i) => i === seriesIndex ? {...item, data: cells.map(v => JSON.parse(v))} : item)
        return {...draft, option: {...draft.option, series: Array.isArray(draft.option.series) ? copy : copy[0]}}
    }

    return <div className="document-fields"><label>{t('template')}<Select aria-label={t('template')}
                                                                          placeholder={t('selectTemplate')}
                                                                          options={Object.keys(chartPresets).map(value => ({
                                                                              value,
                                                                              label: p(value)
                                                                          }))}
                                                                          onChange={v => selectDraft(structuredClone(chartPresets[v]), 0)}/></label>
        <label>{t('caption')}<Input value={draft.caption}
                                    onChange={e => setDraft({...draft, caption: e.target.value})}/></label>
        <label>{t('height')}<InputNumber min={240} max={800} value={draft.height}
                                         onChange={n => n && setDraft({...draft, height: n})}/></label>
        {all.length > 1 && <label>{t('series')}<Select value={seriesIndex} options={all.map((s, i) => ({
            value: i,
            label: String(s.name || `${s.type} ${i + 1}`)
        }))} onChange={i => {
            try {
                selectDraft(materialize(), i)
            } catch {
                setError(t('invalidCell'))
            }
        }}/></label>}
        {Array.isArray(rows) && <>
            <table>
                <caption>{t('data')}</caption>
                <thead>
                <tr>
                    <th>#</th>
                    <th>{t('value')}</th>
                    <th/>
                </tr>
                </thead>
                <tbody>{cells.map((v, i) => <tr key={i}>
                    <th scope="row">{i + 1}</th>
                    <td><Input aria-label={`${t('value')} ${i + 1}`} value={v}
                               onChange={e => setCells(cells.map((old, j) => i === j ? e.target.value : old))}/></td>
                    <td><Button type="text" aria-label={`${t('remove')} ${i + 1}`}
                                onClick={() => setCells(cells.filter((_, j) => i !== j))}>−</Button></td>
                </tr>)}</tbody>
            </table>
            <Button onClick={() => setCells([...cells, '0'])}>{t('addRow')}</Button></>}
        {error && <span role="alert">{error}</span>}<Button onClick={() => {
            try {
                apply(chartSchema.parse(materialize()));
                setError('')
            } catch {
                setError(t('invalidCell'))
            }
        }}>{t('apply')}</Button></div>
}
