#!/usr/bin/env python3
"""
@file integrations/deployment/status.py
@project SlothVault
@module Standalone deployment
@description Builds a safe, structured snapshot of one managed deployment for the standalone status command.
@logic Read only managed Compose metadata, inspect its Docker containers, and report partial failures without exposing environment variables or credentials.
@dependencies Python 3.10+ standard library, Docker Engine, Docker Compose v2
@index_tags deployment,instance,status,docker,read-only,standalone
@author holic512
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Optional, Sequence

if sys.version_info < (3, 10):
    raise SystemExit("SlothVault deployment requires Python 3.10 or newer.")

VERSION = "1.1.5"
DEFAULT_ROOT = Path("/data/slothvault")
COMPOSE_FILE_NAME = "compose.yml"
MANAGED_COMPOSE_MARKER = "# Managed by SlothVault deploy installer"
LEGACY_MANAGED_COMPOSE_MARKER = "# Managed by SlothVault install.py"
MANAGED_COMPOSE_MARKERS = (MANAGED_COMPOSE_MARKER, LEGACY_MANAGED_COMPOSE_MARKER)
RELEASE_TAG_PATTERN = re.compile(r"^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-build\.(0|[1-9]\d*))?$")


class InstallerError(RuntimeError):
    """Represents a safe-to-display deployment setup error."""


@dataclass(frozen=True)
class ReleaseVersion:
    major: int
    minor: int
    patch: int
    build: Optional[int]
    tag: str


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


def parse_release_tag(value: Optional[str]) -> Optional[ReleaseVersion]:
    if not value:
        return None
    tag = value.strip()
    match = RELEASE_TAG_PATTERN.fullmatch(tag)
    if match is None:
        return None
    major, minor, patch = (int(item) for item in match.groups()[:3])
    build = match.group(4)
    return ReleaseVersion(major, minor, patch, int(build) if build is not None else None, tag)


def _environment_values(container: dict[str, object]) -> dict[str, str]:
    config = container.get("Config")
    if not isinstance(config, dict):
        return {}
    environment = config.get("Env")
    if not isinstance(environment, list):
        return {}
    values: dict[str, str] = {}
    for entry in environment:
        if not isinstance(entry, str) or "=" not in entry:
            continue
        key, value = entry.split("=", 1)
        values[key] = value
    return values


def _label_values(container: dict[str, object]) -> dict[str, str]:
    config = container.get("Config")
    if not isinstance(config, dict):
        return {}
    labels = config.get("Labels")
    if not isinstance(labels, dict):
        return {}
    return {key: value for key, value in labels.items() if isinstance(key, str) and isinstance(value, str)}


def application_identity(container: dict[str, object]) -> tuple[Optional[str], Optional[str], Optional[str]]:
    config = container.get("Config")
    image = config.get("Image") if isinstance(config, dict) and isinstance(config.get("Image"), str) else None
    environment = _environment_values(container)
    labels = _label_values(container)
    tag = environment.get("SLOTHVAULT_RELEASE_TAG") or labels.get("org.opencontainers.image.version")
    commit_sha = environment.get("SLOTHVAULT_RELEASE_COMMIT_SHA") or labels.get("org.opencontainers.image.revision")
    return tag or None, commit_sha or None, image


def _match(source: str, pattern: str) -> str | None:
    found = re.search(pattern, source, re.MULTILINE)
    return found.group(1) if found else None


def _run(command: tuple[str, ...]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(command, text=True, capture_output=True, check=False, timeout=12)


def inspect_instance(root_value: str | Path) -> dict[str, Any]:
    root = Path(root_value)
    compose_path = root / COMPOSE_FILE_NAME
    result: dict[str, Any] = {
        "root": str(root),
        "composePath": str(compose_path),
        "state": "absent",
        "provider": None,
        "image": None,
        "runtimeImage": None,
        "appVersionSource": None,
        "appVersion": None,
        "appCommit": None,
        "port": None,
        "loopback": None,
        "dataDir": None,
        "databaseDir": None,
        "containers": [],
        "errors": [],
    }
    try:
        if not compose_path.exists():
            return result
    except OSError:
        result["state"] = "unreadable"
        result["errors"].append({"scope": "compose", "code": "READ_FAILED"})
        return result
    try:
        source = compose_path.read_text(encoding="utf-8")
    except OSError:
        result["state"] = "unreadable"
        result["errors"].append({"scope": "compose", "code": "READ_FAILED"})
        return result
    if not any(marker in source for marker in MANAGED_COMPOSE_MARKERS):
        result["state"] = "unmanaged"
        return result

    result["state"] = "managed"
    result["provider"] = _match(source, r"^# Provider: (sqlite|mysql|postgresql)$")
    result["image"] = _match(source, r"^    image: [\"']?([^\s\"']+)")
    result["dataDir"] = _match(source, r"^# Persistent application data: (.+)$")
    result["databaseDir"] = _match(source, r"^# Persistent (?:MySQL|PostgreSQL) data: (.+)$")
    port_line = _match(source, r"^\s*- [\"']?((?:127\.0\.0\.1:)?\d{1,5}:3000)[\"']?\s*$")
    if port_line:
        result["port"] = int(port_line.rsplit(":", 2)[-2])
        result["loopback"] = port_line.startswith("127.0.0.1:")

    try:
        listed = _run(("docker", "compose", "-f", str(compose_path), "ps", "--all", "--quiet"))
        if listed.returncode != 0:
            result["errors"].append({"scope": "docker", "code": "COMPOSE_PS_FAILED"})
        else:
            ids = [item.strip() for item in listed.stdout.splitlines() if item.strip()]
            if ids:
                inspected = _run(("docker", "inspect", "--type", "container", *ids))
                if inspected.returncode != 0:
                    result["errors"].append({"scope": "docker", "code": "INSPECT_FAILED"})
                else:
                    records = json.loads(inspected.stdout)
                    if not isinstance(records, list):
                        raise ValueError("Docker inspect result must be a list")
                    for item in records:
                        if not isinstance(item, dict):
                            continue
                        state = item.get("State") if isinstance(item.get("State"), dict) else {}
                        config = item.get("Config") if isinstance(item.get("Config"), dict) else {}
                        labels = config.get("Labels") if isinstance(config.get("Labels"), dict) else {}
                        health = state.get("Health") if isinstance(state.get("Health"), dict) else {}
                        service = str(labels.get("com.docker.compose.service") or "?")
                        result["containers"].append({
                            "service": service,
                            "name": str(item.get("Name") or "").lstrip("/"),
                            "state": str(state.get("Status") or "unknown"),
                            "health": health.get("Status"),
                            "image": str(config.get("Image") or ""),
                        })
                        if service == "slothvault":
                            result["runtimeImage"] = str(config.get("Image") or "")
                            result["appVersion"], result["appCommit"], _ = application_identity(item)
                            result["appVersionSource"] = "release-identity" if result["appVersion"] else None
                            if result["appVersion"] is None and ":" in str(config.get("Image") or ""):
                                image_tag = str(config["Image"]).rsplit(":", 1)[-1]
                                parsed = parse_release_tag(image_tag)
                                result["appVersion"] = parsed.tag if parsed else None
                                result["appVersionSource"] = "image-tag" if parsed else None
                    result["containers"].sort(key=lambda item: item["service"])
    except (OSError, ValueError, json.JSONDecodeError, subprocess.TimeoutExpired):
        result["errors"].append({"scope": "docker", "code": "INSPECT_UNAVAILABLE"})

    return result


def status(arguments: argparse.Namespace) -> None:
    snapshot = inspect_instance(arguments.root)
    if snapshot["state"] != "managed":
        raise InstallerError(f"部署状态：{snapshot['state']}；请检查 {snapshot['composePath']}")
    print(f"部署目录：{snapshot['root']}")
    print(f"数据库：{snapshot['provider'] or '-'}")
    print(f"实际应用版本：{snapshot['appVersion'] or '未核实'} ({snapshot['appVersionSource'] or '-'})")
    print(f"实际镜像：{snapshot['runtimeImage'] or '-'}")
    print(f"应用数据：{snapshot['dataDir'] or '-'}")
    if snapshot["databaseDir"]:
        print(f"数据库数据：{snapshot['databaseDir']}")
    for container in snapshot["containers"]:
        print(f"{container['service']}: {container['state']} / {container['health'] or '未配置健康检查'}")
    if snapshot["errors"]:
        raise InstallerError("；".join(item["code"] for item in snapshot["errors"]))
    run_command(("docker", "compose", "-f", snapshot["composePath"], "ps", "--all"))


def main(argv=None) -> int:
    return execute(argument_parser("查看 SlothVault 实例状态。"), status, argv)


if __name__ == "__main__":
    sys.exit(main())
