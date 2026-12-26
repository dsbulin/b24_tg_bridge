// Баланс внешних кабинетов: запрос и решение, писать ли в чат. Отправка — в runner.ts.

export interface BalanceState {
  level: number; // последнее предупреждение: 0 — не было, 1 — меньше 1000 ₽, 2 — меньше 500, 3 — меньше 100
  balance: number | null;
}

const LIMITS = [1000, 500, 100];
const TOP_UP = 100; // рост меньше — возврат за недоставленное сообщение, а не пополнение

export function formatRub(n: number): string {
  const [int, frac] = Math.abs(n).toFixed(2).split(".");
  return `${n < 0 ? "-" : ""}${int.replace(/\B(?=(\d{3})+$)/g, " ")}${frac === "00" ? "" : "," + frac} ₽`;
}

export function decide(name: string, prev: BalanceState, balance: number): BalanceState & { text?: string } {
  const level = LIMITS.filter((l) => balance < l).length;
  const sum = formatRub(balance);
  if (prev.level > 0 && prev.balance !== null && (level === 0 || balance - prev.balance >= TOP_UP)) {
    return { level, balance, text: `Баланс на ${name} пополнен. Текущий баланс: [B]${sum}[/B]` };
  }
  if (level <= prev.level) return { level: prev.level, balance, text: undefined };
  return {
    level, balance,
    text: level === LIMITS.length
      ? `[B]Баланс на ${name} минимальный: ${sum}. Сообщения сейчас перестанут приходить[/B]`
      : `Баланс на ${name}: [B]${sum}[/B], нужно пополнение`,
  };
}

// Новый кабинет — ещё одна запись здесь.
const PROVIDERS: Record<string, { name: string; fetch: (key: string) => Promise<number> }> = {
  smsru: { name: "sms.ru", fetch: smsruBalance },
};

export function providerName(provider: string): string {
  return PROVIDERS[provider]?.name ?? provider;
}

export async function fetchBalance(provider: string, key: string): Promise<number> {
  const p = PROVIDERS[provider];
  if (!p) throw new Error(`неизвестный кабинет ${provider}`);
  return p.fetch(key);
}

async function smsruBalance(key: string): Promise<number> {
  const res = await fetch("https://sms.ru/my/balance", {
    method: "POST",
    body: new URLSearchParams({ api_id: key, json: "1" }),
    signal: AbortSignal.timeout(15_000),
  });
  const body: any = await res.json().catch(() => null);
  if (!body) throw new Error(`sms.ru: HTTP ${res.status}`);
  if (body.status_code !== 100) throw new Error(`sms.ru: ${body.status_code} ${body.status_text ?? ""}`.trim());
  const balance = parseFloat(body.balance);
  if (!Number.isFinite(balance)) throw new Error("sms.ru: в ответе нет баланса");
  return balance;
}
