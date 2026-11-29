/**
 * @file ledger.ts
 * @project SlothVault
 * @module 发布存证台账
 * @description 维护凭证与签名尝试的持久化状态，处理失败和取消。
 * @logic 锁定发布版本后再更新尝试；仅当该尝试仍是最新时更新凭证状态。
 * @dependencies Prisma, unit-of-work, administrator, release-evidence protocol
 * @index_tags evidence,ledger,cancel,transaction
 * @author holic512
 */
import 'server-only'

import { evidenceLog, TERMINAL_EVIDENCE_REASONS } from '@/lib/evidence-diagnostics'
import { assertActiveAdministrator } from '@/server/auth/administrator'
import { unitOfWork } from '@/server/database/unit-of-work'
import { HttpError } from '@/server/http/errors'
import { prisma } from '@/server/prisma'
import { PROJECT_VERSION_EVIDENCE_SUBJECT } from '../project-version-evidence-protocol'
import { lockProjectVersionMetadata } from '../project-version-release'
import { isReleaseManifestVersion } from '../release-manifest'

export const CREDENTIAL_STATUS = {
  FAILED: -1,
  PREPARED: 0,
  SUBMITTED: 1,
  FINALIZED: 2,
} as const

export const ATTEMPT_STATUS = {
  FAILED: -1,
  PREPARED: 0,
  SUBMITTED: 1,
  FINALIZED: 2,
} as const

export function isCurrentCredential(value: { subjectType: string; subjectManifestVersion: number }) {
  return value.subjectType === PROJECT_VERSION_EVIDENCE_SUBJECT && isReleaseManifestVersion(value.subjectManifestVersion)
}

export async function failAttempt(
  attemptId: number,
  code: string,
  message: string,
  onlyPrepared = false,
  ignoreChanged = false,
) {
  const owner = await prisma.releaseCredentialAttempt.findUnique({ where: { id: attemptId }, select: { credential: { select: { projectVersionId: true } } } })
  if (!owner) return null
  return unitOfWork.execute(async (tx) => {
    await lockProjectVersionMetadata(tx, owner.credential.projectVersionId)
    const attempt = await tx.releaseCredentialAttempt.findUnique({ where: { id: attemptId } })
    if (!attempt || attempt.status === ATTEMPT_STATUS.FINALIZED) return attempt
    if (onlyPrepared && attempt.status !== ATTEMPT_STATUS.PREPARED) {
      if (ignoreChanged) return attempt
      throw new HttpError('Only an unsigned evidence attempt can be cancelled or expired', 409, 409, { reason: 'EVIDENCE_ATTEMPT_STALE' })
    }
    const changed = await tx.releaseCredentialAttempt.updateMany({
      where: { id: attempt.id, status: onlyPrepared ? ATTEMPT_STATUS.PREPARED : { not: ATTEMPT_STATUS.FINALIZED } },
      data: {
        status: ATTEMPT_STATUS.FAILED,
        failureCode: code,
        failureMessage: message.slice(0, 500),
        updatedAt: new Date(),
      },
    })
    if (!changed.count) {
      if (ignoreChanged) return attempt
      if (onlyPrepared) throw new HttpError('Evidence signing attempt is no longer unsigned', 409, 409)
      return attempt
    }
    evidenceLog('attempt.failed', { attemptId: attempt.id, credentialId: attempt.credentialId, reason: code, status: ATTEMPT_STATUS.FAILED }, true)
    const latestAttempt = await tx.releaseCredentialAttempt.findFirst({
      where: { credentialId: attempt.credentialId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    })
    // 历史尝试失败不能覆盖较新的签名或已确认凭证。
    if (latestAttempt?.id !== attempt.id) return attempt
    await tx.releaseCredential.updateMany({
      where: {
        id: attempt.credentialId,
        status: onlyPrepared ? CREDENTIAL_STATUS.PREPARED : { not: CREDENTIAL_STATUS.FINALIZED },
        ...(onlyPrepared ? { transactionSignature: null } : {}),
      },
      data: { status: CREDENTIAL_STATUS.FAILED, updatedAt: new Date() },
    })
    return attempt
  })
}

export async function cancelReleaseEvidenceAttempt(input: {
  attemptId: number
  issuerUserId: number
  reason?: string
}) {
  await assertActiveAdministrator(prisma, input.issuerUserId)
  const attempt = await prisma.releaseCredentialAttempt.findUnique({
    where: { id: input.attemptId },
    select: { id: true, issuerUserId: true, status: true, credential: { select: { subjectType: true, subjectManifestVersion: true } } },
  })
  if (!attempt || !isCurrentCredential(attempt.credential)) {
    throw new HttpError('Evidence signing attempt not found', 404, 404)
  }
  if (attempt.status !== ATTEMPT_STATUS.PREPARED) {
    throw new HttpError('Only an unsigned evidence attempt can be cancelled', 409, 409)
  }
  await failAttempt(
    attempt.id,
    input.reason && TERMINAL_EVIDENCE_REASONS.has(input.reason) ? input.reason : 'WALLET_SIGNATURE_CANCELLED',
    (input.reason || 'The wallet declined or cancelled the signature request').slice(0, 500),
    true,
  )
  return { attemptId: String(attempt.id), status: ATTEMPT_STATUS.FAILED }
}
