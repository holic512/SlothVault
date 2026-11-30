import {documentSchema, serializeDocument} from '@/modules/document/core'
import {HttpError} from '@/server/http/errors'

/** One shared write boundary for HTTP and MCP. Serialized JSON strings are not a write format. */
export function storedBody(value: unknown) {
    const parsed = documentSchema.safeParse(value)
    if (!parsed.success) throw new HttpError('Invalid document', 400, 400, {issues: parsed.error.issues})
    return serializeDocument(parsed.data)
}
