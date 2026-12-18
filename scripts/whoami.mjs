// Узнать свой id в Telegram: напишите боту /start, затем запустите этот сценарий.
// Запуск: node scripts/whoami.mjs
// Работает до scripts/setup.mjs: после установки вебхука Telegram не отдаёт обновления опросом.
import { loadVars, tg } from "./lib.mjs";

const v = loadVars();
if (!v.TG_BOT_TOKEN) throw new Error("заполните TG_BOT_TOKEN в .dev.vars");
const updates = await tg(v.TG_BOT_TOKEN, "getUpdates", { allowed_updates: ["message"] });
const people = new Map();
for (const u of updates) {
  const from = u.message?.from;
  if (from && u.message.chat?.type === "private") people.set(from.id, [from.first_name, from.last_name].filter(Boolean).join(" "));
}
if (!people.size) console.log("боту никто не писал: откройте его в Telegram, нажмите «Запустить» и повторите");
for (const [id, name] of people) console.log(`${id} — ${name}`);
if (people.size === 1) console.log("впишите это число в .dev.vars как TG_OWNER_ID");
if (people.size > 1) console.log("боту писали несколько человек: впишите в TG_OWNER_ID свой id");
