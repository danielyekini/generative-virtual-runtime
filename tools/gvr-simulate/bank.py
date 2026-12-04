"""Store immutable simulation bundles and index their Studio-compatible artifacts."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import shutil
import stat
import sys
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
LIMIT = 2 * 1024**3


def sha256(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def is_evidence_package(folder):
    manifest = folder / "package-manifest.json"
    if not manifest.is_file():
        return False
    try:
        metadata = json.loads(manifest.read_bytes())
    except (UnicodeError, ValueError):
        return False
    return isinstance(metadata, dict) and metadata.get("kind") == "evidence-only"


def ingest(source, bank):
    bank.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".import-", dir=bank) as scratch:
        stage = Path(scratch) / "record"
        stage.mkdir()
        archive = stage / "bundle.zip"
        shutil.copyfile(source, archive)
        digest = sha256(archive)
        destination = bank / digest
        if destination.is_dir():
            return destination
        with zipfile.ZipFile(archive) as bundle:
            members = bundle.infolist()
            if sum(item.file_size for item in members) > LIMIT:
                raise ValueError("Archive exceeds the 2 GiB uncompressed import limit")
            paths = set()
            for member in members:
                path = PurePosixPath(member.filename)
                if (path.is_absolute() or ".." in path.parts or "\\" in member.filename
                        or not path.parts or ":" in path.parts[0]
                        or stat.S_ISLNK(member.external_attr >> 16) or path in paths):
                    raise ValueError(f"Unsafe archive member: {member.filename}")
                paths.add(path)
            bundle.extractall(stage / "files")
            files = sorted(path for path in (stage / "files").rglob("*") if path.is_file())
        studio_candidates = []
        if not is_evidence_package(stage / "files"):
            candidates = [str(path.relative_to(stage)) for path in files
                          if path.suffix == ".ms" or path.name == "transcript.json"]
            inspect = subprocess.run(
                ["node", "--import", "tsx", str(ROOT / "tools/gvr-simulate/inspect.ts"), str(stage)],
                cwd=ROOT, input=json.dumps(candidates), text=True, capture_output=True, check=True,
            )
            studio_candidates = json.loads(inspect.stdout)
        (stage / "record.json").write_text(json.dumps({
            "schemaVersion": 1, "sha256": digest, "originalName": source.name,
            "files": [str(path.relative_to(stage)) for path in files],
            "studioCandidates": studio_candidates,
        }, indent=2) + "\n")
        try:
            stage.rename(destination)
        except OSError:
            if not (destination / "record.json").is_file():
                raise
        return destination


def store(source, bank):
    if source.suffix.lower() == ".zip":
        return ingest(source, bank)
    if source.suffix != ".ms":
        raise ValueError("Expected a session ZIP or a MotionScript .ms file")
    with tempfile.TemporaryDirectory() as scratch:
        archive = Path(scratch) / (source.name + ".zip")
        # Fixed ZIP metadata gives the same archive identity on repeated imports.
        with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
            bundle.writestr(source.name, source.read_bytes())
        return ingest(archive, bank)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bank", type=Path, default=ROOT / "work/simulation-bank")
    parser.add_argument("files", type=Path, nargs="+")
    args = parser.parse_args()
    failed = False
    for path in args.files:
        try:
            print(store(path, args.bank.resolve()))
        except (OSError, ValueError, RuntimeError, zipfile.BadZipFile, subprocess.CalledProcessError) as error:
            print(f"{path}: {error}", file=sys.stderr)
            failed = True
    raise SystemExit(int(failed))
