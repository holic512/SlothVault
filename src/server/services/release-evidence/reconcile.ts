/**
 * @file reconcile.ts
 * @project SlothVault
 * @module 发布存证
 * @description 从链上结果确认存证，按签名补录历史交易。
 * @logic 逐个核验已签名的历史尝试，区别交易失败、过期和暂不可判定，保留已确定的正式凭证。
 * @dependencies Prisma, Solana RPC, project-version locks, ledger, queries
 * @index_tags evidence,reconcile,finality,recovery,solana
 * @author holic512
 */
import 'server-only'

import type { Prisma } from '@generated/prisma-postgresql/client'
import { PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'

import { evidenceLog } from '@/lib/evidence-diagnostics'
import { assertActiveAdministrator } from '@/server/auth/administrator'
import { unitOfWork } from '@/server/database/unit-of-work'
import { HttpError } from '@/server/http/errors'
import { prisma } from '@/server/prisma'
import { assertSignedProjectVersionEvidenceTransaction, PROJECT_VERSION_EVIDENCE_SUBJECT, projectVersionEvidenceMessageHash } from '../project-version-evidence-protocol'
import { lockProjectVersionMetadata } from '../project-version-release'
import { evidenceRpcError, finalizedEvidenceTransaction, withEvidenceRpc } from '../release-evidence-chain'
import { SUPPORTED_MANIFEST_VERSIONS } from '../release-manifest'
import type { SolanaNetwork } from '../system-config'
import { ATTEMPT_STATUS, CREDENTIAL_STATUS, failAttempt, isCurrentCredential } from './ledger'
import { getAdminReleaseEvidence } from './queries'

type FinalizedEvidence = {
  attempt: Prisma.ReleaseCredentialAttemptGetPayload<object>
  chain: NonNullable<Awaited<ReturnType<typeof finalizedEvidenceTransaction>>>
}

async function finalizeEvidenceTransactions(
  credential: { id: number; projectVersionId: number },
  finalized: FinalizedEvidence[],
) {
  const { attempt, chain } = finalized[0]
  const finalizedAt = new Date()
  return unitOfWork.execute(async (tx) => {
    await lockProjectVersionMetadata(tx, credential.projectVersionId)
    const current = await tx.releaseCredential.findUniqueOrThrow({ where: { id: credential.id } })
    for (const success of finalized) {
      const stored = await tx.releaseCredentialAttempt.findUniqueOrThrow({ where: { id: success.attempt.id } })
      if (stored.transactionSignature && stored.transactionSignature !== success.attempt.transactionSignature) {
        throw new HttpError('Evidence attempt already has another signature', 409, 409, { reason: 'EVIDENCE_ATTEMPT_STALE' })
      }
      await tx.releaseCredentialAttempt.update({
        where: { id: stored.id },
        data: {
          transactionSignature: success.attempt.transactionSignature,
          status: ATTEMPT_STATUS.FINALIZED, failureCode: null, failureMessage: null,
          submittedAt: stored.submittedAt ?? success.chain.blockTime ?? finalizedAt,
          finalizedAt, updatedAt: finalizedAt,
        },
      })
    }
    if (current.status === CREDENTIAL_STATUS.FINALIZED) {
      if (!finalized.some(success => success.attempt.transactionSignature === current.transactionSignature)) return current
      return tx.releaseCredential.update({
        where: { id: current.id },
        data: { lastVerifiedAt: finalizedAt, updatedAt: finalizedAt },
      })
    }
    await tx.releaseCredentialAttempt.updateMany({
      where: { credentialId: credential.id, status: ATTEMPT_STATUS.PREPARED },
      data: { status: ATTEMPT_STATUS.FAILED, failureCode: 'EVIDENCE_ALREADY_FINALIZED', failureMessage: 'An earlier attempt already finalized this evidence', updatedAt: finalizedAt },
    })
    return tx.releaseCredential.update({
      where: { id: credential.id },
      data: {
        status: CREDENTIAL_STATUS.FINALIZED, transactionSignature: attempt.transactionSignature,
        signerAddress: attempt.signerAddress, memo: attempt.memo, issuerUserId: attempt.issuerUserId,
        attributionJson: attempt.attributionJson,
        slot: chain.slot, blockTime: chain.blockTime, feeLamports: chain.feeLamports,
        finalizedAt, lastVerifiedAt: finalizedAt, updatedAt: finalizedAt,
      },
    })
  })
}

export async function syncReleaseEvidenceBySignature(input: {
  network: SolanaNetwork
  signerAddress: string
  transactionSignature: string
  issuerUserId: number
}) {
  await assertActiveAdministrator(prisma, input.issuerUserId)
  const signature = input.transactionSignature.trim()
  try {
    if (bs58.decode(signature).length !== 64) throw new Error('Invalid signature length')
  } catch {
    throw new HttpError('Invalid Solana transaction signature', 400, 400, { reason: 'EVIDENCE_SYNC_SIGNATURE_INVALID' })
  }
  let signerAddress: string
  try { signerAddress = new PublicKey(input.signerAddress.trim()).toBase58() }
  catch { throw new HttpError('Invalid Solana wallet address', 400, 400, { reason: 'EVIDENCE_SYNC_WALLET_INVALID' }) }
  let chain: Awaited<ReturnType<typeof finalizedEvidenceTransaction>>
  try { chain = await finalizedEvidenceTransaction(input.network, signature) }
  catch (error) { evidenceRpcError(error, 'sync release evidence') }
  if (!chain) throw new HttpError('Finalized transaction not found on the selected network', 409, 409, { reason: 'EVIDENCE_SYNC_NOT_FINALIZED' })
  if (chain.failed) throw new HttpError('The transaction failed on chain', 409, 409, { reason: 'CHAIN_TRANSACTION_FAILED' })
  if (chain.transaction.feePayer?.toBase58() !== signerAddress) {
    throw new HttpError('Transaction fee payer does not match the supplied wallet', 409, 409, { reason: 'EVIDENCE_SYNC_WALLET_MISMATCH' })
  }
  const attempt = await prisma.releaseCredentialAttempt.findFirst({
    where: {
      messageHash: projectVersionEvidenceMessageHash(chain.transaction), signerAddress,
      credential: { network: input.network, subjectType: PROJECT_VERSION_EVIDENCE_SUBJECT, subjectManifestVersion: { in: SUPPORTED_MANIFEST_VERSIONS } },
    },
    include: { credential: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  if (!attempt) throw new HttpError('Transaction does not match evidence prepared by this site', 404, 404, { reason: 'EVIDENCE_SYNC_NOT_MATCHED' })
  const verifiedSignature = assertSignedProjectVersionEvidenceTransaction({
    transaction: chain.transaction, memo: attempt.memo, signerAddress, messageHash: attempt.messageHash,
  })
  if (verifiedSignature !== signature) throw new HttpError('Transaction signature does not match the requested hash', 409, 409, { reason: 'EVIDENCE_SIGNATURE_INVALID' })
  await finalizeEvidenceTransactions(attempt.credential, [{ attempt: { ...attempt, transactionSignature: signature }, chain }])
  evidenceLog('sync.chain_finalized', { credentialId: attempt.credentialId, attemptId: attempt.id, network: input.network, transactionSignature: signature })
  return { evidence: await getAdminReleaseEvidence(attempt.credentialId), syncedSignature: signature }
}

export async function reconcileReleaseEvidence(credentialId: number) {
  evidenceLog('reconcile.start', { credentialId })
  const credential = await prisma.releaseCredential.findUnique({
    where: { id: credentialId },
    include: {
      attempts: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] },
    },
  })
  if (!credential || !isCurrentCredential(credential)) throw new HttpError('Release credential not found', 404, 404)
  const alreadyFinalized = credential.status === CREDENTIAL_STATUS.FINALIZED
  const latestAttempt = credential.attempts[0]
  if (!latestAttempt) throw new HttpError('Release credential attempt is missing', 409, 409)
  const candidates = credential.attempts.filter(attempt => attempt.transactionSignature).reverse()
  // 旧版凭证可能仅在凭证记录上保留签名。
  if (alreadyFinalized && credential.transactionSignature && !candidates.some(attempt => attempt.transactionSignature === credential.transactionSignature)) {
    candidates.push({ ...latestAttempt, transactionSignature: credential.transactionSignature })
  }
  const finalized: FinalizedEvidence[] = []
  const unresolved: typeof credential.attempts = []
  const queryErrors: unknown[] = []

  // 后续无签名或已取消的尝试不能掩盖早先的付款，须按各自的原始消息和钱包核验。
  for (const attempt of candidates) {
    let chain: Awaited<ReturnType<typeof finalizedEvidenceTransaction>>
    try {
      chain = await finalizedEvidenceTransaction(credential.network as SolanaNetwork, attempt.transactionSignature!)
    } catch (error) {
      queryErrors.push(error)
      continue
    }
    if (!chain) {
      if (attempt.status === ATTEMPT_STATUS.SUBMITTED || attempt.failureCode === 'BLOCKHASH_EXPIRED') unresolved.push(attempt)
      continue
    }
    if (chain.failed) {
      await failAttempt(attempt.id, 'CHAIN_TRANSACTION_FAILED', 'Solana finalized the transaction with an error')
      continue
    }
    try {
      const signature = assertSignedProjectVersionEvidenceTransaction({
        transaction: chain.transaction, memo: attempt.memo,
        signerAddress: attempt.signerAddress, messageHash: attempt.messageHash,
      })
      if (signature !== attempt.transactionSignature) throw new HttpError('Finalized transaction signature does not match the attempt', 409, 409)
    } catch {
      await failAttempt(attempt.id, 'CHAIN_EVIDENCE_MISMATCH', 'Finalized transaction does not match the prepared evidence')
      continue
    }
    finalized.push({ attempt, chain })
  }

  if (finalized.length) {
    const { attempt } = finalized[0]
    evidenceLog('reconcile.chain_finalized', { credentialId, attemptId: attempt.id, transactionSignature: attempt.transactionSignature })
    return finalizeEvidenceTransactions(credential, finalized)
  }
  // 有已核实的成功记录时不受其他查询错误影响；否则不能因查询失败而允许再次付款。
  if (queryErrors.length) evidenceRpcError(queryErrors[0], 'reconcile release evidence')

  const pending: typeof credential.attempts = []
  for (const attempt of unresolved) {
    let outcome: 'pending' | 'expired' | 'failed'
    try {
      outcome = await withEvidenceRpc(credential.network as SolanaNetwork, async (connection) => {
        // 区块哈希过期仅代表不能再入链，已确认的交易仍可能等待最终确认或 RPC 索引。
        const height = BigInt(await connection.getBlockHeight('finalized'))
        if (height <= attempt.lastValidBlockHeight) return 'pending'
        const blockhash = await connection.isBlockhashValid(attempt.recentBlockhash, { commitment: 'confirmed' })
        if (blockhash.value) return 'pending'
        const statuses = await connection.getSignatureStatuses([attempt.transactionSignature!], { searchTransactionHistory: true })
        const status = statuses.value[0]
        if (status?.confirmationStatus === 'finalized' && status.err) return 'failed'
        return status === null ? 'expired' : 'pending'
      })
    } catch (error) {
      evidenceRpcError(error, 'check evidence expiration')
    }
    if (outcome === 'failed') await failAttempt(attempt.id, 'CHAIN_TRANSACTION_FAILED', 'Solana finalized the transaction with an error')
    else if (outcome === 'expired') await failAttempt(attempt.id, 'BLOCKHASH_EXPIRED', 'Transaction was not found on chain after its blockhash expired')
    else pending.push(attempt)
  }
  if (alreadyFinalized) return credential
  if (pending.length) {
    const attempt = pending[0]
    evidenceLog('reconcile.pending', { credentialId, attemptId: attempt.id, transactionSignature: attempt.transactionSignature })
    return unitOfWork.execute(async (tx) => {
      await lockProjectVersionMetadata(tx, credential.projectVersionId)
      const current = await tx.releaseCredential.findUniqueOrThrow({ where: { id: credential.id } })
      if (current.status === CREDENTIAL_STATUS.FINALIZED) return current
      if (current.transactionSignature !== credential.transactionSignature) throw new HttpError('Evidence attempt changed during reconciliation', 409, 409)
      await tx.releaseCredentialAttempt.update({
        where: { id: attempt.id },
        data: { status: ATTEMPT_STATUS.SUBMITTED, failureCode: null, failureMessage: null, updatedAt: new Date() },
      })
      return tx.releaseCredential.update({
        where: { id: credential.id },
        data: { status: CREDENTIAL_STATUS.SUBMITTED, transactionSignature: attempt.transactionSignature, signerAddress: attempt.signerAddress, memo: attempt.memo, issuerUserId: attempt.issuerUserId, attributionJson: attempt.attributionJson, updatedAt: new Date() },
      })
    })
  }
  if (latestAttempt.status === ATTEMPT_STATUS.PREPARED && latestAttempt.expiresAt.getTime() <= Date.now()) {
    await failAttempt(latestAttempt.id, 'PREPARE_EXPIRED', 'The signing window expired', true, true)
  }
  if (credential.status === CREDENTIAL_STATUS.SUBMITTED && !(latestAttempt.status === ATTEMPT_STATUS.PREPARED && latestAttempt.expiresAt.getTime() > Date.now())) {
    await unitOfWork.execute(async (tx) => {
      await lockProjectVersionMetadata(tx, credential.projectVersionId)
      await tx.releaseCredential.updateMany({
        where: { id: credentialId, status: CREDENTIAL_STATUS.SUBMITTED, transactionSignature: credential.transactionSignature },
        data: { status: CREDENTIAL_STATUS.FAILED, updatedAt: new Date() },
      })
    })
  }
  return prisma.releaseCredential.findUniqueOrThrow({ where: { id: credential.id } })
}
