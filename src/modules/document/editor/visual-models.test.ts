import {expect, it} from 'vitest'
import {chartParts, patchDatum, patchFirst, withSeries} from './chart-model'
import {flowSource, parseFlow} from './flowchart'
import type {ChartConfig} from '@/lib/markdown/contract'
it('surgically edits a chart title or datapoint without flattening series, axes, types or metadata', () => {
    const chart: ChartConfig = {
        version: 1,
        height: 320,
        caption: '增长',
        option: {
            title: [{text: 'A', left: 'center'}, {text: 'B'}],
            xAxis: [{type: 'category', data: ['A']}, {position: 'top'}],
            legend: {show: true},
            series: {
                type: 'bar',
                itemStyle: {color: 'red'},
                data: [{value: '001', name: 'item', extra: 42}, [2, 3], null],
            },
        },
    }
    const titled = patchFirst(chart, 'title', {text: '新'})
    expect(titled.option).toEqual({...chart.option, title: [{text: '新', left: 'center'}, {text: 'B'}]})
    const {
            series: [s],
        } = chartParts(titled),
        list = s.data as unknown[]
    const next = withSeries(titled, [{...s, data: [patchDatum(list[0], '002'), ...list.slice(1)]}])
    expect(next.option.series).toEqual({...s, data: [{value: '002', name: 'item', extra: 42}, [2, 3], null]})
    expect(chartParts(chart).title.text).toBe('A')
})
it('round trips supported graph shapes, unicode labels and connections, never approximates advanced diagrams', () => {
    const graph = parseFlow('graph TD\n A[开始] -->|条件| B{结束}\n B --> C(完成)')!
    expect(graph.nodes.map((n) => n.shape)).toEqual(['rect', 'diamond', 'rounded'])
    expect(parseFlow('graph TD; A[开始] -->|条件| B{结束} --> C(完成);')).toEqual(graph)
    graph.nodes[0].label = '中文 [x] "OK" | #'
    expect(parseFlow(flowSource(graph))).toEqual(graph)
    for (const source of [
        'sequenceDiagram\n A->>B: hi',
        'graph TD\n A ---> B',
        'flowchart LR\n subgraph group\n A --> B\n end',
        'flowchart LR\n A --> B\n classDef red fill:red',
    ])
        expect(parseFlow(source)).toBeNull()
})
