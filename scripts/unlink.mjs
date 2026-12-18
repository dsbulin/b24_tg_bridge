// Отвязка: топик получает пометку, сообщения перестают ходить. Архив остаётся.
// Запуск: node scripts/unlink.mjs <портал> <id чата>
import { d1, loadVars, sqlLiteral as q, tg } from "./lib.mjs";

const [portalKey, chatArg] = process.argv.slice(2);
const chatId = Number(String(chatArg).replace(/^chat/, ""));
const v = loadVars();
const [link] = d1(`SELECT tg_thread_id, title FROM links WHERE portal_key = ${q(portalKey)} AND b24_chat_id = ${chatId}`);
if (!link) throw new Error("привязки нет");
d1(`UPDATE links SET enabled = 0 WHERE portal_key = ${q(portalKey)} AND b24_chat_id = ${chatId}`);
await tg(v.TG_BOT_TOKEN, "editForumTopic", { chat_id: Number(v.TG_OWNER_ID), message_thread_id: link.tg_thread_id, name: `${link.title} (отключён)`.slice(0, 128) });
console.log(`отвязан: ${portalKey} chat${chatId}`);
