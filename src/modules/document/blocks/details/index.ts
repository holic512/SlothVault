import {directiveSchemas} from '@/lib/markdown/contract'

export const details = {
    label: 'Details',
    attrs: directiveSchemas.details,
    example: {title: 'Details'},
    content: 'block+'
} as const
