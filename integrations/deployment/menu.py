#!/usr/bin/env python3
"""
@file integrations/deployment/menu.py
@project SlothVault
@module Standalone deployment
@description Provides a self-contained Chinese terminal menu that chains standalone deployment executables.
@logic Keep the chosen root across operations and invoke each sibling command executable as a subprocess.
@dependencies Python 3.10+ standard library
@index_tags deployment,standalone,compose,menu
@author holic512
"""

from __future__ import annotations

import argparse
import shutil
import signal
import subprocess
import sys
from pathlib import Path

if sys.version_info < (3, 10):
    raise SystemExit("SlothVault deployment requires Python 3.10 or newer.")

VERSION = "1.1.6"
DEFAULT_ROOT = Path("/data/slothvault")

OPERATIONS = (
    ("安装新实例", "install.py"),
    ("检查应用更新", "check_update.py"),
    ("更新应用", "update.py"),
    ("启动实例", "start.py"),
    ("停止实例", "stop.py"),
    ("仅重启应用", "restart.py"),
    ("查看状态", "status.py"),
)


class InstallerError(RuntimeError):
    """Represents a safe-to-display deployment setup error."""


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


def resolve_command(script_name: str) -> Path | None:
    sibling = Path(__file__).resolve().parent / script_name
    if sibling.is_file():
        return sibling
    found = shutil.which(script_name)
    return Path(found).resolve() if found else None


def run_operation(script_name: str, root: Path) -> int:
    command_path = resolve_command(script_name)
    if command_path is None:
        print_error(f"未找到命令文件：{script_name}（请确认脚本位于同一目录或已加入 PATH）")
        return 1
    try:
        process = subprocess.Popen([sys.executable, str(command_path), "--root", str(root)])
    except OSError as error:
        print_error(f"无法启动命令文件 {command_path}：{error}")
        return 1
    try:
        code = process.wait()
    except KeyboardInterrupt:
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        return 130
    if code < 0 and -code == signal.SIGINT:
        return 130
    return code


def main(argv=None) -> int:
    try:
        arguments = argument_parser("SlothVault 独立部署菜单。").parse_args(argv)
        root = arguments.root
        while True:
            print(f"\nSlothVault 部署管理\n当前部署目录：{root}")
            for index, (label, _) in enumerate(OPERATIONS, 1):
                print(f"  {index}) {label}")
            print("  8) 修改部署目录\n  0) 退出")
            selected = input("请选择操作：").strip()
            if selected in ("0", "q", "Q"):
                return 0
            if selected == "8":
                value = input(f"部署目录 [{root}]：").strip()
                if value:
                    try:
                        root = root_argument(value)
                    except argparse.ArgumentTypeError as error:
                        print_error(str(error))
                continue
            if selected not in tuple(str(i) for i in range(1, len(OPERATIONS) + 1)):
                print_error("请输入菜单中的数字，0 退出。")
                continue
            label, script_name = OPERATIONS[int(selected) - 1]
            code = run_operation(script_name, root)
            if code == 130:
                return code
            print(f"{label}：{'完成' if code == 0 else '未完成'}（退出码 {code}）")
    except SystemExit as error:
        return int(error.code or 0)
    except EOFError:
        return 0
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
