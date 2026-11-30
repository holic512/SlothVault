/**
 * @file admin-localization.ts
 * @project SlothVault
 * @module Admin Localization Utilities
 * @description Centralizes locale-aware value formatting and safe display text for administrative API failures.
 * @logic Format values through the active application locale, map known server failures to stable translation keys, and fall back to a localized generic message without exposing raw error text.
 * @dependencies next-intl, api-client
 * @index_tags admin,i18n,formatting,error-handling,privacy
 * @author holic512
 */
import type {useTranslations} from 'next-intl'

import {ApiClientError} from '@/lib/api-client'

type AdminErrorTranslator = ReturnType<typeof useTranslations<'AdminMM.errors'>>

const KNOWN_ERROR_KEYS: Record<string, Parameters<AdminErrorTranslator>[0]> = {
    Unauthorized: 'unauthorized',
    'Invalid request data': 'invalidRequest',
    'Invalid JSON body': 'invalidRequest',
    'Invalid icon': 'invalidRequest',
    'Request body is too large': 'requestTooLarge',
    'Invalid dashboard range': 'invalidRequest',
    'System configuration requires maintenance': 'maintenance',
    'Installed database is unavailable': 'maintenance',
    'System is not installed': 'maintenance',
    'Solana RPC is unavailable; the evidence record can be reconciled later': 'rpcUnavailable',
    'Wallet balance is insufficient for the evidence fee': 'walletInsufficient',
    'Invalid signer wallet address': 'invalidWallet',
    'User not found': 'notFound',
    'Project not found': 'notFound',
    'Article not found': 'notFound',
    'Not Found': 'notFound',
    'Target draft already contains documents': 'targetNotEmpty',
    'Clone target must belong to the source project': 'differentProject',
    'Published project version is frozen': 'publishedBodyFrozen',
    'Published document membership is frozen': 'publishedBodyFrozen',
    'Version write conflict': 'versionWriteConflict',
}

function languageTag(locale: string) {
    return locale === 'zh' ? 'zh-CN' : 'en-US'
}

export function formatAdminNumber(locale: string, value: number | bigint) {
    return new Intl.NumberFormat(languageTag(locale)).format(value)
}

export function formatAdminDate(locale: string, value: string | Date | null | undefined, includeTime = true) {
    if (value == null || value === '') return '—'
    return new Intl.DateTimeFormat(languageTag(locale), includeTime
        ? {dateStyle: 'medium', timeStyle: 'short'}
        : {dateStyle: 'medium'},
    ).format(new Date(value))
}

export function formatAdminBytes(locale: string, value: number | string | bigint) {
    const bytes = Number(value)
    if (!Number.isFinite(bytes) || bytes <= 0) return `0 B`
    const units = ['B', 'KB', 'MB', 'GB', 'TB']
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
    const amount = bytes / 1024 ** index
    return `${new Intl.NumberFormat(languageTag(locale), {maximumFractionDigits: index === 0 ? 0 : 1}).format(amount)} ${units[index]}`
}

export function formatAdminError(error: unknown, t: AdminErrorTranslator) {
    if (error instanceof ApiClientError) {
        if (error.data && typeof error.data === 'object' && 'reason' in error.data) {
            if (error.data.reason === 'CURRENT_ADMIN') return t('currentAdmin')
            if (error.data.reason === 'LAST_ADMIN') return t('lastAdmin')
            if (error.data.reason === 'USER_DELETE_BLOCKED') return t('userDeleteBlocked')
            if (error.data.reason === 'USER_DELETE_STALE') return t('userDeleteStale')
            if (error.data.reason === 'MANAGED_FILE_UNAVAILABLE') return t('managedFileUnavailable')
            if (error.data.reason === 'FILE_TYPE_NOT_ALLOWED') return t('fileTypeNotAllowed')
        }
        const key = KNOWN_ERROR_KEYS[error.message]
        if (key) return t(key)
        if (error.status === 401 || error.status === 403) return t('unauthorized')
        if (error.status === 404) return t('notFound')
        if (error.status === 409) return t('conflict')
        if (error.status === 413) return t('requestTooLarge')
        if (error.status >= 500) return t('serviceUnavailable')
    }

    return t('generic')
}
