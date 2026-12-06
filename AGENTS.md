# 仓库开发规则

## 验证策略

本项目默认采用“最小充分验证”，以覆盖本次改动的基准检查为完成标准，避免无依据地扩大测试范围。

1. 优先运行与改动直接相关的检查；样式改动默认执行 `npm run lint:styles`，代码改动按需执行目标测试、`npm run lint` 或
   `npm run typecheck`。
2. 同一轮任务中，检查已经通过且相关代码未再变化时，不重复运行。
3. 不默认运行全量测试和生产构建。只有改动涉及依赖、构建配置、公共接口、服务端边界，或用户明确要求时才执行。
4. 视觉回归只保留关键页面、关键主题和代表性断点，不为每个页面与视口建立完整组合矩阵。
5. 当前视觉基准固定为：桌面首页、桌面浅色登录、桌面深色登录、移动端导航。只有相关布局发生预期变化时才更新截图。
6. 验证失败时先判断是否由本次改动引起；环境资源限制等非代码问题应如实记录，不通过反复重跑掩盖。
7. 提交前至少执行 `git diff --check`，并复查暂存差异，确保没有无关文件、报告或构建产物。
8. 不要求本地 Docker 镜像构建、镜像体积或多架构镜像验收，不将未执行这些检查视为交付阻断；除非用户另行明确要求，不运行此类验收。依赖及运行边界改动仍需适当的生产构建/standalone
   验证，不自动移除现有 CI 发布流程。
9. 插件、数据库迁移或备份兼容性变更，提交前运行与 CI 共用的 `npm run verify:plugins`，并补充直接相关的目标测试。未配置测试数据库
   URL 的本地检查只覆盖 SQLite，必须如实标明 MySQL / PostgreSQL 跳过；源码冷编译等集成测试使用套件级有界时限，不依赖默认 5
   秒或自动重试。
10. 修复 CI 时先读取对应提交的失败步骤与日志；获准推送后继续核对新提交的 CI 结果，不将本地通过或推送成功视为远程 CI 通过。

## 提交与版本策略

发布版本必须与 Git 提交一一对应，禁止依赖 GitHub Actions 在推送后回写版本号或创建额外版本提交。

1. 应用文件或 Skill 发布内容发生变更时，先暂存本次新增文件，再在 `git commit` 前执行 `npm run version:prepare`
   。命令同步应用版本，并根据最新 `skill-v` 标签及已提交版本自动递增有变化的 Skill 版本；将版本文件和发布记录一同提交。仅修改
   `integrations/` 或工具包发布 workflow 时不修改根版本。工具包使用自己的 `package.json` 版本与 `toolkit-v` 标签。
2. 版本格式为 `major.minor.patch`。`major` 仅在需要发布新大版本时由开发者明确设置；将 `package.json` 改为新的 `M.0.0`
   后执行版本同步，该提交即为新大版本的 `M.0.0` 起点。
3. 同一大版本内，脚本按默认分支 first-parent 中包含应用文件变更的提交顺序自动递增 `patch`：`0` 至 `20`；超过 `20` 时
   `minor` 加 `1`、`patch` 重置为 `0`。仅工具包变更的提交不计入应用版本。
4. GitHub Actions 必须使用相同算法校验 `package.json`；版本不一致时必须失败且不得发布 Docker 镜像或 GitHub Release。Action
   只校验和发布，不得自行写回 Git 历史，避免生成循环提交。
5. Skill 使用独立的 `integrations/skill/module.json` 版本和 `skill-v` 标签；其版本必须与 `SKILL.md`
   元数据一致。入口、参考资料、脚本或其他打包内容变化时，版本必须高于最新发布版本；重复执行准备命令不再次递增尚未发布的版本。README、CHANGELOG
   和打包器排除的文件不单独触发递增。发布前核对本版 CHANGELOG；CI 拒绝版本回退、内容变化但未递增和元数据不一致。

## 本地视觉测试与临时文件

1. 使用 `agent-browser` 的独立命名会话；不得读取或复用系统浏览器的认证信息。
2. 用户已授权使用本地测试管理员进行本项目视觉测试。凭据仅存放在 Git 已忽略的 `data/local-testing/admin.json`（目录 0700、文件
   0600），作为本地配置留存，清理临时文件时保留；不得把密码写入受管规则、源码、命令日志、截图或测试报告，不得用于外部站点。文件缺失时向用户请求，不猜测凭据。
3. 本地普通登录表单可使用用户明确提供的测试凭据自动登录；本条仅覆盖本项目的测试登录。遇验证码、双因素验证或其他安全挑战立即停止，交由用户处理，不绕过认证。
4. 发行、兑换、安装和卸载等交互默认在独立端口及临时 SQLite 中验证，不污染现有账户账本。使用真实页面操作及截图验证，不以 HTTP
   成功替代视觉验收。
5. 清理临时文件前核对来源、活动进程和保留范围。可清理本任务的旧日志、测试数据库及可再生成缓存；保留用户数据、一致性备份、来源不明的修改及其他任务文件。最终仅保留必要的脱敏截图和验收结论。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## 独立部署工具

- Deployment 仅通过 integrations/deployment/menu.py 和七个自包含 `0755` 单文件操作脚本运行；不依赖 SlothTool、内部共享库或跨仓
  `contract.json`，不提供 JSON 行桥或 Nginx／HTTPS／证书功能；`menu.py` 通过子进程串联各独立可执行文件。
- 启动／停止作用于整个受管 Compose 实例，restart.py 只重启 slothvault 应用。保留现有管理标记、端口和数据路径。
- 随包 USAGE.md 属于发布内容；README、CHANGELOG 和测试不打包。部署元数据不声明桥协议，Skill 既有发布清单兼容字段保留。
- 部署验证使用 Python unittest 和独立归档测试，无需本地构建 Docker 镜像。

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
