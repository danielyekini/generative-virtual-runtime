"""Create a session with frozen prompts or close, package and bank it."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
from uuid import uuid4

from bank import ROOT, ingest, sha256
from package_session import package


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def save(path, session):
    path.write_text(json.dumps(session, indent=2) + "\n", encoding="utf-8")


def start(directory, title, video, director_prompt, implementer_prompt):
    if not 1 <= len(title.strip()) <= 200:
        raise ValueError("Title must contain 1 to 200 characters")
    prompt_files = {
        "director": "system-prompts/director-SKILL.md",
        "implementer": "system-prompts/implementer-system-prompt.md",
    }
    sources = {"director": director_prompt.read_bytes(), "implementer": implementer_prompt.read_bytes()}
    session = {
        "id": uuid4().hex, "title": title.strip(), "createdAt": timestamp(),
        "closed": False, "closedAt": None, "model": "unknown",
        "promptFiles": prompt_files, "turns": [],
    }
    directory.mkdir(parents=True)
    (directory / "system-prompts").mkdir()
    for role, path in prompt_files.items():
        (directory / path).write_bytes(sources[role])
    session["promptSha256"] = {
        role: sha256(directory / path) for role, path in session["promptFiles"].items()
    }
    if video:
        asset = directory / "reference.mp4"
        shutil.copyfile(video, asset)
        session["video"] = {"path": asset.name, "originalName": video.name, "sha256": sha256(asset)}
    (directory / "turns").mkdir()
    (directory / "review").mkdir()
    save(directory / "session.json", session)


def finish(directory, archive, bank, *, evidence_only=False):
    path = directory / "session.json"
    session = json.loads(path.read_text())
    for role, relative in session["promptFiles"].items():
        if sha256(directory / relative) != session["promptSha256"][role]:
            raise ValueError(f"Pinned {role} prompt changed during the simulation")
    closing = not session["closed"]
    kind = "evidence-only" if evidence_only else "transcript"
    if not closing and session.get("packageKind", "transcript") != kind:
        raise ValueError("Retry with the original package mode")
    if closing:
        session.update(closed=True, closedAt=timestamp(), packageKind=kind)
        save(path, session)
    try:
        package(directory, archive, evidence_only=evidence_only)
    except Exception:
        if closing:
            session.update(closed=False, closedAt=None)
            session.pop("packageKind")
            save(path, session)
        raise
    return ingest(archive, bank)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    init = commands.add_parser("start")
    init.add_argument("directory", type=Path)
    init.add_argument("--title", default="GVR simulation")
    init.add_argument("--video", type=Path)
    init.add_argument("--director-prompt", type=Path, required=True)
    init.add_argument("--implementer-prompt", type=Path, required=True)
    close = commands.add_parser("finish")
    close.add_argument("directory", type=Path)
    close.add_argument("archive", type=Path)
    close.add_argument("--evidence-only", action="store_true",
                       help="Preserve an MP4 or failed run without publishing a Studio transcript")
    close.add_argument("--bank", type=Path, default=ROOT / "work/simulation-bank")
    args = parser.parse_args()
    if args.command == "start":
        start(args.directory, args.title, args.video, args.director_prompt, args.implementer_prompt)
    else:
        print(finish(args.directory, args.archive, args.bank, evidence_only=args.evidence_only))
