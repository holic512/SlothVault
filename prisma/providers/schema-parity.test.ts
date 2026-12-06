import {readdirSync, readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {describe, expect, it} from 'vitest'

const providers = ['postgresql', 'mysql', 'sqlite'] as const
const BASELINE_MIGRATION = '20261207000000_initial'

const expectedTables = {
    Session: 'auth_session',
    User: 'auth_user',
    UserWallet: 'auth_user_wallet',
    UserDeletionRecord: 'auth_user_deletion_record',
    McpApiKey: 'mcp_api_key',
    PointTransaction: 'points_transaction',
    PluginInstallation: 'plugin_installation',
    PluginPackage: 'plugin_package',
    PluginOwnedTable: 'plugin_owned_table',
    PluginMigration: 'plugin_migration',
    PluginOperation: 'plugin_operation',
    PluginTask: 'plugin_task',
    PluginPointReceipt: 'plugin_point_receipt',
    Article: 'blog_article',
    MembershipLevel: 'membership_level',
    MembershipGrant: 'membership_grant',
    ArticleMembership: 'article_membership',
    ProjectReadMembership: 'project_read_membership',
    ProjectDownloadMembership: 'project_download_membership',
    FileReference: 'files_file_reference',
    Project: 'collections_project',
    ProjectMenu: 'collections_project_menu',
    ProjectHome: 'collections_project_home',
    ProjectVersion: 'collections_project_version',
    Category: 'collections_category',
    NoteInfo: 'docs_note_info',
    NoteContent: 'docs_note_content',
    FileManagement: 'files_file_management',
    SystemConfig: 'system_config',
    SystemHomepage: 'system_homepage',
    SystemInstallation: 'system_installation',
    ReleaseCredential: 'release_credential',
    ReleaseCredentialAttempt: 'release_credential_attempt',
} as const

function readSchema(provider: (typeof providers)[number]) {
    return readFileSync(resolve(process.cwd(), `prisma/providers/${provider}/schema.prisma`), 'utf8')
}

function modelBlocks(schema: string) {
    return new Map(
        [...schema.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)].map((match) => [
            match[1],
            match[2]
                .replace(/@db\.\w+(?:\([^)]*\))?/g, '')
                .replace(/\s+/g, ' ')
                .trim(),
        ]),
    )
}

describe('provider schema parity', () => {
    it('keeps the same logical Prisma models and fields for every provider', () => {
        const reference = modelBlocks(readSchema('postgresql'))

        expect([...reference.keys()].sort()).toEqual(Object.keys(expectedTables).sort())
        expect(modelBlocks(readSchema('mysql'))).toEqual(reference)
        expect(modelBlocks(readSchema('sqlite'))).toEqual(reference)
    })

    it.each(providers)('%s uses flat domain-prefixed table names and a single baseline migration', (provider) => {
        const schema = readSchema(provider)
        const models = modelBlocks(schema)

        expect(schema).not.toContain('@@schema(')
        for (const [model, table] of Object.entries(expectedTables)) {
            expect(models.get(model)).toContain(`@@map("${table}")`)
        }

        const migrations = readdirSync(resolve(process.cwd(), `prisma/providers/${provider}/migrations`))
            .filter((name) => /^\d/.test(name))
            .sort()
        expect(migrations).toEqual([BASELINE_MIGRATION])
    })

    it.each(providers)('%s excludes retired tables and legacy compatibility columns', (provider) => {
        const schema = readSchema(provider)
        const models = modelBlocks(schema)

        for (const retired of ['GiftCard', 'GiftCardBatch', 'KnowledgePackage', 'KnowledgeArticle', 'Contract', 'Commission']) {
            expect(models.has(retired)).toBe(false)
        }
        expect(schema).not.toContain('legacy_url_id')
        expect(schema).not.toContain('document_version')
        expect(schema).not.toContain('required_membership_level_id')
        expect(schema).not.toContain('require_auth')
        expect(models.get('User')).not.toContain('walletAddress')
        expect(models.get('Session')).toContain('id String @id userId Int')
        expect(models.get('User')).toContain('wallets UserWallet[]')
        expect(models.get('Article')).toContain('allowedMemberships ArticleMembership[]')
        expect(models.get('Project')).toContain('readAccessMode String @default("PUBLIC")')
        expect(models.get('ProjectVersion')).toContain('manifestVersion Int? @map("manifest_version")')
        expect(models.has('SystemInstallation')).toBe(true)
    })

    it('wraps MySQL TEXT/LONGTEXT/BLOB/JSON defaults as expressions for MySQL 8.4 compatibility', () => {
        const mysqlMigration = readFileSync(
            resolve(process.cwd(), `prisma/providers/mysql/migrations/${BASELINE_MIGRATION}/migration.sql`),
            'utf8',
        )
        const literalTextDefaults = mysqlMigration
            .split('\n')
            .filter((line) => /\b(?:TINY|MEDIUM|LONG)?(?:TEXT|BLOB)\b|\bJSON\b/i.test(line) && /\bDEFAULT\s+['"]/.test(line))
        expect(literalTextDefaults).toEqual([])
    })
})
