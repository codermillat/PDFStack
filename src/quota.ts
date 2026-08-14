// Quota and pro-tier gating. Free tier is metered per UTC day. Pro is granted
// on successful Stars payment and is currently indefinite (no subscription in
// v1). The sponsor-channel gate is an optional ad slot kept here for the
// operator's upgrade path.

export interface QuotaEnv {
  DB: D1Database;
  FREE_PDFS_PER_DAY: number;
  MAX_PAGES: number;
  SPONSOR_CHAT_ID?: string;
}

export function utcDay(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export async function isPro(env: QuotaEnv, chat_id: number): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT is_pro, pro_until FROM users WHERE chat_id = ?",
  )
    .bind(chat_id)
    .first<{ is_pro: number; pro_until: number | null }>();
  if (!row || !row.is_pro) return false;
  if (row.pro_until && row.pro_until < Math.floor(Date.now() / 1000)) return false;
  return true;
}

export async function todayCount(env: QuotaEnv, chat_id: number): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT pdf_count FROM usage WHERE chat_id = ? AND day = ?",
  )
    .bind(chat_id, utcDay())
    .first<{ pdf_count: number }>();
  return row?.pdf_count ?? 0;
}

export async function recordPdf(env: QuotaEnv, chat_id: number): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO usage (chat_id, day, pdf_count) VALUES (?, ?, 1) " +
      "ON CONFLICT(chat_id, day) DO UPDATE SET pdf_count = pdf_count + 1",
  )
    .bind(chat_id, utcDay())
    .run();
}

export async function canBuild(
  env: QuotaEnv,
  chat_id: number,
  pending: number,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (pending < 1) return { ok: false, reason: "No photos to assemble. Send some photos first." };
  if (pending > env.MAX_PAGES) {
    return {
      ok: false,
      reason: `Max ${env.MAX_PAGES} pages per PDF. This is a platform limit, not a paywall.`,
    };
  }
  if (await isPro(env, chat_id)) return { ok: true };
  const used = await todayCount(env, chat_id);
  if (used >= env.FREE_PDFS_PER_DAY) {
    return {
      ok: false,
      reason: `Free limit is ${env.FREE_PDFS_PER_DAY} PDFs per day. Tap /buy to continue.`,
    };
  }
  return { ok: true };
}

export async function grantPro(
  env: QuotaEnv,
  chat_id: number,
  charge_id: string,
): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO users (chat_id, is_pro, charge_id) VALUES (?, 1, ?) " +
      "ON CONFLICT(chat_id) DO UPDATE SET is_pro = 1, charge_id = excluded.charge_id",
  )
    .bind(chat_id, charge_id)
    .run();
}

// ponytail: optional sponsor gate. Returns true if no sponsor is configured or
// the user is a member. Upgrade path: re-enable by setting SPONSOR_CHAT_ID and
// calling getChatMember in routing.
export async function sponsorOk(_env: QuotaEnv, _chat_id: number): Promise<boolean> {
  return true;
}
