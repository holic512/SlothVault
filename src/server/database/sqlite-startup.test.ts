import {existsSync, rmdirSync} from 'node:fs'
import {dirname} from 'node:path'

import {afterEach, expect, it, vi} from 'vitest'

import {initializeNodeRuntime} from '@/instrumentation-node'
import {resetMasterKeyCacheForTests} from '@/server/config/master-key'
import {
    createPendingDatabaseConfiguration,
    readDatabaseConfiguration,
    resetDatabaseConfigurationCacheForTests,
    updateDatabaseConfigurationStatus,
    writeDatabaseConfiguration,
} from '@/server/database/config-store'
import {sqliteDatabaseFilePath} from '@/server/database/connection-url'
import {readRuntimeInstallationPublicStatus, resetRuntimeHealthCacheForTests} from '@/server/database/runtime-health'

afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    resetMasterKeyCacheForTests()
    resetDatabaseConfigurationCacheForTests()
    resetRuntimeHealthCacheForTests()
})

it('starts in maintenance if an installed SQLite data directory was removed', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'sqlite-startup-test-key')
    vi.stubEnv('SLOTHVAULT_AUTO_BOOTSTRAP', '')
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const databasePath = sqliteDatabaseFilePath()
    writeDatabaseConfiguration(createPendingDatabaseConfiguration({provider: 'sqlite', config: {}}))
    updateDatabaseConfigurationStatus('INSTALLED')
    rmdirSync(dirname(databasePath))

    await expect(initializeNodeRuntime()).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledWith('[startup]', expect.stringContaining('SQLite database file is missing'))
    expect(await readRuntimeInstallationPublicStatus()).toMatchObject({
        status: 'MAINTENANCE',
        provider: 'sqlite',
        error: expect.stringContaining('SQLite database file is missing'),
    })
    expect(readDatabaseConfiguration()?.status).toBe('INSTALLED')
    expect(existsSync(dirname(databasePath))).toBe(false)
})
