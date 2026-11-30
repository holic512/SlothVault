/**
 * @file prompts.ts
 * @project SlothVault
 * @module MCP Workflow Prompts
 * @description Registers reusable administrator workflows for creating project drafts, organizing notes, and checking publication readiness.
 * @logic Return direct-execution instructions that reference only registered MCP tools, respect immutable releases, stop on exact project-name conflicts, and publish only for a user-requested publication workflow.
 * @dependencies MCP TypeScript SDK, zod, mcp tool contracts
 * @index_tags mcp,prompts,workflow,project-draft,note-organization,preflight
 * @author holic512
 */
import 'server-only'

import type {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js'
import {z} from 'zod'

import {decimalIdSchema} from './tools/common'

function workflowMessage(text: string) {
    return {
        messages: [{
            role: 'user' as const,
            content: {type: 'text' as const, text},
        }],
    }
}

export function registerAdminMcpPrompts(server: McpServer) {
    server.registerPrompt(
        'workflow.create_project_draft',
        {
            title: '创建项目草稿',
            description: '创建项目、版本草稿，并可按提纲建立分类、笔记和正文。',
            argsSchema: {
                projectName: z.string().trim().min(1).max(128),
                version: z.string().trim().min(1).max(64),
                description: z.string().optional(),
                outline: z.string().optional(),
            },
        },
        ({projectName, version, description, outline}) => workflowMessage(`
请直接执行 SlothVault 项目草稿创建工作流；用户对整项任务的授权覆盖其中必要步骤，不逐项重复询问；仍遵守客户端权限。

目标：
- 项目名称：${JSON.stringify(projectName)}
- 版本标签：${JSON.stringify(version)}
- 版本说明：${description === undefined ? '未提供' : JSON.stringify(description)}
- 结构化提纲：${outline === undefined ? '未提供' : JSON.stringify(outline)}

执行规则：
涉及正文材料时，先通过 content.file.upload 完成全部图片和下载附件上传，再使用返回的 filePath 撰写并保存正文。项目笔记图片使用 NoteImage，项目笔记下载附件使用 NoteAttachment；独立文章对应 ArticleImage 和 ArticleAttachment。上传失败立即停止正文写入；结果不明先回查，不重复上传，不编造链接，不写占位地址。
1. 调用 content.project.list，以项目名称为 keyword 分页检查所有匹配结果；比较时使用去除首尾空白后的精确名称。
2. 如果发现精确同名项目，立即停止并报告冲突，不复用、不修改，也不创建重复项目。
3. 如果没有精确同名项目，调用 content.project.create 创建项目，再用返回的 projectId 调用 content.project.version.create_draft 创建空版本草稿。
4. 如果提供了提纲，将其解析为分类、笔记和 Document v1 正文（Markdown 先用 content.document.from_markdown 转换，传返回的 document 对象），依次调用 content.category.create、content.note.create、content.note.content.create_draft。首个正文会自动成为主正文；不要另行创建空占位正文。
5. 需要校正草稿时，只可使用 content.project.update、content.category.update、content.note.update、content.note.content.update_draft 和 content.note.content.set_primary。
6. 任一 Tool 失败后立即停止，报告已成功创建的实体 ID 和失败原因，避免继续制造不完整的平行结构。
7. 不调用任何发布、撤回、删除、恢复、批量或可见性操作。完成后汇总项目、版本、分类、笔记和正文 ID；不要声称已经发布。

项目源码文档补充规则：使用实际发现的 outline/get_many/apply_draft，缺失时报告服务需要更新；不伪称自动同步。当前检出版本是源码基线，项目重名、脏工作区或基线冲突先澄清。新版本先完整复制旧版本，再增量更新；草稿来源需 allowDraftSource 和 expectedSourceRevision。稳定文档键与标题独立，每批最多20项、正文512KiB，并检查 expectedRevision。所有计划文档与集中更新日志完成后 finalize 确认基线。教程写真实操作，不写实例ID、执行流水或空泛总结。默认停草稿，不发布或改权限。
`.trim()),
    )

    server.registerPrompt(
        'workflow.organize_notes',
        {
            title: '整理笔记草稿',
            description: '读取一个版本草稿的文档树，并按要求创建或更新分类、笔记和正文。',
            argsSchema: {
                projectVersionId: decimalIdSchema,
                requirements: z.string().optional(),
            },
        },
        ({projectVersionId, requirements}) => workflowMessage(`
请直接整理 SlothVault 项目版本草稿 ${projectVersionId}；用户对整项任务的授权覆盖其中必要步骤，不逐项重复询问；仍遵守客户端权限。

整理要求：${requirements === undefined ? '保持清晰的现有结构，修正明显缺失的正文和主版本关系。' : requirements}

执行规则：
涉及正文材料时，先通过 content.file.upload 完成全部图片和下载附件上传，再使用返回的 filePath 撰写并保存正文。项目笔记图片使用 NoteImage，项目笔记下载附件使用 NoteAttachment；独立文章对应 ArticleImage 和 ArticleAttachment。上传失败立即停止正文写入；结果不明先回查，不重复上传，不编造链接，不写占位地址。
1. 先调用 content.project.version.get；如果版本不存在、已删除或 publishedAt 非 null，立即停止，绝不修改发布版本。
2. 使用 content.category.list 和 content.note.list 按 pageSize=50 分页读取该 projectVersionId 的完整未删除结构，直到读取数量覆盖 total。
3. 对每个相关笔记调用 content.note.content.list_versions；只在确实需要理解或修改正文时调用 content.note.content.get，避免无谓加载大段历史正文。
4. 根据整理要求，使用 content.category.create/content.category.update、content.note.create/content.note.update、content.note.content.create_draft/content.note.content.update_draft 完成结构和内容调整；需要改变展示正文时单独调用 content.note.content.set_primary。
5. 优先更新已有实体，只有缺少对应结构时才创建；不得用近似标题猜测合并，不得制造重复分类或笔记。
6. 遇到 VERSION_FROZEN 时先只读检查；若任务需要编辑已发布正文，克隆到指定空草稿或新草稿后继续，不在原版本重放写入。
7. 不删除、不恢复、不发布、不撤回，也不改变发布版本可见性。完成后列出实际修改和新建的实体 ID。

项目源码文档补充规则：使用实际发现的 outline/get_many/apply_draft，缺失时报告服务需要更新；不伪称自动同步。当前检出版本是源码基线，项目重名、脏工作区或基线冲突先澄清。新版本先完整复制旧版本，再增量更新；草稿来源需 allowDraftSource 和 expectedSourceRevision。稳定文档键与标题独立，每批最多20项、正文512KiB，并检查 expectedRevision。所有计划文档与集中更新日志完成后 finalize 确认基线。教程写真实操作，不写实例ID、执行流水或空泛总结。默认停草稿，不发布或改权限。
`.trim()),
    )

    server.registerPrompt(
        'workflow.pre_publish_check',
        {
            title: '发布前检查',
            description: '只读检查项目版本草稿能否通过正式发布校验，并解释阻塞问题。',
            argsSchema: {
                projectVersionId: decimalIdSchema,
            },
        },
        ({projectVersionId}) => workflowMessage(`
请对 SlothVault 项目版本草稿 ${projectVersionId} 执行只读发布前检查。

执行规则：
1. 调用 content.project.version.get，确认版本存在、未删除且 publishedAt 为 null；否则报告该版本不是可检查的草稿。
2. 调用 content.project.version.check_draft。ready=true 时报告“当前读取时刻已通过发布就绪校验”；正式发布工具仍会在事务内重新校验。
3. ready=false 时，按 issues 的 code、entity、entityId 和 message 逐项解释。仅为定位问题而调用 content.project.get、content.category.list、content.note.list、content.note.get、content.note.content.list_versions 或 content.note.content.get。
4. 给出按实体 ID 定位的修复建议，但不要调用任何写 Tool 自动修复。
5. 不发布、不撤回、不删除、不恢复，也不改变项目或版本可见性。
`.trim()),
    )
    server.registerPrompt(
        'workflow.publish_version',
        {
            title: '检查并发布项目版本',
            description: '在用户已要求发布的任务中，完成发布前检查、正式发布和结果回查。',
            argsSchema: {projectVersionId: decimalIdSchema},
        },
        ({projectVersionId}) => workflowMessage(`
仅在用户已要求发布此版本时执行以下流程；此 Prompt 本身不扩大用户授权。
1. 用 content.project.version.get 读取版本 ${projectVersionId}；若已发布，直接回查完整性。
2. 草稿先调用 content.project.version.check_draft。存在问题时解释具体原因，在已有编辑授权内修正后再检查。
3. 校验通过后调用 content.project.version.publish；无需为已有授权重新逐项询问。
4. 调用 content.project.version.integrity，并回查 content.project.version.get 和 content.project.list，核对发布状态、哈希和最新版本。
5. 结果不明的网络失败先回查；不能确认是否成功时不重放非幂等写入。只报告实际结果和需要处理的问题。
`.trim()),
    )

}
