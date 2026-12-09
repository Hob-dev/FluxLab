from __future__ import annotations

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
import json
import subprocess

from backend.project_library import (
    GitHubProjectLibrary,
    ProjectLibraryError,
    normalize_repository,
    project_file_name,
)


def run(arguments: list[str], cwd: Path | None = None) -> None:
    subprocess.run(arguments, cwd=cwd, check=True, capture_output=True, text=True)


class GitHubProjectLibraryTests(TestCase):
    def setUp(self):
        self.temporary = TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.home = self.root / "fluxlab-home"
        self.library = GitHubProjectLibrary(self.home)
        self.remote = self.root / "remote.git"
        self.repository_path = self.home / "repositories" / "owner" / "projects"
        run(["git", "init", "--bare", str(self.remote)])
        self.repository_path.parent.mkdir(parents=True)
        run(["git", "clone", str(self.remote), str(self.repository_path)])
        run(["git", "checkout", "-b", "main"], self.repository_path)
        run(["git", "config", "user.name", "FluxLab Test"], self.repository_path)
        run(["git", "config", "user.email", "fluxlab@example.invalid"], self.repository_path)
        self.library._write_config("owner/projects", self.repository_path)

    def tearDown(self):
        self.temporary.cleanup()

    @staticmethod
    def project(position: float = 0) -> dict:
        return {
            "version": 7,
            "name": "Cluster",
            "magnets": [{"id": "magnet-1", "position": [position, 0, 0]}],
            "softBodies": [],
            "sensors": [],
            "view": {"plane": "xy", "planeOffset": 0, "translationSnapMm": 0.5},
            "motion": {"steps": 20, "targets": {}},
        }

    @classmethod
    def cad_project(cls, position: float = 0) -> dict:
        project = cls.project()
        project["version"] = 8
        project["cadAssemblies"] = [{
            "id": "cad-assembly-1",
            "name": "Fixture",
            "bodies": [{
                "id": "cad-body-1",
                "name": "Imported magnet",
                "position": [position, 0, 0],
                "surfaceMesh": {
                    "vertices": [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]],
                    "triangles": [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]],
                },
                "physicsMeshes": {
                    "preview": {"vertices": [[0, 0, 0]], "tetrahedra": [], "cellCount": 0},
                    "refined": {"vertices": [[0, 0, 0]], "tetrahedra": [], "cellCount": 0},
                },
            }],
        }]
        return project

    def test_repository_normalization_accepts_github_urls_and_rejects_paths(self):
        self.assertEqual(normalize_repository("https://github.com/Hob-dev/FluxLab-Projects.git"), "Hob-dev/FluxLab-Projects")
        self.assertEqual(normalize_repository("git@github.com:Hob-dev/FluxLab-Projects.git"), "Hob-dev/FluxLab-Projects")
        with self.assertRaises(ProjectLibraryError):
            normalize_repository("../outside")

    def test_project_filename_uses_the_project_name_safely(self):
        self.assertEqual(project_file_name("NewCluster"), "NewCluster.json")
        self.assertEqual(project_file_name("NewCluster.json"), "NewCluster.json")
        self.assertEqual(project_file_name('Bad: name / one'), "Bad- name - one.json")
        self.assertEqual(project_file_name("CON"), "_CON.json")

    def test_checkpoint_deduplicates_content_and_restores_older_versions(self):
        first = self.library.checkpoint("project-1234", "Cluster", self.project(), push=True)
        duplicate = self.library.checkpoint("project-1234", "Cluster", self.project(), push=True)
        second = self.library.checkpoint("project-1234", "Cluster", self.project(1.5), push=True)

        self.assertTrue(first["created"])
        self.assertTrue(first["pushed"])
        self.assertFalse(duplicate["created"])
        self.assertEqual(duplicate["commit"], first["commit"])
        self.assertTrue(second["created"])
        history = self.library.history("project-1234")
        self.assertEqual(len(history), 2)
        self.assertEqual(self.library.projects(), [{
            "project_id": "project-1234",
            "name": "Cluster",
            "saved_at": second["saved_at"],
        }])
        self.assertEqual(self.library.read_project("project-1234")["magnets"][0]["position"], [1.5, 0, 0])
        restored = self.library.restore("project-1234", first["commit"][:12])
        self.assertEqual(restored["magnets"][0]["position"], [0, 0, 0])
        self.assertEqual(restored["projectId"], "project-1234")
        saved = json.loads((self.repository_path / "projects" / "project-1234" / "Cluster.json").read_text())
        self.assertIn("savedAt", saved)

    def test_project_rename_changes_the_filename_and_preserves_history(self):
        first = self.library.checkpoint("project-1234", "Cluster", self.project(), push=True)
        renamed = self.library.checkpoint("project-1234", "NewCluster", self.project(), push=True)

        project_directory = self.repository_path / "projects" / "project-1234"
        self.assertTrue(renamed["created"])
        self.assertFalse((project_directory / "Cluster.json").exists())
        self.assertTrue((project_directory / "NewCluster.json").exists())
        self.assertEqual(len(self.library.history("project-1234")), 2)
        self.assertEqual(self.library.restore("project-1234", first["commit"][:12])["name"], "Cluster")
        self.assertEqual(self.library.read_project("project-1234")["name"], "NewCluster")

    def test_cad_mesh_assets_are_content_addressed_and_rehydrated_across_history(self):
        first = self.library.checkpoint("project-1234", "CAD Cluster", self.cad_project(), push=True)
        duplicate = self.library.checkpoint("project-1234", "CAD Cluster", self.cad_project(), push=True)
        second = self.library.checkpoint("project-1234", "CAD Cluster", self.cad_project(2.5), push=True)

        project_directory = self.repository_path / "projects" / "project-1234"
        stored = json.loads((project_directory / "CAD Cluster.json").read_text())
        stored_body = stored["cadAssemblies"][0]["bodies"][0]
        assets = list((project_directory / "assets").glob("*.cadmesh.json"))
        self.assertTrue(first["created"])
        self.assertFalse(duplicate["created"])
        self.assertTrue(second["created"])
        self.assertEqual(len(assets), 1)
        self.assertIn("meshAsset", stored_body)
        self.assertNotIn("surfaceMesh", stored_body)
        self.assertEqual(self.library.read_project("project-1234")["cadAssemblies"][0]["bodies"][0]["position"], [2.5, 0, 0])
        restored_body = self.library.restore("project-1234", first["commit"][:12])["cadAssemblies"][0]["bodies"][0]
        self.assertEqual(restored_body["position"], [0, 0, 0])
        self.assertEqual(len(restored_body["surfaceMesh"]["triangles"]), 4)

    def test_legacy_canonical_filename_migrates_on_the_next_save(self):
        project_directory = self.repository_path / "projects" / "project-1234"
        project_directory.mkdir(parents=True)
        legacy_path = project_directory / "project.fluxlab.json"
        legacy_project = self.project()
        legacy_project["projectId"] = "project-1234"
        legacy_path.write_text(json.dumps(legacy_project, indent=2, sort_keys=True) + "\n")
        run(["git", "add", "--", "projects/project-1234/project.fluxlab.json"], self.repository_path)
        run(["git", "commit", "-m", "Legacy checkpoint"], self.repository_path)
        run(["git", "push", "-u", "origin", "main"], self.repository_path)

        migrated = self.library.checkpoint("project-1234", "Cluster", self.project(), push=True)

        self.assertTrue(migrated["created"])
        self.assertFalse(legacy_path.exists())
        self.assertTrue((project_directory / "Cluster.json").exists())
        self.assertEqual(len(self.library.history("project-1234")), 2)

    def test_restore_rejects_a_commit_outside_the_project_history(self):
        self.library.checkpoint("project-1234", "Cluster", self.project(), push=True)
        with self.assertRaises(ProjectLibraryError):
            self.library.restore("project-1234", "deadbee")

    def test_sync_fast_forwards_history_created_by_another_clone(self):
        self.library.checkpoint("project-1234", "Cluster", self.project(), push=True)
        run(["git", "--git-dir", str(self.remote), "symbolic-ref", "HEAD", "refs/heads/main"])
        other = self.root / "other-clone"
        run(["git", "clone", str(self.remote), str(other)])
        run(["git", "config", "user.name", "Other FluxLab"], other)
        run(["git", "config", "user.email", "other@example.invalid"], other)
        project_path = other / "projects" / "project-1234" / "Cluster.json"
        project = json.loads(project_path.read_text())
        project["magnets"][0]["position"] = [2.5, 0, 0]
        project["savedAt"] = "2026-08-11T06:30:00.000Z"
        project_path.write_text(json.dumps(project, indent=2, sort_keys=True) + "\n")
        run(["git", "add", "--", "projects/project-1234/Cluster.json"], other)
        run(["git", "commit", "-m", "Remote project update"], other)
        run(["git", "push"], other)

        status = self.library.sync()
        self.assertEqual(status["behind"], 0)
        history = self.library.history("project-1234")
        self.assertEqual(len(history), 2)
        latest = self.library.restore("project-1234", history[0]["commit"][:12])
        self.assertEqual(latest["magnets"][0]["position"], [2.5, 0, 0])
