import { describe, expect, it } from "vitest";
import { mentionsToBb } from "../src/markup";
import { buildMenu, isStartCommand, Member, parseChatCommand } from "../src/menu";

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

describe("меню", () => {
  it("все участники метками, без ботов и уволенных, по фамилии", () => {
    const html = buildMenu({ title: "Проба <моста>", members, ownerId: 1, filter: "" });
    expect(html).toContain("<b>Проба &lt;моста&gt;</b>");
    expect(html).toContain("Участников: 3.");
    expect(html).toContain("<code>@все</code>");
    expect(html).toContain("<code>@Мария Иванова [64]</code> — бухгалтер &lt;гл.&gt;");
    expect(html).toContain("<code>@Анна Смирнова [1]</code> — вы");
    expect(html).toContain("<code>@Пётр Ёлкин [7]</code> — внешний");
    expect(html).not.toContain("[9]");
    expect(html).not.toContain("[10]");
    expect(html.indexOf("Ёлкин")).toBeLessThan(html.indexOf("Иванова"));
  });
  it("фильтр по части имени, ё = е", () => {
    const html = buildMenu({ title: "Чат", members, ownerId: 1, filter: "елк" });
    expect(html).toContain("1 из 3");
    expect(html).toContain("@Пётр Ёлкин [7]");
    expect(html).not.toContain("Иванова");
    expect(html).not.toContain("@все");
  });
  it("никого не нашлось", () => {
    expect(buildMenu({ title: "Чат", members, ownerId: 1, filter: "zzz" })).toContain("Никого не нашлось");
  });
  it("большой чат обрезается с подсказкой и влезает в сообщение", () => {
    const many: Member[] = Array.from({ length: 300 }, (_, i) => ({ id: 1000 + i, name: `Сотрудник Номер${i}`, last_name: `Номер${i}`, active: true }));
    const html = buildMenu({ title: "Большой", members: many, ownerId: 1, filter: "" });
    expect(html.length).toBeLessThanOrEqual(3900);
    expect(html).toMatch(/Показаны \d+ из 300/);
  });
  it("метка из меню после копирования становится упоминанием", () => {
    const html = buildMenu({ title: "Чат", members, ownerId: 1, filter: "иван" });
    const label = html.match(/<code>(@[^<]+)<\/code>/)![1];
    expect(mentionsToBb(`${label}, глянь`)).toBe("[USER=64]Мария Иванова[/USER], глянь");
  });
});
