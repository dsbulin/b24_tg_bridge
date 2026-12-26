// Расписание моста по московскому времени (UTC+3, без перехода на летнее).
const DAY_POLL_MS = 10_000;
export const NIGHT_POLL_MS = 60_000;

const mskHour = (now: number) => new Date(now + 3 * 3_600_000).getUTCHours();

// Опрос портала: днём раз в 10 секунд, с 21:00 до 06:00 раз в минуту.
export function pollInterval(now: number): number {
  const h = mskHour(now);
  return h >= 21 || h < 6 ? NIGHT_POLL_MS : DAY_POLL_MS;
}

// О балансе пишем от имени владельца, поэтому только с 09:00 до 21:00.
export function balanceHours(now: number): boolean {
  const h = mskHour(now);
  return h >= 9 && h < 21;
}
