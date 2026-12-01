import type {ChartConfig} from '@/lib/markdown/contract'

type Fields = Record<string, unknown>
export const record = (v: unknown): Fields =>
    v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Fields) : {}
export const items = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
export const first = (v: unknown) => record(Array.isArray(v) ? v[0] : v)
export const setItem = (a: unknown[], i: number, value: unknown) => Object.assign([...a], {[i]: value})
export function chartParts(chart: ChartConfig) {
    const {series, xAxis, title} = chart.option
    return {
        series: (Array.isArray(series) ? series : series ? [series] : []).map(record),
        axis: first(xAxis),
        title: first(title),
    }
}
// ECharts accepts both an object and an array here. Never normalize unrelated axes, titles or series.
export function patchFirst(chart: ChartConfig, key: 'title' | 'xAxis', patch: Fields): ChartConfig {
    const old = chart.option[key],
        next = {...first(old), ...patch}
    return {...chart, option: {...chart.option, [key]: Array.isArray(old) ? setItem(old, 0, next) : next}}
}
export function withSeries(chart: ChartConfig, list: Fields[]): ChartConfig {
    return {
        ...chart,
        option: {...chart.option, series: !Array.isArray(chart.option.series) && list.length === 1 ? list[0] : list},
    }
}
export function datumValue(old: unknown): unknown {
    return old !== null && typeof old === 'object' && !Array.isArray(old) ? record(old).value : old
}
export function patchDatum(old: unknown, value: unknown) {
    return old !== null && typeof old === 'object' && !Array.isArray(old) ? {...record(old), value} : value
}
