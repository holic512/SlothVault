# 正文对象（MCP 6）

文章、项目笔记与历史正文、系统首页和项目主页都使用相同的 `content` 对象。先查 `content.document.capabilities`
获取当前服务端的完整节点、mark、属性、父子结构和效果示例。仅会读 Markdown 的旧部署不能接收这个协议；先确认服务端版本，不要试写猜格式。

最短工作流：手头如果是 Markdown，调用 `content.document.from_markdown({markdown})`，取结果的 **`document` 字段**。以该对象作为
`content`（不要 `JSON.stringify`，不要把整个工具响应当成正文）。若直接构造/修改了节点，调用
`content.document.validate({document})`，按 `issues[].path`
修复。通过后才能把对象传入目标的写工具。三个工具都不会保存、发布或证明视觉正确。编辑已有文档时保留未改动节点、顺序、mark
和兼容片段，避免全篇转回 Markdown。

```json
{"version":1,"type":"doc","content":[{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"完成情况"}]},{"type":"echarts","attrs":{"version":1,"height":320,"caption":"示例数据，非生产指标","option":{"series":[{"type":"gauge","data":[{"name":"完成率","value":72}]}]}}}]}
```

图表数据在节点 `attrs.option`，没有外部数据对象或脚本绑定。支持折线、柱状、饼图、散点、雷达、仪表、漏斗；禁止 JS formatter 和外部资源。
`mermaid` 使用 `attrs.source`；`callout`、`details` 子正文在 `content` 里，不放在 attrs 中。图片填 `image.attrs.src`，下载附件填
`attachment.attrs.href` 和 `label`；都用先前上传返回的站内路径。管理后台的属性工具仅绑定当前编辑器的选区。

兼容节点 `markdownFragment` 只用于旧内容和不支持的语法，仍经过原安全渲染器。不要把新文档整篇塞进片段来绕开结构化编辑。v3
已发布版本保留原 Markdown 字节用于核验；克隆到可编辑草稿后再改，v4 新发布对规范 JSON 计算哈希。
