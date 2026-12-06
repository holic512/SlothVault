/**
 * @file remembered-account.ts
 * @project SlothVault
 * @module Remembered Login Identifier
 * @description Stores only an explicitly remembered username or email.
 * @logic Treat unavailable browser storage as optional and never persist credentials or session preferences.
 * @dependencies browser localStorage
 * @index_tags login,privacy,storage
 * @author holic512
 */
export const REMEMBERED_ACCOUNT_KEY = 'sv_remembered_identifier'

function storage() {
    return window.localStorage
}

export function readRememberedAccount(getStorage: () => Storage = storage): string {
    try {
        const store = getStorage()
        return store.getItem(REMEMBERED_ACCOUNT_KEY)?.trim().slice(0, 255) || ''
    } catch {
        return ''
    }
}

export function saveRememberedAccount(identifier: string | null | undefined, getStorage: () => Storage = storage) {
    try {
        const store = getStorage()
        const normalized = identifier?.trim().slice(0, 255) || ''
        if (normalized) {
            store.setItem(REMEMBERED_ACCOUNT_KEY, normalized)
        } else {
            store.removeItem(REMEMBERED_ACCOUNT_KEY)
        }
    } catch {
        // Storage can be restricted in private browsing contexts.
    }
}
