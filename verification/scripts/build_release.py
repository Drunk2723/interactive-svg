#!/usr/bin/env python3
"""Build deterministic release attachments without Git or third-party packages.

Run from any directory with Python 3.10+:
    python verification/scripts/build_release.py

Outputs (in the git-ignored dist/ directory):
  - dsh-interactive-svg-preview-<version>.zip
      Slim installable plugin bundle: package files selected by package.json's
      "files" list, package.json itself, and the root MIT LICENSE. No docs
      outside the plugin package and no verification assets.
  - dsh-interactive-svg-preview-<version>-source-with-evidence.zip
      Full public source snapshot including the sanitized verification bundle,
      for attaching separately to a release or archiving for reproducibility.
  - SHA256SUMS
      Checksums for both attachment archives.

The archive timestamps are fixed so repeated builds from identical files have
identical hashes.
"""

from __future__ import annotations

import json
import sys
import zipfile
from hashlib import sha256
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLUGIN_DIR = ROOT / "plugins" / "dsh-interactive-svg-preview"
DIST = ROOT / "dist"
FIXED_ZIP_TIME = (2026, 1, 1, 0, 0, 0)
SKIP_PARTS = {".git", "dist", "node_modules", "__pycache__", ".pytest_cache", "coverage"}
SKIP_SUFFIXES = {".pyc", ".pyo", ".tmp", ".log", ".bak", ".swp", ".swo"}


def package_version() -> str:
    package = json.loads((PLUGIN_DIR / "package.json").read_text(encoding="utf-8"))
    return package["version"]


def add_file(archive: zipfile.ZipFile, archive_name: str, source: Path) -> None:
    info = zipfile.ZipInfo(archive_name, date_time=FIXED_ZIP_TIME)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    archive.writestr(info, source.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)


def runtime_entries() -> list[tuple[str, Path]]:
    package = json.loads((PLUGIN_DIR / "package.json").read_text(encoding="utf-8"))
    entries: dict[str, Path] = {"package.json": PLUGIN_DIR / "package.json"}
    for pattern in package.get("files", []):
        matches = sorted(PLUGIN_DIR.glob(pattern))
        if not matches:
            raise FileNotFoundError(f"package.json files pattern matched nothing: {pattern}")
        for path in matches:
            if not path.is_file() or PLUGIN_DIR.resolve() not in path.resolve().parents:
                raise ValueError(f"invalid runtime package entry: {pattern}")
            entries[path.relative_to(PLUGIN_DIR).as_posix()] = path
    # The repository root owns the MIT license; include a copy in the standalone bundle.
    entries["LICENSE"] = ROOT / "LICENSE"
    return sorted(entries.items())


def source_entries() -> list[tuple[str, Path]]:
    entries: list[tuple[str, Path]] = []
    for path in sorted(ROOT.rglob("*")):
        if not path.is_file():
            continue
        relative = path.relative_to(ROOT)
        if any(part in SKIP_PARTS for part in relative.parts):
            continue
        if path.suffix.lower() in SKIP_SUFFIXES or path.name.endswith("~"):
            continue
        entries.append((relative.as_posix(), path))
    return entries


def build_zip(destination: Path, top_dir: str, entries: list[tuple[str, Path]]) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(destination, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for relative, source in entries:
            add_file(archive, f"{top_dir}/{relative}", source)


def main() -> int:
    version = package_version()
    DIST.mkdir(parents=True, exist_ok=True)
    runtime_zip = DIST / f"dsh-interactive-svg-preview-{version}.zip"
    evidence_zip = DIST / f"dsh-interactive-svg-preview-{version}-source-with-evidence.zip"
    # dist/ is owned by this build step; do not leave older-version archives beside the new checksums.
    for stale in DIST.glob("dsh-interactive-svg-preview-*.zip"):
        if stale not in {runtime_zip, evidence_zip}:
            stale.unlink()

    runtime = runtime_entries()
    build_zip(runtime_zip, "dsh-interactive-svg-preview", runtime)

    # Sanity-check that the slim runtime bundle has no verification assets.
    with zipfile.ZipFile(runtime_zip) as archive:
        names = archive.namelist()
        forbidden = [name for name in names if "verification/" in name or name.endswith("REPORT.md")]
        if forbidden:
            raise AssertionError(f"runtime package contains verification assets: {forbidden}")

    source = source_entries()
    build_zip(evidence_zip, f"dsh-interactive-svg-preview-{version}-source", source)

    sums = []
    for path in (runtime_zip, evidence_zip):
        digest = sha256(path.read_bytes()).hexdigest()
        sums.append(f"{digest}  {path.name}")
    (DIST / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")

    print(f"Built runtime bundle: {runtime_zip.relative_to(ROOT).as_posix()} ({len(runtime)} files, {runtime_zip.stat().st_size} bytes)")
    print(f"Built source+evidence attachment: {evidence_zip.relative_to(ROOT).as_posix()} ({len(source)} files, {evidence_zip.stat().st_size} bytes)")
    print("Runtime bundle contains no verification/REPORT assets: OK")
    for line in sums:
        print(line)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:  # noqa: BLE001 - clear CLI failure
        print(f"Release build failed: {error}", file=sys.stderr)
        sys.exit(1)
