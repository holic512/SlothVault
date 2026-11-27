#!/usr/bin/env python3
"""
@file integrations/deployment/check_update.py
@project SlothVault
@module Standalone deployment
@description Checks the running application against official Releases as a self-contained executable.
@logic Inspect only the managed application and show available versions and release history without writes.
@dependencies Python 3.10+ standard library, Docker Engine, Docker Compose v2, GitHub Releases REST API
@index_tags deployment,standalone,compose,update,release,github
@author holic512
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import socket
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable, Optional, Sequence
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

if sys.version_info < (3, 10):
    raise SystemExit("SlothVault deployment requires Python 3.10 or newer.")

VERSION = "1.1.5"
RELEASE_REPOSITORY = "holic512/SlothVault"
DEFAULT_ROOT = Path("/data/slothvault")
COMPOSE_FILE_NAME = "compose.yml"
MANAGED_COMPOSE_MARKER = "# Managed by SlothVault deploy installer"
LEGACY_MANAGED_COMPOSE_MARKER = "# Managed by SlothVault install.py"
MANAGED_COMPOSE_MARKERS = (MANAGED_COMPOSE_MARKER, LEGACY_MANAGED_COMPOSE_MARKER)
RELEASE_TAG_PATTERN = re.compile(r"^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-build\.(0|[1-9]\d*))?$")
RELEASES_PER_PAGE = 100
MAX_RELEASE_PAGES = 10
REQUEST_TIMEOUT_SECONDS = 8
OFFICIAL_IMAGES = ("holic512/slothvault", "docker.io/holic512/slothvault")


class InstallerError(RuntimeError):
    """Represents a safe-to-display deployment setup error."""


@dataclass(frozen=True)
class ReleaseVersion:
    major: int
    minor: int
    patch: int
    build: Optional[int]
    tag: str


@dataclass(frozen=True)
class PublishedRelease:
    tag: str
    title: str
    commit_sha: Optional[str]
    published_at: Optional[str]
    html_url: str
    notes: str


@dataclass(frozen=True)
class DeploymentUpdateCheck:
    repository: str
    application_tag: Optional[str]
    application_commit_sha: Optional[str]
    application_image: Optional[str]
    next_application_release: Optional[PublishedRelease]
    history_complete: bool
    status: str
    error: Optional[str]
    application_update_available: bool
    latest_published_release: Optional[PublishedRelease] = None
    newer_application_releases: tuple[PublishedRelease, ...] = ()


class ReleaseCheckError(RuntimeError):
    """A public GitHub Release check failure that must not hide deployment state."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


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


def inspect_managed_application(compose_path: Path, *, timeout: float = 12) -> dict[str, object]:
    """Return the running managed slothvault container inspect record for version checks."""

    require_managed_compose(compose_path)
    try:
        result = subprocess.run(
            compose_command(compose_path, "ps", "-q", "slothvault"),
            text=True,
            capture_output=True,
            check=False,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired as error:
        raise InstallerError("读取实际应用容器超时，请检查 Docker 服务。") from error
    except FileNotFoundError as error:
        raise InstallerError("未找到 Docker 命令；无法检查 SlothVault 应用容器。") from error
    if result.returncode != 0:
        raise InstallerError("无法读取 SlothVault 应用容器状态，请检查 Docker 服务。")
    container_ids = [line.strip() for line in result.stdout.splitlines() if line.strip()]
    if len(container_ids) != 1:
        raise InstallerError(
            "无法唯一定位正在运行的 SlothVault 应用容器；请先执行 docker compose -f {0} up -d。".format(
                compose_path
            )
        )
    try:
        inspected = subprocess.run(
            ("docker", "inspect", "--type", "container", container_ids[0]),
            text=True,
            capture_output=True,
            check=False,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired as error:
        raise InstallerError("检查实际应用容器超时，请检查 Docker 服务。") from error
    except FileNotFoundError as error:
        raise InstallerError("未找到 Docker 命令；无法检查 SlothVault 应用容器。") from error
    if inspected.returncode != 0:
        raise InstallerError("无法检查 SlothVault 应用容器状态，请检查 Docker 服务。")
    try:
        payload = json.loads(inspected.stdout)
    except json.JSONDecodeError as error:
        raise InstallerError("无法解析 SlothVault 应用容器检查结果。") from error
    if not isinstance(payload, list) or len(payload) != 1 or not isinstance(payload[0], dict):
        raise InstallerError("SlothVault 应用容器检查结果格式无效。")
    state = payload[0].get("State")
    if not isinstance(state, dict) or state.get("Running") is not True:
        raise InstallerError("SlothVault 应用容器未运行；请先启动部署。")
    return payload[0]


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


def compare_release_versions(left: ReleaseVersion, right: ReleaseVersion) -> int:
    left_value = (left.major, left.minor, left.patch)
    right_value = (right.major, right.minor, right.patch)
    if left_value != right_value:
        return (left_value > right_value) - (left_value < right_value)
    if left.build == right.build:
        return 0
    if left.build is None:
        return 1
    if right.build is None:
        return -1
    return (left.build > right.build) - (left.build < right.build)


def _release_sort_key(version: ReleaseVersion) -> tuple[int, int, int, int, int]:
    return (
        version.major,
        version.minor,
        version.patch,
        1 if version.build is None else 0,
        version.build if version.build is not None else 0,
    )


def _release_from_payload(value: object) -> Optional[PublishedRelease]:
    if not isinstance(value, dict):
        return None
    if value.get("draft") is True or value.get("prerelease") is True:
        return None
    tag = value.get("tag_name")
    html_url = value.get("html_url")
    if not isinstance(tag, str) or parse_release_tag(tag) is None or not isinstance(html_url, str):
        return None
    title = value.get("name")
    commit_sha = value.get("target_commitish")
    published_at = value.get("published_at")
    notes = value.get("body")
    return PublishedRelease(
        tag=tag,
        title=title.strip() if isinstance(title, str) and title.strip() else tag,
        commit_sha=commit_sha.strip() if isinstance(commit_sha, str) and commit_sha.strip() else None,
        published_at=published_at if isinstance(published_at, str) else None,
        html_url=html_url,
        notes=notes if isinstance(notes, str) else "",
    )


def _sort_newest_first(releases: Iterable[PublishedRelease]) -> list[PublishedRelease]:
    return sorted(
        releases,
        key=lambda item: _release_sort_key(parse_release_tag(item.tag) or ReleaseVersion(0, 0, 0, None, item.tag)),
        reverse=True,
    )


def newer_releases_after(version: ReleaseVersion, releases: Iterable[PublishedRelease]) -> tuple[PublishedRelease, ...]:
    """Return all published Releases newer than a known version, oldest first."""

    newer_releases = [
        release
        for release in releases
        if (release_version := parse_release_tag(release.tag))
        and compare_release_versions(release_version, version) > 0
    ]
    return tuple(sorted(
        newer_releases,
        key=lambda item: _release_sort_key(parse_release_tag(item.tag) or ReleaseVersion(0, 0, 0, None, item.tag)),
    ))


def _release_check_error_for_status(status: int) -> ReleaseCheckError:
    if status == 404:
        return ReleaseCheckError("RELEASE_SOURCE_NOT_FOUND")
    if status in (403, 429):
        return ReleaseCheckError("RELEASE_RATE_LIMITED")
    return ReleaseCheckError("RELEASE_CHECK_FAILED")


def fetch_published_releases(
    repository: str,
    installed_tag: Optional[str],
    *,
    additional_tags: Iterable[Optional[str]] = (),
    opener: Any = urlopen,
) -> list[PublishedRelease]:
    """Read enough public GitHub Release pages to locate every known local Release."""

    releases: list[PublishedRelease] = []
    required_tags = {tag for tag in (installed_tag, *additional_tags) if tag}
    found_tags = set()
    try:
        for page in range(1, MAX_RELEASE_PAGES + 1):
            request = Request(
                "https://api.github.com/repos/{0}/releases?per_page={1}&page={2}".format(
                    repository, RELEASES_PER_PAGE, page
                ),
                headers={
                    "Accept": "application/vnd.github+json",
                    "User-Agent": "SlothVault-Deploy-Update",
                },
            )
            with opener(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
                payload = json.loads(response.read().decode("utf-8"))
            if not isinstance(payload, list):
                raise ReleaseCheckError("RELEASE_CHECK_FAILED")
            page_releases = [release for release in (_release_from_payload(item) for item in payload) if release]
            releases.extend(page_releases)
            found_tags.update(release.tag for release in page_releases if release.tag in required_tags)
            if not required_tags or found_tags == required_tags or len(payload) < RELEASES_PER_PAGE:
                break
    except HTTPError as error:
        raise _release_check_error_for_status(error.code) from error
    except (URLError, TimeoutError, socket.timeout) as error:
        raise ReleaseCheckError("RELEASE_REQUEST_TIMEOUT") from error
    except (UnicodeDecodeError, json.JSONDecodeError, OSError) as error:
        raise ReleaseCheckError("RELEASE_CHECK_FAILED") from error

    sorted_releases = _sort_newest_first(releases)
    if not sorted_releases:
        raise ReleaseCheckError("RELEASE_SOURCE_NOT_FOUND")
    return sorted_releases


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
    """Return the running application release tag, commit SHA, and image from one managed container."""

    config = container.get("Config")
    image = config.get("Image") if isinstance(config, dict) and isinstance(config.get("Image"), str) else None
    environment = _environment_values(container)
    labels = _label_values(container)
    tag = environment.get("SLOTHVAULT_RELEASE_TAG") or labels.get("org.opencontainers.image.version")
    commit_sha = environment.get("SLOTHVAULT_RELEASE_COMMIT_SHA") or labels.get("org.opencontainers.image.revision")
    return tag or None, commit_sha or None, image


def is_official_image(image: Optional[str]) -> bool:
    if not image:
        return False
    normalized = image.split("@", 1)[0].split(":", 1)[0]
    return normalized in OFFICIAL_IMAGES


def _status_for(
    *,
    application_update_available: bool,
    application_local_newer: bool,
    application_verifiable: bool,
    error: Optional[str],
    custom_image: bool,
) -> str:
    if error:
        return "CHECK_FAILED"
    if custom_image:
        return "CUSTOM_IMAGE"
    if application_update_available:
        return "APPLICATION_UPDATE_AVAILABLE"
    if application_local_newer:
        return "LOCAL_NEWER"
    if not application_verifiable:
        return "UNVERIFIABLE"
    return "UP_TO_DATE"


def check_deployment_update(root: Path) -> DeploymentUpdateCheck:
    """Compare the managed application with the latest published Release without writing state."""

    compose_path = root / COMPOSE_FILE_NAME
    require_managed_compose(compose_path)
    application_tag: Optional[str] = None
    application_commit_sha: Optional[str] = None
    application_image: Optional[str] = None
    application_problem: Optional[str] = None
    try:
        container = inspect_managed_application(compose_path)
        application_tag, application_commit_sha, application_image = application_identity(container)
    except InstallerError as error:
        application_problem = str(error)

    custom_image = application_problem is None and not is_official_image(application_image)
    application_version = parse_release_tag(application_tag) if not custom_image else None
    application_release_tag = application_version.tag if application_version else None

    try:
        releases = fetch_published_releases(
            RELEASE_REPOSITORY,
            application_release_tag,
        )
    except ReleaseCheckError as error:
        return DeploymentUpdateCheck(
            repository=RELEASE_REPOSITORY,
            application_tag=application_tag,
            application_commit_sha=application_commit_sha,
            application_image=application_image,
            next_application_release=None,
            history_complete=False,
            status=_status_for(
                application_update_available=False,
                application_local_newer=False,
                application_verifiable=application_version is not None,
                error=error.code,
                custom_image=custom_image,
            ),
            error=error.code,
            application_update_available=False,
        )

    latest_release = releases[0]
    latest_version = parse_release_tag(latest_release.tag)
    assert latest_version is not None
    application_comparison = compare_release_versions(application_version, latest_version) if application_version else None
    history_complete = application_release_tag is not None and any(release.tag == application_release_tag for release in releases)
    newer_application_releases = newer_releases_after(application_version, releases) if application_version and history_complete else ()
    next_application_release = newer_application_releases[-1] if newer_application_releases else None
    application_update_available = next_application_release is not None
    return DeploymentUpdateCheck(
        repository=RELEASE_REPOSITORY,
        application_tag=application_tag,
        application_commit_sha=application_commit_sha,
        application_image=application_image,
        next_application_release=next_application_release,
        history_complete=history_complete,
        status=_status_for(
            application_update_available=application_update_available,
            application_local_newer=application_comparison is not None and application_comparison > 0,
            application_verifiable=application_version is not None and history_complete,
            error=None,
            custom_image=custom_image,
        ),
        error=application_problem,
        application_update_available=application_update_available,
        latest_published_release=latest_release,
        newer_application_releases=newer_application_releases,
    )


def _display_tag(tag: Optional[str]) -> str:
    return tag or "未嵌入发布标识"


def _display_commit(commit_sha: Optional[str]) -> str:
    return commit_sha[:12] if commit_sha else "不可用"


def print_update_check(check: DeploymentUpdateCheck) -> None:
    """Print the read-only update result and all newer official Release logs."""

    print_info("SlothVault 部署脚本包版本：{0}（从独立 Deployment Release 更新脚本）".format(VERSION))
    print_info("当前应用版本：{0}（提交 {1}）".format(_display_tag(check.application_tag), _display_commit(check.application_commit_sha)))
    if check.application_image:
        print_info("当前应用镜像：{0}".format(check.application_image))
    if check.latest_published_release is not None:
        print_info("GitHub 最新正式版本：{0}".format(check.latest_published_release.tag))
    if check.next_application_release is not None:
        print_info(
            "本次更新目标版本：{0}（提交 {1}）".format(
                check.next_application_release.tag,
                _display_commit(check.next_application_release.commit_sha),
            )
        )
        print_info("发布地址：{0}".format(check.next_application_release.html_url))
    if check.error:
        print_info("更新检查未完成：{0}".format(check.error))
    print_info("更新状态：{0}".format(check.status))
    if check.newer_application_releases:
        print_info("本次跨版本更新包含的提交日志：")
        for release in check.newer_application_releases:
            print("\n[{0}] {1}".format(release.tag, release.title))
            print(release.notes or "（该 Release 未提供提交日志）")
            print(release.html_url)
    if not check.history_complete and check.application_tag:
        print_info("当前应用版本不在已获取的正式 Release 历史中，无法安全确定更新目标。")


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


def check_update(arguments: argparse.Namespace) -> None:
    result = check_deployment_update(arguments.root)
    print_update_check(result)
    if result.error:
        raise InstallerError(f"更新检查失败：{result.error}")


def main(argv=None) -> int:
    return execute(argument_parser("检查 SlothVault 应用更新。"), check_update, argv)


if __name__ == "__main__":
    sys.exit(main())
