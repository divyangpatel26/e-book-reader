# Folio API

All endpoints live under `/api`, use JSON, and require a session cookie (Better Auth) unless noted.

**Responses**: success → `{ "data": … }`; error → `{ "error": { "code", "message", "details"? } }`.
**Status codes**: 200/201 ok · 400 bad request · 401 not signed in · 403 cross-origin / bad token · 404 not found *or not yours* · 409 conflict/duplicate · 413 too large · 415 not a PDF · 422 validation (`details` = zod field errors) · 429 rate limited (`details.retryAfter`).
Mutating requests must be same-origin. IDs are UUIDs; foreign IDs return 404.

## Auth — `/api/auth/*` (Better Auth)
| Method | Path | Body |
|---|---|---|
| POST | `/api/auth/sign-up/email` | `{ name, email, password }` |
| POST | `/api/auth/sign-in/email` | `{ email, password, rememberMe? }` |
| POST | `/api/auth/sign-in/social` | `{ provider: "google", callbackURL }` |
| POST | `/api/auth/sign-out` | — |
| POST | `/api/auth/request-password-reset` | `{ email, redirectTo }` |
| POST | `/api/auth/reset-password` | `{ newPassword, token }` |
| POST | `/api/auth/change-password` | `{ currentPassword, newPassword, revokeOtherSessions }` |
| POST | `/api/auth/update-user` | `{ name?, image? }` |
| POST | `/api/auth/delete-user` | `{ password? }` (deletes all books + files) |
| GET | `/api/me` | profile, providers, storage usage |

## Books
| Method | Path | Notes |
|---|---|---|
| GET | `/api/books` | `q, sort(opened\|added\|title\|author\|pages\|size), dir, status(all\|not_started\|reading\|completed), favorite, archived(true\|false\|any), collectionId, tag, page, pageSize≤100` → `{ items, total, page, pageSize }` |
| POST | `/api/books/upload` | raw PDF body; headers `Content-Type: application/pdf`, `X-File-Name` → 201 book (`processingStatus: PENDING`) |
| GET | `/api/uploads` | `{ mode: "stream"\|"presigned", maxBytes }` |
| POST | `/api/uploads` | direct upload step 1: `{ fileName, size, hash? }` → `{ bookId, url, headers }` (PUT bytes to `url`) |
| POST | `/api/books/:id/complete` | direct upload step 3: verify + queue processing |
| GET | `/api/books/check-duplicate?hash=` | `{ duplicate, book }` |
| GET | `/api/books/:id` | details incl. `pageSizes`, `toc`, counts, reading time |
| PATCH | `/api/books/:id` | `{ title?, author?, description?, category?, tags?, isFavorite?, isArchived?, readingStatus? }` |
| DELETE | `/api/books/:id` | deletes record, annotations, progress and stored files |
| POST | `/api/books/:id/reprocess` | retry processing |
| POST | `/api/books/bulk` | `{ bookIds, action: favorite\|unfavorite\|archive\|unarchive\|delete\|addToCollection\|removeFromCollection\|markCompleted\|markUnread, collectionId? }` |
| GET | `/api/books/:id/file` | `{ url, expiresAt, size }` — signed, expiring, Range-capable |
| GET | `/api/books/:id/cover` | JPEG thumbnail |
| GET | `/api/files/:token` | serves a signed file (local driver). 403 if tampered/expired; supports `Range` |
| GET | `/api/books/:id/text?from=&to=` | extracted page text (≤ 50 pages) for reflow mode |
| GET | `/api/books/:id/search?q=&caseSensitive=&wholeWord=` | `{ hits[{page,index,snippet,matchStart,matchLength}], totalMatches, truncated, searchable }` |

## Reading progress
| Method | Path | Notes |
|---|---|---|
| GET | `/api/books/:id/progress` | authoritative position or `null` |
| PUT (or POST for beacons) | `/api/books/:id/progress` | `{ currentPage, normalizedScrollPosition, zoomLevel, readingMode, textAnchor?, baseVersion, clientUpdatedAt, deviceId }` → 200 new state, or **409** `progress_conflict` with `details: { reason: "stale"\|"diverged", server }` |

Example:
```bash
curl -X PUT /api/books/$ID/progress -H 'Content-Type: application/json' -d '{
  "currentPage": 124, "normalizedScrollPosition": 0.5, "zoomLevel": 1,
  "readingMode": "continuous", "baseVersion": 7,
  "clientUpdatedAt": "2026-12-10T21:04:00Z", "deviceId": "3f0c…"
}'
```

## Annotations
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/books/:id/bookmarks` | POST `{ id?, pageNumber, normalizedPosition, title?, description? }` (client `id` makes offline replays idempotent) |
| GET | `/api/bookmarks` | all bookmarks with book info |
| PATCH/DELETE | `/api/bookmarks/:id` | `{ title?, description? }` |
| GET/POST | `/api/books/:id/highlights` | POST `{ id?, pageNumber, highlightedText, highlightColor, positionData: { kind: "text"\|"area", rects: [{x,y,w,h}] }, note? }` — rects normalized 0..1 |
| GET | `/api/highlights?bookId=&color=&q=` | `{ highlights, notes }` across the library |
| PATCH/DELETE | `/api/highlights/:id` | `{ highlightColor }` |
| GET/POST | `/api/books/:id/notes` | POST `{ id?, pageNumber, content, highlightId? }` |
| PATCH/DELETE | `/api/notes/:id` | `{ content }` |
| GET | `/api/export?format=md\|txt\|pdf[&bookId=]` | highlights, notes, bookmarks |
| GET | `/api/export?format=annotated&bookId=` | copy of the PDF with highlights drawn in |

## Organization, activity, settings
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/collections` | POST `{ name, description?, color, icon }` |
| GET/PATCH/DELETE | `/api/collections/:id` | deleting keeps the books |
| POST | `/api/collections/:id/books` | `{ action: add\|remove\|move, bookIds, fromCollectionId? }` |
| POST | `/api/sessions` | `{ id, bookId, deviceType, sessionStart? }` (idempotent) |
| PATCH (or POST) | `/api/sessions/:id` | `{ activeDurationSeconds, pagesVisited[] }` — absolute totals (idempotent heartbeats) |
| GET | `/api/statistics?tz=` | summary, daily/weekly/monthly series, 365-day heatmap, per-book progress |
| GET/POST | `/api/goals?tz=` | POST `{ goalType: DAILY_MINUTES\|DAILY_PAGES\|MONTHLY_BOOKS\|YEARLY_BOOKS, targetValue, endDate? }` |
| PATCH/DELETE | `/api/goals/:id` | |
| GET/PATCH | `/api/preferences` | see `src/lib/preferences.ts` for all fields |

## Offline synchronization
There is no separate "sync" endpoint: the client's IndexedDB **outbox** replays the normal endpoints above in order when connectivity returns (and via Background Sync in the service worker). All create calls accept client-generated UUIDs and deletes are idempotent, so replays are safe. Reading progress uses its own versioned protocol described above.
