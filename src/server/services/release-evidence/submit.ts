/**
 * @file submit.ts
 * @project SlothVault
 * @module 发布存证
 * @description 验证钱包签名并提交存证交易。
 * @logic 校验签名与原始消息的绑定关系；先持久化签名再广播，保留可恢复的重试状态。
 * @dependencies Prisma, Solana RPC, release integrity, ledger, reconcile
 * @index_tags evidence,submit,signature,broadcast,idempotency
 * @author holic512
 */
import 'server-only'

import { evidenceLog, evidenceReason, TERMINAL_EVIDENCE_REASONS } from '@/lib/evidence-diagnostics'
import { assertActiveAdministrator } from '@/server/auth/administrator'
import { hasPrismaCode } from '@/server/database/prisma-error'
import { unitOfWork } from '@/server/database/unit-of-work'
import { HttpError } from '@/server/http/errors'
import { prisma } from '@/server/prisma'
import { assertSignedProjectVersionEvidenceTransaction, parseSignedProjectVersionEvidence } from '../project-version-evidence-protocol'
import { getProjectVersionIntegrity, lockProjectVersionMetadata } from '../project-version-release'
import { withEvidenceRpc } from '../release-evidence-chain'
import { logEvidenceBroadcastError } from '../solana-evidence-broadcast'
import type { SolanaNetwork } from '../system-config'
import { ATTEMPT_STATUS, CREDENTIAL_STATUS, failAttempt, isCurrentCredential } from './ledger'
import { reconcileReleaseEvidence } from './reconcile'

async function requireReleaseIntegrity(projectVersionId: number, releaseHash: string) {
  const integrity = await getProjectVersionIntegrity(projectVersionId)
  if (!integrity.valid || integrity.computedHash !== releaseHash) {
    throw new HttpError('Release integrity verification failed', 409, 409, {
      reason: 'RELEASE_INTEGRITY_FAILED',
      issues: integrity.issues,
    })
  }
}

export async function submitReleaseEvidence(input: {
  attemptId: number
  signedTransactionBase64: string
  issuerUserId: number
}) {
  const started = performance.now()
  await assertActiveAdministrator(prisma, input.issuerUserId)
  evidenceLog('submit.start', { attemptId: input.attemptId })
  try {
    const result = await submitReleaseEvidenceInternal(input)
    evidenceLog('submit.result', { attemptId: input.attemptId, credentialId: result.credentialId,
      network: result.network, status: result.status, transactionSignature: result.transactionSignature, elapsedMs: Math.round(performance.now() - started) })
    return result
  } catch (error) {
    evidenceLog('submit.failed', { attemptId: input.attemptId, reason: evidenceReason(error),
      httpStatus: error instanceof HttpError ? error.status : 500, elapsedMs: Math.round(performance.now() - started) }, true)
    throw error
  }
}

async function submitReleaseEvidenceInternal(input: { attemptId: number; signedTransactionBase64: string; issuerUserId: number }) {
  const attempt = await prisma.releaseCredentialAttempt.findUnique({
    where: { id: input.attemptId },
    include: { credential: true },
  })
  if (!attempt || !isCurrentCredential(attempt.credential)) {
    throw new HttpError('Evidence signing attempt not found', 404, 404)
  }
  if (attempt.status === ATTEMPT_STATUS.FINALIZED) {
    return credentialResult(attempt.credential)
  }
  if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
    // 上次响应可能在签名落库后丢失；重试只允许广播同一笔签名。
    const transaction = parseSignedProjectVersionEvidence(input.signedTransactionBase64)
    const signature = assertSignedProjectVersionEvidenceTransaction({ transaction, memo: attempt.memo,
      signerAddress: attempt.signerAddress, messageHash: attempt.messageHash, recentBlockhash: attempt.recentBlockhash,
      logContext: { attemptId: attempt.id, credentialId: attempt.credentialId, network: attempt.credential.network } })
    if (signature !== attempt.transactionSignature) throw new HttpError('Retry signature does not match the submitted attempt', 409, 409, { reason: 'EVIDENCE_MESSAGE_MISMATCH' })
    evidenceLog('broadcast.retry', { attemptId: attempt.id, credentialId: attempt.credentialId, transactionSignature: signature })
    await withEvidenceRpc(attempt.credential.network as SolanaNetwork,
      (connection) => connection.sendRawTransaction(transaction.serialize(), { maxRetries: 3, preflightCommitment: 'confirmed' }))
      .catch(error => { logEvidenceBroadcastError('broadcast.retry_failed', error, { attemptId: attempt.id, transactionSignature: signature }) })
    return credentialResult(await reconcileReleaseEvidence(attempt.credentialId))
  }
  if (attempt.status === ATTEMPT_STATUS.FAILED) {
    throw new HttpError('Evidence signing attempt has failed; prepare a new one', 409, 409, { reason: 'EVIDENCE_ATTEMPT_FAILED' })
  }
  if (attempt.credential.status === CREDENTIAL_STATUS.FINALIZED) {
    throw new HttpError('This subject already has finalized evidence on the selected network', 409, 409, {
      reason: 'EVIDENCE_ALREADY_FINALIZED',
      credentialId: String(attempt.credentialId),
    })
  }
  const latestAttempt = await prisma.releaseCredentialAttempt.findFirst({
    where: { credentialId: attempt.credentialId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true },
  })
  if (latestAttempt?.id !== attempt.id || attempt.credential.status !== CREDENTIAL_STATUS.PREPARED) {
    throw new HttpError('This evidence signing attempt is no longer active', 409, 409, {
      reason: 'EVIDENCE_ATTEMPT_STALE',
    })
  }
  if (attempt.status === ATTEMPT_STATUS.PREPARED && attempt.expiresAt.getTime() <= Date.now()) {
    await failAttempt(attempt.id, 'PREPARE_EXPIRED', 'The signing window expired', true)
    throw new HttpError('Evidence signing request expired', 409, 409, { reason: 'EVIDENCE_PREPARE_EXPIRED' })
  }

  const context = { attemptId: attempt.id, credentialId: attempt.credentialId, network: attempt.credential.network }
  let transaction: ReturnType<typeof parseSignedProjectVersionEvidence>
  let signature: string
  try {
    await requireReleaseIntegrity(attempt.credential.projectVersionId, attempt.credential.subjectHash)
    transaction = parseSignedProjectVersionEvidence(input.signedTransactionBase64)
    signature = assertSignedProjectVersionEvidenceTransaction({ transaction, memo: attempt.memo,
      signerAddress: attempt.signerAddress, messageHash: attempt.messageHash,
      recentBlockhash: attempt.recentBlockhash, logContext: context })
  } catch (error) {
    const reason = evidenceReason(error)
    if (TERMINAL_EVIDENCE_REASONS.has(reason)) await failAttempt(attempt.id, reason, reason, true, true)
    throw error
  }
  evidenceLog('submit.validated', { ...context, transactionSignature: signature })

  try {
    await unitOfWork.execute(async (tx) => {
      await lockProjectVersionMetadata(tx, attempt.credential.projectVersionId)
      const claimed = await tx.releaseCredentialAttempt.updateMany({
        where: { id: attempt.id, status: ATTEMPT_STATUS.PREPARED, expiresAt: { gt: new Date() } },
        data: {
          transactionSignature: signature,
          status: ATTEMPT_STATUS.SUBMITTED,
          submittedAt: new Date(),
          failureCode: null,
          failureMessage: null,
          updatedAt: new Date(),
        },
      })
      if (claimed.count !== 1) throw new HttpError('Evidence signing attempt is no longer active', 409, 409, { reason: 'EVIDENCE_ATTEMPT_STALE' })
      const bound = await tx.releaseCredential.updateMany({
        where: { id: attempt.credentialId, status: CREDENTIAL_STATUS.PREPARED },
        data: {
          transactionSignature: signature,
          status: CREDENTIAL_STATUS.SUBMITTED,
          updatedAt: new Date(),
        },
      })
      if (bound.count !== 1) throw new HttpError('Evidence credential is no longer unsigned', 409, 409, { reason: 'EVIDENCE_ATTEMPT_STALE' })
    })
  } catch (error) {
    if (hasPrismaCode(error, 'P2002')) {
      throw new HttpError('Transaction signature is already assigned to another credential', 409, 409)
    }
    throw error
  }

  // 广播之前先持久化签名，RPC 超时或进程退出后还能按原签名恢复。
  evidenceLog('submit.signature_stored', { ...context, transactionSignature: signature })
  try {
    const raw = transaction.serialize()
    evidenceLog('broadcast.start', { ...context, transactionSignature: signature })
    const submitted = await withEvidenceRpc(
      attempt.credential.network as SolanaNetwork,
      (connection) => connection.sendRawTransaction(raw, {
        maxRetries: 3,
        preflightCommitment: 'confirmed',
      }),
    )
    if (submitted !== signature) {
      throw new HttpError('RPC returned an unexpected transaction signature', 502, 502)
    }
    evidenceLog('broadcast.accepted', { ...context, transactionSignature: signature })
  } catch (error) {
    const failure = logEvidenceBroadcastError('broadcast.failed', error, { ...context, transactionSignature: signature })
    if (failure.definitive) {
      await failAttempt(
        attempt.id,
        failure.reason,
        failure.message,
      )
      throw new HttpError(failure.message, 400, 400, { reason: failure.reason })
    }
  }

  return credentialResult(await reconcileReleaseEvidence(attempt.credentialId))
}

function credentialResult(credential: {
  id: number
  transactionSignature: string | null
  status: number
  network: string
}) {
  return {
    credentialId: String(credential.id),
    transactionSignature: credential.transactionSignature,
    status: credential.status,
    network: credential.network,
  }
}
