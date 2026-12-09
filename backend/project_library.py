from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
from threading import Lock
from typing import Any, Callable
import json
import os
import re
import shutil
import subprocess


REPOSITORY_PATTERN = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
PROJECT_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{8,80}$")
COMMIT_PATTERN = re.compile(r"^[0-9a-fA-F]{7,40}$")
CAD_MESH_ASSET_PATTERN = re.compile(r"^assets/[0-9a-f]{64}\.cadmesh\.json$")
WINDOWS_RESERVED_NAMES = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{index}" for index in range(1, 10)),
    *(f"LPT{index}" for index in range(1, 10)),
}


class ProjectLibraryError(RuntimeError):
    pass


@dataclass(frozen=True)
class CommandResult:
    returncode: int
    stdout: str
    stderr: str


def normalize_repository(value: str) -> str:
    repository = value.strip()
    repository = re.sub(r"^https://github\.com/", "", repository, flags=re.IGNORECASE)
    repository = re.sub(r"^git@github\.com:", "", repository, flags=re.IGNORECASE)
    repository = re.sub(r"\.git$", "", repository, flags=re.IGNORECASE).strip("/")
    if not REPOSITORY_PATTERN.fullmatch(repository):
        raise ProjectLibraryError("Enter a GitHub repository as owner/repository.")
    if ".." in repository:
        raise ProjectLibraryError("The GitHub repository name is not valid.")
    return repository


def validate_project_id(value: str) -> str:
    if not PROJECT_ID_PATTERN.fullmatch(value):
        raise ProjectLibraryError("The project ID is not valid.")
    return value


def project_file_name(value: str) -> str:
    name = re.sub(r"\s+", " ", value.strip())
    name = re.sub(r"(?:\.fluxlab)?\.json$", "", name, flags=re.IGNORECASE).strip()
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "-", name).rstrip(". ").strip()
    name = name[:80].rstrip(". ").strip() or "Untitled"
    if name.upper() in WINDOWS_RESERVED_NAMES:
        name = f"_{name}"
    return f"{name}.json"


class GitHubProjectLibrary:
    def __init__(self, home: Path | None = None):
        configured_home = os.environ.get("FLUXLAB_HOME")
        self.home = Path(home or configured_home or (Path.home() / ".fluxlab")).resolve()
        self.config_path = self.home / "github-library.json"
        self.repositories_root = self.home / "repositories"
        self._lock = Lock()

    @staticmethod
    def _run(
        arguments: list[str],
        cwd: Path | None = None,
        timeout: int = 90,
        check: bool = True,
    ) -> CommandResult:
        environment = os.environ.copy()
        environment["GIT_TERMINAL_PROMPT"] = "0"
        try:
            completed = subprocess.run(
                arguments,
                cwd=cwd,
                env=environment,
                capture_output=True,
                text=True,
                timeout=timeout,
                check=False,
            )
        except FileNotFoundError as exc:
            raise ProjectLibraryError(f"{arguments[0]} is not installed or not available on PATH.") from exc
        except subprocess.TimeoutExpired as exc:
            raise ProjectLibraryError(f"{arguments[0]} did not finish within {timeout} seconds.") from exc
        result = CommandResult(completed.returncode, completed.stdout.strip(), completed.stderr.strip())
        if check and result.returncode != 0:
            detail = result.stderr or result.stdout or f"exit code {result.returncode}"
            raise ProjectLibraryError(detail)
        return result

    def _read_config(self) -> dict[str, str] | None:
        if not self.config_path.exists():
            return None
        try:
            config = json.loads(self.config_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
        if not isinstance(config, dict):
            return None
        repository = config.get("repository")
        local_path = config.get("localPath")
        if not isinstance(repository, str) or not isinstance(local_path, str):
            return None
        return {"repository": repository, "localPath": local_path}

    def _write_config(self, repository: str, local_path: Path) -> None:
        self.home.mkdir(parents=True, exist_ok=True)
        temporary = self.config_path.with_suffix(".tmp")
        temporary.write_text(
            json.dumps({"repository": repository, "localPath": str(local_path)}, indent=2) + "\n",
            encoding="utf-8",
        )
        temporary.replace(self.config_path)

    def _connection(self) -> tuple[str, Path]:
        config = self._read_config()
        if not config:
            raise ProjectLibraryError("FluxLab is not connected to a GitHub project library.")
        repository = normalize_repository(config["repository"])
        local_path = Path(config["localPath"]).resolve()
        expected_root = self.repositories_root.resolve()
        try:
            local_path.relative_to(expected_root)
        except ValueError as exc:
            raise ProjectLibraryError("The configured project library is outside FluxLab's storage directory.") from exc
        if not (local_path / ".git").exists():
            raise ProjectLibraryError("The connected local Git repository is missing.")
        return repository, local_path

    def _github_auth(self) -> tuple[bool, str | None]:
        if shutil.which("gh") is None:
            return False, None
        auth = self._run(["gh", "auth", "status", "--hostname", "github.com"], check=False, timeout=20)
        if auth.returncode != 0:
            return False, None
        user = self._run(["gh", "api", "user", "--jq", ".login"], check=False, timeout=20)
        return True, user.stdout or None

    @staticmethod
    def _branch(repository_path: Path) -> str:
        branch = GitHubProjectLibrary._run(
            ["git", "symbolic-ref", "--quiet", "--short", "HEAD"],
            cwd=repository_path,
            check=False,
        )
        return branch.stdout or "main"

    @staticmethod
    def _ahead_behind(repository_path: Path) -> tuple[int, int]:
        upstream = GitHubProjectLibrary._run(
            ["git", "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
            cwd=repository_path,
            check=False,
        )
        if upstream.returncode != 0:
            commits = GitHubProjectLibrary._run(
                ["git", "rev-list", "--count", "HEAD"], cwd=repository_path, check=False
            )
            return (int(commits.stdout or "0") if commits.returncode == 0 else 0), 0
        counts = GitHubProjectLibrary._run(
            ["git", "rev-list", "--left-right", "--count", "@{upstream}...HEAD"],
            cwd=repository_path,
            check=False,
        )
        if counts.returncode != 0:
            return 0, 0
        behind_text, ahead_text = (counts.stdout.split() + ["0", "0"])[:2]
        return int(ahead_text), int(behind_text)

    def status(self, local_only: bool = False) -> dict[str, Any]:
        authenticated, login = (False, None) if local_only else self._github_auth()
        config = self._read_config()
        response: dict[str, Any] = {
            "connected": False,
            "authenticated": authenticated,
            "github_login": login,
            "repository": None,
            "repository_url": None,
            "branch": None,
            "ahead": 0,
            "behind": 0,
            "auth_checked": not local_only,
        }
        if not config:
            return response
        try:
            repository, local_path = self._connection()
            ahead, behind = self._ahead_behind(local_path)
        except ProjectLibraryError as exc:
            return {**response, "error": str(exc)}
        return {
            **response,
            "connected": True,
            "repository": repository,
            "repository_url": f"https://github.com/{repository}",
            "branch": self._branch(local_path),
            "ahead": ahead,
            "behind": behind,
        }

    def connect(self, repository_value: str, create_if_missing: bool = False) -> dict[str, Any]:
        repository = normalize_repository(repository_value)
        authenticated, login = self._github_auth()
        if not authenticated:
            raise ProjectLibraryError("Sign in with GitHub CLI first by running gh auth login.")

        owner, name = repository.split("/", 1)
        local_path = (self.repositories_root / owner / name).resolve()
        expected_root = self.repositories_root.resolve()
        try:
            local_path.relative_to(expected_root)
        except ValueError as exc:
            raise ProjectLibraryError("The GitHub repository resolves outside FluxLab's storage directory.") from exc

        with self._lock:
            if (local_path / ".git").exists():
                remote = self._run(["git", "remote", "get-url", "origin"], cwd=local_path)
                if normalize_repository(remote.stdout) != repository:
                    raise ProjectLibraryError("The existing local project library points to a different GitHub repository.")
            elif local_path.exists() and any(local_path.iterdir()):
                raise ProjectLibraryError("FluxLab's project-library directory already exists and is not a Git repository.")
            else:
                view = self._run(
                    ["gh", "repo", "view", repository, "--json", "nameWithOwner"],
                    check=False,
                    timeout=30,
                )
                if view.returncode != 0:
                    missing = "Could not resolve to a Repository" in (view.stderr or view.stdout)
                    if not create_if_missing or not missing:
                        detail = view.stderr or view.stdout or "GitHub repository could not be opened."
                        raise ProjectLibraryError(detail)
                    self._run([
                        "gh", "repo", "create", repository, "--private",
                        "--description", "FluxLab project library",
                    ], timeout=60)
                local_path.parent.mkdir(parents=True, exist_ok=True)
                self._run(["gh", "repo", "clone", repository, str(local_path)], timeout=120)

            has_commit = self._run(["git", "rev-parse", "--verify", "HEAD"], cwd=local_path, check=False)
            if has_commit.returncode != 0:
                self._run(["git", "checkout", "-B", "main"], cwd=local_path)
            if not self._run(["git", "config", "user.name"], cwd=local_path, check=False).stdout:
                self._run(["git", "config", "user.name", login or "FluxLab User"], cwd=local_path)
            if not self._run(["git", "config", "user.email"], cwd=local_path, check=False).stdout:
                self._run([
                    "git", "config", "user.email", f"{login or 'fluxlab'}@users.noreply.github.com"
                ], cwd=local_path)
            self._write_config(repository, local_path)
        return self.status()

    def disconnect(self) -> dict[str, Any]:
        if self.config_path.exists():
            self.config_path.unlink()
        return self.status()

    @staticmethod
    def _project_relative_directory(project_id: str) -> Path:
        return Path("projects") / validate_project_id(project_id)

    @classmethod
    def _project_relative_path(cls, project_id: str, project_name: str) -> Path:
        return cls._project_relative_directory(project_id) / project_file_name(project_name)

    @staticmethod
    def _read_project_file(project_path: Path) -> dict[str, Any] | None:
        try:
            project = json.loads(project_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
        return project if isinstance(project, dict) else None

    @classmethod
    def _current_project_file(cls, repository_path: Path, project_id: str) -> tuple[Path, dict[str, Any]] | None:
        directory = repository_path / cls._project_relative_directory(project_id)
        if not directory.exists():
            return None
        candidates: list[tuple[int, str, Path, dict[str, Any]]] = []
        for project_path in directory.glob("*.json"):
            if not project_path.is_file():
                continue
            project = cls._read_project_file(project_path)
            if project is None:
                continue
            stored_id = project.get("projectId")
            if stored_id not in (None, project_id):
                continue
            expected_name = project_file_name(str(project.get("name") or "Untitled"))
            priority = 0
            if stored_id == project_id:
                priority += 2
            if project_path.name == expected_name:
                priority += 2
            if project_path.name == "project.fluxlab.json":
                priority += 1
            candidates.append((priority, project_path.name.casefold(), project_path, project))
        if not candidates:
            return None
        candidates.sort(key=lambda item: (-item[0], item[1]))
        _, _, project_path, project = candidates[0]
        return project_path, project

    @classmethod
    def _managed_project_files(cls, repository_path: Path, project_id: str) -> list[Path]:
        directory = repository_path / cls._project_relative_directory(project_id)
        if not directory.exists():
            return []
        managed = []
        for project_path in directory.glob("*.json"):
            project = cls._read_project_file(project_path)
            if project_path.name == "project.fluxlab.json" or (
                project is not None and project.get("projectId") in (None, project_id)
            ):
                managed.append(project_path)
        return managed

    @staticmethod
    def _comparable_project(project: dict[str, Any]) -> dict[str, Any]:
        comparable = deepcopy(project)
        comparable.pop("savedAt", None)
        return comparable

    @staticmethod
    def _externalize_cad_meshes(project: dict[str, Any], project_directory: Path) -> dict[str, Any]:
        """Store immutable CAD meshes once and leave content-addressed refs in project JSON."""
        externalized = deepcopy(project)
        assemblies = externalized.get("cadAssemblies")
        if not isinstance(assemblies, list):
            return externalized

        referenced: set[str] = set()
        assets_directory = project_directory / "assets"
        for assembly in assemblies:
            if not isinstance(assembly, dict) or not isinstance(assembly.get("bodies"), list):
                continue
            for body in assembly["bodies"]:
                if not isinstance(body, dict):
                    continue
                surface = body.get("surfaceMesh")
                physics = body.get("physicsMeshes")
                if isinstance(surface, dict) and isinstance(physics, dict):
                    payload = {"surfaceMesh": surface, "physicsMeshes": physics}
                    encoded = json.dumps(
                        payload,
                        ensure_ascii=False,
                        sort_keys=True,
                        separators=(",", ":"),
                        allow_nan=False,
                    ).encode("utf-8")
                    digest = sha256(encoded).hexdigest()
                    reference = f"assets/{digest}.cadmesh.json"
                    asset_path = project_directory / reference
                    asset_path.parent.mkdir(parents=True, exist_ok=True)
                    if not asset_path.exists() or asset_path.read_bytes() != encoded:
                        temporary = asset_path.with_suffix(".tmp")
                        temporary.write_bytes(encoded)
                        temporary.replace(asset_path)
                    body.pop("surfaceMesh", None)
                    body.pop("physicsMeshes", None)
                    body["meshAsset"] = reference
                else:
                    reference = body.get("meshAsset")
                if isinstance(reference, str) and CAD_MESH_ASSET_PATTERN.fullmatch(reference):
                    referenced.add(reference)

        if assets_directory.exists():
            for asset_path in assets_directory.glob("*.cadmesh.json"):
                relative = asset_path.relative_to(project_directory).as_posix()
                if relative not in referenced:
                    asset_path.unlink()
            if not any(assets_directory.iterdir()):
                assets_directory.rmdir()
        return externalized

    @staticmethod
    def _hydrate_cad_meshes(
        project: dict[str, Any],
        load_asset: Callable[[str], str],
    ) -> dict[str, Any]:
        hydrated = deepcopy(project)
        assemblies = hydrated.get("cadAssemblies")
        if not isinstance(assemblies, list):
            return hydrated
        for assembly in assemblies:
            if not isinstance(assembly, dict) or not isinstance(assembly.get("bodies"), list):
                continue
            for body in assembly["bodies"]:
                if not isinstance(body, dict) or "surfaceMesh" in body:
                    continue
                reference = body.get("meshAsset")
                if not isinstance(reference, str) or not CAD_MESH_ASSET_PATTERN.fullmatch(reference):
                    raise ProjectLibraryError("A saved CAD body has an invalid mesh-asset reference.")
                try:
                    payload = json.loads(load_asset(reference))
                except (OSError, json.JSONDecodeError) as exc:
                    raise ProjectLibraryError("A saved CAD mesh asset is missing or damaged.") from exc
                if not isinstance(payload, dict) or not isinstance(payload.get("surfaceMesh"), dict) or not isinstance(payload.get("physicsMeshes"), dict):
                    raise ProjectLibraryError("A saved CAD mesh asset has an invalid structure.")
                body["surfaceMesh"] = payload["surfaceMesh"]
                body["physicsMeshes"] = payload["physicsMeshes"]
                body.pop("meshAsset", None)
        return hydrated

    @staticmethod
    def _head_commit(repository_path: Path) -> str | None:
        head = GitHubProjectLibrary._run(
            ["git", "rev-parse", "HEAD"], cwd=repository_path, check=False
        )
        return head.stdout if head.returncode == 0 else None

    def checkpoint(
        self,
        project_id: str,
        project_name: str,
        project: dict[str, Any],
        message: str | None = None,
        push: bool = True,
    ) -> dict[str, Any]:
        _, repository_path = self._connection()
        project_id = validate_project_id(project_id)
        normalized_name = project_name.strip() or "Untitled"
        relative_directory = self._project_relative_directory(project_id)
        relative_path = self._project_relative_path(project_id, normalized_name)
        project_path = repository_path / relative_path

        with self._lock:
            current = self._current_project_file(repository_path, project_id)
            current_path, existing = current if current is not None else (None, None)
            candidate = deepcopy(project)
            candidate["projectId"] = project_id
            candidate["name"] = normalized_name
            project_path.parent.mkdir(parents=True, exist_ok=True)
            candidate = self._externalize_cad_meshes(candidate, project_path.parent)
            path_status = self._run(
                ["git", "status", "--porcelain", "--", relative_directory.as_posix()],
                cwd=repository_path,
                check=False,
            )
            if (
                existing is not None
                and current_path == project_path
                and not path_status.stdout
                and self._comparable_project(existing) == self._comparable_project(candidate)
            ):
                return {
                    "created": False,
                    "commit": self._head_commit(repository_path),
                    "saved_at": existing.get("savedAt"),
                    "pushed": self._ahead_behind(repository_path)[0] == 0,
                    "warning": None,
                }

            saved_at = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            candidate["savedAt"] = saved_at
            temporary = project_path.with_suffix(".tmp")
            temporary.write_text(
                json.dumps(candidate, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
                encoding="utf-8",
            )
            temporary.replace(project_path)
            for obsolete_path in self._managed_project_files(repository_path, project_id):
                if obsolete_path != project_path:
                    obsolete_path.unlink()
            relative = relative_directory.as_posix()
            self._run(["git", "add", "-A", "--", relative], cwd=repository_path)
            staged = self._run(["git", "diff", "--cached", "--quiet", "--", relative], cwd=repository_path, check=False)
            if staged.returncode == 0:
                return {
                    "created": False,
                    "commit": self._head_commit(repository_path),
                    "saved_at": saved_at,
                    "pushed": self._ahead_behind(repository_path)[0] == 0,
                    "warning": None,
                }
            commit_message = (message or f"Update {candidate['name']}").strip()[:120]
            self._run(["git", "commit", "-m", commit_message, "--", relative], cwd=repository_path)
            commit = self._head_commit(repository_path)
            pushed = False
            warning = None
            if push:
                try:
                    self._push(repository_path)
                    pushed = True
                except ProjectLibraryError as exc:
                    warning = f"Saved locally, but GitHub push failed: {exc}"
            return {
                "created": True,
                "commit": commit,
                "saved_at": saved_at,
                "pushed": pushed,
                "warning": warning,
            }

    @staticmethod
    def _push(repository_path: Path) -> None:
        branch = GitHubProjectLibrary._branch(repository_path)
        upstream = GitHubProjectLibrary._run(
            ["git", "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
            cwd=repository_path,
            check=False,
        )
        if upstream.returncode == 0:
            GitHubProjectLibrary._run(["git", "fetch", "origin", "--prune"], cwd=repository_path, timeout=120)
            _, behind = GitHubProjectLibrary._ahead_behind(repository_path)
            if behind > 0:
                raise ProjectLibraryError("GitHub contains newer versions. Sync from GitHub before pushing.")
        arguments = ["git", "push"] if upstream.returncode == 0 else ["git", "push", "-u", "origin", branch]
        GitHubProjectLibrary._run(arguments, cwd=repository_path, timeout=120)

    def push(self) -> dict[str, Any]:
        _, repository_path = self._connection()
        with self._lock:
            self._push(repository_path)
        return self.status()

    def sync(self) -> dict[str, Any]:
        _, repository_path = self._connection()
        with self._lock:
            dirty = self._run(["git", "status", "--porcelain"], cwd=repository_path)
            if dirty.stdout:
                raise ProjectLibraryError("The local project library has uncommitted changes and cannot sync safely.")
            upstream = self._run(
                ["git", "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
                cwd=repository_path,
                check=False,
            )
            if upstream.returncode == 0:
                self._run(["git", "pull", "--ff-only"], cwd=repository_path, timeout=120)
        return self.status()

    def history(self, project_id: str, limit: int = 50) -> list[dict[str, Any]]:
        _, repository_path = self._connection()
        relative = self._project_relative_directory(project_id).as_posix()
        log = self._run([
            "git", "log", f"--max-count={max(1, min(100, limit))}",
            "--format=%H%x1f%cI%x1f%s", "--", relative,
        ], cwd=repository_path, check=False)
        if log.returncode != 0 or not log.stdout:
            return []
        versions = []
        for line in log.stdout.splitlines():
            parts = line.split("\x1f", 2)
            if len(parts) == 3:
                versions.append({"commit": parts[0], "created_at": parts[1], "message": parts[2]})
        return versions

    def projects(self) -> list[dict[str, Any]]:
        _, repository_path = self._connection()
        projects_root = repository_path / "projects"
        if not projects_root.exists():
            return []
        projects = []
        for directory in projects_root.iterdir():
            if not directory.is_dir() or not PROJECT_ID_PATTERN.fullmatch(directory.name):
                continue
            current = self._current_project_file(repository_path, directory.name)
            if current is None:
                continue
            _, project = current
            projects.append({
                "project_id": directory.name,
                "name": str(project.get("name") or "Untitled")[:80],
                "saved_at": project.get("savedAt") if isinstance(project.get("savedAt"), str) else None,
            })
        return sorted(projects, key=lambda item: item["saved_at"] or "", reverse=True)

    def read_project(self, project_id: str) -> dict[str, Any]:
        _, repository_path = self._connection()
        current = self._current_project_file(repository_path, validate_project_id(project_id))
        if current is None:
            raise ProjectLibraryError("That project does not exist in the connected repository.")
        project_path, project = current
        project_directory = project_path.parent.resolve()

        def load_asset(reference: str) -> str:
            asset_path = (project_directory / reference).resolve()
            try:
                asset_path.relative_to(project_directory)
            except ValueError as exc:  # pragma: no cover - regex already excludes traversal
                raise ProjectLibraryError("A CAD mesh asset resolves outside its project directory.") from exc
            return asset_path.read_text(encoding="utf-8")

        return self._hydrate_cad_meshes(project, load_asset)

    def _project_at_commit(self, repository_path: Path, project_id: str, commit: str) -> dict[str, Any]:
        relative_directory = self._project_relative_directory(project_id).as_posix()
        tree = self._run(
            ["git", "ls-tree", "-r", "--name-only", commit, "--", relative_directory],
            cwd=repository_path,
        )
        candidates: list[tuple[int, str, str, dict[str, Any]]] = []
        for relative in tree.stdout.splitlines():
            path = Path(relative)
            if path.suffix.lower() != ".json" or path.parent.as_posix() != relative_directory:
                continue
            shown = self._run(["git", "show", f"{commit}:{relative}"], cwd=repository_path)
            try:
                project = json.loads(shown.stdout)
            except json.JSONDecodeError:
                continue
            if not isinstance(project, dict) or project.get("projectId") not in (None, project_id):
                continue
            expected_name = project_file_name(str(project.get("name") or "Untitled"))
            priority = (2 if project.get("projectId") == project_id else 0) + (
                2 if path.name == expected_name else 0
            ) + (1 if path.name == "project.fluxlab.json" else 0)
            candidates.append((priority, path.name.casefold(), relative, project))
        if not candidates:
            raise ProjectLibraryError("The selected Git version does not contain a valid FluxLab project.")
        candidates.sort(key=lambda item: (-item[0], item[1]))
        _, _, project_relative, project = candidates[0]
        project_directory = Path(project_relative).parent.as_posix()

        def load_asset(reference: str) -> str:
            shown = self._run(["git", "show", f"{commit}:{project_directory}/{reference}"], cwd=repository_path)
            return shown.stdout

        return self._hydrate_cad_meshes(project, load_asset)

    def restore(self, project_id: str, commit: str) -> dict[str, Any]:
        if not COMMIT_PATTERN.fullmatch(commit):
            raise ProjectLibraryError("The requested Git commit is not valid.")
        _, repository_path = self._connection()
        project_id = validate_project_id(project_id)
        allowed = {version["commit"] for version in self.history(project_id, 100)}
        matches = [candidate for candidate in allowed if candidate.startswith(commit)]
        if len(matches) != 1:
            raise ProjectLibraryError("That version is not part of this project's history.")
        return self._project_at_commit(repository_path, project_id, matches[0])
