/**
 * @file page.tsx
 * @project SlothVault
 * @module Public Evidence Receipt
 * @description Renders a durable public receipt for an exact note-content transaction signature.
 * @logic Display content revision metadata and protected manifest downloads, redact non-public note revision metadata, and preserve live-chain verification and explorer access.
 * @dependencies release evidence service, public evidence verifier, SystemFilingFooter, Ant Design
 * @index_tags public,evidence,receipt,verification,solana
 * @author holic512
 */
import {Alert, Tag} from 'antd'
import {BadgeCheck, Download, ExternalLink, FileKey2, Fingerprint, WalletCards} from 'lucide-react'
import type {Metadata} from 'next'
import Link from 'next/link'
import {notFound} from 'next/navigation'

import {PublicEvidenceVerifier} from '@/components/evidence/public-evidence-verifier'
import {PublicNavbar} from '@/components/shell/public-navbar'
import {SystemFilingFooter} from '@/components/shell/system-filing-footer'
import {createPageMetadata} from '@/i18n/metadata'
import {getPageViewer} from '@/server/auth/viewer'
import {resolveProjectAccess} from '@/server/services/content-access'
import {ProjectAccessNotice} from '@/components/project/project-access-notice'
import {resolvePublicProjectIds} from '@/server/services/public-content-ids'
import {getPublicReleaseEvidence} from '@/server/services/release-evidence'
import {getSystemBranding} from '@/server/services/system-branding'
import evidenceStyles from '@/styles/modules/evidence.module.css'

export const dynamic = 'force-dynamic'

function explorerUrl(signature: string, network: string) {
    return `https://explorer.solana.com/tx/${encodeURIComponent(signature)}${network === 'devnet' ? '?cluster=devnet' : ''}`
}

export async function generateMetadata({params}: {
    params: Promise<{ transactionSignature: string }>
}): Promise<Metadata> {
    const {transactionSignature} = await params
    return createPageMetadata('evidenceReceipt', {signature: `${transactionSignature.slice(0, 8)}…`})
}

export default async function EvidenceReceiptPage({params}: { params: Promise<{ transactionSignature: string }> }) {
    const {transactionSignature} = await params
    const evidence = await getPublicReleaseEvidence(transactionSignature)
    if (!evidence) notFound()
    const access = evidence.subjectVisible && evidence.projectId ? await resolveProjectAccess((await resolvePublicProjectIds({id: evidence.projectId})).projectId, await getPageViewer()) : null

    return <div className={`${evidenceStyles.root} public-page`}>
        <PublicNavbar branding={await getSystemBranding()}/>
        <main className="evidence-receipt-shell">
            <header className="evidence-receipt-header">
                <span className="evidence-receipt-seal"><BadgeCheck/></span>
                <div>
                    <p>SLOTHVAULT · PROJECT VERSION EVIDENCE</p>
                    <h1>项目版本凭证</h1>
                    <span>公开编号由 Solana 交易签名唯一确定</span>
                </div>
                <Tag color="success">MAINNET · 正式存证</Tag>
            </header>

            {!evidence.subjectVisible ? <Alert showIcon type="info" title={'来源内容当前不公开'}
                                               description={'该凭证绑定的内容不是当前公开、启用的项目版本；仅展示不可逆标识、哈希和链上信息。'}/> : null}

            <section className="evidence-receipt-paper">
                {evidence.subjectVisible ? <div className="evidence-receipt-title">
                    <span>{'来源内容'}</span><strong>{`${evidence.projectName} / ${evidence.version}`}</strong>
                </div> : null}
                <dl>
                    <div>
                        <dt>版本内容哈希</dt>
                        <dd><code>{evidence.contentHash}</code></dd>
                    </div>
                    <div>
                        <dt>上链状态</dt>
                        <dd>{evidence.status === 2 ? '已上链' : evidence.status === 1 ? '确认中' : evidence.status === -1 ? '失败' : '待签名'}</dd>
                    </div>
                    <div>
                        <dt><Fingerprint size={16}/>{'凭证哈希'}</dt>
                        <dd><code>{evidence.subjectHash}</code></dd>
                    </div>
                    <div>
                        <dt>稳定对象标识</dt>
                        <dd><code>{evidence.subjectId}</code></dd>
                    </div>
                    <div>
                        <dt><WalletCards size={16}/>签名钱包</dt>
                        <dd><code>{evidence.signerAddress}</code></dd>
                    </div>
                    <div>
                        <dt><FileKey2 size={16}/>交易签名</dt>
                        <dd><code>{evidence.transactionSignature}</code></dd>
                    </div>
                    <div>
                        <dt>网络</dt>
                        <dd>Solana Mainnet</dd>
                    </div>
                    <div>
                        <dt>区块位置</dt>
                        <dd>{evidence.slot || '待确认'}</dd>
                    </div>
                    <div>
                        <dt>区块时间</dt>
                        <dd>{evidence.blockTime ? new Date(evidence.blockTime).toLocaleString('zh-CN') : '待确认'}</dd>
                    </div>
                    <div>
                        <dt>交易费用</dt>
                        <dd>{evidence.feeLamports ? `${evidence.feeLamports} lamports` : '待确认'}</dd>
                    </div>
                    <div>
                        <dt>协议 Memo</dt>
                        <dd><code>{evidence.memo}</code></dd>
                    </div>
                </dl>
                <div className="evidence-receipt-actions">
                    {access?.canDownload ?
                        <a href={`/api/evidence/${transactionSignature}/manifest`} download>下载 Manifest <Download
                            size={14}/></a> : null}
                    <a href={explorerUrl(transactionSignature, evidence.network)} target="_blank" rel="noreferrer">Solana
                        Explorer <ExternalLink size={14}/></a>
                    {evidence.subjectVisible ? <Link
                        href={`/project/${evidence.projectId}/v/${evidence.projectVersionId}/docs`}>{'查看正文'}</Link> : null}
                </div>
            </section>
            {access ? <ProjectAccessNotice access={access} capability="download"/> : null}
            <PublicEvidenceVerifier signature={transactionSignature}/>
            <p className="evidence-receipt-disclaimer">本凭证仅证明所示钱包签署了包含该{'项目版本凭证'}哈希的交易，不表示
                NFT 所有权、版权归属、接收人身份或可转移资产。</p>
        </main>
        <SystemFilingFooter/>
    </div>
}
