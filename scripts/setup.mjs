// Настройка: секреты Cloudflare из .dev.vars, вебхук Telegram, настройки и оформление бота.
// Запуск: node scripts/setup.mjs [адрес моста, https://…workers.dev]
// Адрес запоминается в .dev.vars как BRIDGE_URL; случайные строки для вебхука создаются сами.
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { loadVars, ROOT, saveVar, tg, tgUpload, wrangler } from "./lib.mjs";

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
// Настройки бота: топики в личном чате включены, всё остальное — по минимуму.
// Мост работает только в личном чате с владельцем, поэтому группы, каналы, инлайн и прочее боту не нужны.
await tg(v.TG_BOT_TOKEN, "setMySettings", {
  has_topics_enabled: true, allows_users_to_create_topics: false, has_topic_sidebar: true,
  can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false,
  can_connect_to_business: false, can_manage_bots: false, supports_guest_queries: false, can_communicate_with_bots: false,
});
console.log("настройки бота: топики включены, группы и инлайн выключены");

// Оформление: описание, права по умолчанию, картинка. Сбой здесь установку не останавливает.
const dress = async (what, fn) => { try { await fn(); console.log(`${what}: готово`); } catch (e) { console.log(`${what}: не получилось — ${e.message}`); } };
await dress("права администратора по умолчанию (нет)", async () => {
  await tg(v.TG_BOT_TOKEN, "setMyDefaultAdministratorRights", {});
  await tg(v.TG_BOT_TOKEN, "setMyDefaultAdministratorRights", { for_channels: true });
});
await dress("описание бота", async () => {
  await tg(v.TG_BOT_TOKEN, "setMyShortDescription", { short_description: "Личный мост чатов Битрикс24 ↔ Telegram. Отвечает только владельцу." });
  await tg(v.TG_BOT_TOKEN, "setMyDescription", { description: "Мост чатов Битрикс24 ↔ Telegram. Каждый чат портала — отдельный топик. Бот личный: отвечает только своему владельцу." });
  await tg(v.TG_BOT_TOKEN, "setMyCommands", {
    commands: [{ command: "chat", description: "Участники чата портала — для упоминаний" }],
    scope: { type: "chat", chat_id: Number(v.TG_OWNER_ID) },
  });
});
await dress("картинка бота", () =>
  tgUpload(v.TG_BOT_TOKEN, "setMyProfilePhoto", { photo: { type: "static", photo: "attach://avatar" } }, { avatar: { path: join(ROOT, "assets", "avatar.jpg"), type: "image/jpeg" } }));
await tg(v.TG_BOT_TOKEN, "setWebhook", {
  url: `${base}/tg/${v.TG_PATH_SECRET}`,
  secret_token: v.TG_WEBHOOK_SECRET,
  allowed_updates: ["message", "edited_message", "message_reaction", "callback_query"],
  max_connections: 10,
});
const info = await tg(v.TG_BOT_TOKEN, "getWebhookInfo");
console.log("вебхук Telegram:", info.url ? "установлен" : "нет", "| в очереди:", info.pending_update_count, "| ошибка:", info.last_error_message ?? "нет");
console.log("");
console.log("Остался один шаг руками — закрыть бота от посторонних в @BotFather:");
console.log("  настройки бота → раздел Access → включить «Restrict bot usage», в «Allowed users» оставить только себя.");
console.log("Подробно: docs/BOT.md");
