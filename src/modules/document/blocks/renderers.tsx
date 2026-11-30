'use client'
/**
 * @file renderers.tsx
 * @project SlothVault
 * @module Document effect bindings
 * @description Bind registered JSON objects to trusted React views for both the reader and the editor.
 * @logic Keep React out of the server-side catalog; the exhaustive map requires a view for each new effect.
 * @dependencies Document registry, existing accessible Markdown extension views
 * @index_tags document,bindings,echarts,mermaid
 * @author holic512
 */
import {type ComponentType, memo, type ReactNode, useMemo} from 'react'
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
    callout: ({attrs, children}: Props) => <ContainerBlock name="callout"
                                                           attributes={JSON.stringify(attrs)}>{children}</ContainerBlock>,
    details: ({attrs, children}: Props) => <ContainerBlock name="details"
                                                           attributes={JSON.stringify(attrs)}>{children}</ContainerBlock>,
} satisfies Record<EffectId, ComponentType<Props>>

export function EffectView({type, ...props}: Props & { type: EffectId }) {
    const View = views[type]
    return <View {...props} />
}
