"""Extract timestamped video frames using FFmpeg."""
import argparse
import json
import math
from pathlib import Path
import subprocess

PIXELS = 64 * 36 * 3


def extract(source, output, fps, threshold, start, end):
    if not (math.isfinite(fps) and 0 < fps <= 120 and 0 < threshold <= 1):
        raise ValueError("Expected 0 < fps <= 120 and 0 < threshold <= 1")
    if not (math.isfinite(start) and 0 <= start < end):
        raise ValueError("Expected 0 <= start < end")
    probe = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "frame=best_effort_timestamp_time", "-of", "json", str(source),
    ])
    times = [float(frame["best_effort_timestamp_time"]) for frame in json.loads(probe)["frames"]]
    origin = times[0]
    selected = {}
    previous = None
    next_sample = start
    command = ["ffmpeg", "-v", "error", "-nostdin", "-i", str(source), "-map", "0:v:0",
               "-vf", "scale=64:36", "-pix_fmt", "rgb24", "-fps_mode", "passthrough",
               "-threads", "1", "-f", "rawvideo", "-"]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as decoder:
        for index, timestamp in enumerate(times):
            frame = decoder.stdout.read(PIXELS)
            if len(frame) != PIXELS:
                raise ValueError("Decoded frame count disagrees with ffprobe")
            time = timestamp - origin
            if start <= time <= end:
                if time >= next_sample - 1e-8:
                    selected.setdefault(index, set()).add("interval")
                    next_sample = start + (math.floor((time - start + 1e-8) * fps) + 1) / fps
                if previous is not None:
                    difference = sum(abs(a - b) for a, b in zip(previous, frame)) / (PIXELS * 255)
                    if difference >= threshold:
                        selected.setdefault(index - 1, set()).add("before-change")
                        selected.setdefault(index, set()).add("after-change")
                last = index
            previous = frame
        if decoder.stdout.read(1) or decoder.wait():
            raise ValueError("Could not match decoded frames to timestamps")
    if not selected:
        raise ValueError("No frames found in the requested range")
    selected.setdefault(last, set()).add("end")
    output.mkdir(parents=True)
    # Filter in one decode and batch the select expression into contiguous runs.
    indices = sorted(selected)
    groups = [[indices[0], indices[0]]]
    for index in indices[1:]:
        if index == groups[-1][1] + 1:
            groups[-1][1] = index
        else:
            groups.append([index, index])
    expression = "+".join(f"between(n,{first},{last})" for first, last in groups)
    filter_path = output / "select.filter"
    filter_path.write_text(f"select='{expression}'")
    subprocess.run([
        "ffmpeg", "-v", "error", "-nostdin", "-i", str(source), "-map", "0:v:0",
        "-filter_script:v", str(filter_path), "-fps_mode", "passthrough", "-threads", "1",
        str(output / "%06d.png"),
    ], check=True)
    filter_path.unlink()
    frames = [
        {"file": f"{number:06d}.png", "sourceFrame": index,
         "timeMs": round((times[index] - origin) * 1000, 6), "reasons": sorted(selected[index])}
        for number, index in enumerate(indices, 1)
    ]
    (output / "frames.json").write_text(json.dumps(
        {"fps": fps, "changeThreshold": threshold, "frames": frames}, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--fps", type=float, default=2)
    parser.add_argument("--threshold", type=float, default=0.075)
    parser.add_argument("--start", type=float, default=0)
    parser.add_argument("--end", type=float, default=math.inf)
    args = parser.parse_args()
    extract(args.source.resolve(), args.output.resolve(), args.fps, args.threshold, args.start, args.end)
