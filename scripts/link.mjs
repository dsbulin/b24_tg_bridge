// Привязка чата портала к топику. Название топика задаёт владелец — из чата не берётся.
// Запуск: node scripts/link.mjs <портал> <id чата> "<название топика>" [--thread <id существующего топика>]
// Портал: ключ, который вы придумали (acme, acme-kz); вебхук — B24_<КЛЮЧ>_WEBHOOK в .dev.vars.
import { b24, bridgeUrl, d1, loadVars, sqlLiteral as q, tg, webhookName } from "./lib.mjs";

const [portalKey, chatArg, title, flag, threadArg] = process.argv.slice(2);
if (!portalKey || !chatArg || !title) throw new Error('node scripts/link.mjs <портал> <id чата> "<название>" [--thread <id>]');
const chatId = Number(String(chatArg).replace(/^chat/, ""));
const v = loadVars();
const webhook = v[webhookName(portalKey)];
if (!webhook) throw new Error(`нет ключа ${webhookName(portalKey)} в .dev.vars`);
const bridge = bridgeUrl(v);
const domain = new URL(webhook).host;

const me = await b24(webhook, "profile");
const ownerName = [me.LAST_NAME, me.NAME].filter(Boolean).join(" ");
const users = await b24(webhook, "im.chat.user.list", { CHAT_ID: chatId });
if (!users.map(Number).includes(Number(me.ID))) throw new Error(`владелец вебхука (${ownerName}) не участник чата ${chatId}`);
const folder = await b24(webhook, "im.disk.folder.get", { CHAT_ID: chatId });
await b24(webhook, "im.v2.Event.subscribe");

let thread = flag === "--thread" ? Number(threadArg) : undefined;
if (thread) await tg(v.TG_BOT_TOKEN, "editForumTopic", { chat_id: Number(v.TG_OWNER_ID), message_thread_id: thread, name: title });
else thread = (await tg(v.TG_BOT_TOKEN, "createForumTopic", { chat_id: Number(v.TG_OWNER_ID), name: title })).message_thread_id;

d1(`INSERT INTO portals (key, domain, owner_user_id, owner_name) VALUES (${q(portalKey)}, ${q(domain)}, ${Number(me.ID)}, ${q(ownerName)})
    ON CONFLICT(key) DO UPDATE SET domain = excluded.domain, owner_user_id = excluded.owner_user_id, owner_name = excluded.owner_name, enabled = 1`);
d1(`INSERT INTO links (portal_key, b24_chat_id, b24_disk_folder_id, tg_thread_id, title) VALUES
    (${q(portalKey)}, ${chatId}, ${Number(folder.ID)}, ${thread}, ${q(title)})
    ON CONFLICT(portal_key, b24_chat_id) DO UPDATE SET tg_thread_id = excluded.tg_thread_id, title = excluded.title, enabled = 1`);
const kick = await fetch(`${bridge}/kick/${v.TG_PATH_SECRET}`, { method: "POST", headers: { "X-Bridge-Secret": v.TG_WEBHOOK_SECRET } });
console.log("запуск исполнителей:", kick.status, await kick.text());
console.log(`привязан: ${portalKey} chat${chatId} → топик «${title}» (${thread})`);
