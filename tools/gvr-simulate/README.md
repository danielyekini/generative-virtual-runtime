# GVR simulation harness

Invoke `$gvr-simulate` in a repository-aware agent with a prompt or one attached MP4. The agent coordinates director, implementation and review using the frozen simulation pack. The tools below handle sampling, rendering, packaging and storage. Install repository dependencies with `npm ci`. Video needs FFmpeg/ffprobe, the verifier needs Chrome or Chromium (optionally set `GVR_CHROME`), and bank/packaging need Python 3.11 or later.

## MP4 evidence

```sh
python3 tools/gvr-simulate/session.py start work/session --video example.mp4
python3 tools/gvr-simulate/video.py work/session/reference.mp4 work/session/frames
node --import tsx tools/gvr-simulate/verify.ts work/session/program.ms work/session/frames/frames.json work/session/comparison
```

The extractor decodes every source frame to compare adjacent low-resolution RGB images. It retains both sides of strong changes, periodic samples at 2 Hz and the final frame. It records exact source frame indices and timestamps relative to the first frame. This can catch short high-contrast changes between interval samples. Small or gradual changes can escape the global difference threshold. Use a fresh output directory with `--start 1.25 --end 1.85 --fps 30 --threshold 0.025` to inspect a short window more closely. Range values use seconds.

The verifier compiles the actual program and samples the GVR Canvas renderer at the manifest timestamps. It saves the render and a reference-left comparison PNG for each sample. Pass `-` as the manifest for a basic t=0 render. Review playback and frame comparisons separately from compile/schema checks. The verifier covers self-contained program renders and does not certify interaction, audio, external assets, or visual fidelity. Keep review notes next to the evidence and record the exact program hash.

## Close and bank an interactive or video session

Initialize a prompt session with `python3 tools/gvr-simulate/session.py start work/session`. Use the pack's [session protocol](pack/SESSION-PROTOCOL.md) and templates. For a video session with a valid implementation, package the source, user request, director script, program and comparisons as one turn. Set the template's verification reference to the verifier JSON. Record the human assessment separately when available. The dated experimental director snapshot is distinct from the production director parser. Bank validation uses Studio's transcript parser.

```sh
python3 tools/gvr-simulate/session.py finish work/session work/session.zip
python3 tools/gvr-simulate/bank.py --bank work/simulation-bank /path/to/old-sessions/*.zip /path/to/program.ms
```

The bank preserves the original bundles and indexes compatible transcripts and programs. Reimporting identical archive bytes returns the same content-addressed record. Under each record, `record.json` points to the preserved files and records parser/compiler results. Compatibility does not confer verified quality or corpus membership. Standalone programs may also be bundled with source and review files. Bulk imports report failed archives and continue with remaining inputs.

Hosted Studio has an open storage and identity decision in [#250](https://github.com/danielyekini/generative-virtual-runtime/issues/250). Once the shared application API exists, publish compatible and approved artifacts from this bank under the caller's Studio identity, using the bundle hash plus member path as the retry key. The current checkout saves run artifacts and indexes Studio-compatible files locally.
