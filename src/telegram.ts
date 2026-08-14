// Telegram Bot API wrapper. Only the calls PDFStack uses. Returns parsed JSON
// or throws with a readable message — never a stack trace reaches the user.

const BASE = "https://api.telegram.org";

export type TgUpdate = Record<string, any>;

export interface TgResponse<T = any> {
  ok: boolean;
  result?: T;
  description?: string;
}

async function call<T = any>(
  token: string,
  method: string,
  body: Record<string, any>,
  isFormData = false,
): Promise<T> {
  const url = `${BASE}/bot${token}/${method}`;
  const init: RequestInit = { method: "POST" };
  if (isFormData) {
    const form = new FormData();
    for (const [k, v] of Object.entries(body)) {
      if (v instanceof Blob) form.append(k, v, (body as any)._filename);
      else form.append(k, String(v));
    }
    init.body = form;
  } else {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(url, init);
  const json = (await res.json()) as TgResponse<T>;
  if (!json.ok) {
    throw new Error(`Telegram ${method} failed: ${json.description ?? res.status}`);
  }
  return json.result as T;
}

export async function sendMessage(
  token: string,
  chat_id: number,
  text: string,
  opts: { reply_to_message_id?: number } = {},
): Promise<any> {
  return call(token, "sendMessage", {
    chat_id,
    text,
    disable_web_page_preview: true,
    ...opts,
  });
}

export async function answerPreCheckoutQuery(
  token: string,
  pre_checkout_query_id: string,
  ok: boolean,
  error_message?: string,
): Promise<boolean> {
  return call(token, "answerPreCheckoutQuery", {
    pre_checkout_query_id,
    ok,
    error_message: ok ? undefined : error_message,
  });
}

export interface InvoicePayload {
  chat_id: number;
  title: string;
  description: string;
  payload: string;
  currency: "XTR";
  prices: Array<{ label: string; amount: number }>;
}

export async function sendInvoice(token: string, inv: InvoicePayload): Promise<any> {
  return call(token, "sendInvoice", {
    provider_token: "",
    ...inv,
  });
}

export async function refundStarPayment(
  token: string,
  user_id: number,
  telegram_payment_charge_id: string,
): Promise<boolean> {
  return call(token, "refundStarPayment", {
    user_id,
    telegram_payment_charge_id,
  });
}

export interface FileRef {
  file_id: string;
  file_path?: string;
  file_size?: number;
}

export async function getFile(token: string, file_id: string): Promise<FileRef> {
  return call<FileRef>(token, "getFile", { file_id });
}

export async function downloadFile(token: string, file_path: string): Promise<ArrayBuffer> {
  const url = `${BASE}/file/bot${token}/${file_path}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Telegram file download failed: ${res.status}`);
  return res.arrayBuffer();
}

export async function sendDocument(
  token: string,
  chat_id: number,
  filename: string,
  bytes: ArrayBuffer,
  caption?: string,
): Promise<any> {
  const blob = new Blob([bytes], { type: "application/pdf" });
  const form = new FormData();
  form.append("chat_id", String(chat_id));
  form.append("document", blob, filename);
  if (caption) form.append("caption", caption);
  const url = `${BASE}/bot${token}/sendDocument`;
  const res = await fetch(url, { method: "POST", body: form });
  const json = (await res.json()) as TgResponse;
  if (!json.ok) {
    throw new Error(`Telegram sendDocument failed: ${json.description ?? res.status}`);
  }
  return json.result;
}
