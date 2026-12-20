// Команда /chat в меню бота и приём нажатий кнопок. Описание и картинку бота не трогает,
// поэтому безопасно для уже работающего бота. Запуск: node scripts/commands.mjs
import { loadVars, tg } from "./lib.mjs";

const v = loadVars();
await tg(v.TG_BOT_TOKEN, "setMyCommands", {
  commands: [{ command: "chat", description: "Участники чата портала — для упоминаний" }],
  scope: { type: "chat", chat_id: Number(v.TG_OWNER_ID) },
});
console.log("команда /chat: зарегистрирована (только в вашей личке с ботом)");

// Вебхук тот же, добавляются только нажатия кнопок (callback_query).
const before = await tg(v.TG_BOT_TOKEN, "getWebhookInfo");
if (!before.url) throw new Error("вебхук не установлен — сначала node scripts/setup.mjs");
await tg(v.TG_BOT_TOKEN, "setWebhook", {
  url: before.url,
  secret_token: v.TG_WEBHOOK_SECRET,
  allowed_updates: ["message", "edited_message", "message_reaction", "callback_query"],
  max_connections: 10,
});
const info = await tg(v.TG_BOT_TOKEN, "getWebhookInfo");
console.log("вебхук:", info.url === before.url ? "тот же адрес" : "АДРЕС ИЗМЕНИЛСЯ", "| обновления:", (info.allowed_updates ?? []).join(", "),
  "| ошибка:", info.last_error_message ?? "нет");
