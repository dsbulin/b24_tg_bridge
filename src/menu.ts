// Меню /chat: разбор команды и rich-сообщение меню (Bot API 10.1+). Чистые функции — их проверяет test/menu.test.ts.
import { escapeHtml, mentionLabel } from "./markup";

export const MENU_TTL_MS = 10 * 60_000; // меню и подсказки удаляются сами через 10 минут
const MAX_ROWS = 200; // rich-сообщение: до 500 блоков и 32 768 символов; строка с кнопкой ≈ 120 символов

// «/chat», «/chat@имябота», «/chat часть имени». Остальные тексты — не команда.
export function parseChatCommand(text: string): { filter: string } | null {
  const m = text.trim().match(/^\/chat(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  return m ? { filter: (m[1] ?? "").trim() } : null;
}

export function isStartCommand(text: string): boolean {
  return /^\/start(?:@\w+)?(?:\s|$)/i.test(text.trim());
}

// Участник чата, как его отдаёт im.dialog.users.list.
export interface Member {
  id: number;
  name?: string;
  first_name?: string;
  last_name?: string;
  work_position?: string | null;
  active?: boolean;
  bot?: boolean;
  type?: string;
  extranet?: boolean;
}

export function memberName(u: Member): string {
  return (u.name ?? "").trim() || [u.first_name, u.last_name].filter((x) => x && x.trim()).join(" ").trim() || "Без имени";
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е");

// Люди без ботов и уволенных, по фамилии.
export function visibleMembers(list: Member[]): Member[] {
  const seen = new Set<number>();
  return list
    .filter((u) => u.active !== false && !u.bot && u.type !== "bot")
    .filter((u) => !seen.has(Number(u.id)) && seen.add(Number(u.id)))
    .sort((a, b) => norm(a.last_name || memberName(a)).localeCompare(norm(b.last_name || memberName(b)), "ru"));
}

export const HOW_TO = "Нажмите на упоминание в левой колонке — оно скопируется. Вставьте его в сообщение в этом топике: " +
  "в портале это будет упоминание, и человек получит уведомление. «@все» — весь чат. Поиск по имени: /chat часть имени.";

const attr = (s: string) => escapeHtml(s).replace(/"/g, "&quot;");

// Кнопки внутри rich-сообщения: «Открыть чат в портале» синяя, «Закрыть» красная.
function buttons(chatUrl?: string): string {
  return `<tg-button-row align="center">` +
    (chatUrl ? `<tg-button type="url" style="primary" url="${attr(chatUrl)}">Открыть чат в портале</tg-button>` : "") +
    `<tg-button type="callback_data" style="danger" data="close">Закрыть</tg-button></tg-button-row>`;
}

// Короткое служебное сообщение с кнопкой «Закрыть» (подсказка, ошибка).
export function richNotice(text: string, chatUrl?: string): string {
  return `<p>${escapeHtml(text)}</p>${buttons(chatUrl)}`;
}

// В rich-сообщении моноширинный текст нажатием не копируется (это умеют только обычные сообщения),
// поэтому упоминание в таблице — кнопка copy_text: нажал — скопировалось.
function copyButton(label: string): string {
  return `<tg-button type="copy_text" text="${attr(label)}">${escapeHtml(label)}</tg-button>`;
}

// Меню: заголовок, свёрнутая инструкция, таблица «упоминание — кто это», кнопки.
export function buildRichMenu(o: { title: string; members: Member[]; ownerId: number; filter: string }, chatUrl: string): string {
  const people = visibleMembers(o.members);
  const shown = o.filter ? people.filter((u) => norm(memberName(u)).includes(norm(o.filter))) : people;
  const rows = o.filter ? [] : [["@все", "весь чат"]];
  for (const u of shown.slice(0, MAX_ROWS)) {
    const who = [Number(u.id) === o.ownerId ? "вы" : (u.work_position ?? "").trim(),
      u.extranet || u.type === "extranet" || u.type === "guest" ? "внешний" : ""].filter(Boolean).join(" · ");
    rows.push([mentionLabel(memberName(u), u.id), who || "—"]);
  }
  const parts = [
    `<h3>${escapeHtml(o.title)}</h3>`,
    `<p>${o.filter ? `С «${escapeHtml(o.filter)}» в имени: ${shown.length} из ${people.length}` : `Участников: ${people.length}`}</p>`,
    `<details><summary>Как упомянуть человека</summary><p>${escapeHtml(HOW_TO)}</p></details>`,
  ];
  if (rows.length) {
    parts.push(`<table bordered striped compact><tr><th>Упоминание</th><th>Кто это</th></tr>` +
      rows.map(([label, who]) => `<tr><td>${copyButton(label)}</td><td>${escapeHtml(who)}</td></tr>`).join("") + `</table>`);
  }
  if (!shown.length) parts.push("<p>Никого не нашлось. Отправьте /chat без слов, чтобы увидеть всех.</p>");
  if (shown.length > MAX_ROWS) parts.push(`<p>И ещё ${shown.length - MAX_ROWS}. Уточните: /chat часть имени</p>`);
  parts.push(buttons(chatUrl));
  return parts.join("");
}
