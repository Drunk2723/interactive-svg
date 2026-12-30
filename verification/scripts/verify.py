#!/usr/bin/env python3
"""Offline checks for the repository. No running DSH or browser is required.

Run from any directory with Python 3.10+:
    python verification/scripts/verify.py

The script uses only the Python standard library. If Node is available on PATH
(or VERIFY_NODE points to it), it also syntax-checks the runtime and test files.
Logic and Chromium integration tests live in verification/tests/.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET
from hashlib import sha256
from pathlib import Path

# GitHub's Windows runners use a legacy console code page (cp1252). The check
# labels contain Chinese README headings, so write UTF-8 instead of crashing
# while printing a passing result.
for stream in (sys.stdout, sys.stderr):
    if hasattr(stream, "reconfigure"):
        stream.reconfigure(encoding="utf-8", errors="replace")

ROOT = Path(__file__).resolve().parents[2]
PLUGIN = ROOT / "plugins/dsh-interactive-svg-preview"
FIXTURES = ROOT / "verification/fixtures"
ARTIFACTS = ROOT / "verification/artifacts"
FAILURES: list[str] = []
TOTAL = 0

EXPECTED_FIXTURES = {
    "school-home.svg": ("8f2ba290ab6e790a38fbdb2aea49bb4557ef53caeb4bfd6baa8ac6374bc814a1", 26753),
    "broken.svg": ("890a0626c7ec881c8bd79cccf985d7cb366ff7f84e60b255cc964b575f6f52c4", 334),
    "minimal-click.svg": ("def8e8ac7f3ff13dd6e4f209af9c3bd06b580463cf9ab56f9a69be071b909efd", 947),
    "modern-content.svg": ("2b184992b8923edec4a28444e081e5ea294fc86a7903ba1428b360fb14343e15", 4872),
    "repairable-truncated.svg": ("2595419a7bd21c33fd6926e43c942997bf640645928d28972f80eb5681b2da3b", 439),
    "repairable-dirty.svg": ("a6b2b6da5486d7fa8b2643f4e3731e7b47565c434f0af5b4886cff0ff5e9edae", 550),
    "permissions-storage.svg": ("0ec394f191c0a1c4d77b0861ce2a4072fb17e8260284cd223b9a81df3ec8025c", 3712),
}
EXPECTED_PNGS = {
    "modern-content.png": (900, 681),
    "repaired-preview.png": (900, 720),
    "permissions-enabled.png": (900, 720),
}
EXPECTED_RUNTIME_FILES = {
    "package.json",
    "index.js",
    "client.js",
    "cordis.patch.yml",
    "locale/en.json",
    "locale/zh.json",
    "icon.svg",
}


def check(condition: bool, label: str, detail: str = "") -> None:
    global TOTAL
    TOTAL += 1
    status = "PASS" if condition else "FAIL"
    suffix = f" [{detail}]" if detail and not condition else ""
    print(f"{status} - {label}{suffix}")
    if not condition:
        FAILURES.append(label)


def read_text(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def digest(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


# 1. Required files after the repository consolidation.
for relative in [
    "README.md",
    "LICENSE",
    ".gitignore",
    ".gitattributes",
    ".github/workflows/verify.yml",
    "plugins/dsh-interactive-svg-preview/package.json",
    "plugins/dsh-interactive-svg-preview/index.js",
    "plugins/dsh-interactive-svg-preview/client.js",
    "plugins/dsh-interactive-svg-preview/cordis.patch.yml",
    "plugins/dsh-interactive-svg-preview/icon.svg",
    "plugins/dsh-interactive-svg-preview/locale/en.json",
    "plugins/dsh-interactive-svg-preview/locale/zh.json",
    "verification/REPORT.md",
    "verification/evidence/results.json",
    "verification/artifacts/modern-content.png",
    "verification/artifacts/repaired-preview.png",
    "verification/artifacts/permissions-enabled.png",
    "verification/scripts/verify.py",
    "verification/scripts/build_release.py",
    "verification/tests/harness.mjs",
    "verification/tests/plugin.test.mjs",
    "verification/tests/browser.test.mjs",
    *[f"verification/fixtures/{name}" for name in EXPECTED_FIXTURES],
]:
    check((ROOT / relative).is_file(), f"required file exists: {relative}")

for removed in [
    "plugins/dsh-interactive-svg-preview/README.md",
    "verification/scripts/check_repo.py",
    "verification/scripts/check_fixtures.py",
    "verification/scripts/inspect_screenshots.py",
    "verification/scripts/live-interactions.ego.js",
    "verification/scripts/abnormal-broken-svg.ego.js",
    "verification/scripts/readme-minimal-example.ego.js",
]:
    check(not (ROOT / removed).exists(), f"obsolete file removed: {removed}")

# 2. README sections are stable entry points for users.
readme = read_text("README.md")
for heading in [
    "## 1. 项目解决什么问题",
    "## 2. 主要功能",
    "## 3. 安装方法",
    "## 4. 使用方法",
    "## 5. 输入输出示例",
    "## 6. 兼容性与安全边界",
    "## 7. 项目结构、验证与构建",
    "## 8. 许可证",
]:
    check(heading in readme, f"README section present: {heading}")

# 3. Root MIT license.
license_text = read_text("LICENSE")
for phrase in [
    "MIT License",
    "Permission is hereby granted, free of charge",
    'THE SOFTWARE IS PROVIDED "AS IS"',
]:
    check(phrase in license_text, f"LICENSE contains MIT clause: {phrase}")

# 4. Package contract: public exports, DSH metadata, runtime file whitelist.
package = json.loads((PLUGIN / "package.json").read_text(encoding="utf-8"))
check(package.get("name") == "dsh-interactive-svg-preview", "package name")
check(package.get("version") == "0.4.0", "package version")
check(package.get("private") is True, "package marked private")
check(package.get("type") == "module", "host entry remains ESM")
check(package.get("license") == "MIT", "package declares MIT license")
check(package.get("author") == "dsh-interactive-svg-preview contributors", "package author")
check(package.get("engines", {}).get("dsh") == "^0.4.0-rc.2", "package declares engines.dsh")
check("scripts" not in package, "runtime package still needs no install or build step")
check(package.get("exports") == {
    ".": "./index.js",
    "./client": "./client.js",
    "./locale/*.json": "./locale/*.json",
    "./icon": "./icon.svg",
}, "public exports unchanged")
check(package.get("dsh") == {
    "bundle": {"patch": "./cordis.patch.yml"},
    "client": {
        "platform": "web",
        "immediately": True,
        "inject": ["@deepseek-ai/dsh-client-ui-sidebar-documentpreview"],
    },
}, "DSH bundle and client manifest unchanged")
package_files = package.get("files", [])
check(package_files == ["index.js", "client.js", "cordis.patch.yml", "locale/*.json", "icon.svg"],
      "runtime files whitelist has no duplicate package README")
check(all("verification" not in item for item in package_files), "runtime package excludes verification assets")
expanded = {"package.json"}
for pattern in package_files:
    matches = sorted(PLUGIN.glob(pattern))
    check(bool(matches), f"runtime files pattern matches: {pattern}")
    for path in matches:
        if path.is_file():
            expanded.add(path.relative_to(PLUGIN).as_posix())
check(expanded == EXPECTED_RUNTIME_FILES, "runtime package contains exactly seven files", ", ".join(sorted(expanded)))
for locale_name in ("en", "zh"):
    locale = json.loads((PLUGIN / f"locale/{locale_name}.json").read_text(encoding="utf-8"))
    meta = locale.get("meta", {})
    check(bool(meta.get("title")) and bool(meta.get("description")), f"locale metadata complete: {locale_name}")

# 5. Client source keeps the established sandbox and registration identifiers.
client = read_text("plugins/dsh-interactive-svg-preview/client.js")
check("id: 'dsh-interactive-svg-preview'" in client, "client module id unchanged")
check("id: PREVIEW_ID" in client and "PREVIEW_ID = 'dsh-interactive-svg-preview/svg'" in client,
      "document preview id unchanged")
check("name: FRAME_NAME" in client and "FRAME_NAME = 'dsh-sidebar-interactive-svg'" in client,
      "iframe name unchanged")
check("extensions: ['svg', 'svgz', 'svg.gz']" in client, "SVG and compressed SVG suffixes registered once")
check("loading: 'bytes-complete'" in client and "loading: 'renderer'" in client,
      "primary bytes mode and separate renderer mode both registered")
check("RENDERER_PREVIEW_ID = 'dsh-interactive-svg-preview/svg-renderer'" in client,
      "renderer provider has a separate id")
check("let value = 'allow-scripts'" in client
      and "if (permissions.sameOrigin) value += ' allow-same-origin'" in client
      and "if (permissions.sameOrigin && permissions.popups) value += ' allow-popups'" in client,
      "default sandbox is allow-scripts and relaxed flags are explicit opt-ins")
check("data-svg-permission-warning" in client and "恢复默认隔离" in client
      and "无法把此权限限制到单个 API" in client and "移除沙箱" in client,
      "permission UI explains cost and offers revoke")
check("repairSvgText" in client and "自动修复后预览" in client and "repairFailed" in client,
      "damage repair and explicit failure path are present")
check("data-svg-edit-toggle" in client and "data-svg-export" in client
      and "data-svg-zoom-slider" in client and "data-svg-find-toggle" in client,
      "edit, export, zoom and find controls are present")
check("data-interactive-svg-preview': 'true'" in client, "preview marker unchanged")
check("import " not in client and "require('react')" in client, "client stays one classic loader factory")

# 6. Ignore rules for local secrets, logs, dependencies and build output.
ignore = read_text(".gitignore").splitlines()
for pattern in [".env", "*.log", "*.tmp", "__pycache__/", "node_modules/", "dist/", ".DS_Store", "Thumbs.db"]:
    check(pattern in ignore, f".gitignore covers {pattern}")

# 6b. Text stays LF on every operating system; binary evidence is never converted.
attributes = read_text(".gitattributes")
check("* text=auto eol=lf" in attributes, ".gitattributes normalizes text files to LF")
check("*.png binary" in attributes and "*.zip binary" in attributes, ".gitattributes marks binary files")

# 7. Relative links in active docs resolve and stay inside the repository.
link_pattern = re.compile(r"!?\[[^\]]*\]\(([^)]+)\)")
for doc_relative in ["README.md", "verification/REPORT.md"]:
    doc_path = ROOT / doc_relative
    links = link_pattern.findall(doc_path.read_text(encoding="utf-8"))
    missing: list[str] = []
    outside: list[str] = []
    for target in links:
        target = target.strip()
        if target.startswith(("http://", "https://", "#", "mailto:")):
            continue
        clean = target.strip("<>").split("#", 1)[0]
        if not clean:
            continue
        resolved = (doc_path.parent / clean).resolve()
        if not resolved.exists():
            missing.append(target)
        try:
            resolved.relative_to(ROOT.resolve())
        except ValueError:
            outside.append(target)
    check(not missing, f"{doc_relative} relative links resolve ({len(links)} audited)", ", ".join(missing))
    check(not outside, f"{doc_relative} links stay inside project", ", ".join(outside))

# 8. Fixtures keep their recorded bytes and XML behavior.
for name, (expected_sha, expected_bytes) in EXPECTED_FIXTURES.items():
    path = FIXTURES / name
    check(path.is_file() and digest(path) == expected_sha, f"fixture SHA-256: {name}")
    check(path.is_file() and path.stat().st_size == expected_bytes, f"fixture size: {name}")
for name in ["school-home.svg", "minimal-click.svg", "modern-content.svg", "permissions-storage.svg"]:
    try:
        root_element = ET.parse(FIXTURES / name).getroot()
        is_svg = root_element.tag == "{http://www.w3.org/2000/svg}svg"
    except ET.ParseError:
        is_svg = False
    check(is_svg, f"fixture parses as namespaced SVG XML: {name}")
for name in ["broken.svg", "repairable-truncated.svg", "repairable-dirty.svg"]:
    try:
        ET.parse(FIXTURES / name)
        expected_failure = False
    except ET.ParseError:
        expected_failure = True
    check(expected_failure, f"{name} is intentionally malformed for the repair path")
modern = (FIXTURES / "modern-content.svg").read_text(encoding="utf-8")
for feature in ["urn:example:future", "feDropShadow", "foreignObject", "<animate", "href=\"#dot\"", "color-mix"]:
    check(feature in modern, f"modern fixture covers: {feature}")
permissions = (FIXTURES / "permissions-storage.svg").read_text(encoding="utf-8")
for feature in ["localStorage.setItem", "document.cookie", "window.open", "parent.document", "parent.localStorage"]:
    check(feature in permissions, f"permissions fixture covers: {feature}")
truncated = (FIXTURES / "repairable-truncated.svg").read_text(encoding="utf-8")
dirty = (FIXTURES / "repairable-dirty.svg").read_text(encoding="utf-8")
check('stroke="#0f766e' in truncated and "</svg>" not in truncated, "truncated fixture cuts an attribute and all closing tags")
check("x=0" in dirty and "修复 & 继续显示" in dirty and "trailing junk" in dirty,
      "dirty fixture includes unquoted attributes, a bare ampersand, a stray close and trailing junk")

# 9. Committed screenshots are plugin-only PNGs without metadata or trailing data.
png_signature = b"\x89PNG\r\n\x1a\n"
for name, expected_size in EXPECTED_PNGS.items():
    png_path = ARTIFACTS / name
    png = png_path.read_bytes() if png_path.is_file() else b""
    pos = 8
    chunks: list[bytes] = []
    ihdr = b""
    trailing = -1
    if png.startswith(png_signature):
        while pos + 12 <= len(png):
            length = struct.unpack(">I", png[pos : pos + 4])[0]
            kind = png[pos + 4 : pos + 8]
            chunks.append(kind)
            if kind == b"IHDR":
                ihdr = png[pos + 8 : pos + 8 + 13]
            pos += 12 + length
            if kind == b"IEND":
                trailing = len(png) - pos
                break
    actual_size = struct.unpack(">II", ihdr[:8]) if len(ihdr) >= 8 else None
    check(png.startswith(png_signature) and actual_size == expected_size,
          f"{name} dimensions {expected_size[0]}x{expected_size[1]}", str(actual_size))
    check(trailing == 0, f"{name} has no trailing data")
    check(set(chunks) <= {b"IHDR", b"IDAT", b"IEND"}, f"{name} has no metadata chunks", str(chunks))
    check(len(png) > 10_000, f"{name} contains rendered image data")
check(sorted(path.name for path in ARTIFACTS.glob("*.png")) == sorted(EXPECTED_PNGS),
      "only current evidence screenshots are retained")

# 10. Consolidated evidence records the current test totals and no secrets.
results = json.loads(read_text("verification/evidence/results.json"))
check(results.get("result") == "passed", "evidence records passing result")
logic = results.get("logic", {})
browser = results.get("browser", {})
check(logic.get("passed") == 28 and logic.get("total") == 28, "evidence logic total is 28/28")
check(browser.get("passed") == 36 and browser.get("total") == 36, "evidence browser total is 36/36")
coverage = "\n".join(results.get("coverage", []))
for feature in ["repair", "renderer", "edit", "export", "zoom", "find", "localStorage", "cookie", "popup", "parent"]:
    check(feature.lower() in coverage.lower(), f"evidence coverage mentions: {feature}")
check(results.get("environment", {}).get("dshContract") == "0.4.0-rc.2",
      "evidence records the installed DSH contract version")
live = results.get("liveDSH", {})
check(live.get("installedVersion") == "0.4.0"
      and live.get("source") == "installed profile plugin (link)"
      and live.get("loaded") is True
      and live.get("bundleError") is None,
      "evidence records the installed DSH 0.4.0 plugin load")
check(live.get("hostRow") == "include:ui-sidebar-interactive-svg"
      and live.get("hostRowActive") is True,
      "evidence records the active Host row")
check(live.get("clientProviders") == [
    "dsh-interactive-svg-preview/svg",
    "dsh-interactive-svg-preview/svg-renderer",
] and live.get("clientProvidersActive") is True,
      "evidence records both active client preview registrations")
check(live.get("previewOpenedInLiveGUI") is False
      and "no manual SVG file preview was opened" in live.get("note", ""),
      "evidence distinguishes live load checks from harness rendering")
check("installed profile" in results.get("environment", {}).get("mode", "")
      and results.get("environment", {}).get("platforms") == ["Windows", "macOS", "Linux"]
      and results.get("environment", {}).get("dsh") == "0.4.0-rc.2",
      "evidence records the supported range and live-load mode")
check("http://127.0.0.1:" not in json.dumps(results) and "/Users/" not in json.dumps(results),
      "evidence contains only sanitized environment details")

# 11. CI covers all three target operating systems and builds the release.
workflow = read_text(".github/workflows/verify.yml")
for token in ["ubuntu-latest", "windows-latest", "macos-15-intel", "node verification/tests/plugin.test.mjs",
              "node verification/tests/browser.test.mjs", "python verification/scripts/verify.py",
              "python verification/scripts/build_release.py", "npx playwright install chromium"]:
    check(token in workflow, f"CI includes: {token}")

# 12. Active docs do not point at the merged-away scripts.
active_docs = "\n".join(read_text(path) for path in ["README.md", "verification/REPORT.md", ".github/workflows/verify.yml"])
for stale in ["check_repo.py", "check_fixtures.py", "inspect_screenshots.py", "live-interactions.ego.js",
              "abnormal-broken-svg.ego.js", "readme-minimal-example.ego.js"]:
    check(stale not in active_docs, f"active docs contain no stale reference: {stale}")

# 13. Python and JavaScript syntax checks.
for script in sorted((ROOT / "verification").rglob("*.py")):
    try:
        compile(script.read_text(encoding="utf-8"), str(script), "exec")
        valid = True
    except SyntaxError:
        valid = False
    check(valid, f"Python syntax valid: {script.name}")

node = os.environ.get("VERIFY_NODE") or shutil.which("node")
js_files = [
    PLUGIN / "index.js",
    PLUGIN / "client.js",
    *sorted((ROOT / "verification/tests").glob("*.mjs")),
]
if node:
    for script in js_files:
        completed = subprocess.run(
            [node, "--check", str(script)],
            text=True,
            encoding="utf-8",
            capture_output=True,
            check=False,
        )
        detail = " | ".join(completed.stderr.strip().splitlines()[:2])
        check(completed.returncode == 0, f"JavaScript syntax valid: {script.name}", detail)
else:
    print("SKIP - JavaScript syntax checks (Node not found; set VERIFY_NODE or put node on PATH)")

# 14. No temporary, cache or dependency leftovers in the working tree.
bad_suffixes = {".log", ".tmp", ".temp", ".bak", ".orig", ".swp", ".swo", ".pyc", ".pyo"}
bad_names = {".DS_Store", "Thumbs.db", "desktop.ini"}
leftovers: list[str] = []
for current, directories, files in os.walk(ROOT):
    directories[:] = [name for name in directories if name not in {".git", "dist"}]
    base = Path(current)
    for name in directories:
        if name in {"node_modules", "__pycache__", ".pytest_cache"}:
            leftovers.append((base / name).relative_to(ROOT).as_posix())
    for name in files:
        path = base / name
        if path.suffix.lower() in bad_suffixes or name in bad_names or name.endswith("~"):
            leftovers.append(path.relative_to(ROOT).as_posix())
check(not leftovers, "no log/temp/cache/dependency leftovers in project", ", ".join(leftovers))

print(f"\nOffline repository checks: {TOTAL - len(FAILURES)}/{TOTAL} passed")
if FAILURES:
    print("FAILED:")
    for failure in FAILURES:
        print(f"  - {failure}")
    sys.exit(1)
print("All offline repository checks passed.")
