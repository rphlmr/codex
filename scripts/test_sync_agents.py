"""Verify rule migration without touching the installed Codex configuration."""

import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
REFERENCES = ROOT / "skills/coding-preferences/references"
LEGACY_RULES = {
    "architecture.md", "code-style.md", "file-naming.md",
    "react.md", "react-router.md", "typescript.md",
}


class InstructionSyncTests(unittest.TestCase):
    def sync(self, target):
        return subprocess.run(
            ["bash", str(ROOT / "sync-agents-md.sh")],
            env={**os.environ, "CODEX_HOME": str(target)},
            capture_output=True, text=True, check=True, timeout=10,
        ).stdout

    def test_should_remove_only_unchanged_managed_rules(self):
        with tempfile.TemporaryDirectory(prefix="codex-rule-migration-") as temporary:
            target = Path(temporary)
            rules = target / "rules"
            rules.mkdir()

            references = list(REFERENCES.glob("*.md"))
            for source in references:
                (rules / source.name).write_bytes(source.read_bytes())

            # A matching skill reference alone does not make a local file a legacy rule.
            preserved = {source.name for source in references} - LEGACY_RULES
            preserved.update({"react.md", "unrelated.md"})
            (rules / "react.md").write_text("Local user edits\n")
            (rules / "unrelated.md").write_text("Unrelated preference\n")

            output = self.sync(target)

            self.assertIn("Preserved modified legacy rule", output)
            self.assertEqual({path.name for path in rules.iterdir()}, preserved)
            self.assertEqual((rules / "react.md").read_text(), "Local user edits\n")
            self.assertEqual((rules / "unrelated.md").read_text(), "Unrelated preference\n")
            self.assertEqual((target / "AGENTS.md").read_bytes(), (ROOT / "AGENTS.md").read_bytes())

            second_output = self.sync(target)

            self.assertIn("Already up to date", second_output)
            self.assertNotIn("Removed migrated rule", second_output)
            self.assertEqual({path.name for path in rules.iterdir()}, preserved)

    def test_should_refresh_shared_instructions_without_duplicating_local_additions(self):
        with tempfile.TemporaryDirectory() as temporary:
            primary = Path(temporary) / "primary"
            secondary = Path(temporary) / "secondary"
            secondary.mkdir()
            self.sync(primary)
            target = primary / "AGENTS.md"
            link = secondary / "AGENTS.md"
            link.symlink_to(target)
            local = primary / "AGENTS.local.md"
            local.write_text("## Local preferences\nPrivate instructions.\n")
            target.write_text("Outdated instructions\n")
            self.sync(secondary)
            expected = (ROOT / "AGENTS.md").read_text() + "\n" + local.read_text()
            self.assertEqual(target.read_text(), expected)
            self.assertTrue(link.is_symlink())
            self.assertIn("Already up to date", self.sync(primary))
            self.assertEqual(link.read_text(), expected)
            local.write_text("Updated preferences\n")
            self.sync(primary)
            self.assertEqual(link.read_text(), (ROOT / "AGENTS.md").read_text() + "\n" + local.read_text())
            local.unlink()
            self.sync(secondary)
            self.assertEqual(target.read_bytes(), (ROOT / "AGENTS.md").read_bytes())

    def test_should_install_without_creating_a_legacy_rule_directory(self):
        with tempfile.TemporaryDirectory(prefix="codex-fresh-instructions-") as temporary:
            target = Path(temporary)

            self.sync(target)

            self.assertFalse((target / "rules").exists())
            self.assertEqual((target / "AGENTS.md").read_bytes(), (ROOT / "AGENTS.md").read_bytes())
            self.assertEqual(
                (target / "output-styles/scannable.md").read_bytes(),
                (ROOT / "output-styles/scannable.md").read_bytes(),
            )

    def test_headless_setup_is_available_from_the_installed_instructions(self):
        with tempfile.TemporaryDirectory(prefix="codex-headless-") as temporary:
            target = Path(temporary)
            self.sync(target)
            instructions = (target / "AGENTS.md").read_text()
            self.assertIn("bretelles init --headless", instructions)
            self.assertIn("bretelles check", instructions)
            guide = (target / "guides/greenfield.md").read_text()
            self.assertRegex(guide, r"npm install --save-dev --save-exact bretelles@\d+\.\d+\.\d+")
            self.assertIn("npx --no-install bretelles init --headless", guide)
            self.assertIn("--react", guide)
            self.assertIn("private_import", guide)
            self.assertIn("bretelles presets extend", (target / "guides/architecture.md").read_text())
            self.assertIn("testDeclarations", (target / "guides/xstate-v5.md").read_text())
            for source in (ROOT / "guides").glob("*.md"):
                page = target / "guides" / source.name
                self.assertEqual(source.read_bytes(), page.read_bytes())
                for link in re.findall(r"\]\(([^)]+)\)", page.read_text()):
                    if link.startswith(("https://", "http://", "#")):
                        continue
                    destination = (page.parent / link.split("#")[0]).resolve()
                    self.assertTrue(destination.is_relative_to(target.resolve()), link)
                    self.assertTrue(destination.is_file(), f"{page.name} -> {link}")
            self.assertFalse((target / "references").exists())
            self.assertFalse((target / "architecture").exists())
            self.assertFalse((target / "patterns").exists())
            self.assertNotIn("Updated:", self.sync(target))


if __name__ == "__main__":
    unittest.main()
