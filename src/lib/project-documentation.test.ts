import {parseStoredDocument, serializeDocument} from '@/modules/document/core'
import {documentLinks} from '@/modules/document/interop/links'
import {fromMarkdown} from '@/modules/document/interop/markdown'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {
    applyDocumentationDraftSchema,
    changelogContainsVersion,
    remapDocumentationLinks,
    sourceBaselineSchema,
} from './project-documentation'

afterEach(() => vi.unstubAllEnvs())
describe('documentation contracts', () => {
    it('rejects credentials in repository identities and path traversal', () => {
        expect(sourceBaselineSchema.safeParse({
            repositoryIdentity: 'https://account:secret@host/repo',
            version: '1.0.0',
            commit: 'a'.repeat(40),
        }).success).toBe(false)
        expect(applyDocumentationDraftSchema.safeParse({
            projectVersionId: '1',
            expectedRevision: 0,
            changes: [{type: 'note', key: 'x', sourcePaths: ['../secret']}],
        }).success).toBe(false)
    })
    it('matches exact changelog entries outside examples or comments', () => {
        expect(changelogContainsVersion('# 日志\n## 1.0.0（日期）', '1.0.0')).toBe(true)
        expect(changelogContainsVersion('# 日志\n## [v1.0.0](https://example.invalid)', '1.0.0')).toBe(true)
        expect(changelogContainsVersion('## 1.0.01', '1.0.0')).toBe(false)
        expect(changelogContainsVersion('```markdown\n## 1.0.0\n```\n<!--\n## 1.0.0\n-->', '1.0.0')).toBe(false)
    })
    it('remaps preview links without rewriting examples or other instances', () => {
        const link = '[Guide](/preview/project/1/v/2/docs/3)'
        const source = `${link}\n\n\`${link}\`\n\n\`\`\`markdown\n${link}\n\`\`\`\n\n[Other](https://example.invalid/preview/project/1/v/2/docs/3)`
        const remapped = parseStoredDocument(remapDocumentationLinks(serializeDocument(fromMarkdown(source)), 1, 2, 5, new Map([[3, 7]])))
        expect(documentLinks(remapped).urls).toEqual([
            '/preview/project/1/v/5/docs/7',
            'https://example.invalid/preview/project/1/v/2/docs/3',
        ])
    })
    it('remaps public route mappings and same-origin absolute links while preserving suffixes', () => {
        vi.stubEnv('NEXT_PUBLIC_SITE_ORIGIN', 'https://vault.example')
        const source = '[Local](/project/p-pub/v/v-pub/docs/n-pub?tab=1#top) [Full](https://vault.example/project/p-pub/v/v-pub/docs/n-pub#end) [Ext](https://other.example/project/p-pub/v/v-pub/docs/n-pub)'
        const remapped = parseStoredDocument(
            remapDocumentationLinks(
                serializeDocument(fromMarkdown(source)),
                1,
                2,
                5,
                new Map([[3, 7]]),
                new Map([['/project/p-pub/v/v-pub/docs/n-pub', '/project/public-clone']]),
            ),
        )
        expect(documentLinks(remapped).urls).toEqual([
            '/project/public-clone?tab=1#top',
            '/project/public-clone#end',
            'https://other.example/project/p-pub/v/v-pub/docs/n-pub',
        ])
    })
})
