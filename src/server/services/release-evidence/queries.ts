/**
 * @file queries.ts
 * @project SlothVault
 * @module 发布存证
 * @description 读取和验证管理员及公开存证，生成受众范围内的凭证与摘要。
 * @logic 区分索引读取和链上核验；导出清单前保留原有可见性、下载权限和完整性检查。
 * @dependencies Prisma, release-manifest, project access, Solana RPC, ledger
 * @index_tags evidence,query,receipt,summary,verification
 * @author holic512
 */
import 'server-only'

import type { Prisma } from '@generated/prisma-postgresql/client'

import type { AccessViewer } from '@/lib/content-access'
import { evidenceNetworks, evidenceVisible, type EvidenceAudience } from '@/lib/evidence-visibility'
import { attributedOperator } from '@/lib/user-attribution'
import { HttpError } from '@/server/http/errors'
import { prisma } from '@/server/prisma'
import { resolveProjectAccess } from '../content-access'
import { assertSignedProjectVersionEvidenceTransaction, canonicalProjectVersionEvidenceMemo, PROJECT_VERSION_EVIDENCE_SUBJECT, type EvidenceSubjectType } from '../project-version-evidence-protocol'
import { getProjectVersionIntegrity, getProjectVersionManifest } from '../project-version-release'
import { resolvePublicProjectIds } from '../public-content-ids'
import { evidenceRpcError, finalizedEvidenceTransaction } from '../release-evidence-chain'
import { canonicalReleaseManifest, parseReleaseManifest, releaseManifestHash, SUPPORTED_MANIFEST_VERSIONS, type ReleaseManifest } from '../release-manifest'
import { getDefaultSolanaNetwork, getSolanaNetworkProfile, type SolanaNetwork } from '../system-config'
import { isCurrentCredential } from './ledger'

function evidenceWhere(input: {
  projectId?: number
  projectVersionId?: number
  subjectType?: EvidenceSubjectType
  network?: SolanaNetwork
  status?: number
  signerAddress?: string
  transactionSignature?: string
}): Prisma.ReleaseCredentialWhereInput {
  return {
    ...(input.projectVersionId ? { projectVersionId: input.projectVersionId } : {}),
    subjectType: PROJECT_VERSION_EVIDENCE_SUBJECT,
    subjectManifestVersion: { in: SUPPORTED_MANIFEST_VERSIONS },
    ...(input.projectId
      ? { projectVersion: { projectId: input.projectId } }
      : {}),
    ...(input.network ? { network: input.network } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.signerAddress
      ? { signerAddress: input.signerAddress }
      : {}),
    ...(input.transactionSignature
      ? { transactionSignature: { contains: input.transactionSignature } }
      : {}),
  }
}

const evidenceRelations = {
  projectVersion: { include: { project: true } },
  issuerUser: true,
  attempts: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] },
} satisfies Prisma.ReleaseCredentialInclude

function evidenceDto(credential: Prisma.ReleaseCredentialGetPayload<{ include: typeof evidenceRelations }>) {
  const versionVisible =
    !credential.projectVersion.isDeleted &&
    credential.projectVersion.status === 1 &&
    !credential.projectVersion.project.isDeleted &&
    credential.projectVersion.project.status === 1
  const subjectVisible = versionVisible && credential.projectVersion.publishedAt !== null &&
    credential.projectVersion.manifestVersion === credential.subjectManifestVersion && credential.projectVersion.releaseId === credential.subjectId && credential.projectVersion.releaseHash === credential.subjectHash
  let manifest: ReleaseManifest
  try {
    const memo = JSON.parse(credential.memo) as { manifest: ReleaseManifest; installationId: string }
    manifest = parseReleaseManifest(canonicalReleaseManifest(memo.manifest), credential.subjectManifestVersion)
    if (releaseManifestHash(canonicalReleaseManifest(manifest)) !== credential.subjectHash) throw new Error('Evidence digest mismatch')
    if (typeof memo.installationId !== 'string' || !memo.installationId || canonicalProjectVersionEvidenceMemo({ installationId: memo.installationId, releaseId: credential.subjectId, manifest, releaseHash: credential.subjectHash, network: credential.network as SolanaNetwork, signer: credential.signerAddress }) !== credential.memo) throw new Error('Evidence publication binding mismatch')
  } catch { throw new HttpError('Stored publication evidence snapshot is invalid', 409, 409) }
  const issuer = attributedOperator(credential, 'issuerUserId', credential.issuerUser)
  return {
    id: String(credential.id),
    subjectType: credential.subjectType as EvidenceSubjectType,
    subjectId: credential.subjectId,
    subjectHash: credential.subjectHash,
    subjectManifestVersion: credential.subjectManifestVersion,
    projectVersionId: String(credential.projectVersionId),
    noteContentId: credential.noteContentId?.toString() ?? null,
    projectId: String(credential.projectVersion.projectId),
    projectName: manifest.projectName,
    version: manifest.version,
    manifest,
    contentHash: manifest.contentHash,
    releaseId: credential.projectVersion.releaseId,
    releaseHash: credential.projectVersion.releaseHash,
    manifestVersion: credential.projectVersion.manifestVersion,
    versionVisible,
    subjectVisible,
    issuer: issuer.displayName || issuer.username,
    network: credential.network,
    signerAddress: credential.signerAddress,
    memo: credential.memo,
    transactionSignature: credential.transactionSignature,
    status: credential.status,
    slot: credential.slot?.toString() ?? null,
    blockTime: credential.blockTime,
    feeLamports: credential.feeLamports?.toString() ?? null,
    finalizedAt: credential.finalizedAt,
    lastVerifiedAt: credential.lastVerifiedAt,
    createdAt: credential.createdAt,
    updatedAt: credential.updatedAt,
    attempts: credential.attempts.map((attempt) => ({
      id: String(attempt.id),
      status: attempt.status,
      signerAddress: attempt.signerAddress,
      transactionSignature: attempt.transactionSignature,
      failureCode: attempt.failureCode,
      failureMessage: attempt.failureMessage,
      expiresAt: attempt.expiresAt,
      submittedAt: attempt.submittedAt,
      finalizedAt: attempt.finalizedAt,
      createdAt: attempt.createdAt,
    })),
  }
}

export async function listReleaseEvidence(input: {
  projectId?: number
  projectVersionId?: number
  subjectType?: EvidenceSubjectType
  network?: SolanaNetwork
  status?: number
  signerAddress?: string
  transactionSignature?: string
  page: number
  pageSize: number
}) {
  const where = evidenceWhere(input)
  const [total, list, groups, defaultNetwork] = await Promise.all([
    prisma.releaseCredential.count({ where }),
    prisma.releaseCredential.findMany({
      where,
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        ...evidenceRelations,
      },
    }),
    prisma.releaseCredential.groupBy({ where: { subjectType: PROJECT_VERSION_EVIDENCE_SUBJECT, subjectManifestVersion: { in: SUPPORTED_MANIFEST_VERSIONS } }, by: ['network', 'status'], _count: { id: true } }),
    getDefaultSolanaNetwork(),
  ])
  const [mainnet, devnet] = await Promise.all([
    getSolanaNetworkProfile('mainnet'),
    getSolanaNetworkProfile('devnet'),
  ])
  return {
    list: list.map(evidenceDto),
    total,
    page: input.page,
    pageSize: input.pageSize,
    summary: groups.map((item) => ({
      network: item.network,
      status: item.status,
      count: item._count.id,
    })),
    defaultNetwork,
    networks: [mainnet, devnet].map((profile) => ({
      network: profile.network,
      enabled: profile.enabled,
      hasFallback: Boolean(profile.fallbackUrl),
      health: profile.health,
    })),
  }
}

export async function getAdminReleaseEvidence(id: number) {
  const credential = await prisma.releaseCredential.findUnique({
    where: { id },
    include: {
      ...evidenceRelations,
    },
  })
  if (!credential || !isCurrentCredential(credential)) throw new HttpError('Release evidence not found', 404, 404)
  return evidenceDto(credential)
}

async function readReleaseEvidence(signature: string, audience: EvidenceAudience) {
  const credential = await prisma.releaseCredential.findUnique({
    where: { transactionSignature: signature },
    include: {
      ...evidenceRelations,
    },
  })
  if (!credential || !evidenceVisible(credential.network, audience) || !isCurrentCredential(credential)) return null
  const stored = evidenceDto(credential)
  const redactEditorialSource =
    !stored.subjectVisible
  return {
    id: stored.id,
    subjectType: stored.subjectType,
    subjectId: stored.subjectId,
    subjectHash: stored.subjectHash,
    subjectManifestVersion: stored.subjectManifestVersion,
    projectVersionId: redactEditorialSource ? null : stored.projectVersionId,
    noteContentId: redactEditorialSource ? null : stored.noteContentId,
    projectId: redactEditorialSource ? null : stored.projectId,
    projectName: stored.projectName,
    version: stored.version,
    manifest: stored.manifest,
    contentHash: stored.contentHash,
    releaseId: stored.releaseId,
    releaseHash: redactEditorialSource ? null : stored.releaseHash,
    manifestVersion: redactEditorialSource ? null : stored.manifestVersion,
    versionVisible: stored.versionVisible,
    subjectVisible: stored.subjectVisible,
    network: stored.network,
    signerAddress: stored.signerAddress,
    memo: stored.memo,
    transactionSignature: stored.transactionSignature,
    status: stored.status,
    slot: stored.slot,
    blockTime: stored.blockTime,
    feeLamports: stored.feeLamports,
    finalizedAt: stored.finalizedAt,
    lastVerifiedAt: stored.lastVerifiedAt,
    createdAt: stored.createdAt,
  }
}

export async function getPublicReleaseEvidence(signature: string) {
  const evidence = await readReleaseEvidence(signature, 'public')
  if (!evidence) return null
  const version = evidence.projectVersionId ? await prisma.projectVersion.findUnique({ where: { id: Number(evidence.projectVersionId) }, select: { publicId: true, project: { select: { publicId: true } } } }) : null
  return { ...evidence, id: evidence.subjectId, projectVersionId: version?.publicId ?? null, projectId: version?.project.publicId ?? null, noteContentId: null }
}
export const getAdminReleaseEvidenceReceipt = (signature: string) => readReleaseEvidence(signature, 'admin')

export async function getPublicReleaseEvidenceManifest(signature: string, viewer: AccessViewer = null) {
  const evidence = await getPublicReleaseEvidence(signature)
  if (!evidence || !evidence.subjectVisible || !evidence.projectVersionId || !evidence.projectId) throw new HttpError('Public version evidence manifest not found', 404, 404)
  const resolved = await resolvePublicProjectIds({ id: evidence.projectId, versionId: evidence.projectVersionId })
  const release = await getProjectVersionManifest(resolved.versionId!, { publicProjectId: resolved.projectId, viewer })
  if (release.releaseHash !== evidence.subjectHash) throw new HttpError('Evidence no longer matches the publication', 409, 409)
  return { ...release, manifest: evidence.manifest, hash: release.releaseHash, subjectId: release.releaseId }
}

// 摘要只读已保存的清单和台账元数据，不加载正文，也不发起 RPC。
async function readProjectVersionEvidenceSummary(projectVersionId: number, options: { publicProjectId?: number; viewer?: AccessViewer }, audience: EvidenceAudience) {
  const version = await prisma.projectVersion.findFirst({
    where: { id: projectVersionId, isDeleted: false, publishedAt: { not: null }, manifestVersion: { in: SUPPORTED_MANIFEST_VERSIONS },
      ...(options.publicProjectId !== undefined ? { projectId: options.publicProjectId, status: 1, project: { isDeleted: false, status: 1 } } : {}),
    },
    select: { id: true, publicId: true, version: true, projectId: true, releaseId: true, releaseHash: true, releaseManifestJson: true, manifestVersion: true, publishedAt: true },
  })
  if (!version || !version.releaseId || !version.releaseHash || !version.publishedAt) throw new HttpError('Published version not found', 404, 404)
  let manifest: ReleaseManifest
  try {
    manifest = parseReleaseManifest(version.releaseManifestJson, version.manifestVersion)
    if (manifest.version !== version.version || releaseManifestHash(version.releaseManifestJson!) !== version.releaseHash) throw new Error('Digest mismatch')
  } catch { throw new HttpError('Publication snapshot integrity failed', 409, 409) }
  const [credentials, access] = await Promise.all([
    prisma.releaseCredential.findMany({ where: { projectVersionId, network: { in: evidenceNetworks(audience) }, subjectType: PROJECT_VERSION_EVIDENCE_SUBJECT, subjectManifestVersion: manifest.schema, subjectId: version.releaseId },
      select: { network: true, subjectHash: true, status: true, transactionSignature: true, signerAddress: true, blockTime: true, finalizedAt: true },
    }),
    resolveProjectAccess(version.projectId, options.viewer ?? null),
  ])
  if (credentials.some(item => item.subjectHash !== version.releaseHash)) throw new HttpError('Evidence digest differs from publication', 409, 409)
  return { projectVersionId: audience === 'public' ? version.publicId : String(version.id), releaseId: version.releaseId, releaseHash: version.releaseHash, manifest, publishedAt: version.publishedAt,
    canDownload: access.canDownload, downloadReason: access.downloadReason,
    networks: evidenceNetworks(audience).map(network => {
      const credential = credentials.find(item => item.network === network)
      return { network, status: credential?.status ?? null, transactionSignature: credential?.transactionSignature ?? null, signerAddress: credential?.signerAddress ?? null, blockTime: credential?.blockTime ?? null, finalizedAt: credential?.finalizedAt ?? null }
    }),
  }
}

export const getProjectVersionEvidenceSummary = (projectVersionId: number, options: { publicProjectId?: number; viewer?: AccessViewer } = {}) => readProjectVersionEvidenceSummary(projectVersionId, options, 'public')
export const getAdminProjectVersionEvidenceSummary = (projectVersionId: number, options: { viewer?: AccessViewer } = {}) => readProjectVersionEvidenceSummary(projectVersionId, options, 'admin')

async function verifyReleaseEvidence(signature: string, audience: EvidenceAudience) {
  const evidence = await readReleaseEvidence(signature, audience)
  if (!evidence) throw new HttpError('Release evidence not found', 404, 404)
  let chain: Awaited<ReturnType<typeof finalizedEvidenceTransaction>>
  try {
    chain = await finalizedEvidenceTransaction(evidence.network as SolanaNetwork, signature)
  } catch (error) {
    evidenceRpcError(error, 'verify public release evidence')
  }
  const integrity = evidence.subjectVisible && evidence.projectVersionId
    ? await getProjectVersionIntegrity(Number(evidence.projectVersionId)) : null
  const integrityVerified = integrity ? integrity.valid && integrity.computedHash === evidence.subjectHash : null
  let chainVerified = false
  if (chain && !chain.failed) {
    const storedAttempt = await prisma.releaseCredentialAttempt.findFirst({
      where: { credentialId: Number(evidence.id), transactionSignature: signature },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    })
    if (storedAttempt) {
      try {
        chainVerified = assertSignedProjectVersionEvidenceTransaction({ transaction: chain.transaction, memo: evidence.memo, signerAddress: evidence.signerAddress, messageHash: storedAttempt.messageHash }) === signature
      } catch { chainVerified = false }
    }
  }
  return {
    verified: chainVerified && integrityVerified === true, chainVerified, integrityVerified, evidence: audience === 'public' ? await getPublicReleaseEvidence(signature) : evidence,
    ...(chain && !chain.failed ? { chain: { slot: chain.slot.toString(), blockTime: chain.blockTime, feeLamports: chain.feeLamports.toString() } } : {}),
  }
}

export const verifyPublicReleaseEvidence = (signature: string) => verifyReleaseEvidence(signature, 'public')
export const verifyAdminReleaseEvidence = (signature: string) => verifyReleaseEvidence(signature, 'admin')
