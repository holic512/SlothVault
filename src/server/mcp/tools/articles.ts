/**
 * @file articles.ts
 * @project SlothVault
 * @module MCP Article Tools
 * @description Registers MCP article reads and content mutations with explicit publication and withdrawal.
 * @logic List metadata without reading bodies, fetch full details on demand, and separate content updates from publication and withdrawal; permission writes remain in the web administrator interface.
 * @dependencies MCP TypeScript SDK, zod, document limits, admin article service, MCP tool contracts
 * @index_tags mcp,tools,article,content,draft
 * @author holic512
 */
import 'server-only'

import {z} from 'zod'

import {collectMcpToolDefinitions, type McpToolDefinition} from '@/server/mcp/registry'

import {documentSchema} from '@/modules/document/core'
import {
    createAdminArticle,
    getAdminArticle,
    listAdminArticles,
    publishAdminArticle,
    updateAdminArticle,
    withdrawAdminArticle,
} from '@/server/services/admin-articles'

import {
    CREATE_ANNOTATIONS,
    decimalIdSchema,
    isoDateSchema,
    mcpId,
    pageSchema,
    pageSizeSchema,
    paginationOutputShape,
    READ_ONLY_ANNOTATIONS,
    runMcpTool,
    statusSchema,
    UPDATE_ANNOTATIONS,
} from './common'

const membershipSummarySchema = z.object({
    id: decimalIdSchema,
    name: z.string(),
    rank: z.number().int(),
}).nullable()

const articleListOutputSchema = z.object({
    id: decimalIdSchema,
    title: z.string(),
    summary: z.string().nullable(),
    cover: z.string().nullable(),
    status: z.number().int(),
    requiredMembershipLevelId: decimalIdSchema.nullable(),
    requiredMembershipLevel: membershipSummarySchema,
    allowedMembershipLevelIds: z.array(decimalIdSchema),
    allowedMembershipLevels: z.array(z.object({
        id: decimalIdSchema,
        name: z.string(),
        rank: z.number().int(),
        status: z.number().int()
    })),
    publishedAt: isoDateSchema.nullable(),
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
    isDeleted: z.boolean(),
})

const articleOutputSchema = articleListOutputSchema.extend({content: documentSchema})

const articleValuesSchema = {
    title: z.string().trim().min(1).max(255),
    summary: z.string().trim().max(500).nullable().optional(),
    cover: z.string().max(500).nullable().optional(),
    content: documentSchema.describe('Document v1 对象（不是字符串）；先查询 content.document.capabilities 或使用 content.document.from_markdown 转换。'),
}

const updateArticleSchema = z.strictObject({
    articleId: decimalIdSchema,
    title: articleValuesSchema.title.optional(),
    summary: articleValuesSchema.summary,
    cover: articleValuesSchema.cover,
    content: articleValuesSchema.content.optional(),
}).refine(
    ({title, summary, cover, content}) =>
        title !== undefined || summary !== undefined || cover !== undefined ||
        content !== undefined,
    {message: '至少提供一个需要更新的文章字段。'},
)

export const articleToolDefinitions: McpToolDefinition[] = collectMcpToolDefinitions((server) => {
    server.defineTool(
        'content.article.list',
        {
            title: '列出文章',
            description: '分页读取未删除文章的元数据及会员访问要求，不返回正文。定位文章后用 content.article.get 按需读取正文。该工具只读。',
            inputSchema: z.strictObject({
                page: pageSchema,
                pageSize: pageSizeSchema,
                keyword: z.string().trim().max(120).default(''),
                status: statusSchema.optional(),
            }),
            outputSchema: z.object({
                list: z.array(articleListOutputSchema),
                ...paginationOutputShape,
            }),
            annotations: READ_ONLY_ANNOTATIONS,
        },
        async ({page, pageSize, keyword, status}) => runMcpTool('content.article.list', async () =>
            listAdminArticles({
                page,
                pageSize,
                skip: (page - 1) * pageSize,
                keyword: keyword.trim(),
                status,
            })),
    )

    server.defineTool(
        'content.article.get',
        {
            title: '读取文章',
            description: '按 ID 读取完整文章正文和管理员元数据。该工具只读。',
            inputSchema: z.strictObject({articleId: decimalIdSchema}),
            outputSchema: articleOutputSchema,
            annotations: READ_ONLY_ANNOTATIONS,
        },
        async ({articleId}) => runMcpTool('content.article.get', async () =>
            getAdminArticle(mcpId(articleId, 'articleId'))),
    )

    server.defineTool(
        'content.article.create',
        {
            title: '创建文章草稿',
            description: '创建未发布文章。正文引用的图片和附件必须先上传成功，使用实际返回的 filePath；会员允许名单通过网页后台配置，发布前请核对权限。',
            inputSchema: z.strictObject(articleValuesSchema),
            outputSchema: articleOutputSchema,
            annotations: CREATE_ANNOTATIONS,
        },
        async ({title, summary, cover, content}) =>
            runMcpTool('content.article.create', async () => createAdminArticle({
                title,
                summary,
                cover,
                content,
            })),
    )

    server.defineTool(
        'content.article.update',
        {
            title: '更新文章内容',
            description: '更新文章内容字段；正文引用的图片和附件必须先上传成功，使用实际返回的 filePath；会员允许名单仅通过网页后台修改。该工具不发布、撤回、删除或恢复文章。',
            inputSchema: updateArticleSchema,
            outputSchema: articleOutputSchema,
            annotations: UPDATE_ANNOTATIONS,
        },
        async ({articleId, title, summary, cover, content}) =>
            runMcpTool('content.article.update', async () => updateAdminArticle(
                mcpId(articleId, 'articleId'),
                {
                    title,
                    summary,
                    cover,
                    content,
                },
            )),
    )
    server.defineTool(
        'content.article.publish',
        {
            title: '发布文章',
            description: '校验标题和正文后发布文章。',
            inputSchema: z.strictObject({articleId: decimalIdSchema}),
            outputSchema: articleOutputSchema,
            annotations: UPDATE_ANNOTATIONS,
        },
        async ({articleId}) => runMcpTool('content.article.publish', async () =>
            publishAdminArticle(mcpId(articleId, 'articleId'))),
    )

    server.defineTool(
        'content.article.withdraw',
        {
            title: '撤回文章',
            description: '隐藏文章并保留原文，后续可重新发布。',
            inputSchema: z.strictObject({articleId: decimalIdSchema}),
            outputSchema: articleOutputSchema,
            annotations: UPDATE_ANNOTATIONS,
        },
        async ({articleId}) => runMcpTool('content.article.withdraw', async () =>
            withdrawAdminArticle(mcpId(articleId, 'articleId'))),
    )

})
