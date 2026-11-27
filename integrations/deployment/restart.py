#!/usr/bin/env python3
"""
@file integrations/deployment/restart.py
@project SlothVault
@module Standalone deployment
@description 仅重启 SlothVault 应用，保留数据库运行状态。
@logic Operate only the selected managed Compose deployment as a self-contained executable; retain configuration and persistent data.
@dependencies Python 3.10+ standard library, Docker Engine, Docker Compose v2
@index_tags deployment,standalone,compose
@author holic512
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Callable, Sequence

if sys.version_info < (3, 10):
    raise SystemExit("SlothVault deployment requires Python 3.10 or newer.")

VERSION = "1.1.5"
DEFAULT_ROOT = Path("/data/slothvault")
COMPOSE_FILE_NAME = "compose.yml"
MANAGED_COMPOSE_MARKER = "# Managed by SlothVault deploy installer"
LEGACY_MANAGED_COMPOSE_MARKER = "# Managed by SlothVault install.py"
MANAGED_COMPOSE_MARKERS = (MANAGED_COMPOSE_MARKER, LEGACY_MANAGED_COMPOSE_MARKER)


class InstallerError(RuntimeError):
    """Represents a safe-to-display deployment setup error."""


def print_info(message: str) -> None:
    print("[SlothVault] {0}".format(message))


def print_error(message: str) -> None:
    print("[SlothVault] 错误：{0}".format(message), file=sys.stderr)


def normalize_path(value: str, label: str) -> Path:
    candidate = Path(value).expanduser()
    if not candidate.is_absolute():
        raise InstallerError("{0}必须使用绝对路径：{1}".format(label, value))
    path = candidate.resolve(strict=False)
    if path == Path("/"):
        raise InstallerError("{0}不能使用文件系统根目录".format(label))
    if "\x00" in str(path):
        raise InstallerError("{0}包含无效的 NUL 字符".format(label))
    return path


def root_argument(value: str) -> Path:
    try:
        return normalize_path(value, "部署根目录")
    except (InstallerError, OSError, ValueError) as error:
        raise argparse.ArgumentTypeError(str(error)) from error


def argument_parser(description: str) -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=description, allow_abbrev=False)
    parser.add_argument(
        "--root",
        default=str(DEFAULT_ROOT),
        type=root_argument,
        help="部署根目录，默认 /data/slothvault。",
    )
    parser.add_argument(
        "--version",
        action="version",
        version=f"SlothVault Deployment Package {VERSION}",
    )
    return parser


def run_command(command: Sequence[str], quiet: bool = False) -> None:
    if not quiet:
        print_info("执行命令：{0}".format(" ".join(command)))
    try:
        subprocess.run(
            list(command),
            check=True,
            stdout=subprocess.DEVNULL if quiet else None,
            stderr=subprocess.DEVNULL if quiet else None,
        )
    except FileNotFoundError as error:
        raise InstallerError("未找到命令：{0}".format(command[0])) from error
    except subprocess.CalledProcessError as error:
        raise InstallerError("命令执行失败（退出码 {0}）：{1}".format(error.returncode, " ".join(command))) from error


def check_docker() -> None:
    if shutil.which("docker") is None:
        raise InstallerError("运行脚本前必须先安装 Docker Engine 和 Docker Compose v2")
    run_command(("docker", "compose", "version"))


def compose_command(compose_path: Path, *arguments: str) -> tuple[str, ...]:
    return ("docker", "compose", "-f", str(compose_path), *arguments)


def require_managed_compose(compose_path: Path) -> None:
    if not compose_path.is_file():
        raise InstallerError("未找到脚本生成的 Compose 文件：{0}".format(compose_path))
    try:
        source = compose_path.read_text(encoding="utf-8")
    except OSError as error:
        raise InstallerError("无法读取脚本生成的 Compose 文件：{0}".format(compose_path)) from error
    if not any(marker in source for marker in MANAGED_COMPOSE_MARKERS):
        raise InstallerError("为保护现有部署，脚本拒绝操作不是由它生成的 Compose 文件：{0}".format(compose_path))


def execute(parser: argparse.ArgumentParser, operation: Callable[[argparse.Namespace], object], argv=None) -> int:
    try:
        arguments = parser.parse_args(argv)
        check_docker()
        operation(arguments)
        return 0
    except SystemExit as error:
        return int(error.code or 0)
    except (InstallerError, OSError) as error:
        print_error(str(error))
        return 1
    except KeyboardInterrupt:
        print_error("操作已中断，未删除已有部署数据")
        return 130


def restart(arguments: argparse.Namespace) -> None:
    compose_path = arguments.root / COMPOSE_FILE_NAME
    require_managed_compose(compose_path)
    run_command(compose_command(compose_path, "restart", "slothvault"))
    run_command(compose_command(compose_path, "ps"))


def main(argv=None) -> int:
    return execute(argument_parser("仅重启 SlothVault 应用，保留数据库运行状态。"), restart, argv)


if __name__ == "__main__":
    sys.exit(main())
