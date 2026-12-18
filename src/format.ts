// Оформление сообщений для Telegram: подпись автора, обрезка длинного текста.
import { escapeHtml } from "./markup";

export interface Author {
  id: number;
  firstName?: string;
  lastName?: string;
  name?: string;
}

// «Фамилия Имя [id]»
export function authorLabel(a: Author): string {
  const fio = [a.lastName, a.firstName].filter((x) => x && x.trim()).join(" ").trim() || (a.name ?? "").trim() || "Без имени";
  return `${fio} [${a.id}]`;
}

// Первая строка каждого сообщения из портала: жирная подпись-ссылка на это сообщение в портале.
export function captionHeader(a: Author, messageUrl: string): string {
  return `<a href="${escapeHtml(messageUrl).replace(/"/g, "&quot;")}"><b>${escapeHtml(authorLabel(a))}</b></a>`;
}

// Telegram: текст до 4096 символов, подпись к файлу до 1024. Режем по строке и добавляем пометку.
export function fitHtml(header: string, bodyHtml: string, bodyPlain: string, limit: number): { html: string; plain: boolean } {
  const full = bodyHtml ? `${header}\n${bodyHtml}` : header;
  if (full.length <= limit) return { html: full, plain: false };
  // Резать HTML нельзя — теги могут остаться незакрытыми. Режем голый текст.
  const tail = "\n… (полностью — по ссылке в подписи)";
  const room = limit - header.length - tail.length - 1;
  let cut = escapeHtml(bodyPlain).slice(0, Math.max(0, room));
  const nl = cut.lastIndexOf("\n");
  if (nl > room * 0.6) cut = cut.slice(0, nl);
  cut = cut.replace(/&[a-z]*$/i, "");
  return { html: `${header}\n${cut}${tail}`, plain: true };
}
