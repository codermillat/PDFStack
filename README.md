# PDFStack

Telegram bot that turns photos into a PDF. Free tier: 3 PDFs per day per user. Paid tier: a one-off Telegram Stars (XTR) unlock for unlimited use. Runs on the Cloudflare Workers free tier.

## What it does

Send photos to the bot. Send `/done`. Get a PDF back, one page per image, page sized to the image.

## Deploy it yourself

You need a Cloudflare account (free, no card) and a Telegram bot token (free, talk to [@BotFather](https://t.me/BotFather)).

### 1. Install

```bash
npm install
```

### 2. Create the D1 database

```bash
npx wrangler d1 create pdfstack
```

Copy the `database_id` from the output into `wrangler.jsonc`, replacing `REPLACE_ME_AFTER_wrangler_d1_create`.

### 3. Run the migration

```bash
npm run db:init
```

### 4. Set the secrets

```bash
npx wrangler secret put BOT_TOKEN       # paste your bot token from @BotFather
npx wrangler secret put WEBHOOK_SECRET  # any long random string, you will reuse it
```

### 5. Deploy

```bash
npm run deploy
```

Note the `workers.dev` URL from the output.

### 6. Register the webhook

```bash
curl "https://api.telegram.org/bot$BOT_TOKEN/setWebhook" \
  -d url=https://pdfstack.<your-subdomain>.workers.dev \
  -d secret_token=$WEBHOOK_SECRET \
  -d drop_pending_updates=true
```

Replace `<your-subdomain>` with the subdomain from step 5. The `secret_token` value must match the `WEBHOOK_SECRET` from step 4.

### 7. Test

Send a photo to the bot, then `/done`. You should get a PDF back.

## Local development

```bash
npm run db:init:local   # apply schema to local SQLite
npm run dev             # wrangler dev --local, exposes http://127.0.0.1:8787
```

To exercise the webhook locally, use a tool like `ngrok` to forward Telegram to your dev server, or POST a synthetic update directly:

```bash
curl -X POST http://127.0.0.1:8787 \
  -H "X-Telegram-Bot-Api-Secret-Token: $WEBHOOK_SECRET" \
  -H "content-type: application/json" \
  -d '{"update_id":1,"message":{"message_id":1,"chat":{"id":1},"text":"/help"}}'
```

## Verify the build

```bash
npm run typecheck   # tsc --noEmit
node tests/pdf.test.mjs   # 1, 3, 8 JPEGs -> PDFs with matching page count
```

## Configure

Edit `wrangler.jsonc` `vars`:

- `FREE_PDFS_PER_DAY` — free tier PDF limit per UTC day (default 3)
- `MAX_PAGES` — hard cap per PDF (default 8, a platform limit)
- `PRO_PRICE_STARS` — Stars price for the lifetime Pro unlock (default 100)

## Commands

| Command | What it does |
|---|---|
| `/start` | Welcome message |
| `/help` | Usage |
| `/status` | Pending pages, daily usage, Pro status |
| `/cancel` | Drop pending pages |
| `/done` | Build and send the PDF |
| `/buy` | Pay with Stars to unlock Pro |

## Limits

- **8 pages per PDF.** Platform limit, not a paywall. Even Pro users hit this.
- **20 MB per photo.** Telegram refuses larger files via `getFile`.
- **JPEG only.** Send as a photo, not a file. PNG would need decode + re-encode; JPEG embeds raw.

## License

MIT.
