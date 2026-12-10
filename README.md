# Folio — a personal digital reading room

Upload PDFs, read them in a custom, distraction-free reader, and **always resume exactly where you stopped** — after a refresh, a closed tab, a reboot, or on another device.

Next.js 16 · TypeScript · Tailwind v4 · shadcn/ui · pdf.js 6 · PostgreSQL + Prisma 7 · Better Auth · S3-compatible or local storage · PWA

---

## What's implemented

Everything below is implemented and exercised locally — ✅ = covered by automated tests.

| Area | Features |
|---|---|
| **Auth** | Register, email/password login, persistent 30-day sessions, logout, forgot/reset password (email), change password, profile, account deletion ✅ · Google sign-in (needs your OAuth credentials) |
| **Upload** | Drag-and-drop/multi-file, live progress, cancel, retry, type + `%PDF-` signature validation, size limit (200 MB, configurable), duplicate detection (SHA-256) ✅ · streamed to disk (never buffered whole) or direct-to-bucket presigned uploads ✅ |
| **Processing** | Metadata, page count, page sizes, first-page cover, per-page text, embedded TOC, encrypted/corrupt detection, crash recovery, retry ✅ |
| **Library** | Dashboard (Continue Reading, Recently Added, Favorites, Finished, stats), grid/list, search (title/author/file/category/tag), sort, filter, pagination, rename/edit, favorite, archive, delete, bulk actions, context menus ✅ |
| **Reader** | Custom pdf.js reader (not the browser viewer): continuous scroll (virtualized), single page, two-page spread, page-turn (slide/curl/fade), reflowable text mode; zoom, fit width/page, rotate; TOC, thumbnails; progress slider, jump-to-page, first/last; keyboard shortcuts; touch swipes; full-screen; distraction-free auto-hiding toolbars; "Page 124 of 350 — 35.4% completed" ✅ |
| **Automatic progress** | Exact page + in-page position, zoom and mode saved continuously: IndexedDB + localStorage immediately, debounced server sync, immediate on page change, periodic, keepalive on close, retry with backoff, offline queue, versioned conflict detection, sync status indicator ✅ |
| **Annotations** | Manual bookmarks (title, description, thumbnails), 6-colour text highlights, area highlights for scanned pages, notes on highlights or pages, in-book search (case/whole-word, snippets, on-page match highlighting), exports to Markdown/TXT/PDF and an annotated PDF copy ✅ |
| **Organisation** | Collections with colours/icons, multi-collection books, move, filter by collection/tag ✅ |
| **Statistics & goals** | Active reading time (pauses when hidden/idle), today/week/total, pages actually read, streaks, charts (daily, weekly, monthly completions, pages over time), 365-day heatmap, per-book progress; goals (minutes/day, pages/day, books/month, books/year) with streaks ✅ |
| **Themes & settings** | Light, dark, sepia, warm paper, high contrast, system; brightness, spacing, width, transitions, page colours; reflow typography (font, size, line height, paragraph spacing, alignment, margins); synced across devices ✅ |
| **PWA / offline** | Installable (manifest, icons), service worker shell cache, download books for offline, offline progress/bookmarks/notes, background sync, manage/remove offline books, local data cleared on logout/account switch ✅ |
| **Security** | Per-user ownership on every query (foreign ids → 404), private storage, HMAC/presigned expiring URLs, CSP & security headers, same-origin check on mutations, rate limiting, zod validation, sanitized extracted text ✅ |

**Requires external services / credentials (not testable without them):** Google sign-in (Google OAuth client), real email delivery (any SMTP provider; locally Mailpit catches mail), production S3/Supabase bucket (the S3 driver itself is tested locally against SeaweedFS), Vercel/Supabase deployment. **Not implemented (future):** OCR, EPUB/MOBI, TTS, AI features — see `docs/ARCHITECTURE.md` §9 for where they plug in.

---

## Quick start (macOS)

Prerequisites: [Node.js ≥ 22](https://nodejs.org) (`brew install node`), [Docker Desktop](https://www.docker.com/products/docker-desktop/) (for Postgres + Mailpit).

```bash
git clone <your-repo> folio && cd folio
```

```bash
cp .env.example .env
```

Generate the two secrets and paste them into `.env` (`BETTER_AUTH_SECRET`, `FILE_SIGNING_SECRET`):

```bash
openssl rand -base64 32
```

```bash
docker compose up -d db mail
```

```bash
npm install
```

```bash
npx prisma migrate deploy
```

```bash
npm run dev
```

Open http://localhost:3000, create an account, and upload `samples/folio-sample-book.pdf` (a CC0 120-page sample with a table of contents). Password-reset emails appear in Mailpit at http://localhost:8025.

> npm ≥ 11 may ask to approve install scripts for `prisma`, `@prisma/engines` and `esbuild`; they are pre-approved in `package.json` (`allowScripts`).

### Useful scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server (copies pdf.js worker/fonts to `public/pdfjs` first) |
| `npm run build && npm start` | Production build / server |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | Playwright E2E against a production build on :3100 (run `npm run build` first; `npx playwright install chromium` once) |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |
| `npm run db:migrate` | Create/apply a migration in development |
| `npm run sample:pdf -- 1000 samples/big.pdf` | Generate a test PDF with N pages |

---

## Testing

* **Unit (44 tests)** — progress conflict rules, sync engine (debounce, page-change sync, offline queue, backoff, stale-device conflicts, keepalive), reading timer, geometry/position restore across zoom & screen sizes, search, validation, signed URLs, streaks, rate limiting.
* **E2E (24 tests, Playwright, desktop + mobile)** — register/login/logout, valid upload, invalid & oversized rejection, duplicates, open book, navigation, auto-save, exact restore after refresh, resume after closing the tab and signing in again, two-device sync, offline reading + reconnect, conflicting progress (stale device can't overwrite), mode switching, bookmarks, highlights + notes + exports, search, delete, cross-user access denial, signed-URL tampering, CSRF, validation, 1,000-page PDF virtualization, mobile layout.

```bash
npm test
```

```bash
npm run build && npm run test:e2e
```

To run the E2E suite against S3 storage locally: `docker compose --profile s3 up -d s3`, create a bucket (see `docs/TROUBLESHOOTING.md`), and start the app with `STORAGE_DRIVER=s3` (see below).

---

## Deployment

### Option A — Vercel + Neon (recommended)

Neon provides all three backend services, declared in `neon.ts`:

| Service | Used for | Env vars (`neon env pull`) |
|---|---|---|
| Postgres | all app data (Prisma + node-postgres pool, `attachDatabasePool` on Vercel) | `DATABASE_URL` (pooled), `DATABASE_URL_UNPOOLED` (migrations) |
| Object Storage | private `uploads` bucket for PDFs and covers; presigned browser uploads and Range reads | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION` |
| Realtime | live cross-device progress: an open reader is notified instantly when another device saves | `NEON_REALTIME_URL`, `NEON_REALTIME_SECRET` |

Locally: `neon deploy` provisions everything and writes the variables to `.env`; `npx prisma migrate deploy` creates the schema.

On Vercel:
1. Import the GitHub repo (framework Next.js, default build command).
2. Add the Neon variables above (copy from `.env`), plus `BETTER_AUTH_SECRET`, `FILE_SIGNING_SECRET` (`openssl rand -base64 32` each) and `BETTER_AUTH_URL=https://<your-domain>`. Optional: Google and SMTP variables.
3. Add your production origin to `preview.realtime.allowedOrigins` in `neon.ts` and run `neon deploy --update-existing`.
4. Deploy. Migrations run automatically during the Vercel build over `DATABASE_URL_UNPOOLED`.

**Alternative storage**: Vercel Blob (connect a private Blob store; set `STORAGE_DRIVER=blob`), or Supabase Storage / S3 / R2 via `STORAGE_DRIVER=s3` (see Option B). Without an explicit `STORAGE_DRIVER`, Neon Object Storage is used whenever its `AWS_*` variables are present.

### Option B — Amazon S3 instead of Supabase Storage
Same as above with `S3_ENDPOINT` unset, `S3_REGION` set, `S3_FORCE_PATH_STYLE=false`. Bucket must block public access and have CORS allowing `PUT, GET, HEAD` from your app origin and exposing `ETag, Content-Range, Accept-Ranges, Content-Length`.

### Option C — Docker (single server, self-hosted)

```bash
docker compose --profile app up -d --build
```

This starts Postgres, Mailpit, runs migrations, and serves the app on :3000 with uploads stored in the `storage` volume (local driver, streamed uploads — no size cap beyond `MAX_UPLOAD_MB`). Put it behind a TLS-terminating proxy and set `BETTER_AUTH_URL` to the public https URL.

### CI/CD
`.github/workflows/ci.yml` runs lint, type-check, unit tests, build, and the full Playwright suite against a Postgres service on every push/PR, then builds the Docker image on `main`.

---

## Admin panel

`/admin` (visible only to accounts with the `admin` role; everyone else gets a 404, and `/api/admin/*` returns 403):

* **Overview**: users, sign-ups, books, storage, active readers, reading time, processing failures, 30-day charts, and live service health (database, storage, realtime, email, Google sign-in, server region).
* **Sign-ups** (top of the Users tab): choose **Open** (anyone can register), **Approval required** (new accounts can't sign in until an admin approves them; they get an email on approval if SMTP is set up), or **Closed** (no new accounts, email or Google). Pending accounts are listed with **Approve** / **Reject** buttons. Accounts that existed before a mode change are unaffected.
* **Users**: search and filter (including "awaiting approval"); make or remove admins; ban (with a reason and optional duration) or unban, which signs the user out immediately; sign out of all devices; "view as this user" (impersonation with a visible banner, 1 hour max); delete an account, including all of its stored files.
* **Books**: every upload across all users, filtered by processing status; retry failed processing; delete.

Grant the first admin from your machine (uses the database in `.env`, so make sure it points at the right Neon branch):

```bash
npm run make-admin -- you@example.com
```

Revoke with `npm run make-admin -- you@example.com --revoke`. Admins can manage other admins from the panel but can't demote, ban or delete themselves.

## Documentation

* [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — stack rationale, system diagram, ER diagram, upload/processing flow, **progress-sync design**, performance, folder structure, roadmap.
* [`docs/API.md`](docs/API.md) — every endpoint, payloads and status codes.
* [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md) — common problems and fixes.

## Keyboard shortcuts (reader)

`←/→` page · `Space`/`Shift+Space` page (paged modes) · `Home`/`End` first/last · `+`/`-`/`0` zoom · `R` rotate · `B` bookmark · `A` area highlight · `T` contents · `/` or `⌘F` search · `F` full screen · `D` distraction-free · `Esc` close panels.

## Legal

Folio only processes documents you upload and have the right to read. It does not and will not circumvent DRM; password-protected PDFs are rejected with a message.
