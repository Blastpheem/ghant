import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from ghant.storage import PROJECT_EXT, Workspace, safe_name  # noqa: E402


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.ws = Workspace(Path(self.tmp.name) / "Ghant").ensure()

    def tearDown(self):
        self.tmp.cleanup()

    def test_startup_creates_folders_and_settings(self):
        for d in ("projects", "backups", "exports", "templates"):
            self.assertTrue((self.ws.data_dir / d).is_dir(), d)
        s = json.loads(self.ws.settings_path.read_text())
        self.assertEqual(s["paths"]["projects"], str(self.ws.data_dir / "projects"))
        self.assertIn("Sample Project", self.ws.list_templates())

    def test_recreates_deleted_folders_on_next_start(self):
        (self.ws.data_dir / "exports").rmdir()
        Workspace(self.ws.home).ensure()
        self.assertTrue((self.ws.data_dir / "exports").is_dir())

    def test_save_load_backup_rename_delete(self):
        data = {"tasks": [{"id": "a", "name": "x", "start": "2026-01-01", "end": "2026-01-02"}]}
        self.ws.save_project("Plan", data)
        self.ws.save_project("Plan", data)          # second save -> backup of first
        self.assertEqual(len(list((self.ws.data_dir / "backups" / "Plan").iterdir())), 1)
        self.assertEqual(self.ws.load_project("Plan")["tasks"][0]["name"], "x")
        self.assertEqual(self.ws.rename_project("Plan", "Plan 2"), "Plan 2")
        self.assertEqual([p["name"] for p in self.ws.list_projects()], ["Plan 2"])
        self.ws.delete_project("Plan 2")
        self.assertEqual(self.ws.list_projects(), [])

    def test_names_cannot_escape_folder(self):
        self.ws.save_project("../../evil", {"tasks": []})
        files = list((self.ws.data_dir / "projects").glob("*" + PROJECT_EXT))
        self.assertEqual(len(files), 1)
        self.assertNotIn("/", safe_name("a/b\\c:d"))

    def test_export_xlsx_is_written_as_binary(self):
        import base64
        fake = b"PK\x03\x04" + b"\x00" * 40
        path = Path(self.ws.export("Plan", "xlsx", base64.b64encode(fake).decode()))
        self.assertEqual(path.suffix, ".xlsx")
        self.assertEqual(path.read_bytes(), fake)
        with self.assertRaises(ValueError):
            self.ws.export("Plan", "xlsx", base64.b64encode(b"not a zip").decode())
        with self.assertRaises(ValueError):
            self.ws.export("Plan", "exe", "x")

    def test_user_templates_and_peek(self):
        self.ws.save_template("NPI launch", {"tasks": [], "template": {"description": "Standard plan"}})
        self.assertEqual([t["name"] for t in self.ws.list_user_templates()], ["NPI launch"])
        self.assertEqual(self.ws.list_user_templates()[0]["description"], "Standard plan")
        self.assertEqual(self.ws.load_template("NPI launch")["template"]["description"], "Standard plan")
        self.ws.delete_template("NPI launch")
        self.assertEqual(self.ws.list_user_templates(), [])
        self.ws.save_project("A", {"tasks": []})
        self.ws.save_project("B", {"tasks": []})
        self.ws.load_project("A", touch=False)                   # peek does not reorder recent
        self.assertEqual(self.ws.settings["recent"][0], "B")

    def test_rejects_bad_payload(self):
        with self.assertRaises(ValueError):
            self.ws.save_project("x", {"nope": 1})


if __name__ == "__main__":
    unittest.main()
