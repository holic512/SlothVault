/**
 * @file user-auth.ts
 * @project SlothVault
 * @module User Authentication Service
 * @description Implements conventional registration, password login, profile and managed-avatar updates, reauthenticated password-change delegation, and public user DTO mapping.
 * @logic Normalize human identifiers, hash passwords with Argon2id, enforce active identities, claim unchanged credentials transactionally before session issuance, persist managed avatar references separately, and revoke existing sessions after credential changes.
 * @dependencies Prisma User model, auth/password, auth/session, account-security service, database/unit-of-work
 * @index_tags user,registration,login,profile,avatar,password,web2
 * @author holic512
 */
import 'server-only'
import {indexFileWrite} from './file-references'

import {hashPassword, verifyPassword} from '@/server/auth/password'
import {USER_ROLE, USER_STATUS} from '@/server/auth/roles'
import {issueSession} from '@/server/auth/session'
import {unitOfWork} from '@/server/database/unit-of-work'
import {HttpError} from '@/server/http/errors'
import {prisma} from '@/server/prisma'

export const USER_WALLETS_INCLUDE = {
    wallets: {select: {address: true}, orderBy: [{createdAt: 'asc' as const}, {id: 'asc' as const}]},
}

type UserRecord = {
    id: number
    username: string
    email: string | null
    passwordConfigured: boolean
    displayName: string | null
    avatar: string | null
    bio: string | null
    role: string
    status: number
    pointsBalance: number
    wallets?: Array<{ address: string }>
    createdAt: Date
    updatedAt: Date
}

function hasPrismaCode(error: unknown, code: string) {
    return typeof error === 'object' && error !== null && 'code' in error &&
        (error as { code?: unknown }).code === code
}

export function normalizeUsername(value: string) {
    return value.trim().toLowerCase()
}

export function normalizeEmail(value: string | undefined | null) {
    return value?.trim().toLowerCase() || null
}

export function userDto(user: UserRecord) {
    return {
        id: user.id.toString(),
        username: user.username,
        email: user.email,
        passwordConfigured: user.passwordConfigured,
        displayName: user.displayName,
        avatar: user.avatar,
        bio: user.bio,
        role: user.role,
        pointsBalance: user.pointsBalance,
        wallets: (user.wallets ?? []).map((wallet) => wallet.address),
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
    }
}

export async function registerUser(input: {
    username: string
    email?: string
    password: string
    displayName?: string
}) {
    const username = normalizeUsername(input.username)
    const email = normalizeEmail(input.email)
    const password = await hashPassword(input.password)

    try {
        const user = await prisma.user.create({
            data: {
                username,
                email,
                password,
                displayName: input.displayName?.trim() || null,
                role: USER_ROLE.USER,
                status: USER_STATUS.ACTIVE,
            },
        })
        return {user: userDto(user), userId: user.id}
    } catch (error) {
        if (hasPrismaCode(error, 'P2002')) {
            throw new HttpError('Username or email is already registered', 409, 409)
        }
        throw error
    }
}

export async function loginUser(input: {
    identifier: string
    password: string
    remember: boolean
    ip: string | null
    userAgent: string | null
    requiredRole?: typeof USER_ROLE.ADMIN
}) {
    const identifier = input.identifier.trim().toLowerCase()
    const user = await prisma.user.findFirst({
        where: {OR: [{username: identifier}, {email: identifier}]},
    })
    if (
        !user ||
        !user.passwordConfigured ||
        (input.requiredRole !== undefined && user.role !== input.requiredRole) ||
        user.status !== USER_STATUS.ACTIVE ||
        !(await verifyPassword(user.password, input.password))
    ) {
        throw new HttpError('Invalid credentials', 401, 401)
    }

    try {
        return await unitOfWork.execute(async (tx) => {
            const claimed = await tx.user.updateMany({
                where: {
                    id: user.id,
                    status: USER_STATUS.ACTIVE,
                    password: user.password,
                    passwordConfigured: true,
                    credentialsRevision: user.credentialsRevision,
                    ...(input.requiredRole ? {role: input.requiredRole} : {}),
                },
                data: {lastLoginAt: new Date(), updatedAt: new Date()},
            })
            if (claimed.count !== 1) throw new HttpError('Invalid credentials', 401, 401)
            const updated = await tx.user.findUniqueOrThrow({where: {id: user.id}, include: USER_WALLETS_INCLUDE})
            const session = await issueSession({
                userId: user.id,
                persistent: input.remember,
                ip: input.ip,
                userAgent: input.userAgent,
            }, tx)
            return {user: userDto(updated), session}
        })
    } catch (error) {
        if (hasPrismaCode(error, 'P2025')) throw new HttpError('Invalid credentials', 401, 401)
        throw error
    }
}

export async function updateUserProfile(userId: number, input: {
    email?: string | null
    displayName?: string | null
    bio?: string | null
}) {
    try {
        const user = await prisma.user.update({
            where: {id: userId},
            data: {
                ...(input.email !== undefined ? {email: normalizeEmail(input.email)} : {}),
                ...(input.displayName !== undefined
                    ? {displayName: input.displayName?.trim() || null}
                    : {}),
                ...(input.bio !== undefined ? {bio: input.bio?.trim() || null} : {}),
                updatedAt: new Date(),
            },
            include: USER_WALLETS_INCLUDE,
        })
        return userDto(user)
    } catch (error) {
        if (hasPrismaCode(error, 'P2002')) {
            throw new HttpError('Email is already registered', 409, 409)
        }
        throw error
    }
}

export async function updateUserAvatar(userId: number, avatar: string | null) {
    try {
        const user = await unitOfWork.execute((tx) => indexFileWrite(tx, 'USER_AVATAR', tx.user.update({
            where: {id: userId},
            data: {avatar, updatedAt: new Date()},
            include: USER_WALLETS_INCLUDE,
        })))
        return userDto(user)
    } catch (error) {
        if (hasPrismaCode(error, 'P2025')) throw new HttpError('User not found', 404, 404)
        throw error
    }
}

export async function changeUserPassword(context: { userId: number; sessionId: string }, input: {
    currentPassword?: string
    newPassword: string
    reauth?: import('@/types/account-security').ReauthenticationProof
}) {
    const {updateAccountCredentials} = await import('@/server/services/account-security')
    return updateAccountCredentials(context, {
        newPassword: input.newPassword,
        reauth: input.reauth ?? {method: 'password', password: input.currentPassword ?? ''}
    })
}
