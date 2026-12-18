// Реакции: коды портала ↔ эмодзи Telegram. Таблица — reactions-map.json.
import map from "../reactions-map.json";

type B24Entry = { emoji: string; exact: boolean; fallback?: string };
const B24_TO_TG = map.b24_to_tg as Record<string, B24Entry>;
const TG_TO_B24 = map.tg_to_b24 as Record<string, string>;
// Эмодзи, которые бот может поставить реакцией (73 штуки из Bot API).
export const TG_ALLOWED = new Set(Object.keys(TG_TO_B24));

const norm = (e: string) => e.replace(/\uFE0F/g, "");

// Код портала → эмодзи, которое бот может поставить в Telegram.
export function b24ToTgReaction(code: string): string | undefined {
  const e = B24_TO_TG[code];
  if (!e) return undefined;
  if (TG_ALLOWED.has(norm(e.emoji))) return norm(e.emoji);
  return e.fallback && TG_ALLOWED.has(norm(e.fallback)) ? norm(e.fallback) : undefined;
}

// Эмодзи Telegram → код портала.
export function tgToB24Reaction(emoji: string): string | undefined {
  return TG_TO_B24[norm(emoji)];
}

export interface PortalReaction {
  userId: number;
  reaction: string;
  dateCreate: string;
}

// Какую одну реакцию ставит бот: самую частую; при равенстве — самую свежую.
// ownerMirrored — реакции владельца, которые мост сам поставил в портал из Telegram:
// их не считаем, иначе владелец увидит свою же реакцию второй раз от бота.
export function pickBotReaction(list: PortalReaction[], ownerId: number, ownerMirrored: Set<string>): string | undefined {
  const count = new Map<string, { n: number; last: string }>();
  for (const r of list) {
    if (r.userId === ownerId && ownerMirrored.has(r.reaction)) continue;
    const emoji = b24ToTgReaction(r.reaction);
    if (!emoji) continue;
    const c = count.get(emoji) ?? { n: 0, last: "" };
    c.n++;
    if (r.dateCreate > c.last) c.last = r.dateCreate;
    count.set(emoji, c);
  }
  let best: string | undefined;
  let bestC = { n: 0, last: "" };
  for (const [emoji, c] of count) {
    if (c.n > bestC.n || (c.n === bestC.n && c.last > bestC.last)) {
      best = emoji;
      bestC = c;
    }
  }
  return best;
}
