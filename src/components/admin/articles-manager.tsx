'use client'

/**
 * @file articles-manager.tsx
 * @project SlothVault
 * @module Independent Article Administration
 * @description Provides the administrator archive for searching, publishing, withdrawing, and soft-deleting standalone blog articles.
 * @logic Keep article lifecycle actions explicit, preserve pagination filters, and route all body editing into the dedicated article workspace.
 * @dependencies Ant Design, React Query, next-intl, Next navigation, article administration API
 * @index_tags admin,article,blog,list,lifecycle
 * @author holic512
 */
import {useState} from 'react'

import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {App, Button, Input, Select, Space, Table, Tag, Typography} from 'antd'
import type {ColumnsType} from 'antd/es/table'
import {EyeOff, FilePenLine, Plus, RefreshCw, Rocket, Trash2} from 'lucide-react'
import {useLocale, useTranslations} from 'next-intl'
import {useRouter} from 'next/navigation'

import {AdminPage, AdminPageActions, AdminTablePanel} from '@/components/admin/admin-page'
import {formatAdminDate, formatAdminError} from '@/lib/admin-localization'
import {apiFetch} from '@/lib/api-client'

type ArticleListItem = {
    id: string
    title: string
    summary: string | null
    cover: string | null
    status: number
    requiredMembershipLevelId: string | null
    allowedMembershipLevels: Array<{ id: string; name: string; rank: number; status: number }>
    publishedAt: string | null
    createdAt: string
    updatedAt: string
    isDeleted: boolean
}

type ArticleListData = {
    list: ArticleListItem[]
    page: number
    pageSize: number
    total: number
}

export function ArticlesManager() {
    const t = useTranslations('AdminMM.articles')
    const errorT = useTranslations('AdminMM.errors')
    const locale = useLocale()
    const router = useRouter()
    const queryClient = useQueryClient()
    const {message, modal} = App.useApp()
    const [page, setPage] = useState(1)
    const [pageSize, setPageSize] = useState(20)
    const [keyword, setKeyword] = useState('')
    const [status, setStatus] = useState<string>()

    const query = useQuery({
        queryKey: ['admin-articles', page, pageSize, keyword, status],
        queryFn: () => {
            const params = new URLSearchParams({page: String(page), pageSize: String(pageSize)})
            if (keyword.trim()) params.set('keyword', keyword.trim())
            if (status !== undefined) params.set('status', status)
            return apiFetch<ArticleListData>(`/api/admin/mm/article?${params}`)
        },
    })

    const refresh = () => queryClient.invalidateQueries({queryKey: ['admin-articles']})
    const lifecycle = useMutation({
        mutationFn: async ({article, action}: {
            article: ArticleListItem;
            action: 'publish' | 'withdraw' | 'delete'
        }) => {
            if (action === 'delete') {
                return apiFetch<ArticleListItem>(`/api/admin/mm/article/${article.id}`, {method: 'DELETE'})
            }
            return apiFetch<ArticleListItem>(`/api/admin/mm/article/${article.id}/${action}`, {
                method: 'POST',
                body: JSON.stringify({}),
            })
        },
        onSuccess: async (_data, variables) => {
            message.success(t(`messages.${variables.action}Success`))
            await refresh()
        },
        onError: (error) => message.error(formatAdminError(error, errorT)),
    })

    const confirmDelete = (article: ArticleListItem) => {
        modal.confirm({
            title: t('messages.deleteTitle'),
            content: t('messages.deleteConfirm', {title: article.title}),
            okText: t('actions.delete'),
            cancelText: t('actions.cancel'),
            okButtonProps: {danger: true},
            onOk: () => lifecycle.mutateAsync({article, action: 'delete'}),
        })
    }

    const columns: ColumnsType<ArticleListItem> = [
        {
            title: t('table.article'),
            dataIndex: 'title',
            render: (_value, row) => (
                <div className="admin-article-cell">
          <span className="admin-article-thumb">
            {row.cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={row.cover} alt=""/>
            ) : row.title.charAt(0)}
          </span>
                    <span>
            <Typography.Text strong>{row.title}</Typography.Text>
            <Typography.Text type="secondary" ellipsis>{row.summary || t('table.noSummary')}</Typography.Text>
          </span>
                </div>
            ),
        },
        {
            title: t('table.status'),
            dataIndex: 'status',
            width: 120,
            render: (_value, row) => row.isDeleted
                ? <Tag color="error">{t('status.deleted')}</Tag>
                : row.status === 1
                    ? <Tag color="success">{t('status.published')}</Tag>
                    : <Tag color="warning">{t('status.draft')}</Tag>,
        },
        {
            title: t('table.access'),
            dataIndex: 'allowedMembershipLevels',
            width: 150,
            render: (value: ArticleListItem['allowedMembershipLevels']) => value?.length
                ? <Space wrap>{value.map((item) => <Tag key={item.id} color="purple">{item.name}</Tag>)}</Space>
                : <Tag color="cyan">{t('table.public')}</Tag>,
        },
        {
            title: t('table.publishedAt'),
            dataIndex: 'publishedAt',
            width: 150,
            render: (value) => value ? new Date(value).toLocaleDateString() : '-',
        },
        {
            title: t('table.updatedAt'),
            dataIndex: 'updatedAt',
            width: 170,
            render: (value) => formatAdminDate(locale, value),
        },
        {
            title: t('table.operations'),
            fixed: 'right',
            width: 280,
            render: (_value, row) => (
                <Space size={2} wrap>
                    {!row.isDeleted ? (
                        <Button type="link" icon={<FilePenLine size={14}/>}
                                onClick={() => router.push(`/admin/mm/articles/${row.id}`)}>
                            {t('actions.edit')}
                        </Button>
                    ) : null}
                    {!row.isDeleted && row.status === 0 ? (
                        <Button type="link" icon={<Rocket size={14}/>}
                                onClick={() => lifecycle.mutate({article: row, action: 'publish'})}>
                            {t('actions.publish')}
                        </Button>
                    ) : null}
                    {!row.isDeleted && row.status === 1 ? (
                        <Button type="link" icon={<EyeOff size={14}/>}
                                onClick={() => lifecycle.mutate({article: row, action: 'withdraw'})}>
                            {t('actions.withdraw')}
                        </Button>
                    ) : null}
                    <Button type="link" danger icon={<Trash2 size={14}/>}
                            onClick={() => confirmDelete(row)}>{t('actions.delete')}</Button>
                </Space>
            ),
        },
    ]

    return (
        <AdminPage>
            <AdminPageActions>
                <Space>
                    <Button icon={<RefreshCw size={15}/>} loading={query.isFetching}
                            onClick={() => void refresh()}>{t('actions.refresh')}</Button>
                    <Button type="primary" icon={<Plus size={15}/>}
                            onClick={() => router.push('/admin/mm/articles/new')}>{t('actions.create')}</Button>
                </Space>
            </AdminPageActions>

            <div className="admin-toolbar-card">
                <div className="admin-filters">
                    <Input.Search
                        allowClear
                        value={keyword}
                        placeholder={t('filters.keyword')}
                        onChange={(event) => setKeyword(event.target.value)}
                        onSearch={() => setPage(1)}
                    />
                    <Select
                        allowClear
                        value={status}
                        placeholder={t('filters.status')}
                        onChange={(value) => {
                            setStatus(value);
                            setPage(1)
                        }}
                        options={[
                            {label: t('status.draft'), value: '0'},
                            {label: t('status.published'), value: '1'},
                        ]}
                    />
                </div>
            </div>

            <AdminTablePanel>
                <Table
                    rowKey="id"
                    loading={query.isLoading}
                    dataSource={query.data?.list || []}
                    columns={columns}
                    scroll={{x: 960}}
                    pagination={{
                        current: page,
                        pageSize,
                        total: query.data?.total || 0,
                        showSizeChanger: true,
                        onChange: (nextPage, nextPageSize) => {
                            setPage(nextPage);
                            setPageSize(nextPageSize)
                        },
                    }}
                />
            </AdminTablePanel>
        </AdminPage>
    )
}
