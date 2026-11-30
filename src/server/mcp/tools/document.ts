/**
 * @file document.ts
 * @project SlothVault
 * @module MCP document tools
 * @description Read-only discovery, conversion and validation for all document-writing tools.
 * @logic Return versioned data and path diagnostics without mutating records or executing content.
 * @dependencies document contract, Markdown importer, MCP registry
 * @index_tags mcp,document,schema,conversion
 * @author holic512
 */
import 'server-only'
import {z} from 'zod'
import {documentCapabilities, documentSchema} from '@/modules/document/core'
import {fromMarkdown} from '@/modules/document/interop/markdown'
import {collectMcpToolDefinitions} from '@/server/mcp/registry'
import {READ_ONLY_ANNOTATIONS, runMcpTool} from './common'

export const documentToolDefinitions = collectMcpToolDefinitions(server => {
    server.defineTool('content.document.capabilities', {
            title: '查询文档节点',
            description: '只读返回 Document v1 的根示例、节点、子节点规则、标记及模块属性 Schema 和预设。',
            inputSchema: z.strictObject({}),
            outputSchema: z.object({
                version: z.number(),
                root: documentSchema,
                nodes: z.array(z.looseObject({type: z.string(), content: z.string()})),
                marks: z.array(z.looseObject({type: z.string()}))
            }),
            annotations: READ_ONLY_ANNOTATIONS
        },
        async () => runMcpTool('content.document.capabilities', async () => documentCapabilities()))
    server.defineTool('content.document.validate', {
            title: '校验文档对象',
            description: '按节点路径返回错误，不保存、不发布、不渲染。传 JSON 对象而非序列化字符串。',
            inputSchema: z.strictObject({document: z.unknown()}),
            outputSchema: z.object({
                valid: z.boolean(),
                issues: z.array(z.object({path: z.array(z.union([z.string(), z.number()])), message: z.string()}))
            }),
            annotations: READ_ONLY_ANNOTATIONS
        },
        async ({document}) => runMcpTool('content.document.validate', async () => {
            const r = documentSchema.safeParse(document);
            return {
                valid: r.success,
                issues: r.error?.issues.map(i => ({
                    path: i.path.map(k => typeof k === 'number' ? k : String(k)),
                    message: i.message
                })) || []
            }
        }))
    server.defineTool('content.document.from_markdown', {
            title: '从 Markdown 导入文档对象',
            description: '只读转换 Markdown，返回可直接用作 content 的 document 对象。不支持的结构保留为安全渲染的片段。',
            inputSchema: z.strictObject({markdown: z.string().max(500_000)}),
            outputSchema: z.object({document: documentSchema}),
            annotations: READ_ONLY_ANNOTATIONS
        },
        async ({markdown}) => runMcpTool('content.document.from_markdown', async () => ({document: fromMarkdown(markdown)})))
})
