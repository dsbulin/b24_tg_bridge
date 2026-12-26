import { afterEach, describe, expect, it, vi } from "vitest";
import { decide, fetchBalance, formatRub } from "../src/balance";
import { balanceHours, pollInterval } from "../src/schedule";

const msk = (hhmm: string) => Date.parse(`2026-12-26T${hhmm}:00+03:00`);

describe("расписание по Москве", () => {
  it("ночью с 21 до 6 опрос раз в минуту, днём раз в 10 секунд", () => {
    expect(pollInterval(msk("05:59"))).toBe(60_000);
    expect(pollInterval(msk("06:00"))).toBe(10_000);
    expect(pollInterval(msk("20:59"))).toBe(10_000);
    expect(pollInterval(msk("21:00"))).toBe(60_000);
    expect(pollInterval(msk("00:30"))).toBe(60_000);
  });
  it("баланс проверяется с 9 до 21", () => {
    expect(["08:59", "09:00", "20:59", "21:00"].map((t) => balanceHours(msk(t)))).toEqual([false, true, true, false]);
  });
});

describe("когда писать о балансе", () => {
  const at = (level: number, balance: number | null) => ({ level, balance });

  it("пороги 1000, 500 и 100", () => {
    const level = (b: number) => decide("sms.ru", at(0, null), b).level;
    expect([1000, 999.99, 500, 499.99, 100, 99.99, 0, -5].map(level)).toEqual([0, 1, 1, 2, 2, 3, 3, 3]);
  });
  it("тексты короткие, последнее предупреждение целиком жирное", () => {
    expect(decide("sms.ru", at(0, 1200), 940).text).toBe("Баланс на sms.ru: [B]940 ₽[/B], нужно пополнение");
    expect(decide("sms.ru", at(1, 520), 480.5).text).toBe("Баланс на sms.ru: [B]480,50 ₽[/B], нужно пополнение");
    expect(decide("sms.ru", at(2, 120), 6.89).text)
      .toBe("[B]Баланс на sms.ru минимальный: 6,89 ₽. Сообщения сейчас перестанут приходить[/B]");
    expect(decide("sms.ru", at(3, 6.89), 5006.89).text).toBe("Баланс на sms.ru пополнен. Текущий баланс: [B]5 006,89 ₽[/B]");
  });
  it("на том же пороге молчит, через два порога — одно сообщение", () => {
    expect(decide("sms.ru", at(1, 900), 700)).toEqual({ level: 1, balance: 700, text: undefined });
    expect(decide("sms.ru", at(3, 60), 6)).toEqual({ level: 3, balance: 6, text: undefined });
    expect(decide("sms.ru", at(0, 1500), 90).level).toBe(3);
  });
  it("частичное пополнение: сообщение есть, порог считается заново", () => {
    const up = decide("sms.ru", at(3, 6.89), 306.89);
    expect(up.level).toBe(2);
    expect(up.text).toContain("пополнен");
    expect(decide("sms.ru", up, 95).text).toContain("минимальный");
  });
  it("мелкий возврат — не пополнение и не повод предупреждать снова", () => {
    const back = decide("sms.ru", at(3, 95), 103);
    expect(back).toEqual({ level: 3, balance: 103, text: undefined });
    expect(decide("sms.ru", back, 95).text).toBeUndefined();
  });
  it("пополнение без предупреждения — молча", () => {
    expect(decide("sms.ru", at(0, 1500), 6000).text).toBeUndefined();
  });
  it("сумма по-русски", () => {
    expect([1234567.5, 1000, 0, -12.3].map(formatRub)).toEqual(["1 234 567,50 ₽", "1 000 ₽", "0 ₽", "-12,30 ₽"]);
  });
});

describe("запрос баланса SMS.ru", () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (body: string, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));

  it("ключ уходит в теле, а не в адресе", async () => {
    reply('{"status":"OK","status_code":100,"balance":6.89}');
    expect(await fetchBalance("smsru", "SECRET")).toBe(6.89);
    const [url, init] = (fetch as any).mock.calls[0];
    expect(url).not.toContain("SECRET");
    expect(String(init.body)).toContain("api_id=SECRET");
  });
  it("отказ и непонятный ответ — ошибка, ноль за баланс не принимаем", async () => {
    reply('{"status":"ERROR","status_code":200,"status_text":"Неправильный api_id"}');
    await expect(fetchBalance("smsru", "x")).rejects.toThrow("200");
    reply("<html>", 502);
    await expect(fetchBalance("smsru", "x")).rejects.toThrow("502");
    reply('{"status":"OK","status_code":100,"balance":null}');
    await expect(fetchBalance("smsru", "x")).rejects.toThrow();
    await expect(fetchBalance("other", "x")).rejects.toThrow("other");
  });
});
