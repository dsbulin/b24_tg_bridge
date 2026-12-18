// Общее для сценариев: ключи из .dev.vars, вызовы Битрикс24 и Telegram, запросы к D1.
// Значения ключей не печатаются.
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const VARS_FILE = join(ROOT, ".dev.vars");

export function loadVars() {
  if (!existsSync(VARS_FILE)) throw new Error("нет файла .dev.vars: скопируйте dev.vars.example в .dev.vars и заполните");
  const vars = {};
  for (const line of readFileSync(VARS_FILE, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) vars[m[1]] = m[2].trim();
  }
  return vars;
}

// Записать значение в .dev.vars: заменить строку с этим именем или дописать новую.
export function saveVar(name, value) {
  const lines = readFileSync(VARS_FILE, "utf8").split("\n");
  const i = lines.findIndex((l) => l.startsWith(name + "="));
  if (i >= 0) lines[i] = `${name}=${value}`;
  else lines.splice(lines.at(-1) === "" ? lines.length - 1 : lines.length, 0, `${name}=${value}`);
  writeFileSync(VARS_FILE, lines.join("\n"));
  chmodSync(VARS_FILE, 0o600);
}

// Адрес развёрнутого моста: его записывает scripts/setup.mjs.
export function bridgeUrl(vars) {
  if (!vars.BRIDGE_URL) throw new Error("нет BRIDGE_URL в .dev.vars: сначала node scripts/setup.mjs <адрес моста>");
  return vars.BRIDGE_URL.replace(/\/$/, "");
}

export function webhookName(portalKey) {
  return `B24_${portalKey.toUpperCase().replace(/-/g, "_")}_WEBHOOK`;
}

export async function b24(webhook, method, params = {}) {
  const url = (webhook.endsWith("/") ? webhook : webhook + "/") + method + ".json";
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params) });
  const body = await res.json();
  if (body.error) throw new Error(`Битрикс24 ${method}: ${body.error} ${body.error_description ?? ""}`);
  return body.result;
}

export async function tg(token, method, params = {}) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params),
  });
  const body = await res.json();
  if (!body.ok) throw new Error(`Telegram ${method}: ${body.description}`);
  return body.result;
}

// Вызов Telegram с файлом: files — { имя поля: { path, type } }, на файл ссылаются как attach://<имя поля>.
export async function tgUpload(token, method, params, files) {
  const form = new FormData();
  for (const [k, val] of Object.entries(params)) form.set(k, typeof val === "string" ? val : JSON.stringify(val));
  for (const [k, f] of Object.entries(files)) form.set(k, new Blob([readFileSync(f.path)], { type: f.type }), k);
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", body: form });
  const body = await res.json();
  if (!body.ok) throw new Error(`Telegram ${method}: ${body.description}`);
  return body.result;
}

// Запрос к боевой базе. Параметры подставляются как литералы SQL с экранированием.
export function sqlLiteral(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return String(v);
  return "'" + String(v).replace(/'/g, "''") + "'";
}

export function d1(sql) {
  const r = spawnSync("npx", ["wrangler", "d1", "execute", "b24-tg-bridge", "--remote", "--json", "--command", sql], {
    cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`D1: ${r.stderr || r.stdout}`);
  const out = JSON.parse(r.stdout);
  return out.flatMap((x) => x.results ?? []);
}

export function wrangler(args, input) {
  const r = spawnSync("npx", ["wrangler", ...args], { cwd: ROOT, encoding: "utf8", input });
  if (r.status !== 0) throw new Error(`wrangler ${args[0]}: ${(r.stderr || r.stdout).slice(-500)}`);
  return r.stdout;
}
