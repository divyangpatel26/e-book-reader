# Folio — Architecture

## 1. Requirements analysis (summary)

| Area | Core requirement | Where it lives |
|---|---|---|
| Library | Upload PDFs, per-user shelf, search/sort/filter, bulk actions | `src/app/api/books/*`, `src/components/library/*` |
| Processing | Validate → store privately → metadata, page count, page sizes, cover, text, TOC | `src/lib/pdf/process.ts` |
| Reader | Custom PDF.js reader: 5 modes, zoom/fit/rotate, TOC, thumbnails, search, highlights | `src/components/reader/*` |
| **Progress** | Exact position saved continuously; resumes everywhere; offline; conflict-safe | `src/lib/progress/core.ts`, `src/lib/client/progress-sync.ts`, `src/app/api/books/[id]/progress` |
| Annotations | Bookmarks, 6-colour highlights, notes, exports | `src/app/api/{bookmarks,highlights,notes,export}` |
| Activity | Active reading time, pages read, streaks, goals | `src/lib/client/reading-timer.ts`, `src/lib/server/statistics.ts` |
| PWA | Installable, offline books, outbox sync | `public/sw.js`, `src/lib/client/{local-db,outbox}.ts` |

## 2. Technology stack (final)

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js 16 (App Router) + TypeScript** | One deployable for UI + API; streaming route handlers for uploads |
| UI | Tailwind CSS v4, shadcn/ui (Radix), Lucide, Motion | Accessible primitives, fast iteration |
| PDF | **pdfjs-dist 6** (browser + Node) | Full control over rendering, text layer, range loading. The browser's built-in viewer is never used |
| Server rendering of covers | `@napi-rs/canvas` | Prebuilt native canvas, no system deps |
| Database | **PostgreSQL 17 + Prisma 7** (pg driver adapter) | Relational integrity, `@@unique([userId, bookId])` for authoritative progress |
| Auth | **Better Auth** (email/password, Google OAuth, reset, DB sessions) | Self-hostable, Prisma adapter, revocable sessions |
| Storage | Pluggable driver: **local FS** (dev/self-host) or **S3-compatible** (S3, Supabase Storage, R2) | Private buckets + expiring signed URLs |
| Client data | TanStack Query + IndexedDB (`idb`) | Cache + offline persistence |
| Tests | Vitest (unit) + Playwright (E2E) | |

Auth.js was considered; Better Auth was chosen because it ships password reset, DB-backed revocable sessions and a Prisma adapter without beta caveats.

## 3. System architecture

```mermaid
flowchart LR
  subgraph Browser["Browser / PWA"]
    UI[React UI<br/>library · dashboard · stats]
    R[Reader<br/>pdf.js + worker]
    PS[ProgressSync engine]
    IDB[(IndexedDB<br/>progress · outbox · offline PDFs)]
    SW[Service worker<br/>shell cache · background sync]
  end
  subgraph Server["Next.js server (Node)"]
    API[Route handlers /api/*<br/>auth · ownership · rate limit · zod]
    PROC[PDF processing<br/>pdf.js + canvas]
    BA[Better Auth]
  end
  DB[(PostgreSQL)]
  ST[(Private storage<br/>FS or S3/Supabase)]

  UI -->|fetch JSON| API
  R -->|HTTP Range via signed URL| ST
  R -.offline copy.-> IDB
  PS -->|immediate| IDB
  PS -->|debounced PUT / keepalive| API
  SW -->|replay outbox| API
  API --> DB
  API --> BA --> DB
  API -->|after()| PROC --> ST
  PROC --> DB
```

* **Every** API route goes through `route()` (`src/lib/api.ts`): session check → per-user rate limit → same-origin check for mutations → zod validation → structured errors `{ error: { code, message, details } }`.
* Ownership: all queries are scoped `where: { id, userId }`. A foreign id is indistinguishable from a missing one (404).
* `src/proxy.ts` only does optimistic redirects; it is not a security boundary and never runs on `/api` (so uploads stream unbuffered).

## 4. Database (ER diagram)

```mermaid
erDiagram
  users ||--o{ books : owns
  users ||--o{ reading_progress : has
  users ||--o{ bookmarks : has
  users ||--o{ highlights : has
  users ||--o{ notes : has
  users ||--o{ collections : has
  users ||--o{ reading_sessions : has
  users ||--o| reading_preferences : has
  users ||--o{ reading_goals : has
  users ||--o{ auth_sessions : has
  users ||--o{ auth_accounts : has
  books ||--o{ book_pages : "extracted text"
  books ||--o| reading_progress : "1 per user (unique user_id+book_id)"
  books ||--o{ bookmarks : ""
  books ||--o{ highlights : ""
  books ||--o{ notes : ""
  books ||--o{ reading_sessions : ""
  highlights ||--o{ notes : "attached"
  collections ||--o{ collection_books : ""
  books ||--o{ collection_books : ""

  books { uuid id PK
    text user_id FK
    text title
    text storage_key
    text file_hash "unique per user"
    int total_pages
    json page_sizes
    json toc
    enum processing_status
    enum reading_status }
  reading_progress { uuid id PK
    int current_page
    float normalized_scroll_position
    float progress_percentage
    float zoom_level
    text reading_mode
    int version "optimistic concurrency"
    timestamptz last_read_at
    text device_id }
  highlights { uuid id PK
    int page_number
    text highlighted_text
    enum highlight_color
    json position_data "normalized rects" }
```

Deletion policy: everything cascades from `users` and `books`; deleting a collection never deletes books. Stored files are removed by prefix (`users/<id>/books/<id>/`). Indexes cover every list query (`user_id + created_at/last_opened_at/is_favorite/reading_status`, `user_id + last_read_at`, `user_id + session_start`, …). Full schema: `prisma/schema.prisma`; migrations: `prisma/migrations`.

## 5. PDF upload & processing workflow

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as /api/books/upload
  participant S as Storage
  participant P as processBook (after())
  B->>B: validate type/size, SHA-256 → /check-duplicate
  B->>A: POST raw bytes (XHR, progress, abortable)
  A->>A: stream to temp file, hash, enforce limit, check %PDF- signature
  A->>A: duplicate? → 409
  A->>S: put original (private)
  A-->>B: 201 book {PENDING}
  A->>P: queued after response
  P->>P: open with pdf.js (rejects encrypted/corrupt)
  P->>P: metadata · page sizes · per-page text (batched) · outline → TOC
  P->>S: cover JPEG (page 1 via @napi-rs/canvas)
  P->>P: book READY (or FAILED with a user-facing reason)
  B->>B: polls status → "Ready to read"
```

* **Direct upload mode** (`UPLOAD_MODE=presigned`, default with the S3 driver — required on Vercel where request bodies are capped at 4.5 MB): `POST /api/uploads` reserves a book and returns a presigned PUT URL → browser uploads straight to the private bucket → `POST /api/books/:id/complete` verifies size + signature and queues processing, which computes the real hash and enforces duplicates.
* **Recovery**: on boot, interrupted processing is re-run from the stored original; abandoned direct-upload reservations are removed after 24 h. Users can retry failures (`POST /api/books/:id/reprocess`).
* The original PDF is never modified. "Annotated copy" export writes a new file.
* Scanned PDFs are kept as-is; `has_text_layer=false` disables reflow mode, and area highlights are offered. OCR is a pluggable future step after text extraction.

## 6. Real-time reading-progress synchronization

**Position model** — `(page, offset)` where `offset ∈ [0,1)` is how far down the page a *reading line* (15 % from the top of the viewport) sits. It is independent of zoom, screen size and device. Restoring puts the same spot of the same page back under the line (`src/lib/reader/geometry.ts`, unit-tested across zoom levels and screens).

**Detection** — the continuous view computes the page under the reading line from scroll offsets (binary search over a precomputed layout from stored page sizes) on `requestAnimationFrame`; an `IntersectionObserver` decides which virtualized pages render canvases. Paged modes report page + in-page scroll.

**Saving pipeline** (`ProgressSync`, `src/lib/client/progress-sync.ts`):

1. Every change is written **immediately** to IndexedDB and synchronously mirrored to `localStorage` (survives a crash or instant tab close).
2. Server sync is **debounced** (1.5 s) — never one request per scroll event.
3. A **page change** triggers an immediate (≤ 1/s throttled) sync.
4. **Periodic** flush every 15 s while reading.
5. **pagehide / visibilitychange(hidden)** → `fetch(…, { keepalive: true })` final flush.
6. Failures **retry with exponential backoff** (2 s → 60 s); offline changes stay pending and flush on `online`.
7. Status shown in the toolbar: *Saving progress… / Progress saved / Offline — changes saved locally / Synchronization failed — retrying*.

**Conflict handling** — server rows carry a monotonically increasing `version`. Clients send `baseVersion` + `clientUpdatedAt` + `deviceId`. `decideProgressWrite` (`src/lib/progress/core.ts`):

| Situation | Result |
|---|---|
| no row | create (v1) |
| `baseVersion == version` | accept (fast-forward), version+1 via compare-and-swap |
| same device, newer timestamp (out-of-order delivery) | accept |
| another device wrote since, client timestamp **older** | **409 stale** — never overwrites |
| another device wrote since, client timestamp newer | **409 diverged** — user decides |

The client then shows "You read up to page X on another device — Go there / Stay here". Opening a book resolves server vs. local with the same rules (`resolveInitialPosition`) and opens at the newer one, offering the other. Future client timestamps are clamped to server time. The "highest page wins" heuristic is deliberately **not** used — going back to re-read is a normal write.

Reading *position* is separate from *pages read*: `ReadingTimer` only counts a page as read after ~8 s of active dwell, and only counts time while the tab is visible and the reader hasn't been idle longer than the configurable timeout.

## 7. Performance

* Pages are laid out from stored `page_sizes` → a 1,000-page book has an exact virtual scroll height instantly; only visible ±2 pages are mounted; canvases are released (`width=0`) when virtualized away and capped at 12 MP.
* pdf.js runs in a self-hosted web worker; documents load with **HTTP range requests** (`disableAutoFetch`, 256 KB chunks) through signed URLs that support `Range`.
* Thumbnails render lazily (IntersectionObserver), serialized, cached as object URLs (LRU 400).
* Server text extraction is batched (50 pages per insert); library lists are paginated and indexed.
* Verified by the E2E test `large.spec.ts` (1,000-page PDF: < 12 mounted pages, < 8 canvases).

## 8. Folder structure

```
prisma/                 schema + migrations
public/                 sw.js, offline.html, icons, pdfjs/ (copied worker, cmaps, fonts)
samples/                CC0 sample book (generated)
scripts/                sample PDF + icon generators, pdf.js asset copier
src/
  app/
    (auth)/             login, register, forgot/reset password
    (app)/              dashboard, library, books/[id], collections, favorites,
                        bookmarks, highlights, statistics, goals, settings
    reader/[id]/        full-screen reader
    api/                route handlers (see docs/API.md)
  components/
    reader/             reader-app, views (continuous/paged), pdf-page, reflow,
                        sidebar, settings, annotations & session hooks
    library/ upload/ collections/ shell/ ui/ (shadcn)
  lib/
    progress/core.ts    shared position + conflict rules
    client/             api, progress-sync, outbox, local-db, reading-timer, hooks
    server/             books, statistics, export, session
    pdf/                validate, process
    storage/            local + S3 drivers, cleanup
    reader/geometry.ts  layout & coordinate math
tests/unit, tests/e2e
supabase/rls.sql        optional defence-in-depth policies
```

## 9. Roadmap status

| Phase | Status |
|---|---|
| 1 Foundation (DB, auth, layout, storage) | ✅ done |
| 2 Digital library (upload, metadata, covers, shelf) | ✅ done |
| 3 Reader (render, nav, zoom, fullscreen, themes, settings) | ✅ done |
| 4 Reading progress (auto-save, exact restore, continue reading, cross-device) | ✅ done, E2E-tested |
| 5 Annotations (bookmarks, highlights, notes, search) | ✅ done |
| 6 Management (collections, favorites, stats, goals) | ✅ done |
| 7 Offline & optimization (PWA, offline books, conflicts, virtualization) | ✅ done |
| 8 Tests, security review, Docker, CI, docs | ✅ done |

Future features (EPUB, TTS, AI summaries, OCR, translation…) slot in as: new `processing` steps (OCR, chapter summaries), new reader views implementing `ViewHandle` (EPUB/reflow), and new API routes — the progress model already supports a text anchor for reflowable formats.
