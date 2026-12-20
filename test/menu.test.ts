import { describe, expect, it } from "vitest";
import { mentionsToBb } from "../src/markup";
import { buildRichMenu, isStartCommand, Member, parseChatCommand, richNotice } from "../src/menu";

describe("команды", () => {
  it("/chat с фильтром и без", () => {
    expect(parseChatCommand("/chat")).toEqual({ filter: "" });
    expect(parseChatCommand("/chat@acme_b24_bridge_bot")).toEqual({ filter: "" });
    expect(parseChatCommand("  /chat  Лаз ")).toEqual({ filter: "Лаз" });
    expect(parseChatCommand("/chats")).toBeNull();
    expect(parseChatCommand("смотри /chat")).toBeNull();
  });
  it("/start", () => {
    expect(isStartCommand("/start")).toBe(true);
    expect(isStartCommand("/start@bot payload")).toBe(true);
    expect(isStartCommand("/started")).toBe(false);
  });
});

const members: Member[] = [
  { id: 1, name: "Анна Смирнова", first_name: "Анна", last_name: "Смирнова", work_position: "директор", active: true },
  { id: 64, name: "Мария Иванова", first_name: "Мария", last_name: "Иванова", work_position: "бухгалтер <гл.>", active: true },
  { id: 7, name: "Пётр Ёлкин", first_name: "Пётр", last_name: "Ёлкин", active: true, extranet: true },
  { id: 9, name: "Бот", bot: true, active: true },
  { id: 10, name: "Уволенный Сотрудник", active: false },
];

const URL = "https://acme.bitrix24.ru/online/?IM_DIALOG=chat42&x=1";
const menu = (filter: string, list = members) => buildRichMenu({ title: "Проба <моста>", members: list, ownerId: 1, filter }, URL);
const row = (label: string, who: string) => `<tr><td><tg-button type="copy_text" text="${label}">${label}</tg-button></td><td>${who}</td></tr>`;

describe("меню", () => {
  it("заголовок, свёрнутая инструкция, таблица и цветные кнопки", () => {
    const html = menu("");
    expect(html).toContain("<h3>Проба &lt;моста&gt;</h3>");
    expect(html).toContain("<p>Участников: 3</p>");
    expect(html).toContain("<details><summary>Как упомянуть человека</summary>");
    expect(html).toContain("<tr><th>Упоминание</th><th>Кто это</th></tr>");
    expect(html).toContain(row("@все", "весь чат"));
    expect(html).toContain(row("@Мария Иванова [64]", "бухгалтер &lt;гл.&gt;"));
    expect(html).toContain(row("@Анна Смирнова [1]", "вы"));
    expect(html).toContain(row("@Пётр Ёлкин [7]", "внешний"));
    expect(html).not.toContain("[9]");
    expect(html).not.toContain("[10]");
    expect(html.indexOf("Ёлкин")).toBeLessThan(html.indexOf("Иванова [64]"));
    expect(html).toContain('style="primary" url="https://acme.bitrix24.ru/online/?IM_DIALOG=chat42&amp;x=1"');
    expect(html).toContain('<tg-button type="callback_data" style="danger" data="close">Закрыть</tg-button>');
  });
  it("фильтр по части имени, ё = е", () => {
    const html = menu("елк");
    expect(html).toContain("1 из 3");
    expect(html).toContain("@Пётр Ёлкин [7]");
    expect(html).not.toContain("[64]");
    expect(html).not.toContain(row("@все", "весь чат"));
  });
  it("никого не нашлось — без пустой таблицы", () => {
    const html = menu("zzz");
    expect(html).toContain("Никого не нашлось");
    expect(html).not.toContain("<table");
  });
  it("большой чат обрезается с подсказкой", () => {
    const many: Member[] = Array.from({ length: 450 }, (_, i) => ({ id: 1000 + i, name: `Сотрудник Номер${i}`, last_name: `Номер${i}`, active: true }));
    const html = menu("", many);
    expect(html.split("<tr>").length - 1).toBeLessThanOrEqual(202);
    expect(html).toContain("И ещё 250.");
    expect(html.length).toBeLessThan(32768);
  });
  it("упоминание из меню после копирования становится упоминанием портала", () => {
    const label = menu("иван").match(/text="(@[^"]+)"/)![1];
    expect(mentionsToBb(`${label}, глянь`)).toBe("[USER=64]Мария Иванова[/USER], глянь");
  });
  it("служебное сообщение с кнопкой «Закрыть»", () => {
    expect(richNotice("Текст <1>")).toBe('<p>Текст &lt;1&gt;</p><tg-button-row align="center"><tg-button type="callback_data" style="danger" data="close">Закрыть</tg-button></tg-button-row>');
  });
  it("длинные должности и имена не выводят меню за предел Telegram", () => {
    const huge: Member[] = Array.from({ length: 200 }, (_, i) => ({ id: 5000 + i, name: "Я".repeat(300) + i, last_name: "Я", work_position: "<&>".repeat(500), active: true }));
    const html = menu("", huge);
    expect(html.length).toBeLessThan(32768);
    expect(html).toMatch(/И ещё \d+\./);
    expect(html).toContain("Закрыть</tg-button>");
  });
  it("обрезка не рвёт эмодзи пополам", () => {
    const html = menu("", [{ id: 77, name: "Аня " + "😀".repeat(100), last_name: "А", active: true }]);
    expect(html).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  });
});
