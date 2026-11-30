# SlothVault 独立部署工具

部署程序按操作拆分为 7 个完全自包含的 `0755` 单文件 Python 3.10+ 标准库可执行程序，并通过 `menu.py`
以子进程方式串联提供中文数字菜单。零第三方依赖，也不依赖同目录共享库或 SlothTool，仅需宿主机具备 Python 3.10+ 与 Docker
Compose v2。完整操作、参数与迁移说明见 [USAGE.md](USAGE.md)，该文件同时随 Deployment 归档交付。

```bash
./integrations/deployment/menu.py
./integrations/deployment/restart.py --root /data/slothvault
```

任意单个命令文件（如 `install.py`、`update.py`、`restart.py`、`status.py`）也可单独复制到 `/usr/local/bin`
等位置直接运行，无需携带其他目录或元数据文件。

部署包继续使用独立 `deployment-vX.Y.Z` Release、`.tgz` 与 SHA-256 文件清单，脱离跨仓协议耦合。修改打包内容后暂存新增文件，执行
`npm run version:prepare`（自动同步 `module.json`、各可执行文件内嵌 `VERSION` 与 CHANGELOG），核对 CHANGELOG 并运行
`node scripts/release-version.mjs --check-deployment`。发布流程见 [发布说明](../../docs/releasing.md)。

验证部署代码运行 `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s integrations/deployment/tests -p '*test.py'`
；打包与单文件隔离运行由集成打包测试覆盖。无需本地构建 Docker 镜像。
