# oc-duplicates

A fast duplicate-file finder for [OpenCloud](https://opencloud.eu), built as a
same-origin web app (Vue 3 + Web Worker + OpenCloud Extension SDK).

Duplicates are matched using **OpenCloud's server-side pre-computed SHA1
checksums** — no file contents are downloaded in the common case.

![Screenshot](screenshots/cover.png)

## How it works

OpenCloud (ownCloud / OCIS) computes file checksums server-side and exposes
them through the WebDAV `oc:checksums` property:

```xml
<oc:checksums>
  <oc:checksum>SHA1:1c68ea… MD5:2205e4… ADLER32:058801ab</oc:checksum>
</oc:checksums>
```

We extract only the **SHA1** value. Files without a server SHA1 fall back to
client-side BLAKE3 verification.

### The tiered pipeline

The scan runs in a Web Worker (off the main thread) in four phases:

| Phase | What it does | Cost |
|-------|--------------|------|
| **0 · Discovering** | Resumable `PROPFIND` Depth-1 breadth-first walk of the entire drive. Each `PROPFIND` requests `oc:checksums` so size + SHA1 are collected in one pass. | Metadata only |
| **1 · Grouping** | Group files by size. Files with a unique size are eliminated instantly. | In-memory |
| **2 · Matching** | Within each size group, confirm duplicates by comparing SHA1 values. | **No download** |
| **3 · Verifying** | Only for the rare files that lack a server SHA1, fall back to client-side BLAKE3 sampling (head/middle/tail 64 KB, or a full hash for small files). | Download, rare |

### Matching rule

Two files that share a size are duplicates if their SHA1 values are equal.
Files that share a size but have no server SHA1 go to phase 3 (BLAKE3 sampling).

## Resilience

- **Web Worker at module level** — the scan survives Vue component unmounts and
  route changes; the UI just re-attaches to the in-flight worker.
- **IndexedDB checkpoint** — the worker persists progress (walked folders,
  pending queue, collected files) every 200 files. Closing the tab and
  re-opening the addon offers to **resume** from exactly where it stopped.
- **Drive cache** — results are persisted to `/.oc-duplicates/scan-cache.json`
  in the user's drive, so a fresh device/browser shows recent results
  immediately.
- **Token refresh** — the worker requests a fresh access token from the main
  thread on demand; on a 401 it triggers a refresh and retries the request.
- **Notifications** — an in-page toast (OpenCloud `OcNotificationMessage`)
  fires when a scan completes while the user is away. An optional OS-level
  browser notification can be enabled/disabled via the sidebar toggle.
- **Navigate to file** — clicking a file in the results opens it in the
  OpenCloud file manager with the file highlighted.
- **0-byte files excluded** — empty files are skipped during the scan since
  they waste no space.

## Project layout

```
src/
├── index.ts                     # defineWebApplication entry (routes, menu, appInfo)
├── shims.d.ts
├── lib/
│   ├── opencloud.ts             # client: Graph drive discovery, PROPFIND walk,
│   │                            #   range fetch, delete; parses oc:checksums
│   ├── checksum.ts              # extract SHA1 from oc:checksums, matching
│   ├── detection.ts             # tiered engine: group by size → match by SHA1
│   │                            #   → verify by sampling; builds the result
│   ├── scanWorker.ts            # the 4-phase pipeline worker (self-contained)
│   ├── scanManager.ts           # module-level worker singleton + message fan-out
│   ├── checkpoint.ts            # IndexedDB checkpoint (save/load/clear)
│   ├── cache.ts                 # drive-side scan cache (hidden folder)
│   ├── hash.ts                  # BLAKE3 helpers (fallback only)
│   ├── navigate.ts              # navigate to file in OpenCloud file manager
│   ├── notification.ts          # in-page toast + OS notification helpers
│   └── fileTypes.ts             # categorisation, icons, formatBytes
├── views/
│   └── DuplicatesView.vue       # main view: scan/resume/cache/delete, filter/sort
└── components/
    ├── ProgressSection.vue      # 4-phase stepper + progress bar
    ├── SummaryDashboard.vue     # headline + stats + type breakdown
    ├── DuplicateGroupCard.vue   # expandable group with selectable files
    ├── FilterBar.vue            # search / category pills / sort
    ├── ScanInfoSidebar.vue      # last scan, stats, notifications toggle, rescan/clear
    └── ConfirmDeleteModal.vue   # delete confirmation
```

## Building

Requires Node ≥ 22 and pnpm.

```bash
pnpm install
pnpm build
```

## AI Usage Disclosure

The code in this project was generated primarily by AI (locally hosted Qwen 3.8 27b). My contribution focused on testing the generated code, verifying functionality, identifying issues, and reviewing the results.

AI was used throughout the development process, including code generation, debugging, and problem-solving.
