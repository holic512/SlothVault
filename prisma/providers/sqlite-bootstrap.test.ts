import {mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {PrismaBetterSqlite3} from '@prisma/adapter-better-sqlite3'
import Database from 'better-sqlite3'
import {describe, expect, it} from 'vitest'
import {PrismaClient} from '../../generated/prisma-sqlite/client'

const sqliteMigrations = readdirSync(resolve(process.cwd(), 'prisma/providers/sqlite/migrations'))
    .filter((name) => /^\d/.test(name))
    .sort()

describe('SQLite provider bootstrap', () => {
    it('applies the clean baseline migration and supports core models', async () => {
        const directory = mkdtempSync(join(tmpdir(), 'slothvault-sqlite-provider-'))
        const databasePath = join(directory, 'slothvault.db')
        const bootstrapDatabase = new Database(databasePath)
        let prisma: PrismaClient | undefined

        try {
            bootstrapDatabase.pragma('foreign_keys = ON')
            for (const migration of sqliteMigrations) {
                bootstrapDatabase.exec(
                    readFileSync(
                        resolve(process.cwd(), `prisma/providers/sqlite/migrations/${migration}/migration.sql`),
                        'utf8',
                    ),
                )
            }
            bootstrapDatabase.close()

            prisma = new PrismaClient({
                adapter: new PrismaBetterSqlite3({url: `file://${databasePath}`, timeout: 5_000}),
            })

            const first = await prisma.project.create({data: {projectName: 'first', weight: 0, status: 1}})
            const second = await prisma.project.create({data: {projectName: 'second', weight: 0, status: 1}})
            expect(first.id).toBe(1)
            expect(second.id).toBe(2)

            const article = await prisma.article.create({
                data: {title: 'Independent article', content: '{"type":"doc","version":1,"content":[]}'},
            })
            expect(article).toMatchObject({id: 1, status: 0, publishedAt: null, isDeleted: false, deletedAt: null})

            const level = await prisma.membershipLevel.create({
                data: {name: 'VIP', rank: 1, pricePoints: 10, validityDays: 30},
            })
            const member = await prisma.user.create({data: {username: 'member', password: 'hash'}})
            const wallet = await prisma.userWallet.create({
                data: {userId: member.id, address: '11111111111111111111111111111111'},
            })
            expect(wallet.id).toBe(1)
            const grant = await prisma.membershipGrant.create({
                data: {userId: member.id, membershipLevelId: level.id, source: 'ADMIN_GRANT'},
            })
            expect(grant.id).toBe(1)

            const admin = await prisma.user.create({data: {username: 'admin', password: 'hash', role: 'ADMIN'}})
            const version = await prisma.projectVersion.create({
                data: {projectId: first.id, version: 'v1', weight: 0, status: 0},
            })
            const evidence = await prisma.releaseCredential.create({
                data: {
                    projectVersionId: version.id,
                    issuerUserId: admin.id,
                    subjectType: 'PROJECT_VERSION',
                    subjectId: '90f98878-b654-4ad3-8f61-7b849ef03d49',
                    subjectHash: 'a'.repeat(64),
                    subjectManifestVersion: 4,
                    network: 'devnet',
                    signerAddress: '11111111111111111111111111111111',
                    memo: '{}',
                    slot: 2n ** 40n,
                },
            })
            expect(evidence.id).toBeTypeOf('number')
            expect(evidence.slot).toBe(2n ** 40n)
        } finally {
            await prisma?.$disconnect()
            if (bootstrapDatabase.open) bootstrapDatabase.close()
            rmSync(directory, {recursive: true, force: true})
        }
    })
})
