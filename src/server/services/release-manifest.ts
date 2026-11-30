/**
 * @file release-manifest.ts
 * @project SlothVault
 * @module Content Integrity
 * @description Builds v4 credentials from canonical documents and verifies historic v3 credentials against sealed Markdown.
 * @logic Hash exact primary bodies and their named hierarchy, then bind the aggregate to a publication name snapshot without exposing bodies or database identities.
 * @dependencies node:crypto, document core
 * @index_tags manifest,sha256,content,release,migration
 * @author holic512
 */
import {createHash} from 'node:crypto'
import {frozenMarkdownSource, hasDocumentContent, parseStoredDocument, serializeDocument} from '@/modules/document/core'

import {
    isReleaseManifestVersion,
    RELEASE_MANIFEST_VERSION,
    type ReleaseManifestVersion
} from '@/lib/release-manifest-version'

export {
    isReleaseManifestVersion, RELEASE_MANIFEST_VERSION, SUPPORTED_MANIFEST_VERSIONS, type ReleaseManifestVersion
} from '@/lib/release-manifest-version'

export type ReleaseIssue = {
    code: string
    entity: 'projectVersion' | 'project' | 'category' | 'note' | 'content' | 'release'
    entityId: string
    message: string
}

export type ReleaseManifest = {
    schema: ReleaseManifestVersion;
    projectName: string;
    version: string;
    contentHash: string
}

export function canonicalReleaseManifest(manifest: ReleaseManifest) {
    return JSON.stringify({
        schema: manifest.schema,
        projectName: manifest.projectName,
        version: manifest.version,
        contentHash: manifest.contentHash
    })
}

export function parseReleaseManifest(json: string | null, expectedSchema?: number | null): ReleaseManifest {
    if (!json) throw new Error('Publication manifest snapshot is missing')
    const value = JSON.parse(json) as ReleaseManifest
    if (!isReleaseManifestVersion(value.schema) || (expectedSchema !== undefined && value.schema !== expectedSchema) || typeof value.projectName !== 'string' || !value.projectName || typeof value.version !== 'string' || !value.version || typeof value.contentHash !== 'string' || !/^[a-f0-9]{64}$/.test(value.contentHash) || canonicalReleaseManifest(value) !== json) {
        throw new Error('Publication manifest snapshot is invalid or has a mismatched schema')
    }
    return value
}

export function releaseManifestHash(json: string) {
    return sha256(utf8(json))
}

export type ReleaseTreeSource = {
    id: number
    version: string
    description: string | null
    weight: number
    publishedAt: Date | null
    isDeleted: boolean
    project: { id: number; projectName: string; status: number; isDeleted: boolean }
    categories: Array<{
        id: number
        categoryName: string
        weight: number
        status: number
        isDeleted: boolean
        noteInfos: Array<{
            id: number
            noteTitle: string
            weight: number
            status: number
            isDeleted: boolean
            contents: Array<{
                id: number
                documentVersion: number
                content: string
                versionNote: string | null
                isPrimary: boolean
                status: number
                isDeleted: boolean
            }>
        }>
    }>
}

export type BuiltRelease = {
    manifest: ReleaseManifest | null
    bytes: Uint8Array | null
    hash: string | null
    issues: ReleaseIssue[]
}

function sha256(bytes: Uint8Array) {
    return createHash('sha256').update(bytes).digest('hex')
}

function utf8(value: string) {
    return Buffer.from(value, 'utf8')
}

function byteCompare(left: Uint8Array, right: Uint8Array) {
    return Buffer.compare(Buffer.from(left), Buffer.from(right))
}

export function issue(
    code: string,
    entity: ReleaseIssue['entity'],
    entityId: number | string,
    message: string,
): ReleaseIssue {
    return {code, entity, entityId: String(entityId), message}
}

export function issueCompare(left: ReleaseIssue, right: ReleaseIssue) {
    return (
        byteCompare(utf8(left.entity), utf8(right.entity)) ||
        byteCompare(utf8(left.entityId), utf8(right.entityId)) ||
        byteCompare(utf8(left.code), utf8(right.code)) ||
        byteCompare(utf8(left.message), utf8(right.message))
    )
}

/** Null means a valid but empty primary body. Malformed or unsealed bodies cannot be signed. */
export function releaseBodyDigest(body: { content: string; documentVersion: number }, schema: ReleaseManifestVersion) {
    if (body.documentVersion !== 1) throw new Error('Unsupported document version')
    const doc = parseStoredDocument(body.content)
    if (schema === 3) {
        const markdown = frozenMarkdownSource(doc)
        if (markdown === null) throw new Error('Published v3 body is not sealed Markdown')
        return markdown.trim() ? releaseManifestHash(markdown) : null
    }
    return hasDocumentContent(doc) ? releaseManifestHash(serializeDocument(doc)) : null
}

export function buildReleaseManifest(
    source: ReleaseTreeSource,
    projectNameSnapshot = source.project.projectName,
    schema: ReleaseManifestVersion = RELEASE_MANIFEST_VERSION,
): BuiltRelease {
    const issues: ReleaseIssue[] = []
    const enabledCategories = source.categories.filter(
        (category) => !category.isDeleted && category.status === 1,
    )
    if (enabledCategories.length === 0) {
        issues.push(
            issue(
                'NO_ENABLED_CATEGORY',
                'projectVersion',
                source.id,
                'At least one enabled category is required',
            ),
        )
    }

    const categories = enabledCategories.map((category) => {
        const enabledNotes = category.noteInfos.filter(
            (note) => !note.isDeleted && note.status === 1,
        )
        if (enabledNotes.length === 0) {
            issues.push(
                issue(
                    'CATEGORY_NO_ENABLED_NOTE',
                    'category',
                    category.id,
                    'Enabled category must contain at least one enabled note',
                ),
            )
        }

        const notes = enabledNotes.flatMap((note) => {
            const primaryContents = note.contents.filter(
                (content) => !content.isDeleted && content.isPrimary,
            )
            if (primaryContents.length !== 1) {
                issues.push(
                    issue(
                        'NOTE_PRIMARY_COUNT',
                        'note',
                        note.id,
                        'Enabled note must have exactly one undeleted primary content',
                    ),
                )
                return []
            }

            const content = primaryContents[0]
            if (content.status !== 1) {
                issues.push(
                    issue(
                        'NOTE_PRIMARY_DISABLED',
                        'content',
                        content.id,
                        'Primary content must be enabled',
                    ),
                )
            }
            try {
                const hash = releaseBodyDigest(content, schema)
                if (hash !== null) return [{title: note.noteTitle, hash}]
                issues.push(issue('NOTE_PRIMARY_EMPTY', 'content', content.id, 'Primary content must not be blank'))
            } catch {
                issues.push(issue('NOTE_PRIMARY_INVALID', 'content', content.id, 'Primary content does not match the publication format'))
            }
            return []
        })

        notes.sort((left, right) => byteCompare(utf8(left.title), utf8(right.title)) || byteCompare(utf8(left.hash), utf8(right.hash)))
        return {name: category.categoryName, notes}
    })

    issues.sort(issueCompare)
    if (issues.length > 0) return {manifest: null, bytes: null, hash: null, issues}

    categories.sort((left, right) => byteCompare(utf8(left.name), utf8(right.name)) || byteCompare(utf8(JSON.stringify(left.notes)), utf8(JSON.stringify(right.notes))))
    const contentHash = sha256(utf8(JSON.stringify({schema, categories})))
    const manifest: ReleaseManifest = {
        schema,
        projectName: projectNameSnapshot,
        version: source.version,
        contentHash,
    }
    const bytes = utf8(canonicalReleaseManifest(manifest))
    return {manifest, bytes, hash: sha256(bytes), issues: []}
}
