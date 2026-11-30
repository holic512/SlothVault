# MCP Registry (generated)

<!-- GENERATED FILE: run `npm run mcp:docs` after changing MCP declarations. -->

Tool count: **70** (host tools; enabled plugins contribute additional namespaced tools at runtime)

| Tool                                     | Domain                     | Risk  | Idempotency    | Resource permission |
|------------------------------------------|----------------------------|-------|----------------|---------------------|
| `admin.dashboard.get`                    | `admin.dashboard`          | read  | idempotent     | -                   |
| `admin.user.list`                        | `admin.user`               | read  | idempotent     | -                   |
| `admin.user.get`                         | `admin.user`               | read  | idempotent     | -                   |
| `admin.membership.level.list`            | `admin.membership.level`   | read  | idempotent     | -                   |
| `admin.user.membership.get`              | `admin.user.membership`    | read  | idempotent     | -                   |
| `admin.points.transaction.list`          | `admin.points.transaction` | read  | idempotent     | -                   |
| `admin.gift_card.batch.list`             | `admin.gift_card.batch`    | read  | idempotent     | -                   |
| `admin.evidence.list`                    | `admin.evidence`           | read  | idempotent     | -                   |
| `admin.evidence.get`                     | `admin.evidence`           | read  | idempotent     | -                   |
| `admin.settings.get`                     | `admin.settings`           | read  | idempotent     | -                   |
| `admin.system.update.get`                | `admin.system.update`      | read  | idempotent     | -                   |
| `content.article.list`                   | `content.article`          | read  | idempotent     | -                   |
| `content.article.get`                    | `content.article`          | read  | idempotent     | -                   |
| `content.article.create`                 | `content.article`          | write | non-idempotent | -                   |
| `content.article.update`                 | `content.article`          | write | non-idempotent | -                   |
| `content.article.publish`                | `content.article`          | write | non-idempotent | -                   |
| `content.article.withdraw`               | `content.article`          | write | non-idempotent | -                   |
| `content.category.list`                  | `content.category`         | read  | idempotent     | -                   |
| `content.category.create`                | `content.category`         | write | non-idempotent | -                   |
| `content.category.update`                | `content.category`         | write | non-idempotent | -                   |
| `content.document.capabilities`          | `content.document`         | read  | idempotent     | -                   |
| `content.document.validate`              | `content.document`         | read  | idempotent     | -                   |
| `content.document.from_markdown`         | `content.document`         | read  | idempotent     | -                   |
| `content.file.list`                      | `content.file`             | read  | idempotent     | -                   |
| `content.file.get`                       | `content.file`             | read  | idempotent     | managed-file:read   |
| `content.file.upload`                    | `content.file`             | write | non-idempotent | -                   |
| `content.markdown.capabilities`          | `content.markdown`         | read  | idempotent     | -                   |
| `content.markdown.validate`              | `content.markdown`         | read  | idempotent     | -                   |
| `content.note.content.list_versions`     | `content.note.content`     | read  | idempotent     | -                   |
| `content.note.content.get`               | `content.note.content`     | read  | idempotent     | -                   |
| `content.note.content.create_draft`      | `content.note.content`     | write | non-idempotent | -                   |
| `content.note.content.update_draft`      | `content.note.content`     | write | non-idempotent | -                   |
| `content.note.content.set_primary`       | `content.note.content`     | write | non-idempotent | -                   |
| `content.note.content.update_metadata`   | `content.note.content`     | write | non-idempotent | -                   |
| `content.note.tag.list`                  | `content.note.tag`         | read  | idempotent     | -                   |
| `content.note.tag.add`                   | `content.note.tag`         | write | idempotent     | -                   |
| `content.note.tag.rename`                | `content.note.tag`         | write | non-idempotent | -                   |
| `content.note.tag.remove`                | `content.note.tag`         | write | idempotent     | -                   |
| `content.note.list`                      | `content.note`             | read  | idempotent     | -                   |
| `content.note.get`                       | `content.note`             | read  | idempotent     | -                   |
| `content.note.create`                    | `content.note`             | write | non-idempotent | -                   |
| `content.note.update`                    | `content.note`             | write | non-idempotent | -                   |
| `content.project.home.list`              | `content.project.home`     | read  | idempotent     | -                   |
| `content.project.home.get`               | `content.project.home`     | read  | idempotent     | -                   |
| `content.project.home.create`            | `content.project.home`     | write | non-idempotent | -                   |
| `content.project.home.update`            | `content.project.home`     | write | non-idempotent | -                   |
| `content.project.menu.list`              | `content.project.menu`     | read  | idempotent     | -                   |
| `content.project.menu.get`               | `content.project.menu`     | read  | idempotent     | -                   |
| `content.project.menu.create`            | `content.project.menu`     | write | non-idempotent | -                   |
| `content.project.menu.update`            | `content.project.menu`     | write | non-idempotent | -                   |
| `content.homepage.get`                   | `content.homepage`         | read  | idempotent     | -                   |
| `content.homepage.create`                | `content.homepage`         | write | non-idempotent | -                   |
| `content.homepage.update`                | `content.homepage`         | write | non-idempotent | -                   |
| `content.project.version.outline`        | `content.project.version`  | read  | idempotent     | -                   |
| `content.note.content.get_many`          | `content.note.content`     | read  | idempotent     | -                   |
| `content.project.version.apply_draft`    | `content.project.version`  | write | non-idempotent | -                   |
| `content.project.version.list`           | `content.project.version`  | read  | idempotent     | -                   |
| `content.project.version.get`            | `content.project.version`  | read  | idempotent     | -                   |
| `content.project.version.create_draft`   | `content.project.version`  | write | non-idempotent | -                   |
| `content.project.version.clone`          | `content.project.version`  | write | non-idempotent | -                   |
| `content.project.version.check_draft`    | `content.project.version`  | read  | idempotent     | -                   |
| `content.project.version.integrity`      | `content.project.version`  | read  | idempotent     | -                   |
| `content.project.version.manifest`       | `content.project.version`  | read  | idempotent     | -                   |
| `content.project.version.update`         | `content.project.version`  | write | non-idempotent | -                   |
| `content.project.version.publish`        | `content.project.version`  | write | non-idempotent | -                   |
| `content.project.version.set_visibility` | `content.project.version`  | write | non-idempotent | -                   |
| `content.project.list`                   | `content.project`          | read  | idempotent     | -                   |
| `content.project.get`                    | `content.project`          | read  | idempotent     | -                   |
| `content.project.create`                 | `content.project`          | write | non-idempotent | -                   |
| `content.project.update`                 | `content.project`          | write | non-idempotent | -                   |

Resource count: **1**

| Resource       | URI                              | MIME                       | Filename limit | Maximum bytes |
|----------------|----------------------------------|----------------------------|---------------:|--------------:|
| `managed-file` | `slothvault://managed-file/{id}` | `application/octet-stream` |            255 |      10485760 |

This document is generated from the declaration registry. CI must run `npm run mcp:docs:check` and fail when the
checked-in output is stale.

## Document v1 与 Markdown 导入

`content.markdown.capabilities` 返回共享扩展契约、JSON Schema、预设及限制；可传 extensionId 按需查询。
`content.markdown.validate` 对 content 返回 valid、issues（level/code/line/column/extensionId/message），只做静态检查。
MCP 6 的正文读写为 Document v1 对象，不接受 Markdown 或 JSON 字符串。`content.document.capabilities` 返回节点和标记；
`content.document.from_markdown` 返回 {document}；`content.document.validate` 返回节点路径诊断。图片节点保留原图
URL，由阅读端生成受保护缩略图。
Skill 扩展参考资料从同一能力定义生成；配置限制与网页渲染一致，不执行正文脚本。

## 项目文档同步

`content.project.version.outline` 按页返回稳定键、主正文 ID、修订号与基线；不返回正文，每页最多 50。
`content.note.content.get_many` 显式读取最多 20 个正文 ID，正文 UTF-8 合计最多 512 KiB；超限拆批，不截断。
`content.project.version.apply_draft` 原子执行最多 20 项分类/笔记变更，检查 expectedRevision；超时先回读索引。
targetBaseline 与 plannedDocumentKeys 开始待完成同步；所有键完成、文档树及集中更新日志通过后 finalize 才确认基线。未完成同步不能发布。
clone 默认只复制发布版。allowDraftSource=true 与 expectedSourceRevision 显式允许复制草稿，保留旧内容并重映射实体与同版本文档链接。
文档管理元数据仅草稿可写，不改变既有 Manifest v3 哈希语义；旧接口仍可用。

## 项目菜单图标

`content.project.menu.list/get/create/update` 返回父子菜单的 `icon`：稳定图标键或 `null`。
`create` 省略 `icon` 时保存 `null`；`update` 省略时保留原值，传 `null` 恢复自动选择，传 `none` 隐藏图标；支持仅更新 `icon`。
有效键以工具输入 schema 为准，非法键会被拒绝。菜单属于项目级导航，独立于版本文档同步及发布哈希。

## 笔记标签

`content.note.list`、`content.note.get` 和笔记写入工具均返回 `tags: string[]`。
`content.note.create`、`content.note.update` 接受可选的 `tags` 数组：创建时省略表示无标签，更新时省略保留原值，传入 `[]` 清空。
标签去除首尾空白、忽略空项，按大小写敏感文本去重并保留输入顺序；每篇最多 10 个，每个最多 30 个字符。
标签属于笔记元数据，同一笔记的正文版本共用标签。修改标签要求项目版本未发布，复制为草稿时保留标签。
标签不参与发布清单和正文存证哈希计算。
单标签操作优先使用 `content.note.tag.list/add/rename/remove`，全部返回 `{ noteId, tags }`。写操作在事务中保留其他标签，要求所属项目版本未发布。
`list` 接受 `{ noteId }`；`add`、`remove` 接受 `{ noteId, tag }`；`rename` 接受 `{ noteId, tag, newTag }`
。标签名称去首尾空白、不能为空，大小写敏感。
重复添加和移除不存在的标签均返回当前列表；改名保持原顺序，原标签不存在返回 404，新名称被其他标签占用返回 409。
