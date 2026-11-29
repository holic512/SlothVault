/**
 * @file release-evidence-chain.ts
 * @project SlothVault
 * @module 发布存证 RPC
 * @description 执行 Solana 存证查询、广播与网络健康探测。
 * @logic 连接故障时使用备用 RPC；单端点探测独立限时，将归一化后的结果写入网络健康快照。
 * @dependencies @solana/web3.js, system-config
 * @index_tags evidence,solana,rpc,failover,finalization,network-health
 * @author holic512
 */
import 'server-only'

import { Connection, Message, SendTransactionError, SolanaJSONRPCError, Transaction } from '@solana/web3.js'

import { HttpError } from '@/server/http/errors'
import {
  getSolanaNetworkProfile,
  saveNetworkHealth,
  type NetworkHealthSnapshot,
  type SolanaNetwork,
} from '@/server/services/system-config'
import type { RpcProbeResult } from '@/types/admin-rpc'
import { evidenceLog } from '@/lib/evidence-diagnostics'

export const RPC_PROBE_TIMEOUT_MS = 8_000

type EvidenceRpcOptions = { mainnetOnly?: boolean; timeoutMs?: number }
function rpcConnection(url: string, options: EvidenceRpcOptions = {}) {
  return new Connection(url, {
    ...(options.timeoutMs ? { disableRetryOnRateLimit: true, fetch: (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => fetch(input, { ...init, signal: AbortSignal.timeout(options.timeoutMs!) }) } : {}),
    commitment: 'confirmed',
    confirmTransactionInitialTimeout: 45_000,
  })
}

export function isEvidenceRpcConnectionFailure(error: unknown) {
  // SendTransactionError.message embeds program logs, including arbitrary Memo
  // content. Only inspect the RPC message when deciding whether to fail over.
  const text = error instanceof SendTransactionError ? error.transactionError.message
    : error instanceof Error ? `${error.name} ${error.message}` : String(error)
  return /fetch|network|socket|timeout|timed out|ECONN|ENOTFOUND|429|503|502|504|failed to get/i.test(text)
}

export async function withEvidenceRpc<T>(
  network: SolanaNetwork,
  operation: (connection: Connection) => Promise<T>,
  options: EvidenceRpcOptions = {},
) {
  const profile = await getSolanaNetworkProfile(network)
  const run = async (url: string) => {
    const connection = rpcConnection(url, options)
    if (options.mainnetOnly && (network !== 'mainnet' || await connection.getGenesisHash() !== '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp')) throw new HttpError('Evidence RPC must be Solana Mainnet', 409)
    return operation(connection)
  }
  try {
    return await run(profile.primaryUrl)
  } catch (error) {
    if (!profile.fallbackUrl || !isEvidenceRpcConnectionFailure(error)) throw error
    return run(profile.fallbackUrl)
  }
}

export function evidenceRpcError(error: unknown, operation: string): never {
  if (error instanceof HttpError) throw error
  evidenceLog(`rpc.${operation.replaceAll(' ', '_')}.failed`, { rpcUnavailable: isEvidenceRpcConnectionFailure(error) }, true)
  if (isEvidenceRpcConnectionFailure(error)) {
    throw new HttpError('Solana RPC is unavailable; the evidence record can be reconciled later', 503, 503)
  }
  throw new HttpError(`Unable to ${operation}`, 500, 500)
}

export async function finalizedEvidenceTransaction(
  network: SolanaNetwork,
  signature: string,
  options: EvidenceRpcOptions = {},
) {
  return withEvidenceRpc(network, async (connection) => {
    const transaction = await connection.getTransaction(signature, {
      commitment: 'finalized',
      maxSupportedTransactionVersion: 0,
    })
    if (!transaction) return null
    if (transaction.version !== 'legacy') {
      throw new HttpError('Evidence transaction must use the legacy message format', 409, 409)
    }
    const legacy = Transaction.populate(
      transaction.transaction.message as Message,
      transaction.transaction.signatures,
    )
    return {
      transaction: legacy,
      slot: BigInt(transaction.slot),
      blockTime: transaction.blockTime == null
        ? null
        : new Date(transaction.blockTime * 1_000),
      feeLamports: BigInt(transaction.meta?.fee ?? 0),
      failed: transaction.meta?.err != null,
    }
  }, options)
}

export async function testEvidenceEndpoint(url: string, signal?: AbortSignal): Promise<RpcProbeResult & {
  configured: boolean
  ok: boolean
  error: string | null
}> {
  if (!url) return { configured: false, ok: false, status: 'unconfigured', latencyMs: null, error: null, errorCode: null, httpStatus: null }
  const started = performance.now()
  const controller = new AbortController()
  let timedOut = false
  let httpStatus: number | null = null
  let fetchFailed = false
  const cancel = () => controller.abort(new Error('RPC probe cancelled'))
  signal?.addEventListener('abort', cancel, { once: true })
  if (signal?.aborted) cancel()
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new Error('RPC probe timed out'))
  }, RPC_PROBE_TIMEOUT_MS)
  try {
    const connection = new Connection(url, {
      commitment: 'confirmed',
      disableRetryOnRateLimit: true,
      fetch: async (input, init) => {
        try {
          const response = await fetch(input, { ...init, signal: controller.signal })
          if (!response.ok) httpStatus = response.status
          return response
        } catch (error) {
          fetchFailed = true
          throw error
        }
      },
    })
    await connection.getLatestBlockhash('confirmed')
    return { configured: true, ok: true, status: 'success', latencyMs: Math.round(performance.now() - started), error: null, errorCode: null, httpStatus: null }
  } catch (error) {
    const errorCode = httpStatus !== null ? 'HTTP_ERROR'
      : error instanceof SolanaJSONRPCError || (error instanceof Error && error.message.includes('SolanaJSONRPCError:')) ? 'RPC_ERROR'
        : fetchFailed || controller.signal.aborted ? 'NETWORK_ERROR' : 'INVALID_RESPONSE'
    return {
      configured: true,
      ok: false,
      status: timedOut ? 'timeout' : 'error',
      latencyMs: Math.round(performance.now() - started),
      error: timedOut ? 'RPC probe timed out' : httpStatus !== null ? `RPC HTTP ${httpStatus}` : errorCode,
      errorCode: timedOut ? null : errorCode,
      httpStatus,
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

export async function testReleaseEvidenceNetworks(network?: SolanaNetwork) {
  const networks: SolanaNetwork[] = network ? [network] : ['mainnet', 'devnet']
  const results = []
  for (const item of networks) {
    const profile = await getSolanaNetworkProfile(item)
    const [primary, fallback] = await Promise.all([
      testEvidenceEndpoint(profile.primaryUrl),
      testEvidenceEndpoint(profile.fallbackUrl),
    ])
    const snapshot: NetworkHealthSnapshot = {
      testedAt: new Date().toISOString(),
      primary: { ok: primary.ok, latencyMs: primary.latencyMs, error: primary.error },
      fallback: {
        configured: fallback.configured,
        ok: fallback.ok,
        latencyMs: fallback.latencyMs,
        error: fallback.error,
      },
    }
    await saveNetworkHealth(item, snapshot)
    results.push({ network: item, enabled: profile.enabled, health: snapshot })
  }
  return { networks: results }
}
