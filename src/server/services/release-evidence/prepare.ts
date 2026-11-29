/**
 * @file prepare.ts
 * @project SlothVault
 * @module 发布存证
 * @description 生成待签名的发布存证交易，并保留签名尝试。
 * @logic 复核发布完整性和历史链上状态，完成余额检查后再占用签名窗口。
 * @dependencies Prisma, release-manifest, Solana RPC, ledger, reconcile
 * @index_tags evidence,prepare,solana,release,signing
 * @author holic512
 */
import 'server-only'

import { PublicKey } from '@solana/web3.js'

import { evidenceLog } from '@/lib/evidence-diagnostics'
import { assertActiveAdministrator } from '@/server/auth/administrator'
import { hasPrismaCode } from '@/server/database/prisma-error'
import { unitOfWork } from '@/server/database/unit-of-work'
import { HttpError } from '@/server/http/errors'
import { prisma } from '@/server/prisma'
import {
  buildProjectVersionEvidenceTransaction, canonicalProjectVersionEvidenceMemo, PROJECT_VERSION_EVIDENCE_SUBJECT,
  projectVersionEvidenceMessageHash, serializePreparedProjectVersionEvidence,
} from '../project-version-evidence-protocol'
import { getProjectVersionIntegrity, lockProjectVersionMetadata } from '../project-version-release'
import { evidenceRpcError, withEvidenceRpc } from '../release-evidence-chain'
import { isReleaseManifestVersion } from '../release-manifest'
import { requireEnabledSolanaNetwork, type SolanaNetwork } from '../system-config'
import { ATTEMPT_STATUS, CREDENTIAL_STATUS, isCurrentCredential } from './ledger'
import { reconcileReleaseEvidence } from './reconcile'

const PREPARE_TTL_MS = 10 * 60 * 1_000

export type EvidenceSubjectInput = { type: 'projectVersion'; projectVersionId: number }

function parseSigner(address: string) {
  try {
    return new PublicKey(address)
  } catch {
    throw new HttpError('Invalid signer wallet address', 400, 400)
  }
}

async function installationId() {
  const installation = await prisma.systemInstallation.findFirst({
    orderBy: { id: 'asc' },
    select: { installationId: true },
  })
  if (!installation) throw new HttpError('System installation identity is missing', 409, 409)
  return installation.installationId
}

async function resolveEvidenceSubject(input: {
  projectVersionId: number; network: SolanaNetwork; signerAddress: string
}) {
  const version = await prisma.projectVersion.findUnique({ where: { id: input.projectVersionId } })
  if (!version || version.isDeleted || !version.publishedAt || !version.releaseId || !version.releaseHash || !isReleaseManifestVersion(version.manifestVersion)) {
    throw new HttpError('Published project version not found', 404, 404)
  }
  const integrity = await getProjectVersionIntegrity(version.id)
  if (!integrity.valid || !integrity.manifest || integrity.computedHash !== version.releaseHash) {
    throw new HttpError('Release integrity verification failed', 409, 409, { reason: 'RELEASE_INTEGRITY_FAILED', issues: integrity.issues })
  }
  const manifest = integrity.manifest
  return {
    subjectType: PROJECT_VERSION_EVIDENCE_SUBJECT,
    subjectId: version.releaseId,
    subjectHash: version.releaseHash,
    subjectManifestVersion: manifest.schema,
    projectVersionId: version.id,
    manifest,
    memo: canonicalProjectVersionEvidenceMemo({
      installationId: await installationId(),
      releaseId: version.releaseId,
      manifest,
      releaseHash: version.releaseHash,
      network: input.network,
      signer: input.signerAddress,
    }),
  }
}

export async function prepareEvidence(input: {
  subject: EvidenceSubjectInput
  network: SolanaNetwork
  signerAddress: string
  issuerUserId: number
}) {
  const started = performance.now()
  await assertActiveAdministrator(prisma, input.issuerUserId)
  evidenceLog('prepare.start', { network: input.network })
  if (input.subject.type !== 'projectVersion') {
    throw new HttpError('Unsupported evidence subject', 400, 400)
  }
  await requireEnabledSolanaNetwork(input.network)
  const signer = parseSigner(input.signerAddress)
  const signerAddress = signer.toBase58()
  const subject = await resolveEvidenceSubject({
    projectVersionId: input.subject.projectVersionId,
    network: input.network,
    signerAddress,
  })

  const found = await prisma.releaseCredential.findUnique({
    where: {
      subjectType_subjectId_network: {
        subjectType: subject.subjectType,
        subjectId: subject.subjectId,
        network: input.network,
      },
    },
    include: { attempts: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] } },
  })
  const existing = found && isCurrentCredential(found) ? found : null
  if (existing?.status === CREDENTIAL_STATUS.FINALIZED) {
    throw new HttpError('This subject already has finalized evidence on the selected network', 409, 409, {
      reason: 'EVIDENCE_ALREADY_FINALIZED',
      credentialId: String(existing.id),
    })
  }
  if (existing && (existing.status === CREDENTIAL_STATUS.SUBMITTED || existing.attempts.some(attempt => attempt.transactionSignature))) {
    const current = await reconcileReleaseEvidence(existing.id)
    if (current.status === CREDENTIAL_STATUS.FINALIZED) {
      throw new HttpError('This subject already has finalized evidence on the selected network', 409, 409, {
        reason: 'EVIDENCE_ALREADY_FINALIZED',
        credentialId: String(existing.id),
      })
    }
    if (current.status === CREDENTIAL_STATUS.SUBMITTED) {
      throw new HttpError('This subject already has a submitted evidence transaction', 409, 409, {
        reason: 'EVIDENCE_ALREADY_SUBMITTED',
        credentialId: String(existing.id),
      })
    }
  }
  const latestAttempt = existing?.attempts[0]
  if (
    existing?.status === CREDENTIAL_STATUS.PREPARED &&
    latestAttempt && latestAttempt.expiresAt.getTime() > Date.now()
  ) {
    throw new HttpError('An evidence signing request is already active', 409, 409, {
      reason: 'EVIDENCE_PREPARE_ACTIVE',
      attemptId: String(latestAttempt.id),
    })
  }

  let prepared: {
    transactionBase64: string
    messageHash: string
    blockhash: string
    lastValidBlockHeight: number
    feeLamports: number
    balanceLamports: number
  }
  try {
    prepared = await withEvidenceRpc(input.network, async (connection) => {
      const latest = await connection.getLatestBlockhash('confirmed')
      const transaction = buildProjectVersionEvidenceTransaction({
        memo: subject.memo,
        signer,
        blockhash: latest.blockhash,
        lastValidBlockHeight: latest.lastValidBlockHeight,
      })
      const [fee, balance] = await Promise.all([
        connection.getFeeForMessage(transaction.compileMessage()),
        connection.getBalance(signer, 'confirmed'),
      ])
      const feeLamports = fee.value ?? 5_000
      if (balance < feeLamports) {
        throw new HttpError('Wallet balance is insufficient for the evidence fee', 400, 400, {
          reason: 'EVIDENCE_BALANCE_INSUFFICIENT',
          balanceLamports: balance,
          requiredLamports: feeLamports,
        })
      }
      return {
        transactionBase64: serializePreparedProjectVersionEvidence(transaction),
        messageHash: projectVersionEvidenceMessageHash(transaction),
        blockhash: latest.blockhash,
        lastValidBlockHeight: latest.lastValidBlockHeight,
        feeLamports,
        balanceLamports: balance,
      }
    })
  } catch (error) {
    evidenceRpcError(error, 'prepare release evidence')
  }

  const expiresAt = new Date(Date.now() + PREPARE_TTL_MS)
  try {
    const stored = await unitOfWork.execute(async (tx) => {
      // 首次占位与过期重试使用同一把版本锁，避免生成并行签名请求。
      await lockProjectVersionMetadata(tx, subject.projectVersionId)
      let current = await tx.releaseCredential.findUnique({
        where: { subjectType_subjectId_network: { subjectType: subject.subjectType, subjectId: subject.subjectId, network: input.network } },
        include: { attempts: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } },
      })
      if (current && !isCurrentCredential(current)) {
        await tx.releaseCredentialAttempt.deleteMany({ where: { credentialId: current.id } })
        await tx.releaseCredential.delete({ where: { id: current.id } })
        current = null
      }
      if (current?.status === CREDENTIAL_STATUS.FINALIZED || current?.status === CREDENTIAL_STATUS.SUBMITTED) {
        throw new HttpError('Evidence already submitted on this network', 409, 409, { reason: current.status === CREDENTIAL_STATUS.FINALIZED ? 'EVIDENCE_ALREADY_FINALIZED' : 'EVIDENCE_ALREADY_SUBMITTED' })
      }
      const active = current?.attempts[0]
      if (active?.status === ATTEMPT_STATUS.PREPARED) {
        if (active.expiresAt.getTime() > Date.now()) throw new HttpError('An evidence signing request is already active', 409, 409, { reason: 'EVIDENCE_PREPARE_ACTIVE', attemptId: String(active.id) })
        await tx.releaseCredentialAttempt.update({ where: { id: active.id }, data: { status: ATTEMPT_STATUS.FAILED, failureCode: 'PREPARE_EXPIRED', failureMessage: 'The signing window expired', updatedAt: new Date() } })
      }
      const credential = current
        ? await tx.releaseCredential.update({
            where: { id: current.id },
            data: {
              issuerUserId: input.issuerUserId,
              signerAddress,
              memo: subject.memo,
              subjectHash: subject.subjectHash,
              subjectManifestVersion: subject.subjectManifestVersion,
              transactionSignature: null,
              status: CREDENTIAL_STATUS.PREPARED,
              slot: null,
              blockTime: null,
              feeLamports: null,
              finalizedAt: null,
              lastVerifiedAt: null,
              updatedAt: new Date(),
            },
          })
        : await tx.releaseCredential.create({
            data: {
              projectVersionId: subject.projectVersionId,
              noteContentId: null,
              issuerUserId: input.issuerUserId,
              subjectType: subject.subjectType,
              subjectId: subject.subjectId,
              subjectHash: subject.subjectHash,
              subjectManifestVersion: subject.subjectManifestVersion,
              network: input.network,
              signerAddress,
              memo: subject.memo,
              status: CREDENTIAL_STATUS.PREPARED,
            },
          })
      const attempt = await tx.releaseCredentialAttempt.create({
        data: {
          credentialId: credential.id,
          issuerUserId: input.issuerUserId,
          signerAddress,
          memo: subject.memo,
          messageHash: prepared.messageHash,
          recentBlockhash: prepared.blockhash,
          lastValidBlockHeight: BigInt(prepared.lastValidBlockHeight),
          expiresAt,
          status: ATTEMPT_STATUS.PREPARED,
        },
      })
      return { credential, attempt }
    })
    evidenceLog('prepare.stored', { attemptId: stored.attempt.id, credentialId: stored.credential.id, network: input.network, elapsedMs: Math.round(performance.now() - started) })
    return {
      credentialId: String(stored.credential.id),
      attemptId: String(stored.attempt.id),
      transactionBase64: prepared.transactionBase64,
      expiresAt: expiresAt.getTime(),
      feeLamports: prepared.feeLamports,
      balanceLamports: prepared.balanceLamports,
      memo: subject.memo,
      signerAddress,
      subjectType: subject.subjectType,
      project: subject.manifest.projectName,
      version: subject.manifest.version,
      manifest: subject.manifest,
      releaseHash: subject.subjectHash,
      network: input.network,
    }
  } catch (error) {
    if (hasPrismaCode(error, 'P2002')) {
      throw new HttpError('This subject already has evidence on the selected network', 409, 409)
    }
    throw error
  }
}
