// Обращения к Битрикс24 (входящий вебхук владельца) и к Telegram Bot API.

export interface Env {
  DB: D1Database;
  RUNNER: DurableObjectNamespace<import("./runner").PortalRunner>;
  TG_BOT_TOKEN: string;
  TG_OWNER_ID: string;
  TG_WEBHOOK_SECRET: string;
  TG_PATH_SECRET: string;
  [secret: string]: unknown;
}

// Ошибка, после которой действие надо повторить позже (пределы, сбой сети).
export class RetryLater extends Error {
  constructor(message: string, public delayMs = 10_000) {
    super(message);
  }
}

export function webhookSecretName(portalKey: string): string {
  return `B24_${portalKey.toUpperCase().replace(/-/g, "_")}_WEBHOOK`;
}

export function portalWebhook(env: Env, portalKey: string): string {
  const url = env[webhookSecretName(portalKey)];
  if (typeof url !== "string" || !url) throw new Error(`нет секрета ${webhookSecretName(portalKey)}`);
  return url.endsWith("/") ? url : url + "/";
}

export async function b24<T = any>(webhook: string, method: string, params: Record<string, unknown> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${webhook}${method}.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  } catch (e) {
    throw new RetryLater(`Битрикс24 ${method}: сеть: ${String(e)}`);
  }
  const text = await res.text();
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    throw new RetryLater(`Битрикс24 ${method}: HTTP ${res.status}, ответ не JSON`);
  }
  if (body.error) {
    const code = String(body.error);
    if (code === "QUERY_LIMIT_EXCEEDED" || code === "OPERATION_TIME_LIMIT" || res.status >= 500) {
      throw new RetryLater(`Битрикс24 ${method}: ${code}`, 30_000);
    }
    throw new Error(`Битрикс24 ${method}: ${code} ${body.error_description ?? ""}`.trim());
  }
  return body.result as T;
}

export class TgError extends Error {
  constructor(message: string, public description: string) {
    super(message);
  }
}

export async function tg<T = any>(env: Env, method: string, params: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  } catch (e) {
    throw new RetryLater(`Telegram ${method}: сеть: ${String(e)}`);
  }
  const body: any = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
  if (body.ok) return body.result as T;
  if (res.status === 429) {
    throw new RetryLater(`Telegram ${method}: 429`, ((body.parameters?.retry_after ?? 5) + 1) * 1000);
  }
  if (res.status >= 500) throw new RetryLater(`Telegram ${method}: HTTP ${res.status}`);
  throw new TgError(`Telegram ${method}: ${body.description}`, String(body.description ?? ""));
}

// Отправка с файлами (multipart). Ошибки — как у tg().
export async function tgForm<T = any>(env: Env, method: string, form: FormData): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`, { method: "POST", body: form });
  } catch (e) {
    throw new RetryLater(`Telegram ${method}: сеть: ${String(e)}`);
  }
  const body: any = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
  if (body.ok) return body.result as T;
  if (res.status === 429) throw new RetryLater(`Telegram ${method}: 429`, ((body.parameters?.retry_after ?? 5) + 1) * 1000);
  if (res.status >= 500) throw new RetryLater(`Telegram ${method}: HTTP ${res.status}`);
  throw new TgError(`Telegram ${method}: ${body.description}`, String(body.description ?? ""));
}

export async function download(url: string, what: string): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch (e) {
    throw new RetryLater(`${what}: сеть: ${String(e)}`);
  }
  if (!res.ok) {
    if (res.status >= 500) throw new RetryLater(`${what}: HTTP ${res.status}`);
    throw new Error(`${what}: HTTP ${res.status}`);
  }
  return await res.blob();
}

export function portalMessageUrl(domain: string, chatId: number, messageId?: number): string {
  const base = `https://${domain}/online/?IM_DIALOG=chat${chatId}`;
  return messageId ? `${base}&IM_MESSAGE=${messageId}` : base;
}
