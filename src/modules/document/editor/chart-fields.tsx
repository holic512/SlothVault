'use client'
import {Button, Input, InputNumber, Select} from 'antd'
import {Minus, Plus} from 'lucide-react'
import {useTranslations} from 'next-intl'
import {useState} from 'react'
import type {ChartConfig} from '@/lib/markdown/contract'
import {chartPresets} from '../blocks/echarts'
import {chartParts, datumValue, items, patchDatum, patchFirst, record, setItem, withSeries} from './chart-model'

export function ChartFields({value, change}: {value: ChartConfig; change: (v: ChartConfig) => void}) {
    const t = useTranslations('DocumentTools'),
        preset = useTranslations('MarkdownExtensions.presets')
    const [index, setIndex] = useState(0),
        {series, axis, title} = chartParts(value)
    const selected = Math.min(index, Math.max(0, series.length - 1)),
        entry = series[selected],
        data = items(entry?.data),
        categories = items(axis.data)
    const patch = (fields: Record<string, unknown>) =>
        change(
            withSeries(
                value,
                series.map((s, i) => (i === selected ? {...s, ...fields} : s)),
            ),
        )
    const updateCell = (row: number, v: unknown) => patch({data: setItem(data, row, patchDatum(data[row], v))})
    const scalar = (v: unknown, label: string, update: (v: unknown) => void) =>
        typeof v === 'number' ? (
            <InputNumber
                aria-label={label}
                value={v}
                onChange={(n) => {
                    if (n !== null) update(n)
                }}
            />
        ) : typeof v === 'string' ? (
            <Input aria-label={label} value={v} onChange={(e) => update(e.target.value)} />
        ) : (
            <span title={t('preserved')}>{v === null ? 'null' : t('preserved')}</span>
        )
    return (
        <div className="document-form">
            <label>
                {t('template')}
                <Select
                    aria-label={t('template')}
                    placeholder={t('selectTemplate')}
                    value={null}
                    options={Object.keys(chartPresets).map((id) => ({value: id, label: preset(id)}))}
                    onChange={(id) => {
                        change(chartPresets[String(id)])
                        setIndex(0)
                    }}
                />
            </label>
            <label>
                {t('title')}
                <Input
                    value={String(title.text ?? '')}
                    onChange={(e) => change(patchFirst(value, 'title', {text: e.target.value}))}
                />
            </label>
            <div className="document-form-pair">
                <label>
                    {t('caption')}
                    <Input value={value.caption} onChange={(e) => change({...value, caption: e.target.value})} />
                </label>
                <label>
                    {t('height')}
                    <InputNumber
                        min={240}
                        max={800}
                        value={value.height}
                        onChange={(n) => n && change({...value, height: n})}
                    />
                </label>
            </div>
            {Array.isArray(axis.data) && (
                <fieldset>
                    <legend>{t('categories')}</legend>
                    <div className="document-data-row">
                        {categories.map((v, i) => (
                            <span key={i}>
                                {scalar(datumValue(v), `${t('categories')} ${i + 1}`, (next) =>
                                    change(
                                        patchFirst(value, 'xAxis', {
                                            data: setItem(categories, i, patchDatum(v, next)),
                                        }),
                                    ),
                                )}
                            </span>
                        ))}
                    </div>
                    <Button
                        size="small"
                        type="text"
                        icon={<Plus size={14} />}
                        onClick={() =>
                            change(patchFirst(value, 'xAxis', {data: [...categories, String(categories.length + 1)]}))
                        }
                    >
                        {t('category')}
                    </Button>
                    <Button
                        size="small"
                        type="text"
                        disabled={!categories.length}
                        icon={<Minus size={14} />}
                        onClick={() => change(patchFirst(value, 'xAxis', {data: categories.slice(0, -1)}))}
                    >
                        {t('removeLastCategory')}
                    </Button>
                </fieldset>
            )}
            <fieldset>
                <legend>{t('series')}</legend>
                <div className="document-form-pair">
                    <Select
                        aria-label={t('series')}
                        value={entry ? selected : undefined}
                        options={series.map((s, i) => ({
                            value: i,
                            label: String(s.name || `${t('series')} ${i + 1}`),
                        }))}
                        onChange={setIndex}
                    />
                    <Button
                        size="small"
                        type="text"
                        disabled={series.length >= 10}
                        icon={<Plus size={14} />}
                        onClick={() => {
                            change(
                                withSeries(value, [
                                    ...series,
                                    {
                                        type: 'bar',
                                        name: `${t('series')} ${series.length + 1}`,
                                        data: categories.map(() => 0),
                                    },
                                ]),
                            )
                            setIndex(series.length)
                        }}
                    >
                        {t('series')}
                    </Button>
                    <Button
                        size="small"
                        type="text"
                        disabled={series.length < 2}
                        icon={<Minus size={14} />}
                        onClick={() => {
                            change(
                                withSeries(
                                    value,
                                    series.filter((_, i) => i !== selected),
                                ),
                            )
                            setIndex(Math.max(0, selected - 1))
                        }}
                    >
                        {t('removeSeries')}
                    </Button>
                </div>
                {entry && (
                    <>
                        <label>
                            {t('seriesName')}
                            <Input value={String(entry.name ?? '')} onChange={(e) => patch({name: e.target.value})} />
                        </label>
                        <table>
                            <caption>{t('data')}</caption>
                            <tbody>
                                {data.map((d, i) => {
                                    const v = datumValue(d),
                                        label = `${t('value')} ${i + 1}`
                                    return (
                                        <tr key={i}>
                                            <th scope="row">
                                                {typeof record(d).name === 'string' ? (
                                                    <Input
                                                        aria-label={`${t('category')} ${i + 1}`}
                                                        value={String(record(d).name)}
                                                        onChange={(e) =>
                                                            patch({
                                                                data: setItem(data, i, {
                                                                    ...record(d),
                                                                    name: e.target.value,
                                                                }),
                                                            })
                                                        }
                                                    />
                                                ) : (
                                                    String(datumValue(categories[i]) ?? i + 1)
                                                )}
                                            </th>
                                            <td>
                                                {Array.isArray(v)
                                                    ? v.map((part, j) => (
                                                          <span key={j}>
                                                              {scalar(part, `${label}.${j + 1}`, (next) =>
                                                                  updateCell(i, setItem(v, j, next)),
                                                              )}
                                                          </span>
                                                      ))
                                                    : scalar(v, label, (next) => updateCell(i, next))}
                                            </td>
                                            <td>
                                                <Button
                                                    size="small"
                                                    type="text"
                                                    aria-label={`${t('remove')} ${i + 1}`}
                                                    icon={<Minus size={14} />}
                                                    onClick={() => patch({data: data.filter((_, j) => j !== i)})}
                                                />
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                        <Button
                            type="text"
                            size="small"
                            icon={<Plus size={14} />}
                            onClick={() => patch({data: [...data, 0]})}
                        >
                            {t('addRow')}
                        </Button>
                    </>
                )}
            </fieldset>
        </div>
    )
}
