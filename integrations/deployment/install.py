#!/usr/bin/env python3
"""
@file integrations/deployment/install.py
@project SlothVault
@module Standalone deployment
@description Installs a new private Docker Compose instance as a self-contained executable.
@logic Collect database and storage settings, confirm before writes, render private SQLite/MySQL/PostgreSQL Compose files, then pull and start the instance.
@dependencies Python 3.10+ standard library, Docker Engine, Docker Compose v2
@index_tags deployment,standalone,compose,sqlite,mysql,postgresql,persistence
@author holic512
"""

from __future__ import annotations

import argparse
import getpass
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional, Sequence

if sys.version_info < (3, 10):
    raise SystemExit("SlothVault deployment requires Python 3.10 or newer.")

VERSION = "1.1.6"
DEFAULT_ROOT = Path("/data/slothvault")
DEFAULT_IMAGE = "holic512/slothvault:latest"
COMPOSE_FILE_NAME = "compose.yml"
MANAGED_COMPOSE_MARKER = "# Managed by SlothVault deploy installer"
LEGACY_MANAGED_COMPOSE_MARKER = "# Managed by SlothVault install.py"
MANAGED_COMPOSE_MARKERS = (MANAGED_COMPOSE_MARKER, LEGACY_MANAGED_COMPOSE_MARKER)
VALID_IMAGE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/@:-]*$")
VALID_ENCRYPTION_KEY = re.compile(r"^[A-Za-z0-9_-]{43}$")
PROVIDERS = ("sqlite", "mysql", "postgresql")


class InstallerError(RuntimeError):
    """Represents a safe-to-display deployment setup error."""


@dataclass(frozen=True)
class DeploymentConfig:
    """The values embedded into one generated Compose deployment."""

    root: Path
    data_dir: Path
    provider: str
    image: str
    port: int
    database_dir: Optional[Path] = None
    encryption_key: Optional[str] = None
    database_name: Optional[str] = None
    database_user: Optional[str] = None
    database_password: Optional[str] = None
    database_root_password: Optional[str] = None
    bind_loopback: bool = False

    @property
    def compose_path(self) -> Path:
        return self.root / COMPOSE_FILE_NAME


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


def path_is_within(child: Path, parent: Path) -> bool:
    try:
        child.relative_to(parent)
    except ValueError:
        return False
    return True


def validate_port(value: str) -> int:
    if not value.isdigit():
        raise InstallerError("端口必须是 1 到 65535 之间的整数")
    port = int(value)
    if port < 1 or port > 65535:
        raise InstallerError("端口必须是 1 到 65535 之间的整数")
    return port


def validate_image(value: str) -> str:
    image = value.strip()
    if not VALID_IMAGE.fullmatch(image):
        raise InstallerError("Docker 镜像名不能包含空白或不支持的字符")
    return image


def yaml_string(value: object) -> str:
    """Return a Compose-safe YAML string, preserving literal dollar signs."""

    text = str(value)
    if "\x00" in text or "\n" in text or "\r" in text:
        raise InstallerError("写入 Compose 的值不能包含控制字符")
    return json.dumps(text.replace("$", "$$"), ensure_ascii=False)


def quote_lines(items: Sequence[tuple[str, object]], indent: int = 6) -> list[str]:
    prefix = " " * indent
    return ["{0}{1}: {2}".format(prefix, key, yaml_string(value)) for key, value in items]


def prompt_value(
    label: str,
    default: str,
    validator: Optional[Callable[[str], str]] = None,
) -> str:
    while True:
        try:
            value = input("{0} [{1}]: ".format(label, default)).strip() or default
        except EOFError as error:
            raise InstallerError("安装配置尚未完成，输入已结束") from error
        try:
            return validator(value) if validator else value
        except InstallerError as error:
            print_error(str(error))


def prompt_yes_no(message: str, default: bool = False) -> bool:
    suffix = "[Y/n]" if default else "[y/N]"
    while True:
        try:
            label = "{0} {1}：".format(message, suffix)
            value = input(label).strip().lower()
        except EOFError as error:
            raise InstallerError("尚未确认，输入已结束") from error
        if not value:
            return default
        if value in ("y", "yes", "是", "确认"):
            return True
        if value in ("n", "no", "否"):
            return False
        print_error("请输入 y 或 n")


def prompt_confirm(message: str) -> None:
    if not prompt_yes_no(message):
        raise InstallerError("已取消操作，未写入任何文件")


def ensure_fresh_directory(path: Path, label: str) -> None:
    if path.exists() and not path.is_dir():
        raise InstallerError("{0}不是目录：{1}".format(label, path))
    if path.exists() and any(path.iterdir()):
        raise InstallerError(
            "{0}不是空目录：{1}。为保护已有数据，脚本拒绝复用或覆盖。".format(label, path)
        )


def create_private_directory(path: Path, secure_existing: bool = True) -> None:
    existed = path.exists()
    path.mkdir(parents=True, exist_ok=True, mode=0o700)
    if secure_existing or not existed:
        os.chmod(str(path), 0o700)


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


def prompt_provider(default: Optional[str] = None) -> str:
    if default:
        return default
    choices = {"1": "sqlite", "2": "mysql", "3": "postgresql"}
    print("\n请选择数据库类型：")
    print("  1) SQLite（单机本地存储）")
    print("  2) MySQL 8.0")
    print("  3) PostgreSQL 16")
    while True:
        try:
            selected = input("数据库类型 [1]: ").strip() or "1"
        except EOFError as error:
            raise InstallerError("尚未选择数据库类型，输入已结束") from error
        provider = choices.get(selected)
        if provider:
            return provider
        print_error("请输入 1、2 或 3")


def prompt_optional_encryption_key(value: Optional[str]) -> Optional[str]:
    if value is not None:
        key = value.strip()
        if not VALID_ENCRYPTION_KEY.fullmatch(key):
            raise InstallerError("ENCRYPTION_KEY 必须是 43 个字符的 base64url 值")
        return key

    try:
        key = getpass.getpass(
            "可选 ENCRYPTION_KEY（留空时将在 data/config 中持久化生成密钥）："
        ).strip()
    except (EOFError, getpass.GetPassWarning) as error:
        raise InstallerError("无法安全读取 ENCRYPTION_KEY") from error
    if not key:
        return None
    if not VALID_ENCRYPTION_KEY.fullmatch(key):
        raise InstallerError("ENCRYPTION_KEY 必须是 43 个字符的 base64url 值")
    return key


def prompt_password(label: str) -> str:
    try:
        value = getpass.getpass(
            "{0}（留空则自动生成，并且仅写入 compose.yml）：".format(label)
        )
    except (EOFError, getpass.GetPassWarning) as error:
        raise InstallerError("无法安全读取{0}".format(label)) from error
    if value:
        return value
    return secrets.token_urlsafe(32)


def database_default(root: Path, provider: str) -> Optional[Path]:
    if provider == "mysql":
        return root / "mysql"
    if provider == "postgresql":
        return root / "postgresql"
    return None


def configure_installation(arguments: object, root: Path) -> DeploymentConfig:
    provider = prompt_provider(getattr(arguments, "provider", None))
    data_default = root / "data"

    data_argument = getattr(arguments, "data_dir", None)
    data_dir = normalize_path(
        data_argument or prompt_value("应用持久化数据目录", str(data_default)),
        "应用持久化数据目录",
    )
    database_dir = None
    if provider != "sqlite":
        default_directory = database_default(root, provider)
        assert default_directory is not None
        database_argument = getattr(arguments, "database_dir", None)
        database_dir = normalize_path(
            database_argument
            or prompt_value("{0} 数据库存储目录".format(provider.title()), str(default_directory)),
            "数据库存储目录",
        )
        if path_is_within(database_dir, data_dir) or path_is_within(data_dir, database_dir):
            raise InstallerError("应用数据目录不能与 {0} 数据库存储目录重叠".format(provider))

    argument_port = getattr(arguments, "port", None)
    port_value = str(argument_port) if argument_port is not None else prompt_value("HTTP 端口", "3000")
    port = validate_port(port_value)
    image = validate_image(
        getattr(arguments, "image", None) or prompt_value("SlothVault Docker 镜像", DEFAULT_IMAGE)
    )
    encryption_key = prompt_optional_encryption_key(getattr(arguments, "encryption_key", None))

    database_name = None
    database_user = None
    database_password = None
    database_root_password = None
    if provider == "mysql":
        database_name = prompt_value("MySQL 数据库名", "slothvault")
        database_user = prompt_value("MySQL 应用用户名", "slothvault")
        database_password = prompt_password("MySQL 应用密码")
        database_root_password = prompt_password("MySQL root 密码")
    elif provider == "postgresql":
        database_name = prompt_value("PostgreSQL 数据库名", "slothvault")
        database_user = prompt_value("PostgreSQL 应用用户名", "slothvault")
        database_password = prompt_password("PostgreSQL 应用密码")

    return DeploymentConfig(
        root=root,
        data_dir=data_dir,
        provider=provider,
        image=image,
        port=port,
        database_dir=database_dir,
        encryption_key=encryption_key,
        database_name=database_name,
        database_user=database_user,
        database_password=database_password,
        database_root_password=database_root_password,
    )


def render_common_application(config: DeploymentConfig) -> list[str]:
    environment = [
        ("APP_DATA_PATH", "/app/data"),
        ("UPLOAD_STORAGE_PATH", "/app/data/uploads"),
    ]
    if config.encryption_key:
        environment.append(("ENCRYPTION_KEY", config.encryption_key))
    environment.extend(
        [
            ("SLOTHVAULT_AUTO_BOOTSTRAP", "1"),
            ("SLOTHVAULT_BOOTSTRAP_PROVIDER", config.provider),
        ]
    )
    host_port = "127.0.0.1:{0}:3000".format(config.port) if config.bind_loopback else "{0}:3000".format(config.port)
    lines = [
        "  slothvault:",
        "    image: {0}".format(yaml_string(config.image)),
        "    restart: unless-stopped",
        "    ports:",
        "      - {0}".format(yaml_string(host_port)),
        "    volumes:",
        "      - {0}".format(yaml_string("{0}:/app/data".format(config.data_dir))),
        "    environment:",
    ]
    lines.extend(quote_lines(environment))
    return lines


def render_sqlite_compose(config: DeploymentConfig) -> str:
    lines = [
        MANAGED_COMPOSE_MARKER,
        "# Provider: sqlite",
        "# Persistent application data: {0}".format(config.data_dir),
        "name: slothvault-sqlite",
        "",
        "services:",
    ]
    lines.extend(render_common_application(config))
    return "\n".join(lines) + "\n"


def render_mysql_compose(config: DeploymentConfig) -> str:
    assert config.database_dir is not None
    assert config.database_name is not None
    assert config.database_user is not None
    assert config.database_password is not None
    assert config.database_root_password is not None
    lines = [
        MANAGED_COMPOSE_MARKER,
        "# Provider: mysql",
        "# Persistent application data: {0}".format(config.data_dir),
        "# Persistent MySQL data: {0}".format(config.database_dir),
        "name: slothvault-mysql",
        "",
        "services:",
    ]
    application = render_common_application(config)
    application.extend(
        quote_lines(
            [
                ("SLOTHVAULT_BOOTSTRAP_HOST", "mysql"),
                ("SLOTHVAULT_BOOTSTRAP_PORT", "3306"),
                ("SLOTHVAULT_BOOTSTRAP_DATABASE", config.database_name),
                ("SLOTHVAULT_BOOTSTRAP_USERNAME", config.database_user),
                ("SLOTHVAULT_BOOTSTRAP_PASSWORD", config.database_password),
                ("SLOTHVAULT_BOOTSTRAP_TLS_ENABLED", "false"),
            ]
        )
    )
    application.extend(["    depends_on:", "      mysql:", "        condition: service_healthy"])
    lines.extend(application)
    lines.extend(
        [
            "",
            "  mysql:",
            "    image: mysql:8.0",
            "    restart: unless-stopped",
            "    command:",
            "      - --character-set-server=utf8mb4",
            "      - --collation-server=utf8mb4_unicode_ci",
            "    environment:",
        ]
    )
    lines.extend(
        quote_lines(
            [
                ("MYSQL_DATABASE", config.database_name),
                ("MYSQL_USER", config.database_user),
                ("MYSQL_PASSWORD", config.database_password),
                ("MYSQL_ROOT_PASSWORD", config.database_root_password),
            ]
        )
    )
    lines.extend(
        [
            "    volumes:",
            "      - {0}".format(yaml_string("{0}:/var/lib/mysql".format(config.database_dir))),
            "    healthcheck:",
            "      test: [\"CMD-SHELL\", \"mysqladmin ping -h 127.0.0.1 -u root -p$${MYSQL_ROOT_PASSWORD} --silent\"]",
            "      interval: 10s",
            "      timeout: 5s",
            "      retries: 15",
            "      start_period: 20s",
        ]
    )
    return "\n".join(lines) + "\n"


def render_postgresql_compose(config: DeploymentConfig) -> str:
    assert config.database_dir is not None
    assert config.database_name is not None
    assert config.database_user is not None
    assert config.database_password is not None
    lines = [
        MANAGED_COMPOSE_MARKER,
        "# Provider: postgresql",
        "# Persistent application data: {0}".format(config.data_dir),
        "# Persistent PostgreSQL data: {0}".format(config.database_dir),
        "name: slothvault-postgresql",
        "",
        "services:",
    ]
    application = render_common_application(config)
    application.extend(
        quote_lines(
            [
                ("SLOTHVAULT_BOOTSTRAP_HOST", "postgresql"),
                ("SLOTHVAULT_BOOTSTRAP_PORT", "5432"),
                ("SLOTHVAULT_BOOTSTRAP_DATABASE", config.database_name),
                ("SLOTHVAULT_BOOTSTRAP_USERNAME", config.database_user),
                ("SLOTHVAULT_BOOTSTRAP_PASSWORD", config.database_password),
                ("SLOTHVAULT_BOOTSTRAP_TLS_ENABLED", "false"),
            ]
        )
    )
    application.extend(["    depends_on:", "      postgresql:", "        condition: service_healthy"])
    lines.extend(application)
    lines.extend(
        [
            "",
            "  postgresql:",
            "    image: postgres:16-alpine",
            "    restart: unless-stopped",
            "    environment:",
        ]
    )
    lines.extend(
        quote_lines(
            [
                ("POSTGRES_DB", config.database_name),
                ("POSTGRES_USER", config.database_user),
                ("POSTGRES_PASSWORD", config.database_password),
            ]
        )
    )
    lines.extend(
        [
            "    volumes:",
            "      - {0}".format(yaml_string("{0}:/var/lib/postgresql/data".format(config.database_dir))),
            "    healthcheck:",
            "      test: [\"CMD-SHELL\", \"pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}\"]",
            "      interval: 10s",
            "      timeout: 5s",
            "      retries: 10",
            "      start_period: 10s",
        ]
    )
    return "\n".join(lines) + "\n"


def render_compose(config: DeploymentConfig) -> str:
    if config.provider == "sqlite":
        return render_sqlite_compose(config)
    if config.provider == "mysql":
        return render_mysql_compose(config)
    if config.provider == "postgresql":
        return render_postgresql_compose(config)
    raise InstallerError("不支持的数据库类型：{0}".format(config.provider))


def write_private_compose(config: DeploymentConfig) -> None:
    if os.path.lexists(str(config.compose_path)):
        raise InstallerError(
            "Compose 文件已存在：{0}。请使用“更新”操作；安装脚本不会覆盖已有部署。".format(config.compose_path)
        )
    ensure_fresh_directory(config.data_dir, "应用持久化数据目录")
    if config.database_dir:
        ensure_fresh_directory(config.database_dir, "数据库持久化数据目录")
    create_private_directory(config.root, secure_existing=False)
    create_private_directory(config.data_dir)
    if config.database_dir:
        create_private_directory(config.database_dir)

    descriptor, temporary_name = tempfile.mkstemp(
        prefix=".compose.", suffix=".tmp", dir=str(config.root), text=True
    )
    temporary_path = Path(temporary_name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as temporary_file:
            temporary_file.write(render_compose(config))
            temporary_file.flush()
            os.fsync(temporary_file.fileno())
        os.chmod(str(temporary_path), 0o600)
        os.replace(str(temporary_path), str(config.compose_path))
        os.chmod(str(config.compose_path), 0o600)
    except OSError as error:
        try:
            temporary_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise InstallerError("无法写入生成的 Compose 文件：{0}".format(error)) from error


def install(arguments: argparse.Namespace) -> None:
    config = configure_installation(arguments, arguments.root)
    print("\n部署配置确认：")
    print(f"  数据库类型：{config.provider}")
    print(f"  Compose 文件：{config.compose_path}")
    print(f"  应用数据目录：{config.data_dir}")
    if config.database_dir:
        print(f"  数据库存储目录：{config.database_dir}")
    print(f"  HTTP 端口：{config.port}")
    print(f"  Docker 镜像：{config.image}")
    prompt_confirm("确认创建该新部署")
    write_private_compose(config)
    print_info(f"已生成 {config.compose_path}，文件权限为 0600")
    run_command(compose_command(config.compose_path, "pull"))
    run_command(compose_command(config.compose_path, "up", "-d"))
    run_command(compose_command(config.compose_path, "ps"))
    print_info(f"首次启动时自动初始化数据库；请访问 http://<服务器地址>:{config.port}/install 创建首位管理员。")


def main(argv=None) -> int:
    parser = argument_parser("安装新的 SlothVault Docker Compose 实例。")
    parser.add_argument("--provider", choices=PROVIDERS, help="数据库类型。")
    parser.add_argument("--data-dir", help="应用持久化数据目录。")
    parser.add_argument("--database-dir", help="MySQL 或 PostgreSQL 数据目录。")
    parser.add_argument("--image", help="Docker 镜像，默认 holic512/slothvault:latest。")
    parser.add_argument("--port", help="宿主机 HTTP 端口，默认 3000。")
    parser.add_argument("--encryption-key", help="可选的 43 字符 base64url ENCRYPTION_KEY。")
    return execute(parser, install, argv)


if __name__ == "__main__":
    sys.exit(main())
