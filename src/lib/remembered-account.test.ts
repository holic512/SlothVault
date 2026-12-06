import {describe, expect, it, vi} from 'vitest'
import {
    readRememberedAccount,
    REMEMBERED_ACCOUNT_KEY,
    saveRememberedAccount
} from './remembered-account'

function memoryStorage() {
    const values = new Map<string, string>()
    const storage = {
        getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => {
            values.set(key, value)
        }, removeItem: (key: string) => {
            values.delete(key)
        }
    } as Storage
    return {values, storage, getStorage: () => storage}
}

describe('remembered identifiers', () => {
    it('persists only the identifier and restores it for a new form', () => {
        const {values, getStorage} = memoryStorage()
        saveRememberedAccount(' User@Example.test ', getStorage)
        expect(readRememberedAccount(getStorage)).toBe('User@Example.test')
        expect([...values.keys()]).toEqual([REMEMBERED_ACCOUNT_KEY])
    })
    it('clears the remembered key when unchecked', () => {
        const {storage, values, getStorage} = memoryStorage()
        storage.setItem(REMEMBERED_ACCOUNT_KEY, 'user')
        saveRememberedAccount(null, getStorage)
        expect(values.size).toBe(0)
        expect(readRememberedAccount(getStorage)).toBe('')
    })
    it('does not throw if storage access, writes, or removal are blocked', () => {
        const blocked = () => {
            throw new Error('SecurityError')
        }
        expect(readRememberedAccount(blocked)).toBe('')
        expect(() => saveRememberedAccount('user', blocked)).not.toThrow()
        const {storage, getStorage} = memoryStorage()
        vi.spyOn(storage, 'setItem').mockImplementation(() => {
            throw new Error('QuotaExceededError')
        })
        expect(() => saveRememberedAccount('user', getStorage)).not.toThrow()
        vi.spyOn(storage, 'removeItem').mockImplementation(() => {
            throw new Error('SecurityError')
        })
        expect(() => saveRememberedAccount(null, getStorage)).not.toThrow()
    })
})
