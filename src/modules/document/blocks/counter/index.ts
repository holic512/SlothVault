import {counterSchema} from '@/lib/markdown/contract'

export const counter = {
    label: 'Counter',
    attrs: counterSchema,
    example: counterSchema.parse({version: 1, title: 'Total', to: 100}),
    content: ''
} as const
