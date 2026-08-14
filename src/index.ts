// PDFStack fetch handler. Single switch, no router. Slow work runs in
// ctx.waitUntil so the webhook returns 200 fast — Telegram retries any
// non-200, which would duplicate PDFs.

import { buildPdf } from "./pdf";
import { canBuild, grantPro, isPro, recordPdf, todayCount } from "./quota";
import {
  answerPreCheckoutQuery,
  downloadFile,
  getFile,
  refundStarPayment,
  sendDocument,
  sendInvoice,
  sendMessage,
} from "./telegram";

export interface Env {
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  DB: D1Database;
  FREE_PDFS_PER_DAY: number;
  MAX_PAGES: number;
  PRO_PRICE_STARS: number;
}

const MAX_FILE_BYTES = 20 * 1024 * 1024;

const HELP_TEXT =
  "Send photos one at a time, then send /done to get a PDF. " +
  "Max 8 pages per PDF. JPEG only (send as a photo, not a file). " +
  "Commands: /start /done /cancel /status /help /buy";

const BUY_TEXT = "One-off unlock, unlimited PDFs for life.";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method !== "POST") return new Response("ok", { status: 200 });

    const headerToken = request.headers.get("X-Telegram-Bot-Api-Secret-Token");
    if (!headerToken || headerToken !== env.WEBHOOK_SECRET) {
      return new Response("forbidden", { status: 403 });
    }

    let update: any;
    try {
      update = await request.json();
    } catch {
      return new Response("bad json", { status: 400 });
    }

    const update_id = update.update_id;
    if (typeof update_id === "number") {
      const dedupe = await env.DB.prepare(
        "INSERT OR IGNORE INTO updates (update_id) VALUES (?)",
      )
        .bind(update_id)
        .run();
      if (dedupe.meta.changes === 0) return new Response("dup", { status: 200 });
    }

    ctx.waitUntil(route(update, env, ctx));
    return new Response("ok", { status: 200 });
  },
};

async function route(update: any, env: Env, ctx: ExecutionContext): Promise<void> {
  if (update.pre_checkout_query) {
    await answerPreCheckoutQuery(env.BOT_TOKEN, update.pre_checkout_query.id, true);
    return;
  }

  if (update.message?.successful_payment) {
    await onSuccessfulPayment(update.message, env);
    return;
  }

  const msg = update.message;
  if (!msg) return;

  const chat_id: number = msg.chat.id;
  const text: string = (msg.text || "").trim();

  if (text.startsWith("/")) {
    await handleCommand(text, msg, env, ctx);
    return;
  }

  if (msg.photo) {
    await onPhoto(msg, chat_id, env);
    return;
  }

  if (msg.document) {
    await onDocument(msg, chat_id, env);
    return;
  }

  if (msg.successful_payment === undefined && !text) {
    await sendMessage(env.BOT_TOKEN, chat_id, HELP_TEXT);
  }
}

async function handleCommand(
  text: string,
  msg: any,
  env: Env,
  ctx: ExecutionContext,
): Promise<void> {
  const chat_id: number = msg.chat.id;
  const first = text.split(/\s+/)[0];
  if (!first) return;
  const cmd = (first.split("@")[0] ?? first).toLowerCase();

  switch (cmd) {
    case "/start":
      await sendMessage(
        env.BOT_TOKEN,
        chat_id,
        "Welcome. Send photos, then /done. " + HELP_TEXT,
      );
      return;
    case "/help":
      await sendMessage(env.BOT_TOKEN, chat_id, HELP_TEXT);
      return;
    case "/cancel":
      await env.DB.prepare("DELETE FROM pending_pages WHERE chat_id = ?")
        .bind(chat_id)
        .run();
      await sendMessage(env.BOT_TOKEN, chat_id, "Cleared your pending pages.");
      return;
    case "/status": {
      const pending = await env.DB.prepare(
        "SELECT COUNT(*) as n FROM pending_pages WHERE chat_id = ?",
      )
        .bind(chat_id)
        .first<{ n: number }>();
      const used = await todayCount(env, chat_id);
      const pro = await isPro(env, chat_id);
      await sendMessage(
        env.BOT_TOKEN,
        chat_id,
        `Pending pages: ${pending?.n ?? 0}. ` +
          `Used today: ${used}/${env.FREE_PDFS_PER_DAY}. ` +
          `Pro: ${pro ? "yes" : "no"}.`,
      );
      return;
    }
    case "/buy":
      await sendInvoice(env.BOT_TOKEN, {
        chat_id,
        title: "PDFStack Pro",
        description: BUY_TEXT,
        payload: `pro:${chat_id}`,
        currency: "XTR",
        prices: [{ label: "Pro", amount: env.PRO_PRICE_STARS }],
      });
      return;
    case "/done":
      ctx.waitUntil(assembleAndSend(chat_id, env));
      return;
    default:
      await sendMessage(env.BOT_TOKEN, chat_id, "Unknown command. /help for the list.");
  }
}

async function onPhoto(msg: any, chat_id: number, env: Env): Promise<void> {
  const photos: Array<{ file_id: string; file_size?: number }> = msg.photo;
  const last = photos[photos.length - 1];
  if (!last) return;
  await tryStore(chat_id, last.file_id, last.file_size, env);
}

async function onDocument(msg: any, chat_id: number, env: Env): Promise<void> {
  const doc = msg.document;
  if (!doc) return;
  const mime: string = doc.mime_type || "";
  if (mime !== "image/jpeg") {
    await sendMessage(
      env.BOT_TOKEN,
      chat_id,
      "JPEG only. Re-send as a photo (not a file) so Telegram compresses it.",
    );
    return;
  }
  await tryStore(chat_id, doc.file_id, doc.file_size, env);
}

async function tryStore(
  chat_id: number,
  file_id: string,
  file_size: number | undefined,
  env: Env,
): Promise<void> {
  if (file_size && file_size > MAX_FILE_BYTES) {
    await sendMessage(
      env.BOT_TOKEN,
      chat_id,
      "That file is over 20 MB. Send a smaller photo.",
    );
    return;
  }
  const count = await env.DB.prepare(
    "SELECT COUNT(*) as n FROM pending_pages WHERE chat_id = ?",
  )
    .bind(chat_id)
    .first<{ n: number }>();
  if ((count?.n ?? 0) >= env.MAX_PAGES) {
    await sendMessage(
      env.BOT_TOKEN,
      chat_id,
      `Max ${env.MAX_PAGES} pages. Send /done first, or /cancel to start over.`,
    );
    return;
  }
  const next = await env.DB.prepare(
    "SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM pending_pages WHERE chat_id = ?",
  )
    .bind(chat_id)
    .first<{ seq: number }>();
  await env.DB.prepare(
    "INSERT INTO pending_pages (chat_id, seq, file_id) VALUES (?, ?, ?)",
  )
    .bind(chat_id, next?.seq ?? 1, file_id)
    .run();
}

async function assembleAndSend(chat_id: number, env: Env): Promise<void> {
  const rows = await env.DB.prepare(
    "SELECT file_id FROM pending_pages WHERE chat_id = ? ORDER BY seq ASC",
  )
    .bind(chat_id)
    .all<{ file_id: string }>();
  const ids = (rows.results ?? []).map((r) => r.file_id);

  const check = await canBuild(env, chat_id, ids.length);
  if (!check.ok) {
    await sendMessage(env.BOT_TOKEN, chat_id, check.reason);
    return;
  }

  try {
    const jpegs: ArrayBuffer[] = [];
    for (const id of ids) {
      const ref = await getFile(env.BOT_TOKEN, id);
      if (!ref.file_path) throw new Error("Telegram returned no file_path");
      const bytes = await downloadFile(env.BOT_TOKEN, ref.file_path);
      if (bytes.byteLength > MAX_FILE_BYTES) {
        throw new Error("Photo exceeds 20 MB after download");
      }
      jpegs.push(bytes);
    }
    const pdfBytes = await buildPdf(jpegs);
    const filename = `pdfstack-${new Date().toISOString().slice(0, 10)}.pdf`;
    await sendDocument(env.BOT_TOKEN, chat_id, filename, pdfBytes);
    await recordPdf(env, chat_id);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "PDF build failed";
    await sendMessage(env.BOT_TOKEN, chat_id, `Could not build PDF: ${msg}`);
  } finally {
    await env.DB.prepare("DELETE FROM pending_pages WHERE chat_id = ?")
      .bind(chat_id)
      .run();
  }
}

async function onSuccessfulPayment(msg: any, env: Env): Promise<void> {
  const chat_id: number = msg.chat.id;
  const payment = msg.successful_payment;
  if (!payment) return;
  const charge_id: string = payment.telegram_payment_charge_id;
  if (!charge_id) return;

  const existing = await env.DB.prepare(
    "SELECT chat_id FROM users WHERE chat_id = ? AND charge_id = ?",
  )
    .bind(chat_id, charge_id)
    .first();
  if (existing) return;

  await grantPro(env, chat_id, charge_id);
  await sendMessage(env.BOT_TOKEN, chat_id, "Pro unlocked. Unlimited PDFs, no ads.");
}
