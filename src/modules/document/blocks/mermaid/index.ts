import {z} from 'zod'

export const mermaid = {
    label: 'Mermaid',
    attrs: z.strictObject({source: z.string().max(50_000)}),
    example: {source: 'flowchart LR\n  A --> B'},
    content: ''
} as const
