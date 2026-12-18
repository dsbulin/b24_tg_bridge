// Чтение архива переписки.
// Запуск: node scripts/history.mjs [портал или название топика] [--from 2026-12-01] [--to 2026-12-31] [--search "слово"] [--limit 200]
// Время показывается в поясе из переменной окружения BRIDGE_TZ (по умолчанию Europe/Moscow).
import { d1, sqlLiteral as q } from "./lib.mjs";

const tz = process.env.BRIDGE_TZ || "Europe/Moscow";
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const target = args[0] && !args[0].startsWith("--") ? args[0] : undefined;
const where = [];
if (target) where.push(`(l.portal_key = ${q(target)} OR l.title = ${q(target)})`);
if (opt("--from")) where.push(`m.sent_at >= ${q(opt("--from"))}`);
if (opt("--to")) where.push(`m.sent_at <= ${q(opt("--to") + "T23:59:59")}`);
if (opt("--search")) where.push(`m.id IN (SELECT rowid FROM messages_fts WHERE messages_fts MATCH ${q(opt("--search"))})`);
const rows = d1(`SELECT l.title, m.sent_at, m.author_name, m.origin, m.text_plain, m.reply_to_b24, m.b24_message_id, m.files
  FROM messages m JOIN links l ON l.id = m.link_id ${where.length ? "WHERE " + where.join(" AND ") : ""}
  ORDER BY m.sent_at DESC, m.id DESC LIMIT ${Number(opt("--limit") ?? 200)}`).reverse();
for (const r of rows) {
  const files = r.files ? ` [файлов: ${JSON.parse(r.files).length}]` : "";
  const reply = r.reply_to_b24 ? ` (ответ на ${r.reply_to_b24})` : "";
  const t = new Date(r.sent_at).toLocaleString("ru-RU", { timeZone: tz, dateStyle: "short", timeStyle: "short" });
  console.log(`[${r.title}] ${t} ${r.author_name}${r.origin === "tg" ? " (из Telegram)" : ""}${reply}: ${r.text_plain}${files}`);
}
if (!rows.length) console.log("ничего не найдено");
