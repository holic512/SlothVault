import {createHash, randomUUID} from 'node:crypto'
import {readdirSync, readFileSync} from 'node:fs'
import Database from 'better-sqlite3'
import {expect, it} from 'vitest'
import {ensureAppDataDirectories} from '@/server/config/app-data'
import {emptyDocument, legacyDocument, serializeDocument} from '@/modules/document/core'
import {fromMarkdown} from '@/modules/document/interop/markdown'
import {sqliteDatabaseFilePath} from './connection-url'
import {createPendingDatabaseConfiguration, writeDatabaseConfiguration} from './config-store'
import {initializeEmptyDatabase} from './installer'
import {upgradeConfiguredDatabaseSchema} from './migrations'
import {CURRENT_SCHEMA_REVISION} from './schema-version'

const migration = '20261129000000_native_document_bodies'
const connection = {provider: 'sqlite', config: {}} as const
const tables = ['blog_article', 'collections_project_home', 'system_homepage', 'docs_note_content']
const sha = (value: string) => createHash('sha256').update(value).digest('hex')

it.each(['sqlite', 'mysql', 'postgresql'])('%s marks old rows separately from new writes in all four tables', provider => {
    const root = `prisma/providers/${provider}`,
        sql = readFileSync(`${root}/migrations/${migration}/migration.sql`, 'utf8').replaceAll('`', '').replaceAll('"', '')
    expect(readFileSync(`${root}/schema.prisma`, 'utf8').match(/documentVersion\s+Int\s+@default\(1\) @map\("document_version"\)/g)).toHaveLength(4)
    for (const table of tables) expect(sql).toContain(`ALTER TABLE ${table} ADD COLUMN document_version INTEGER NOT NULL DEFAULT 1;\nUPDATE ${table} SET document_version = 0;`)
})

it('resumes an interrupted SQLite upgrade, preserving exact v3 bytes, IDs, timestamps and release fields', {timeout: 120_000}, async () => {
    // Vitest assigns each suite its own temporary APP_DATA_PATH.
    ensureAppDataDirectories()
    const file = sqliteDatabaseFilePath()
    let db = new Database(file)
    const markdown = '# e\u0301\r\n\r\n[Guide](/old)  \r\n', looksNative = serializeDocument(emptyDocument())
    const manifest = JSON.stringify({
        schema: 3,
        projectName: 'Old project',
        version: '1',
        contentHash: sha(JSON.stringify({
            schema: 3,
            categories: [{name: 'Guide', notes: [{title: 'Note', hash: sha(markdown)}]}]
        }))
    })
    const release = randomUUID(), published = new Date('2026-10-30T00:00:00.000Z').toISOString()
    db.exec(`CREATE TABLE _prisma_migrations (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, finished_at DATETIME, migration_name TEXT NOT NULL, logs TEXT, rolled_back_at DATETIME, started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, applied_steps_count INTEGER NOT NULL DEFAULT 0)`)
    try {
        for (const name of readdirSync('prisma/providers/sqlite/migrations').filter(n => /^\d/.test(n) && n < migration).sort()) {
            const sql = readFileSync(`prisma/providers/sqlite/migrations/${name}/migration.sql`, 'utf8')
            db.exec(sql)
            db.prepare('INSERT INTO _prisma_migrations (id, checksum, migration_name, finished_at, applied_steps_count) VALUES (?,?,?,CURRENT_TIMESTAMP,1)').run(randomUUID(), sha(sql), name)
        }
        db.prepare("INSERT INTO system_installation (id,provider,status,schema_revision,installation_id) VALUES (1,'sqlite','INSTALLED',23,?)").run(randomUUID())
        db.prepare("INSERT INTO collections_project (id,public_id,project_name,weight,status) VALUES (1,?,'Project',0,1)").run(randomUUID())
        db.prepare("INSERT INTO collections_project_version (id,public_id,project_id,version,weight,status,published_at,release_id,manifest_version,release_hash,release_manifest_json) VALUES (1,?,1,'1',0,1,?,?,3,?,?)").run(randomUUID(), published, release, sha(manifest), manifest)
        db.prepare("INSERT INTO collections_project_version (id,public_id,project_id,version,weight,status) VALUES (2,?,1,'draft',0,0)").run(randomUUID())
        for (const id of [1, 2]) {
            db.prepare("INSERT INTO collections_category (id, project_version_id,category_name,weight,status) VALUES (?,?,'Guide',0,1)").run(id, id)
            db.prepare("INSERT INTO docs_note_info (id,public_id,category_id,note_title,weight,status) VALUES (?,?,?,'Note',0,1)").run(id, randomUUID(), id)
        }
        const note = db.prepare('INSERT INTO docs_note_content (id,note_info_id,content,status,is_primary,is_deleted,updated_at) VALUES (?,?,?,?,?,?,?)')
        note.run(1, 1, markdown, 1, 1, 0, published)
        note.run(2, 1, looksNative, 0, 0, 1, published)
        note.run(3, 2, '# Editable', 1, 1, 0, published)
        db.prepare('INSERT INTO collections_project_home (project_id,content) VALUES (1,?)').run(looksNative)
        db.prepare('INSERT INTO system_homepage (content) VALUES (?)').run('')
        const article = db.prepare("INSERT INTO blog_article (id,public_id,title,content,updated_at) VALUES (?,?,'Article',?,?)")
        for (let id = 1; id <= 35; id++) article.run(id, randomUUID(), id === 35 ? 'x'.repeat(500_001) : `# ${id}`, published)
        db.close() // Prisma migrate deploy takes an exclusive SQLite lock.
        await expect(upgradeConfiguredDatabaseSchema(connection)).rejects.toThrow('Unable to migrate article 35')
        db = new Database(file)
        expect(db.prepare('SELECT schema_revision FROM system_installation').pluck().get()).toBe(23)
        expect(db.prepare('SELECT count(*) FROM blog_article WHERE document_version=1').pluck().get()).toBe(34)
        expect(db.prepare('SELECT document_version FROM blog_article WHERE id=35').pluck().get()).toBe(0)
        db.prepare('UPDATE blog_article SET content=? WHERE id=35').run('# Repaired')
        db.close()
        await upgradeConfiguredDatabaseSchema(connection)
        await upgradeConfiguredDatabaseSchema(connection)
        db = new Database(file)
        expect(db.prepare('SELECT schema_revision FROM system_installation').pluck().get()).toBe(CURRENT_SCHEMA_REVISION)
        expect(db.prepare('SELECT id,content,document_version,updated_at FROM docs_note_content ORDER BY id').all()).toEqual([
            [1, serializeDocument(legacyDocument(markdown))], [2, serializeDocument(legacyDocument(looksNative))], [3, serializeDocument(fromMarkdown('# Editable'))],
        ].map(([id, content]) => ({id, content, document_version: 1, updated_at: published})))
        expect(db.prepare('SELECT content FROM collections_project_home').pluck().get()).toBe(serializeDocument(fromMarkdown(looksNative)))
        expect(db.prepare('SELECT content FROM system_homepage').pluck().get()).toBe(serializeDocument(emptyDocument()))
        expect(db.prepare('SELECT content FROM blog_article WHERE id=1').pluck().get()).toBe(serializeDocument(fromMarkdown('# 1')))
        for (const table of tables) expect(db.prepare(`SELECT COUNT(*) FROM ${table} WHERE document_version<>1`).pluck().get()).toBe(0)
        expect(db.prepare('SELECT published_at,release_id,release_hash,release_manifest_json,manifest_version FROM collections_project_version WHERE id=1').get()).toEqual({
            published_at: published,
            release_id: release,
            release_hash: sha(manifest),
            release_manifest_json: manifest,
            manifest_version: 3
        })
        // The installer resumes a SCHEMA_READY installation through its own entry point.
        db.exec("UPDATE system_installation SET schema_revision=23,status='SCHEMA_READY'; UPDATE system_homepage SET document_version=0,content='# Pending'")
        writeDatabaseConfiguration(createPendingDatabaseConfiguration(connection))
        db.close()
        await expect(initializeEmptyDatabase(connection)).resolves.toMatchObject({status: 'SCHEMA_READY'})
        db = new Database(file)
        expect(db.prepare('SELECT document_version,content FROM system_homepage').get()).toEqual({
            document_version: 1,
            content: serializeDocument(fromMarkdown('# Pending'))
        })
        expect(db.prepare('SELECT schema_revision FROM system_installation').pluck().get()).toBe(CURRENT_SCHEMA_REVISION)
        expect(db.pragma('foreign_key_check')).toEqual([])
    } finally {
        if (db.open) db.close()
    }
})
