# 文档对象、效果绑定与 Markdown 导入

文章、项目笔记、项目主页和系统首页共用 **Document v1**。`content` 是数据对象，不是 Markdown、HTML 或 `JSON.stringify`
后的字符串。工具操作的是当前编辑器中的节点；没有全局编辑器，也没有需要另行保存、跨文档引用的图表记录。

## 从一个图表开始

在后台选择「插入模块 → ECharts」。选中图表，在属性区切换模板、修改说明、高度或系列数据，再点「应用」。预览与公开页面使用同一个阅读组件。也可以点工具栏的
**JSON**，一次替换整篇文档，例如：

```json
{"version":1,"type":"doc","content":[{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"验收进度"}]},{"type":"echarts","attrs":{"version":1,"caption":"示例数据","option":{"series":[{"type":"gauge","data":[{"name":"已完成","value":72}]}]}}}]}
```

程序接入时，把同一个 `new DocumentController()` 实例传给 `DocumentEditor` 和 `DocumentTools`。挂载后用
`controller.getJSON()` 取值、`controller.setJSON(document)` 替换。格式错误会抛出校验错误，不覆盖旧内容；正常的编辑、替换和对象操作可撤销。
`DocumentWorkspace` 是包含上传、预览和工具栏的现成入口。只读页面直接用 `<DocumentView content={document} />`，不需要挂载编辑器。

## 代码在哪里

| 目录 / 文件                                                                          | 职责                                                                                                                                |
|----------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------|
| `src/modules/document/core/`                                                     | Document v1 类型、节点/标记目录、路径校验、规范序列化、正文摘要。无 React、DOM、数据库依赖。                                                                         |
| `src/modules/document/blocks/{echarts,mermaid,counter,callout,details}/`         | 受信模块的属性 schema、示例和子节点规则。`blocks/renderers.tsx` 将模块名绑定到 React 展示组件。                                                                |
| `src/modules/document/reader/document-view.tsx`                                  | 渲染段落、列表、表格、图片、附件和模块，向兼容片段传递相同的文件权限及显示模式。                                                                                          |
| `src/modules/document/editor/`                                                   | `schema.ts` 是 ProseMirror 适配器；`controller.ts` 管理选区、历史、对象操作；`document-tools.tsx` 与 `chart-fields.tsx` 编辑所选对象；`workspace.tsx` 组合界面。 |
| `src/modules/document/interop/`                                                  | `markdown/` 将 Markdown 导入原生节点；`links.ts` 在克隆和公开展示时只修改实际链接，不改代码示例或图表数据。                                                            |
| `src/lib/markdown/`、`src/components/markdown/`                                   | 兼容 Markdown 的解析、安全展示，以及原生块与旧语法共用的 ECharts、Mermaid 等组件。                                                                            |
| `src/server/services/document-body.ts`、`src/server/database/document-upgrade.ts` | 写入边界与分批可续跑的正文迁移；格式由显式版本字段标识，不从文本外观猜测。                                                                                             |
| `src/server/mcp/tools/document.ts`、`integrations/skill/slothvault-mcp/`          | MCP 发现、导入与校验；配套 Skill 的操作步骤、示例及离线质量检查。                                                                                            |

新增效果时，先在 `blocks/<id>/` 定义纯数据属性、示例和 `content`（无子节点用 `''`，容器用 `'block+'`），再加入
`core/registry.ts` 的 `effects` 和 `blocks/renderers.tsx` 的视图映射。工具栏从注册表枚举；为新属性添加编辑控件、本地化标签、有效/无效输入与往返测试。如需新
Markdown 语法，再扩展 `interop/markdown/`。只注册项目内的受信组件，文档不能提供 JS、回调或动态加载组件的路径。

## 输入、旧数据及客户端升级

- 可直接输入 Markdown 快捷格式或粘贴 Markdown。段落、标题、链接、任务列表、表格等尽量转换成可编辑节点。HTML 和未原生支持的布局保留为
  `markdownFragment`，沿用原有清洗器；依赖全篇上下文的脚注保留在一起。图片和附件先上传，再使用上传返回的站内原图 / 文件地址。
- MCP 6：`content.document.capabilities({})` 列出节点、预设与属性；`content.document.from_markdown({markdown})` 返回
  `{document}`；`content.document.validate({document})` 返回 `{valid,issues}`。校验通过后把 **document 本身**传给对应写工具的
  `content`。三者都不产生草稿、不发布、不改变权限。旧客户端要先刷新工具目录。
- 数据库 revision **24** 转换四种正文，包括历史项和回收站。已发布 **Manifest v3** 的笔记按原字节封存，旧哈希和凭证不变；克隆为新草稿时才展开。新发布采用
  **v4**：每篇主正文按规范 Document JSON 的 UTF-8 字节计算 SHA-256；数组顺序、文字、标记、图表数据都参与。快照和内部清单的
  `schema` 均为 `4`，其余排序和快照边界同 [v3 规范](RELEASE_MANIFEST_V3.md)。
- 备份格式 **2.22.0** 指明正文版本，对存储的规范 JSON 校验；兼容的历史备份先转换再恢复，不改原始归档。升级前保留一致性备份；降级旧程序不能直接读取已升级正文。
