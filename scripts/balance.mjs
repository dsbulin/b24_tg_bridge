// Баланс внешних кабинетов: мост раз в час проверяет его и предупреждает в чате портала.
// Запуск: node scripts/balance.mjs add <портал> <id чата> smsru   — подключить и сразу проверить
//         node scripts/balance.mjs off <портал> <id чата> smsru   — перестать проверять
//         node scripts/balance.mjs status                         — что подключено
// Ключ кабинета — SMSRU_<ПОРТАЛ>_KEY в .dev.vars. Чат должен быть привязан (scripts/link.mjs).
import { bridgeUrl, d1, loadVars, sqlLiteral as q, wrangler } from "./lib.mjs";

const PREFIX = { smsru: "SMSRU" };
const [cmd, portalKey, chatArg, provider] = process.argv.slice(2);

if (cmd === "status") {
  const rows = d1(`SELECT l.title, b.provider, b.enabled, b.level, b.balance, b.checked_at, b.fails
    FROM balances b JOIN links l ON l.id = b.link_id ORDER BY b.id`);
  for (const r of rows) {
    console.log(`«${r.title}» ${r.provider}: ${r.enabled ? "включено" : "выключено"}, баланс ${r.balance ?? "ещё не проверен"}, ` +
      `предупреждение ${r.level} из 3, проверен ${r.checked_at ? r.checked_at + " UTC" : "—"}, ошибок подряд ${r.fails}`);
  }
  if (!rows.length) console.log("ничего не подключено");
} else if (cmd === "add" || cmd === "off") {
  if (!portalKey || !chatArg || !PREFIX[provider]) throw new Error("node scripts/balance.mjs add|off <портал> <id чата> smsru");
  const chatId = Number(String(chatArg).replace(/^chat/, ""));
  const [link] = d1(`SELECT id, title FROM links WHERE portal_key = ${q(portalKey)} AND b24_chat_id = ${chatId} AND enabled = 1`);
  if (!link) throw new Error(`чат ${chatId} портала ${portalKey} не привязан`);
  if (cmd === "off") {
    d1(`UPDATE balances SET enabled = 0 WHERE link_id = ${link.id} AND provider = ${q(provider)}`);
    console.log(`«${link.title}»: ${provider} больше не проверяется`);
  } else {
    const v = loadVars();
    const name = `${PREFIX[provider]}_${portalKey.toUpperCase().replace(/-/g, "_")}_KEY`;
    if (!v[name]) throw new Error(`нет ключа ${name} в .dev.vars`);
    wrangler(["secret", "put", name], v[name]);
    d1(`INSERT INTO balances (link_id, provider, secret_name) VALUES (${link.id}, ${q(provider)}, ${q(name)})
        ON CONFLICT(link_id, provider) DO UPDATE SET secret_name = excluded.secret_name, enabled = 1, fails = 0`);
    const res = await fetch(`${bridgeUrl(v)}/kick/${v.TG_PATH_SECRET}?balance=${portalKey}`, {
      method: "POST", headers: { "X-Bridge-Secret": v.TG_WEBHOOK_SECRET } });
    console.log(`«${link.title}»: ${provider} подключён, проверка запущена (${res.status}). Итог: node scripts/balance.mjs status`);
  }
} else {
  throw new Error("node scripts/balance.mjs add|off|status");
}
