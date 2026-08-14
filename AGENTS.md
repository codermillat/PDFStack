# PDFStack

Telegram bot: photos in, PDF out. Runs on Cloudflare Workers free tier. Freemium
with Telegram Stars (XTR) for unlimited daily use.

Repo state: no code yet. This file is the source of truth for what gets built.

## Stack (no substitutions)

- Runtime: Cloudflare Workers (free 100k req/day, 10 ms CPU, 128 MB RAM, 3 MB Worker size, 50 subrequests)
- PDF: `pdf-lib@1.17.1` — only runtime dep, verified working in workerd
- State: Cloudflare D1 (SQLite)
- Transport: Telegram webhook (Workers cannot long-poll)
- Payments: Telegram Stars (XTR), one-off unlocks, no subscription in v1
- No framework, no router, no ORM, no R2, no KV, no build step beyond wrangler

## Hard constraints

- **MAX_PAGES = 8.** Platform limit, not a paywall. Applies to paying users too.
  State this honestly.
- **`getFile` max 20 MB.** Reject before calling `getFile` by checking `file_size`
  on the photo/document object.
- **`sendDocument` max 50 MB.**
- **JPEG only.** Reject PNG with a message telling the user to send a photo — PNG
  needs decode + re-encode, JPEG embeds raw.
- **No image bytes stored anywhere.** Pending session is a list of `file_id`
  strings in D1. On `/done` download, assemble, upload, delete rows.
- **No PDF -> image.** `mupdf` wasm is 10.4 MB (free Worker limit 3 MB),
  `pdfjs-dist` is 32.9 MB and needs canvas (workerd has none), Browser Rendering
  free tier is 10 min/day. Do not attempt.
- **No LLM, no OCR, no compression, no reordering, no watermarks, no merging.**
  Zero marginal cost is the business model.

## File flow

```
photo msg  -> INSERT file_id into pending_pages
/done      -> SELECT file_ids -> getFile xN -> fetch bytes xN
           -> pdf-lib assemble -> sendDocument -> DELETE rows
```

Return `200` to Telegram fast, then do slow work in `ctx.waitUntil`. Telegram
retries any non-200, so a slow handler causes duplicate PDFs.

## Schema (D1)

```sql
CREATE TABLE users (
  chat_id      INTEGER PRIMARY KEY,
  is_pro       INTEGER NOT NULL DEFAULT 0,
  pro_until    INTEGER,
  charge_id    TEXT,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE usage (
  chat_id      INTEGER NOT NULL,
  day          TEXT    NOT NULL,     -- 'YYYY-MM-DD' UTC
  pdf_count    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (chat_id, day)
);

CREATE TABLE pending_pages (
  chat_id      INTEGER NOT NULL,
  seq          INTEGER NOT NULL,
  file_id      TEXT    NOT NULL,
  added_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (chat_id, seq)
);

CREATE TABLE updates (
  update_id    INTEGER PRIMARY KEY,
  at           INTEGER NOT NULL DEFAULT (unixepoch())
);
```

`FREE_PDFS_PER_DAY = 3`, reset by UTC date string, not a timer.

## Security (required, not optional)

1. Verify `X-Telegram-Bot-Api-Secret-Token` against `env.WEBHOOK_SECRET`, 403 on
   mismatch. Set `secret_token` on `setWebhook`.
2. Dedupe via `INSERT OR IGNORE` on `updates.update_id`; if `meta.changes === 0`
   it's a Telegram retry — return 200, do nothing.
3. `successful_payment` can arrive more than once. Key on
   `telegram_payment_charge_id` and store it — refunds via `refundStarPayment`
   need it.
4. `answerPreCheckoutQuery` within 10 seconds or payment fails.
5. Per-user rate limit on top of daily quota, cap pending pages at MAX_PAGES.
6. Secrets via `wrangler secret put`, never in `wrangler.jsonc`, never committed.
   `BOT_TOKEN`, `WEBHOOK_SECRET`.
7. Reject files over 20 MB before `getFile`.

## Layout

```
src/index.ts        fetch handler, webhook verify, dedupe, routing
src/telegram.ts     Bot API calls (sendMessage, getFile, sendDocument, sendInvoice)
src/pdf.ts          file_ids -> PDF bytes
src/quota.ts        daily counting, pro check, sponsor-channel gate
migrations/0001_init.sql
wrangler.jsonc
```

Do not add an abstraction layer, DI container, or config module for values that
never change.

## Deploy

```bash
npx wrangler d1 create pdfstack
# put database_id in wrangler.jsonc
npx wrangler d1 execute pdfstack --remote --file migrations/0001_init.sql
npx wrangler secret put BOT_TOKEN
npx wrangler secret put WEBHOOK_SECRET
npx wrangler deploy
curl "https://api.telegram.org/bot$BOT_TOKEN/setWebhook" \
  -d url=https://pdfstack.<subdomain>.workers.dev \
  -d secret_token=$WEBHOOK_SECRET -d drop_pending_updates=true
```

## Verification (before claiming done)

1. `npx tsc --noEmit` clean.
2. `npx wrangler dev --local`, POST a synthetic Telegram update, assert 200.
3. One runnable assert-based check that N JPEGs produce a PDF with N pages. No
   test framework.
4. Real end-to-end in Telegram: photos in, PDF out, quota decrements, 4th
   request on free account triggers an invoice.
5. Report actual `wrangler dev` output. Never describe untested behavior as
   working.

## Style

- Shortest working diff. Stdlib and platform features before dependencies.
- `pdf-lib` is the only runtime dep. Do not add more.
- Mark deliberate simplifications with a `ponytail:` comment naming the ceiling
  and the upgrade path.
- Comments explain why, not what.
- Errors reach the user as plain readable text, never a stack trace.
- Bot copy: plain prose, no em dashes, no decorative emoji.


@pdfstackbot   FREE
npm pdfstack   404 (free)
gh name match  5 (none notable)