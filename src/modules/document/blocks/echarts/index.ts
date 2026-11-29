import { chartSchema, chartTypes, markdownPresets } from '@/lib/markdown/contract'

export { chartTypes }
export const chartPresets = Object.fromEntries(markdownPresets.filter(p => p.extension === 'echarts').map(p => [p.id, chartSchema.parse(JSON.parse(p.source.split('\n').slice(1, -1).join('\n')))]))
export const echarts = { label: 'ECharts', attrs: chartSchema, example: chartPresets.bar, content: '' } as const
