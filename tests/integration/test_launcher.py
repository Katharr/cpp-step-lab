"""通过启动命令验证环境准备；所有安装目标均为测试副本。"""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


@unittest.skipUnless(os.name == "nt", "Windows 启动入口")
class LauncherTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="启动验收-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        shutil.copytree(ROOT / "src", self.root / "src", ignore=shutil.ignore_patterns("__pycache__"))
        for name in ("start.bat", "launch.ps1", "requirements.txt", "VERSION"):
            shutil.copy2(ROOT / name, self.root / name)
        if (ROOT / "scripts/setup-env.ps1").exists():
            (self.root / "scripts").mkdir()
            shutil.copy2(ROOT / "scripts/setup-env.ps1", self.root / "scripts/setup-env.ps1")
            # 系统安装器是外部边界，测试副本禁止调用；pip 仅能写入副本 .venv。
            with (self.root / "scripts/setup-env.ps1").open("a", encoding="utf-8") as handle:
                handle.write("\nfunction Install-LabPackage { throw '测试禁止调用系统安装器' }\n"
                             "function Find-LabMsys { return $null }\n")
        (self.root / "launch.py").write_text("import sys\nprint('LAUNCH_REACHED', sys.prefix)", encoding="utf-8")

    def run_launcher(self, *args, answer="", env=None):
        return subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
                               "-File", str(self.root / "launch.ps1"), *args],
                              input=answer, capture_output=True, text=True, encoding="utf-8",
                              errors="replace", timeout=90, cwd=ROOT, env=env)

    def test_check_reports_missing_project_environment_without_installing(self):
        result = self.run_launcher("--check")
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("--install", result.stdout + result.stderr)
        self.assertFalse((self.root / ".venv").exists())
        self.assertNotIn("LAUNCH_REACHED", result.stdout)

    def test_declining_install_leaves_project_untouched(self):
        result = self.run_launcher(answer="n\n")
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertFalse((self.root / ".venv").exists())
        self.assertNotIn("LAUNCH_REACHED", result.stdout)

    def test_check_cannot_be_combined_with_install(self):
        result = self.run_launcher("--check", "--install")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / ".venv").exists())

    def test_existing_environment_is_reused_without_install_prompt(self):
        subprocess.run([sys.executable, "-m", "venv", "--without-pip", str(self.root / ".venv")], check=True)
        (self.root / "requirements.txt").write_text("", encoding="utf-8")
        result = self.run_launcher("--check")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("LAUNCH_REACHED", result.stdout)
        self.assertNotIn("[y/N]", result.stdout)

    def test_failed_package_install_does_not_launch_service(self):
        subprocess.run([sys.executable, "-m", "venv", str(self.root / ".venv")], check=True)
        (self.root / "requirements.txt").write_text("code-lab-nonexistent-test-package==0.0.0\n", encoding="utf-8")
        env = dict(os.environ, PIP_INDEX_URL="http://127.0.0.1:9/simple", PIP_CONFIG_FILE=os.devnull)
        result = self.run_launcher("--install", env=env)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("LAUNCH_REACHED", result.stdout)
        self.assertIn("依赖安装失败", result.stdout)

    def test_install_creates_project_venv_from_existing_python(self):
        (self.root / "requirements.txt").write_text("", encoding="utf-8")
        # UCRT64 自带 Python 的 venv 使用 bin 布局，不能挡住后面的标准 Windows Python。
        env = dict(os.environ, PATH=str(Path(shutil.which("g++")).parent) + os.pathsep + os.environ["PATH"])
        result = self.run_launcher("--install", "--no-browser", env=env)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("LAUNCH_REACHED " + str(self.root / ".venv"), result.stdout)

    def test_chinese_portable_toolchain_is_preferred(self):
        import _winapi
        tool = Path(shutil.which("g++")).parent.parent
        (self.root / "runtime").mkdir()
        junction = self.root / "runtime/ucrt64"
        _winapi.CreateJunction(str(tool), str(junction))
        self.addCleanup(junction.rmdir)
        subprocess.run([sys.executable, "-m", "venv", "--without-pip", str(self.root / ".venv")], check=True)
        (self.root / "requirements.txt").write_text("", encoding="utf-8")
        result = self.run_launcher("--check")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("使用 GCC/GDB：" + str(junction / "bin"), result.stdout)


if __name__ == "__main__":
    unittest.main()
