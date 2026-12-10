import { CanvasRenderer } from "@gvr/canvas-renderer";
import { AnimationRuntime } from "@gvr/runtime";
import type { SceneIR } from "@gvr/schema";
import {
  decodeMine,
  DEFAULT_SAVE_COLLECTION,
  encodeMine,
  filterLibrary,
  mineEntry,
  programNameFromFile,
  STORAGE_KEY,
  type ProgramEntry,
  type ProgramFormat,
  type SyncStatus,
} from "../library";
import { transcriptIdFromKey } from "./gvr-transcript";
import { LIBRARY_COLLECTIONS, TEAM_COLLECTIONS, type TeamCollection } from "./library-collections";
import { libraryRemote, type LibrarySession, type RemoteLibraryEntry } from "./library-remote";
import { FORMAT_LABELS, formatForFile } from "./programs";
import { runProgram } from "./run";
import { decodeRecent, read, RECENT_KEY, write } from "./settings";
import { decodeMeta, META_KEY, parseTags, type LibraryMeta } from "./library-state";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
};
const COLLECTIONS = [...LIBRARY_COLLECTIONS];
const IMPORT_DISMISS_KEY = "gvr.studio.library-import-dismissed.v1";
// Studio poster policy: 35% of duration. This is deliberately outside MotionScript.
const POSTER = 0.35;

function syncLabel(status: SyncStatus | undefined): string {
  switch (status) {
    case "saved": return "✓ Saved";
    case "saving": return "Saving…";
    case "not-synced": return "↻ Not synced · Retry";
    case "offline": return "☁ Offline copy";
    default: return "";
  }
}

export class LibraryPage {
  private meta: LibraryMeta = decodeMeta(read(META_KEY));
  private collection = "all";
  private favourites = false;
  private transcriptScope: "own" | "team" = "own";
  private editorFormat: ProgramFormat = "motionscript";
  private editorOriginalName: string | null = null;
  private observer: IntersectionObserver;
  private scenes = new Map<string, SceneIR | null>();
  private durations = new Map<string, number>();
  private queue: (() => void)[] = [];
  private scheduled = false;
  private sorting = false;
  private session: LibrarySession | null = null;

  constructor(
    private catalogue: ProgramEntry[],
    private actions: {
      open(entry: ProgramEntry): void;
      back(): void;
      importTranscript?(source: string): { status: "not-transcript" } | { status: "invalid"; message: string } | { status: "imported" };
      listLocalTranscripts?(): ProgramEntry[];
      encodeLocalTranscript?(entry: ProgramEntry): string | null;
    },
  ) {
    this.observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) {
        this.observer.unobserve(entry.target);
        const card = entry.target as HTMLElement;
        const program = this.catalogue.find((p) => p.key === card.dataset.key);
        if (program) this.enqueue(() => { if (card.isConnected && !$("library").hidden) this.preview(card, program); });
      }
    }, { root: $("library"), rootMargin: "180px" });
    $("library-player").onclick = () => this.actions.back();
    $("library-search").oninput = () => this.render();
    $("library-sort").onchange = () => { void this.sortChanged(); };
    $("library-favourites").onclick = () => {
      this.favourites = !this.favourites;
      $("library-favourites").setAttribute("aria-pressed", String(this.favourites));
      this.render();
    };
    $("library-new").onclick = () => this.editor("", "Untitled program", "motionscript");
    $("library-paste").onclick = () => {
      this.editor("", "Untitled program", "motionscript");
      $<HTMLTextAreaElement>("library-source").placeholder = "Paste your MotionScript here, then save and open in Player.";
    };
    $("library-cancel").onclick = () => { $("library-editor").hidden = true; };
    $("library-upload").onclick = () => $<HTMLInputElement>("library-file").click();
    $<HTMLInputElement>("library-file").onchange = () => {
      const input = $<HTMLInputElement>("library-file");
      const file = input.files?.[0]; input.value = "";
      if (!file) return;
      void file.text().then((source) => {
        const imported = this.actions.importTranscript?.(source);
        if (imported?.status === "imported") {
          this.error("");
          this.collection = "Transcripts";
          this.favourites = false;
          $("library-favourites").setAttribute("aria-pressed", "false");
          $<HTMLInputElement>("library-search").value = "";
          void this.syncTranscriptUpload(file.name, source);
          this.render();
          return;
        }
        if (imported?.status === "invalid") {
          this.error(imported.message);
          return;
        }
        this.editor(source, programNameFromFile(file.name), formatForFile(file.name, source), file.name);
      }).catch(() => this.error("Could not read that file. Your editor text is unchanged."));
    };
    $("library-save").onclick = () => { void this.save(); };
    $("library-import-yes")?.addEventListener("click", () => { void this.importBrowserData(); });
    $("library-import-no")?.addEventListener("click", () => {
      write(IMPORT_DISMISS_KEY, "1");
      $("library-import").hidden = true;
    });
    $("library-retry-sync")?.addEventListener("click", () => { void this.retryUnsynced(); });
    void this.bootstrapRemote();
  }

  show(): void {
    this.render();
    $("library-title").focus({ preventScroll: true });
    void this.bootstrapRemote();
  }

  private error(message: string): void {
    $("library-error").textContent = message;
    $("library-error").hidden = !message;
  }

  private persist(key: string, value: string): boolean {
    try { localStorage.setItem(key, value); return true; }
    catch {
      this.error(key === STORAGE_KEY
        ? "Browser storage is unavailable or full. Your program was not saved. Your source is still in the editor; copy it before leaving."
        : "Browser storage is unavailable or full. Library organisation changes were not saved; browsing and Run still work.");
      return false;
    }
  }

  private updateMeta(key: string, patch: Partial<LibraryMeta[string]>): boolean {
    const next = { ...this.meta, [key]: { ...this.meta[key], ...patch } };
    if (!this.persist(META_KEY, JSON.stringify(next))) return false;
    this.meta = next;
    return true;
  }

  private replaceMine(entries: ProgramEntry[]): boolean {
    if (!this.persist(STORAGE_KEY, encodeMine(entries))) return false;
    this.catalogue.splice(0, this.catalogue.length, ...this.catalogue.filter((p) => p.origin !== "mine"), ...entries);
    return true;
  }

  private editor(source: string, title: string, format: ProgramFormat, originalName: string | null = null): void {
    // Existing authoring text survives page navigation. Never overwrite a nonempty draft silently.
    const box = $<HTMLTextAreaElement>("library-source");
    if (box.value && box.value !== source) {
      $("library-editor").hidden = false;
      this.error("An authoring draft is already open. Save it or clear its text before starting another program.");
      box.focus();
      return;
    }
    this.error("");
    this.editorFormat = format;
    this.editorOriginalName = originalName;
    $<HTMLInputElement>("library-name").value = title;
    box.value = source;
    $("library-format").textContent = FORMAT_LABELS[format];
    const collection = $<HTMLSelectElement>("library-collection");
    if (collection && !TEAM_COLLECTIONS.includes(collection.value as TeamCollection)) {
      collection.value = DEFAULT_SAVE_COLLECTION;
    }
    $("library-editor").hidden = false;
    box.focus();
  }

  private async bootstrapRemote(): Promise<void> {
    this.session = await libraryRemote.session();
    this.renderSession();
    if (!this.session) {
      this.render();
      return;
    }
    try {
      await this.mergeRemotePrograms();
      await this.mergeRemoteTranscripts();
      this.maybeOfferImport();
    } catch (error) {
      this.error(error instanceof Error ? error.message : "Could not reach the library backend.");
    }
    this.render();
  }

  private renderSession(): void {
    const chip = $("library-session");
    if (!chip) return;
    if (!this.session) {
      chip.textContent = "Local only";
      chip.dataset.state = "offline";
      return;
    }
    chip.textContent = `${this.session.email} · Synced`;
    chip.dataset.state = "synced";
  }

  private maybeOfferImport(): void {
    const banner = $("library-import");
    if (!banner || !this.session || read(IMPORT_DISMISS_KEY) === "1") {
      if (banner) banner.hidden = true;
      return;
    }
    const localPrograms = decodeMine(read(STORAGE_KEY)).filter((entry) => !entry.remoteId);
    const localTranscripts = (this.actions.listLocalTranscripts?.() ?? []).filter((entry) => !entry.remoteId);
    const total = localPrograms.length + localTranscripts.length;
    if (total === 0) {
      banner.hidden = true;
      return;
    }
    $("library-import-copy").textContent =
      `Import ${localPrograms.length} program${localPrograms.length === 1 ? "" : "s"} and ${localTranscripts.length} transcript${localTranscripts.length === 1 ? "" : "s"} saved only in this browser?`;
    banner.hidden = false;
  }

  private async importBrowserData(): Promise<void> {
    if (!this.session) return;
    const localPrograms = decodeMine(read(STORAGE_KEY)).filter((entry) => !entry.remoteId);
    const next = decodeMine(read(STORAGE_KEY));
    for (const entry of localPrograms) {
      try {
        entry.syncStatus = "saving";
        this.render();
        const remote = await libraryRemote.uploadProgram({
          title: entry.label,
          source: entry.source,
          format: entry.format,
          collection: (TEAM_COLLECTIONS.includes(entry.collection as TeamCollection)
            ? entry.collection
            : DEFAULT_SAVE_COLLECTION) as TeamCollection,
          originalName: entry.originalName ?? null,
        });
        const index = next.findIndex((item) => item.key === entry.key);
        if (index >= 0) {
          next[index] = {
            ...next[index]!,
            remoteId: remote.id,
            sha256: remote.sha256,
            originalName: remote.originalName ?? next[index]!.originalName,
            syncStatus: "saved",
            collection: remote.collection,
          };
        }
      } catch {
        const index = next.findIndex((item) => item.key === entry.key);
        if (index >= 0) next[index] = { ...next[index]!, syncStatus: "not-synced" };
      }
    }
    for (const entry of this.actions.listLocalTranscripts?.() ?? []) {
      if (entry.remoteId) continue;
      const source = this.actions.encodeLocalTranscript?.(entry);
      if (!source) continue;
      try {
        await libraryRemote.uploadTranscript({ title: entry.label, source, originalName: entry.originalName ?? null });
      } catch {
        /* Keep local transcript; retry stays available on the card later. */
      }
    }
    this.replaceMine(next);
    write(IMPORT_DISMISS_KEY, "1");
    $("library-import").hidden = true;
    await this.mergeRemotePrograms();
    this.render();
  }

  private async mergeRemotePrograms(): Promise<void> {
    if (!this.session) return;
    const remote = await libraryRemote.listPrograms();
    const local = decodeMine(read(STORAGE_KEY));
    const byRemote = new Map(local.filter((entry) => entry.remoteId).map((entry) => [entry.remoteId!, entry]));
    const merged = [...local];
    for (const item of remote) {
      const existing = byRemote.get(item.id);
      if (existing) {
        existing.syncStatus = "saved";
        existing.sha256 = item.sha256;
        existing.originalName = item.originalName ?? existing.originalName;
        existing.collection = item.collection;
        existing.label = item.title;
        continue;
      }
      const opened = await libraryRemote.open(item.id);
      merged.push(remoteToProgram(opened.entry, opened.sourceText));
    }
    this.replaceMine(merged);
  }

  private async mergeRemoteTranscripts(): Promise<void> {
    if (!this.session || !this.actions.importTranscript) return;
    const remote = await libraryRemote.listTranscripts(this.transcriptScope);
    for (const item of remote) {
      const opened = await libraryRemote.open(item.id);
      this.actions.importTranscript(opened.sourceText);
    }
  }

  private async syncTranscriptUpload(fileName: string, source: string): Promise<void> {
    if (!this.session) return;
    try {
      await libraryRemote.uploadTranscript({ title: programNameFromFile(fileName), source, originalName: fileName });
    } catch (error) {
      this.error(error instanceof Error ? `${error.message}. The transcript stays in this browser for retry.` : "Transcript sync failed.");
    }
  }

  private async save(): Promise<void> {
    this.error("");
    const source = $<HTMLTextAreaElement>("library-source").value;
    const title = $<HTMLInputElement>("library-name").value.trim() || "Untitled program";
    const collection = ($<HTMLSelectElement>("library-collection")?.value as TeamCollection | undefined) ?? DEFAULT_SAVE_COLLECTION;
    const entry = mineEntry(`mine:${crypto.randomUUID()}`, title, source, collection);
    entry.format = this.editorFormat;
    entry.originalName = this.editorOriginalName ?? undefined;
    entry.syncStatus = this.session ? "saving" : "offline";
    const mine = decodeMine(read(STORAGE_KEY));
    if (!this.replaceMine([...mine, entry])) return;
    $("library-editor").hidden = true;
    $<HTMLTextAreaElement>("library-source").value = "";
    this.updateMeta(entry.key, { modifiedAt: Date.now() });
    this.render();

    if (this.session) {
      try {
        const remote = await libraryRemote.uploadProgram({
          title,
          source,
          format: this.editorFormat,
          collection,
          originalName: this.editorOriginalName,
        });
        const latest = decodeMine(read(STORAGE_KEY)).map((item) => item.key === entry.key
          ? { ...item, remoteId: remote.id, sha256: remote.sha256, originalName: remote.originalName ?? item.originalName, syncStatus: "saved" as const }
          : item);
        this.replaceMine(latest);
      } catch (error) {
        const latest = decodeMine(read(STORAGE_KEY)).map((item) => item.key === entry.key
          ? { ...item, syncStatus: "not-synced" as const }
          : item);
        this.replaceMine(latest);
        this.error(error instanceof Error
          ? `${error.message}. Offline copy kept — use Retry on the card.`
          : "Upload failed. Offline copy kept.");
      }
      this.render();
    }
    const saved = this.catalogue.find((item) => item.key === entry.key) ?? entry;
    this.open(saved);
  }

  private async retryUnsynced(): Promise<void> {
    const pending = decodeMine(read(STORAGE_KEY)).filter((entry) => entry.syncStatus === "not-synced");
    for (const entry of pending) {
      await this.retryEntry(entry);
    }
    this.render();
  }

  private async retryEntry(entry: ProgramEntry): Promise<void> {
    if (!this.session) return;
    const latest = decodeMine(read(STORAGE_KEY)).map((item) => item.key === entry.key ? { ...item, syncStatus: "saving" as const } : item);
    this.replaceMine(latest);
    this.render();
    try {
      const remote = await libraryRemote.uploadProgram({
        title: entry.label,
        source: entry.source,
        format: entry.format,
        collection: (TEAM_COLLECTIONS.includes(entry.collection as TeamCollection)
          ? entry.collection
          : DEFAULT_SAVE_COLLECTION) as TeamCollection,
        originalName: entry.originalName ?? null,
      });
      const next = decodeMine(read(STORAGE_KEY)).map((item) => item.key === entry.key
        ? { ...item, remoteId: remote.id, sha256: remote.sha256, syncStatus: "saved" as const, originalName: remote.originalName ?? item.originalName }
        : item);
      this.replaceMine(next);
    } catch {
      const next = decodeMine(read(STORAGE_KEY)).map((item) => item.key === entry.key ? { ...item, syncStatus: "not-synced" as const } : item);
      this.replaceMine(next);
    }
  }

  private open(entry: ProgramEntry): void {
    this.updateMeta(entry.key, { openedAt: Date.now() });
    this.actions.open(entry);
  }

  private enqueue(task: () => void): void {
    this.queue.push(task);
    if (this.scheduled) return;
    this.scheduled = true;
    const next = () => {
      const task = this.queue.shift();
      task?.();
      if (this.queue.length) requestAnimationFrame(next);
      else this.scheduled = false;
    };
    requestAnimationFrame(next);
  }

  private scene(entry: ProgramEntry): SceneIR | null {
    if (this.scenes.has(entry.key)) {
      const scene = this.scenes.get(entry.key)!;
      this.scenes.delete(entry.key); this.scenes.set(entry.key, scene);
      return scene;
    }
    let scene: SceneIR | null = null;
    try { scene = runProgram(entry.source, entry.format, entry.label).scene ?? null; }
    catch { /* A bad entry must not prevent the rest of the catalogue loading. */ }
    this.scenes.set(entry.key, scene);
    this.durations.set(entry.key, scene?.timeline.durationMs ?? Infinity);
    if (this.scenes.size > 12) this.scenes.delete(this.scenes.keys().next().value!);
    return scene;
  }

  private async sortChanged(): Promise<void> {
    if ($<HTMLSelectElement>("library-sort").value !== "duration") { this.render(); return; }
    if (this.sorting) return;
    this.sorting = true;
    $("library-count").textContent = "Reading program durations…";
    for (const entry of this.catalogue) {
      if (!this.durations.has(entry.key)) {
        await new Promise<void>((done) => this.enqueue(() => { this.scene(entry); done(); }));
      }
    }
    this.sorting = false;
    this.render();
  }

  private render(): void {
    this.observer.disconnect();
    this.renderSession();
    const entries = this.catalogue.map((p) => ({ ...p, tags: this.meta[p.key]?.tags ?? [] }));
    const matches = filterLibrary(entries, { text: $<HTMLInputElement>("library-search").value, collection: this.collection })
      .filter((p) => !this.favourites || this.meta[p.key]?.favourite)
      .filter((p) => {
        if (this.collection !== "Transcripts" || this.transcriptScope !== "own") return true;
        if (!transcriptIdFromKey(p.key)) return true;
        // Installed sample transcripts stay visible; remote team transcripts are merged only when scope=team.
        return true;
      });
    const sort = $<HTMLSelectElement>("library-sort").value;
    const recent = decodeRecent(read(RECENT_KEY));
    matches.sort((a, b) => {
      const am = this.meta[a.key], bm = this.meta[b.key];
      const recentScore = (key: string) => recent.includes(key) ? recent.length - recent.indexOf(key) : 0;
      const order = sort === "recent" ? recentScore(b.key) - recentScore(a.key) || (bm?.openedAt ?? 0) - (am?.openedAt ?? 0)
        : sort === "modified" ? (bm?.modifiedAt ?? 0) - (am?.modifiedAt ?? 0)
        : sort === "duration" ? (this.durations.get(a.key) ?? Infinity) - (this.durations.get(b.key) ?? Infinity) : 0;
      return order || a.label.localeCompare(b.label) || a.key.localeCompare(b.key);
    });
    $("library-count").textContent = `${matches.length} of ${entries.length} programs`;
    $("library-empty").hidden = matches.length !== 0;
    $("library-collections").replaceChildren(...["all", ...COLLECTIONS].map((collection) => {
      const count = collection === "all" ? entries.length : entries.filter((p) => p.collection === collection).length;
      const button = el("button", `${collection === "all" ? "All" : collection} ${count}`);
      button.className = "chip"; button.setAttribute("aria-pressed", String(this.collection === collection));
      button.onclick = () => { this.collection = collection; this.render(); };
      return button;
    }));
    const scope = $("library-transcript-scope");
    if (scope) {
      scope.hidden = this.collection !== "Transcripts";
      $<HTMLButtonElement>("library-transcript-own").setAttribute("aria-pressed", String(this.transcriptScope === "own"));
      $<HTMLButtonElement>("library-transcript-team").setAttribute("aria-pressed", String(this.transcriptScope === "team"));
      $<HTMLButtonElement>("library-transcript-own").onclick = () => {
        this.transcriptScope = "own";
        void this.mergeRemoteTranscripts().then(() => this.render());
      };
      $<HTMLButtonElement>("library-transcript-team").onclick = () => {
        this.transcriptScope = "team";
        void this.mergeRemoteTranscripts().then(() => this.render());
      };
    }
    $("library-grid").replaceChildren(...matches.map((entry) => this.card(entry)));
    const recentEntries = recent.map((key) => this.catalogue.find((p) => p.key === key)).filter((p): p is ProgramEntry => !!p);
    $("library-recent").hidden = recentEntries.length === 0;
    $("library-recent-list").replaceChildren(...recentEntries.map((entry) => {
      const button = el("button", entry.label); button.onclick = () => this.open(entry); return button;
    }));
  }

  private card(entry: ProgramEntry): HTMLElement {
    const card = el("article"); card.className = "program-card"; card.dataset.key = entry.key; card.role = "listitem";
    const preview = el("button"); preview.className = "program-preview"; preview.setAttribute("aria-label", `Open ${entry.label}`);
    const canvas = el("canvas"); canvas.width = 480; canvas.height = 270; canvas.setAttribute("aria-hidden", "true");
    const status = el("span", "Loading thumbnail…"); status.className = "preview-status";
    preview.append(canvas, status); preview.onclick = () => this.open(entry);
    const body = el("div"); body.className = "program-card-body";
    const heading = el("div"); heading.className = "library-toolbar";
    const title = el("h3", entry.label);
    const star = el("button", this.meta[entry.key]?.favourite ? "★" : "☆"); star.className = "favourite";
    star.setAttribute("aria-label", `Favourite ${entry.label}`); star.setAttribute("aria-pressed", String(!!this.meta[entry.key]?.favourite));
    star.onclick = () => { if (this.updateMeta(entry.key, { favourite: !this.meta[entry.key]?.favourite })) this.render(); };
    heading.append(title, star);
    const kind = transcriptIdFromKey(entry.key) ? "Transcript" : FORMAT_LABELS[entry.format];
    const collection = el("p", `${entry.collection} · ${kind}`); collection.className = "meta";
    const caption = el("p", entry.caption); caption.className = "card-caption";
    const sync = el("p", syncLabel(entry.syncStatus)); sync.className = "meta sync-status";
    if (entry.syncStatus) sync.dataset.state = entry.syncStatus;
    if (entry.syncStatus === "not-synced") {
      const retry = el("button", "Retry");
      retry.className = "linkish";
      retry.onclick = () => { void this.retryEntry(entry).then(() => this.render()); };
      sync.append(" ", retry);
    }
    const tags = el("input"); tags.value = (entry.tags ?? []).join(", "); tags.placeholder = "Add tags, comma separated";
    tags.setAttribute("aria-label", `Tags for ${entry.label}`);
    tags.onchange = () => {
      // Keep the card mounted: blur fires before a click on its Open button.
      // Replacing it here would swallow that click (and keyboard focus).
      if (this.updateMeta(entry.key, { tags: parseTags(tags.value), modifiedAt: Date.now() })) tags.value = parseTags(tags.value).join(", ");
    };
    const foot = el("div"); foot.className = "library-toolbar";
    const knownDuration = this.durations.get(entry.key);
    const duration = el("span", knownDuration === undefined ? "—" : !Number.isFinite(knownDuration) ? "No playable scene" : knownDuration === 0 ? "Static" : `${(knownDuration / 1000).toFixed(2)} s`); duration.className = "meta program-duration";
    const open = el("button", "Open →"); open.onclick = () => this.open(entry);
    foot.append(duration, open); body.append(heading, collection, caption, sync, tags, foot); card.append(preview, body);
    this.observer.observe(card);
    return card;
  }

  private preview(card: HTMLElement, entry: ProgramEntry): void {
    const canvas = card.querySelector("canvas")!;
    const button = card.querySelector<HTMLButtonElement>(".program-preview")!;
    const status = card.querySelector<HTMLElement>(".preview-status")!;
    const duration = card.querySelector<HTMLElement>(".program-duration")!;
    const scene = this.scene(entry);
    if (!scene) { status.textContent = "Preview unavailable · Open for diagnostics"; duration.textContent = "No playable scene"; return; }
    const total = scene.timeline.durationMs;
    duration.textContent = total > 0 ? `${(total / 1000).toFixed(2)} s` : "Static";
    // Cache only a bitmap per card; runtime/scene objects are looked up when the pointer moves.
    const paint = (fraction: number) => {
      try {
        const current = this.scene(entry);
        if (!current) return;
        const renderer = new CanvasRenderer(canvas);
        renderer.resize(480, 270, 1);
        // Renderer writes fixed CSS dimensions; fit the bitmap to the responsive card.
        canvas.style.width = "100%";
        canvas.style.height = "100%";
        renderer.render(new AnimationRuntime(current).evaluate(total * fraction));
        canvas.dataset.time = String(total * fraction);
        status.textContent = fraction === POSTER ? "Scrub preview ↔" : `${(total * fraction / 1000).toFixed(2)} s / ${(total / 1000).toFixed(2)} s`;
      } catch { status.textContent = "Preview unavailable · Open for diagnostics"; }
    };
    paint(POSTER);
    button.onpointermove = (event) => {
      const box = button.getBoundingClientRect();
      paint(Math.max(0, Math.min(1, (event.clientX - box.left) / Math.max(1, box.width))));
    };
    button.onpointerleave = () => paint(POSTER);
  }
}

function remoteToProgram(entry: RemoteLibraryEntry, sourceText: string): ProgramEntry {
  const program = mineEntry(`mine:${entry.id}`, entry.title, sourceText, entry.collection);
  program.format = entry.format === "fixture" || entry.format === "lottie" || entry.format === "svg"
    ? entry.format
    : "motionscript";
  program.remoteId = entry.id;
  program.sha256 = entry.sha256;
  program.originalName = entry.originalName ?? undefined;
  program.syncStatus = "saved";
  program.caption = entry.originalName ? `Team program · ${entry.originalName}` : program.caption;
  return program;
}
