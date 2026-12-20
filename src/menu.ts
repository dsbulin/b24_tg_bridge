// Меню /chat: разбор команды и текст меню. Чистые функции — их проверяет test/menu.test.ts.
import { escapeHtml, mentionLabel } from "./markup";

export const MENU_TTL_MS = 10 * 60_000; // меню и подсказки удаляются сами через 10 минут
const MAX_HTML = 3900; // Telegram принимает до 4096 символов; оставляем запас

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

// Текст меню в HTML. Каждая метка — моноширинная: нажатие в Telegram копирует её.
export function buildMenu(o: { title: string; members: Member[]; ownerId: number; filter: string }): string {
  const people = visibleMembers(o.members);
  const shown = o.filter ? people.filter((u) => norm(memberName(u)).includes(norm(o.filter))) : people;
  const head = [
    `<b>${escapeHtml(o.title)}</b>`,
    o.filter
      ? `Участники с «${escapeHtml(o.filter)}» в имени: ${shown.length} из ${people.length}.`
      : `Участников: ${people.length}.`,
    "Нажмите на строку — она скопируется. Вставьте её в сообщение, и человек получит упоминание в портале.",
    "",
  ];
  if (!o.filter) head.push("<code>@все</code> — весь чат");
  if (!shown.length) head.push("Никого не нашлось. Отправьте /chat без слов, чтобы увидеть всех.");

  const lines: string[] = [];
  let size = head.join("\n").length;
  let n = 0;
  for (const u of shown) {
    const notes = [Number(u.id) === o.ownerId ? "вы" : (u.work_position ?? "").trim(), u.extranet || u.type === "extranet" || u.type === "guest" ? "внешний" : ""]
      .filter(Boolean).map((x) => escapeHtml(x)).join(" · ");
    const line = `<code>${escapeHtml(mentionLabel(memberName(u), u.id))}</code>${notes ? ` — ${notes}` : ""}`;
    if (size + line.length + 120 > MAX_HTML) break;
    lines.push(line);
    size += line.length + 1;
    n++;
  }
  if (n < shown.length) lines.push("", `Показаны ${n} из ${shown.length}. Уточните: /chat часть имени`);
  return [...head, ...lines].join("\n");
}
