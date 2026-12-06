import {execFile} from 'node:child_process'
import {createHash, randomBytes} from 'node:crypto'
import {readdir, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {promisify} from 'node:util'
import mariadb from 'mariadb'
import {describe, expect, it} from 'vitest'
import {INITIAL_MIGRATION_NAME} from '@/server/database/schema-version'

const databaseUrl = process.env.SLOTHVAULT_PLUGIN_TEST_MYSQL_URL
const run = promisify(execFile)

describe.skipIf(!databaseUrl)('native MySQL migration deployment', () => {
    it('deploys the clean baseline migration and remains idempotent across repeated startups', async () => {
        const url = new URL(databaseUrl!)
        if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('Migration fixtures require a dedicated local test server')
        const database = `sv_plugin_test_${randomBytes(8).toString('hex')}`
        const connection = {
            host: url.hostname,
            port: Number(url.port || 3306),
            user: decodeURIComponent(url.username),
            password: decodeURIComponent(url.password),
            allowPublicKeyRetrieval: true,
        }
        const admin = await mariadb.createConnection(connection)
        const deploy = async () => {
            url.pathname = `/${database}`
            try {
                await run(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema', 'prisma/providers/mysql/schema.prisma'], {
                    cwd: process.cwd(),
                    timeout: 60_000,
                    maxBuffer: 2 * 1024 * 1024,
                    env: {
                        ...process.env,
                        NODE_ENV: 'production',
                        SLOTHVAULT_PRISMA_PROVIDER: 'mysql',
                        SLOTHVAULT_PRISMA_DATABASE_URL: url.toString(),
                    },
                })
            } catch (error) {
                const result = error as { stderr?: string; stdout?: string }
                throw new Error(`${result.stdout ?? ''}\n${result.stderr ?? ''}`.replaceAll(url.toString(), '[TEST_DATABASE_URL]').replaceAll(connection.password, '[TEST_PASSWORD]'))
            }
        }
        let client: Awaited<ReturnType<typeof mariadb.createConnection>> | undefined
        try {
            await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
            await deploy()
            client = await mariadb.createConnection({...connection, database})
            const history = await client.query('SELECT migration_name, checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name')
            const migrationsRoot = join(process.cwd(), 'prisma/providers/mysql/migrations')
            const migrations = (await readdir(migrationsRoot, {withFileTypes: true})).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
            expect(migrations).toEqual([INITIAL_MIGRATION_NAME])
            const expectedHistory = await Promise.all(migrations.map(async migration => ({
                migration_name: migration,
                checksum: createHash('sha256').update(await readFile(join(migrationsRoot, migration, 'migration.sql'))).digest('hex'),
            })))
            expect([...history]).toEqual(expectedHistory)
            await client.query('CREATE TABLE migration_data_probe (id INTEGER PRIMARY KEY, value VARCHAR(30))')
            await client.query("INSERT INTO migration_data_probe VALUES (1, 'preserved')")
            await deploy()
            const current = await client.query('SELECT migration_name, checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name')
            expect([...current]).toEqual([...history])
            expect((await client.query('SELECT value FROM migration_data_probe WHERE id = 1'))[0].value).toBe('preserved')
        } finally {
            await client?.end()
            await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
            await admin.end()
        }
    }, 120_000)
})
