import {directiveSchemas} from '@/lib/markdown/contract'

export const callout = {
    label: 'Callout',
    attrs: directiveSchemas.callout,
    example: {tone: 'note'},
    content: 'block+'
} as const
