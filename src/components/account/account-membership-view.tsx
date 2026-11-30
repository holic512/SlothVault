'use client'

/**
 * @file account-membership-view.tsx
 * @project SlothVault
 * @module Account Membership Center
 * @description Shows concurrent independent entitlements, point-priced types, and immutable membership grant history for the signed-in user.
 * @logic Read authoritative membership and point data, let users purchase only through the protected API, and refresh account balances after a successful grant.
 * @dependencies React Query, Ant Design, account shell, account membership API
 * @index_tags account,membership,points,purchase,history
 * @author holic512
 */
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {App, Button, Descriptions, Space, Table, Typography} from 'antd'
import {CalendarClock, Check, Coins, Crown, Infinity, LockKeyhole, ShoppingCart} from 'lucide-react'
import Link from 'next/link'
import {useLocale, useTranslations} from 'next-intl'

import {AccountCard} from '@/components/account/account-card'
import {AccountQueryError} from '@/components/account/account-query-error'
import {apiFetch} from '@/lib/api-client'

type MembershipLevel = {
    id: string
    name: string
    rank: number
    pricePoints: number
    validityDays: number | null
    status: number
}

type MembershipGrant = {
    id: string
    membershipLevel: MembershipLevel
    source: string
    pointsCost: number | null
    grantedAt: string
    expiresAt: string | null
    revokedAt: string | null
    active: boolean
}

type MembershipData = {
    pointsBalance: number
    activeMemberships: Array<{
        id: string
        name: string
        rank: number
        expiresAt: string | null
        source: string
    }>
    levels: MembershipLevel[]
    grants: MembershipGrant[]
}

export function AccountMembershipView() {
    const t = useTranslations('Account.membership')
    const locale = useLocale()
    const queryClient = useQueryClient()
    const {message, modal} = App.useApp()
    const membershipQuery = useQuery({
        queryKey: ['account-membership'],
        queryFn: () => apiFetch<MembershipData>('/api/account/membership'),
    })
    const purchaseMutation = useMutation({
        mutationFn: (membershipLevelId: string) => apiFetch<{
            pointsBalance: number;
            membership: MembershipData['activeMemberships'][number]
        }>(
            '/api/account/membership',
            {method: 'POST', body: JSON.stringify({membershipLevelId: Number(membershipLevelId)})},
        ),
        onSuccess: async () => {
            message.success(t('purchased'))
            await Promise.all([
                queryClient.invalidateQueries({queryKey: ['account-membership']}),
                queryClient.invalidateQueries({queryKey: ['account-points']}),
                queryClient.invalidateQueries({queryKey: ['session-user']}),
            ])
        },
        onError: (error) => message.error(error.message),
    })
    const data = membershipQuery.data
    const expiryLabel = (expiresAt: string | null) => expiresAt ? new Date(expiresAt).toLocaleString(locale) : t('permanent')

    const confirmPurchase = (level: MembershipLevel) => {
        modal.confirm({
            title: t('purchaseTitle', {name: level.name}),
            content: level.validityDays ? t('purchaseDuration', {
                points: level.pricePoints,
                days: level.validityDays
            }) : t('purchasePermanent', {points: level.pricePoints}),
            okText: t('confirm'),
            cancelText: t('cancel'),
            onOk: () => purchaseMutation.mutateAsync(level.id),
        })
    }

    return (
        <div className="account-route membership-route">
            {membershipQuery.isError ? (
                <AccountQueryError retry={() => void membershipQuery.refetch()}/>
            ) : (
                <>
                    <div className="membership-summary-grid">
                        <AccountCard className="membership-current-card" loading={membershipQuery.isLoading}>
                            <Space orientation="vertical" size={10} className="full-width">
                                <Typography.Text type="secondary">{t('current')}</Typography.Text>
                                {data?.activeMemberships.length ? data.activeMemberships.map((membership) => (
                                    <div key={membership.id}>
                                        <Typography.Title level={3}><Crown size={20}/> {membership.name}
                                        </Typography.Title>
                                        <Descriptions size="small" column={1}>
                                            <Descriptions.Item
                                                label={t('validity')}>{expiryLabel(membership.expiresAt)}</Descriptions.Item>
                                        </Descriptions>
                                    </div>
                                )) : (
                                    <div className="membership-empty-current">
                                        <Crown size={24}/>
                                        <div><strong>{t('noCurrent')}</strong><p>{t('chooseLevel')}</p></div>
                                    </div>
                                )}
                            </Space>
                        </AccountCard>
                        <AccountCard className="membership-points-card"
                                     title={<span className="account-card-title"><Coins
                                         size={16}/>{t('availablePoints')}</span>} loading={membershipQuery.isLoading}>
                            <Typography.Title level={2}>{data?.pointsBalance ?? 0}</Typography.Title>
                            <Typography.Text type="secondary">{t('pointsHint')}</Typography.Text>
                            <Link className="account-text-link" href="/account/points">{t('managePoints')}</Link>
                        </AccountCard>
                    </div>

                    <section className="membership-levels-section" aria-labelledby="membership-levels-title">
                        <h2 id="membership-levels-title" className="account-section-title">{t('availableLevels')}</h2>
                        {membershipQuery.isLoading ? <AccountCard loading>{null}</AccountCard> : null}
                        {data?.levels.length ? (
                            <div className="membership-level-grid">
                                {data.levels.map((level) => {
                                    const owned = data.activeMemberships.find((item) => item.id === level.id)
                                    const permanentCurrent = Boolean(owned && owned.expiresAt === null)
                                    const insufficient = (data.pointsBalance ?? 0) < level.pricePoints
                                    return (
                                        <AccountCard key={level.id} className="membership-level-card">
                                            <h3 className="membership-level-card-heading">{level.name}</h3>
                                            <strong className="membership-level-price"><Coins
                                                size={17}/>{t('price', {points: level.pricePoints})}</strong>
                                            <span className="membership-level-duration">
                        {level.validityDays ? <><CalendarClock
                            size={14}/>{t('duration', {days: level.validityDays})}</> : <><Infinity
                            size={14}/>{t('permanent')}</>}
                      </span>
                                            <Button
                                                type="primary"
                                                icon={permanentCurrent ? <Check size={15}/> : <ShoppingCart size={15}/>}
                                                disabled={permanentCurrent || insufficient}
                                                loading={purchaseMutation.isPending && purchaseMutation.variables === level.id}
                                                onClick={() => confirmPurchase(level)}
                                            >
                                                {permanentCurrent ? t('owned') : insufficient ? t('insufficient') : owned ? t('renew') : t('purchase')}
                                            </Button>
                                        </AccountCard>
                                    )
                                })}
                            </div>
                        ) : !membershipQuery.isLoading &&
                            <AccountCard><p className="account-empty-copy">{t('noLevels')}</p></AccountCard>}
                    </section>

                    <AccountCard className="membership-history-card"
                                 title={<span className="account-card-title"><LockKeyhole
                                     size={16}/>{t('history')}</span>}>
                        <Table<MembershipGrant>
                            rowKey="id"
                            size="small"
                            loading={membershipQuery.isLoading}
                            dataSource={data?.grants || []}
                            pagination={{pageSize: 10, hideOnSinglePage: true}}
                            scroll={{x: 720}}
                            columns={[
                                {title: t('table.level'), dataIndex: ['membershipLevel', 'name']},
                                {
                                    title: t('table.source'),
                                    dataIndex: 'source',
                                    render: (value) => value === 'POINT_PURCHASE' ? t('table.purchase') : t('table.granted')
                                },
                                {
                                    title: t('table.grantedAt'),
                                    dataIndex: 'grantedAt',
                                    render: (value) => new Date(value).toLocaleString(locale)
                                },
                                {
                                    title: t('table.expiresAt'),
                                    dataIndex: 'expiresAt',
                                    render: (value) => expiryLabel(value)
                                },
                                {
                                    title: t('table.status'),
                                    dataIndex: 'active',
                                    render: (_value, item) => <span className="account-status-value"
                                                                    data-attention={!item.revokedAt && !item.active ? 'true' : undefined}>{item.revokedAt ? t('table.revoked') : item.active ? t('table.active') : t('table.expired')}</span>
                                },
                            ]}
                        />
                    </AccountCard>
                </>
            )}
        </div>
    )
}
