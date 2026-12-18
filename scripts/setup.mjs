// Настройка: секреты Cloudflare из .dev.vars, вебхук Telegram, настройки бота.
// Запуск: node scripts/setup.mjs [адрес моста, https://…workers.dev]
// Адрес запоминается в .dev.vars как BRIDGE_URL; случайные строки для вебхука создаются сами.
import { randomBytes } from "node:crypto";
import { loadVars, saveVar, tg, wrangler } from "./lib.mjs";

let v = loadVars();
const base = (process.argv[2] ?? v.BRIDGE_URL ?? "").replace(/\/$/, "");
if (!/^https:\/\//.test(base)) throw new Error("укажите адрес моста: node scripts/setup.mjs https://b24-tg-bridge.<имя>.workers.dev");
saveVar("BRIDGE_URL", base);
for (const k of ["TG_WEBHOOK_SECRET", "TG_PATH_SECRET"]) {
  if (!v[k]) { saveVar(k, randomBytes(24).toString("hex")); console.log(`${k}: создан`); }
}
v = loadVars();
for (const k of ["TG_BOT_TOKEN", "TG_OWNER_ID"]) if (!v[k]) throw new Error(`заполните ${k} в .dev.vars`);

// BRIDGE_URL нужен только сценариям на этом компьютере — в секреты моста не кладём.
for (const [k, val] of Object.entries(v)) {
  if (!val || k === "BRIDGE_URL") continue;
  wrangler(["secret", "put", k], val);
  console.log(`секрет ${k}: записан`);
}
await tg(v.TG_BOT_TOKEN, "setMySettings", { has_topics_enabled: true, allows_users_to_create_topics: false, has_topic_sidebar: true });
await tg(v.TG_BOT_TOKEN, "setWebhook", {
  url: `${base}/tg/${v.TG_PATH_SECRET}`,
  secret_token: v.TG_WEBHOOK_SECRET,
  allowed_updates: ["message", "edited_message", "message_reaction"],
  max_connections: 10,
});
const info = await tg(v.TG_BOT_TOKEN, "getWebhookInfo");
console.log("вебхук Telegram:", info.url ? "установлен" : "нет", "| в очереди:", info.pending_update_count, "| ошибка:", info.last_error_message ?? "нет");
