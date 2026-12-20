// Перевод разметки: BB-коды Битрикс24 ↔ HTML Telegram / entities Telegram.
// Чистые функции, без обращений наружу — их проверяют тесты в test/markup.test.ts.

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, "&quot;");
}

// Теги, которые снимаются, а текст внутри остаётся.
const DROP_TAGS = ["size", "color", "font", "send", "put", "call", "context", "left", "right", "center", "justify", "list", "\\*"];

// BB-код портала → HTML для parse_mode=HTML. Непарные теги Telegram отвергнет —
// для этого случая у отправителя есть запасной путь: обычный текст через bbToPlain.
export function bbToHtml(bb: string): string {
  let s = escapeHtml(bb.replace(/\r\n/g, "\n"));

  // [code] — до остальных правил, внутри ничего не трогаем.
  const codes: string[] = [];
  s = s.replace(/\[code\]([\s\S]*?)\[\/code\]/gi, (_m, body: string) => {
    const html = body.includes("\n") ? `<pre>${body.replace(/^\n|\n$/g, "")}</pre>` : `<code>${body}</code>`;
    codes.push(html);
    return `\u0000${codes.length - 1}\u0000`;
  });

  s = s
    .replace(/\[br\]/gi, "\n")
    .replace(/\[(b|i|u|s)\]/gi, (_m, t: string) => `<${t.toLowerCase()}>`)
    .replace(/\[\/(b|i|u|s)\]/gi, (_m, t: string) => `</${t.toLowerCase()}>`)
    .replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, (_m, href: string, text: string) =>
      safeHref(unescapeHtml(href)) ? `<a href="${escapeAttr(unescapeHtml(href))}">${text}</a>` : `${text} (${href})`)
    .replace(/\[url\]([\s\S]*?)\[\/url\]/gi, (_m, href: string) =>
      safeHref(unescapeHtml(href)) ? `<a href="${escapeAttr(unescapeHtml(href))}">${href}</a>` : href)
    .replace(/\[user=all[^\]]*\]([\s\S]*?)\[\/user\]/gi, "<code>@все</code>")
    .replace(/\[user=all[^\]]*\]/gi, "<code>@все</code>")
    // Упоминание — моноширинная метка «@Имя [id]»: в Telegram нажатие копирует её,
    // а вставленная в ответ метка снова становится упоминанием (mentionsToBb).
    .replace(/\[user=(\d+)[^\]]*\]([\s\S]*?)\[\/user\]/gi, (_m, id: string, name: string) =>
      `<code>${mentionLabel(name.replace(/<[^>]+>/g, ""), id)}</code>`)
    .replace(/\[user=[^\]]*\]([\s\S]*?)\[\/user\]/gi, (_m, name: string) => `<b>${name}</b>`)
    .replace(/\[chat=[^\]]*\]([\s\S]*?)\[\/chat\]/gi, "$1")
    .replace(/\[(img|icon)[^\]]*\]([\s\S]*?)\[\/(img|icon)\]/gi, (_m, _t, src: string) => src)
    .replace(/\[icon=([^\]\s]+)[^\]]*\]/gi, (_m, src: string) => src)
    .replace(/\[timestamp=(\d+)[^\]]*\]/gi, (_m, ts: string) => formatTs(Number(ts)))
    .replace(/\[disk=\d+\]/gi, "");
  for (const t of DROP_TAGS) {
    s = s.replace(new RegExp(`\\[${t}(=[^\\]]*)?\\]`, "gi"), "").replace(new RegExp(`\\[\\/${t}\\]`, "gi"), "");
  }

  s = quotesToBlockquote(s);
  s = s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codes[Number(i)]);
  return s.trim();
}

function unescapeHtml(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

function formatTs(ts: number): string {
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

// Строки, начинающиеся с ">>" (после экранирования — "&gt;&gt;"), и блок "------ … ------"
// становятся <blockquote>.
function quotesToBlockquote(s: string): string {
  s = s.replace(/^-{6,}\n([\s\S]*?)\n-{6,}$/gm, (_m, body: string) => `<blockquote>${body.trim()}</blockquote>`);
  const out: string[] = [];
  let quote: string[] = [];
  const flush = () => {
    if (quote.length) out.push(`<blockquote>${quote.join("\n")}</blockquote>`);
    quote = [];
  };
  for (const line of s.split("\n")) {
    if (line.startsWith("&gt;&gt;")) quote.push(line.slice(8));
    else {
      flush();
      out.push(line);
    }
  }
  flush();
  return out.join("\n");
}

// Голый текст для архива и для запасной отправки без разметки.
export function bbToPlain(bb: string): string {
  return bb
    .replace(/\[br\]/gi, "\n")
    .replace(/\[user=all[^\]]*\]([\s\S]*?)\[\/user\]/gi, "@все")
    .replace(/\[user=(\d+)[^\]]*\]([\s\S]*?)\[\/user\]/gi, (_m, id: string, name: string) => mentionLabel(name, id))
    .replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, "$2 ($1)")
    .replace(/\[disk=\d+\]/gi, "")
    .replace(/\[\/?[a-z*]+(=[^\]]*)?( [^\]]*)?\]/gi, "")
    .trim();
}

// ---------- упоминания ----------
// Метка упоминания — обычный текст «@Имя Фамилия [id]». Её видно в Telegram, её копируют
// из меню /chat, и она переживает копирование и вставку в любом клиенте.

export function mentionLabel(name: string, id: number | string): string {
  const clean = name.replace(/\[[^\]]*\]/g, "").replace(/[@\[\]\n]/g, " ").replace(/\s+/g, " ").trim() || "Без имени";
  return `@${clean} [${id}]`;
}

// Метка: перед «@» — начало строки или не буква, не цифра и не точка (почта a@b.ru [1] не метка);
// имя — до пяти слов, каждое с заглавной буквы (буквы, дефис, точка, апостроф); дальше пробел
// и [id] из цифр. Так «@ivan глянь тикет [123]» меткой не считается.
const LEAD = "(^|[^\\p{L}\\p{N}_.@])";
const WORD = "\\p{Lu}[\\p{L}.'’-]*";
const NAME = `${WORD}(?: ${WORD}){0,4}`;
const TOKEN = new RegExp(`${LEAD}@(${NAME}) \\[(\\d{1,10})\\]`, "gu");
const ALL = new RegExp(`${LEAD}@все(?![\\p{L}\\p{N}_])`, "gu");
const WRAPPED = new RegExp(`\\[code\\]\\s*(@${NAME} \\[\\d{1,10}\\]|@все)\\s*\\[\\/code\\]`, "giu");

// Метки в тексте из Telegram → упоминания портала. Если при вставке сохранилось моноширинное
// оформление метки — снимаем его; внутри настоящих блоков кода ничего не трогаем.
export function mentionsToBb(bb: string): string {
  return bb.replace(WRAPPED, "$1").split(/(\[code\][\s\S]*?\[\/code\])/i).map((part, i) => i % 2 ? part : part
    .replace(TOKEN, (m, lead: string, name: string, id: string) => name.length > 60 ? m : `${lead}[USER=${id}]${name}[/USER]`)
    .replace(ALL, "$1[USER=all]все[/USER]")).join("");
}

export interface TgEntity {
  type: string;
  offset: number;
  length: number;
  url?: string;
}

// Текст Telegram + entities → BB-код портала. Смещения в entities — в единицах UTF-16,
// как и индексы строк JavaScript, поэтому режем строку напрямую.
export function entitiesToBb(text: string, entities: TgEntity[] = []): string {
  const opens = new Map<number, string[]>();
  const closes = new Map<number, string[]>();
  const quoteRanges: Array<[number, number]> = [];
  const add = (m: Map<number, string[]>, pos: number, tag: string, front: boolean) => {
    const list = m.get(pos) ?? [];
    if (front) list.unshift(tag);
    else list.push(tag);
    m.set(pos, list);
  };
  // Длинные сущности открываются раньше и закрываются позже — вложенность сохраняется.
  const sorted = [...entities].sort((a, b) => a.offset - b.offset || b.length - a.length);
  for (const e of sorted) {
    const end = e.offset + e.length;
    let open = "";
    let close = "";
    switch (e.type) {
      case "bold": open = "[b]"; close = "[/b]"; break;
      case "italic": open = "[i]"; close = "[/i]"; break;
      case "underline": open = "[u]"; close = "[/u]"; break;
      case "strikethrough": open = "[s]"; close = "[/s]"; break;
      case "code":
      case "pre": open = "[code]"; close = "[/code]"; break;
      case "text_link": open = `[url=${e.url}]`; close = "[/url]"; break;
      case "blockquote":
      case "expandable_blockquote": quoteRanges.push([e.offset, end]); continue;
      default: continue; // url, mention, spoiler, custom_emoji и прочее — остаются текстом
    }
    add(opens, e.offset, open, false);
    add(closes, end, close, true);
  }
  const inQuote = (i: number) => quoteRanges.some(([a, b]) => i >= a && i < b);
  let out = "";
  for (let i = 0; i <= text.length; i++) {
    out += (closes.get(i) ?? []).join("");
    if (i === text.length) break;
    const startsLine = i === 0 || text[i - 1] === "\n";
    if (startsLine && inQuote(i)) out += ">>";
    out += (opens.get(i) ?? []).join("");
    out += text[i];
  }
  return out;
}

export interface B24Quote {
  author: string;
  when: string;
  chatId?: number;
  messageId?: number;
  text: string;
}

// Цитата портала — служебный блок:
//   ------------------------------------------------------
//   Анна Смирнова [сегодня, 10:30] #chat42/1001
//   процитированный текст
//   ------------------------------------------------------
// Вынимаем такие блоки из текста: в Telegram они становятся настоящей цитатой-ответом.
export function extractB24Quotes(bb: string): { quotes: B24Quote[]; rest: string } {
  const quotes: B24Quote[] = [];
  const re = /(^|\n)-{20,}\n([^\n]*?) \[([^\]\n]*)\](?: #chat(\d+)\/(\d+))?\n([\s\S]*?)\n-{20,}(?=\n|$)\n?/g;
  const rest = bb.replace(re, (_m, lead: string, author: string, when: string, chat?: string, msg?: string, text = "") => {
    quotes.push({ author: author.trim(), when, chatId: chat ? Number(chat) : undefined, messageId: msg ? Number(msg) : undefined, text: text.trim() });
    return lead;
  });
  return { quotes, rest: rest.trim() };
}

// Ссылкой делаем только http(s), mailto и tg — остальное остаётся текстом.
export function safeHref(href: string): boolean {
  try {
    return ["http:", "https:", "mailto:", "tg:"].includes(new URL(href.trim()).protocol);
  } catch {
    return false;
  }
}
