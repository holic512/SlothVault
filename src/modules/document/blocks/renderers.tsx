'use client'
/**
 * @file renderers.tsx
 * @project SlothVault
 * @module Document effect bindings
 * @description Bind registered JSON objects to trusted React views for both the reader and the editor.
 * @logic Keep React out of the server-side catalog; leaf previews and native layout containers use the existing readers.
 * @dependencies Document registry, existing accessible Markdown extension views
 * @index_tags document,bindings,echarts,mermaid
 * @author holic512
 */
import {memo, type ReactNode, useMemo} from 'react'
import {ChartBlock, ContainerBlock, CounterBlock} from '@/components/markdown/extension-blocks'
import {MermaidDiagram} from '@/components/markdown/mermaid-diagram'
import {type Attrs, type EffectId, effects} from '../core'

type Props = { attrs: Attrs; children?: ReactNode }
const views = {
    echarts: memo(function Chart({attrs}: Props) {
        const config = useMemo(() => effects.echarts.attrs.parse(attrs), [attrs])
        return <ChartBlock config={config} source={JSON.stringify(attrs, null, 2)}/>
    }),
    counter: ({attrs}: Props) => <CounterBlock config={effects.counter.attrs.parse(attrs)}/>,
    mermaid: ({attrs}: Props) => <MermaidDiagram source={String(attrs.source)}/>,
}

export function EffectView({type, ...props}: Props & {type: EffectId}) {
    if (type === 'mermaid' || type === 'counter' || type === 'echarts') {
        const View = views[type]
        return <View {...props}/>
    }
    return <ContainerBlock name={type} attributes={JSON.stringify(props.attrs)}>{props.children}</ContainerBlock>
}
