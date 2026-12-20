import { describe, expect, it } from "vitest";
import { bbToHtml, bbToPlain, entitiesToBb, mentionsToBb } from "../src/markup";

describe("bbToHtml", () => {
  it("жирный, курсив, ссылка — как в пробе 1", () => {
    expect(bbToHtml("[b]Проба 1[/b]: текст с [i]курсивом[/i] и [URL=https://example.com]ссылкой[/URL]"))
      .toBe('<b>Проба 1</b>: текст с <i>курсивом</i> и <a href="https://example.com">ссылкой</a>');
  });
  it("экранирует <, >, &", () => {
    expect(bbToHtml("a < b & c > d")).toBe("a &lt; b &amp; c &gt; d");
  });
  it("цитата >> в blockquote", () => {
    expect(bbToHtml("Текст\n>>цитата 1\n>>цитата 2\nдальше"))
      .toBe("Текст\n<blockquote>цитата 1\nцитата 2</blockquote>\nдальше");
  });
  it("упоминания", () => {
    expect(bbToHtml("[USER=1 REPLACE]Анна Смирнова[/USER] создал чат")).toBe("<code>@Анна Смирнова [1]</code> создал чат");
    expect(bbToHtml("[user=all]всем[/user] привет")).toBe("<code>@все</code> привет");
    expect(bbToHtml("[USER=64]Мария Иванова[/USER] и [USER=7][b]Иван[/b][/USER], гляньте"))
      .toBe("<code>@Мария Иванова [64]</code> и <code>@Иван [7]</code>, гляньте");
  });
  it("код в строку и блоком, внутри не трогаем", () => {
    expect(bbToHtml("[code]a[b]x[/b][/code]")).toBe("<code>a[b]x[/b]</code>");
    expect(bbToHtml("[code]\nline1\nline2\n[/code]")).toBe("<pre>line1\nline2</pre>");
  });
  it("снимает цвет и размер, убирает метки файлов", () => {
    expect(bbToHtml("[color=#f00][size=20]Важно[/size][/color][DISK=123]")).toBe("Важно");
  });
});

describe("bbToPlain", () => {
  it("снимает теги, ссылку раскрывает", () => {
    expect(bbToPlain("[b]Проба[/b] и [url=https://x.ru]ссылка[/url]")).toBe("Проба и ссылка (https://x.ru)");
  });
});

describe("entitiesToBb", () => {
  it("жирный и ссылка", () => {
    const text = "Привет мир ссылка";
    expect(entitiesToBb(text, [
      { type: "bold", offset: 0, length: 6 },
      { type: "text_link", offset: 11, length: 6, url: "https://x.ru" },
    ])).toBe("[b]Привет[/b] мир [url=https://x.ru]ссылка[/url]");
  });
  it("вложенность: жирный внутри курсива", () => {
    expect(entitiesToBb("abc", [
      { type: "italic", offset: 0, length: 3 },
      { type: "bold", offset: 1, length: 1 },
    ])).toBe("[i]a[b]b[/b]c[/i]");
  });
  it("эмодзи (две единицы UTF-16) не сбивают смещения", () => {
    expect(entitiesToBb("👍 да", [{ type: "bold", offset: 3, length: 2 }])).toBe("👍 [b]да[/b]");
  });
  it("цитата — >> в начале каждой строки", () => {
    expect(entitiesToBb("до\nстрока1\nстрока2\nпосле", [{ type: "blockquote", offset: 3, length: 15 }]))
      .toBe("до\n>>строка1\n>>строка2\nпосле");
  });
  it("без entities — текст как есть", () => {
    expect(entitiesToBb("просто текст")).toBe("просто текст");
  });
});

import { extractB24Quotes } from "../src/markup";
describe("extractB24Quotes", () => {
  const dash = "-".repeat(54);
  it("цитата портала с номером сообщения", () => {
    const r = extractB24Quotes(`${dash}\nАнна Смирнова [сегодня, 10:30] #chat42/1001\nсообщения\n${dash}\nЦитата`);
    expect(r.quotes).toEqual([{ author: "Анна Смирнова", when: "сегодня, 10:30", chatId: 42, messageId: 1001, text: "сообщения" }]);
    expect(r.rest).toBe("Цитата");
  });
  it("многострочная цитата без номера, текст до и после", () => {
    const r = extractB24Quotes(`до\n${dash}\nИван Петров [12.12.2026 09:00]\nстрока 1\nстрока 2\n${dash}\nпосле`);
    expect(r.quotes[0]).toMatchObject({ author: "Иван Петров", text: "строка 1\nстрока 2", messageId: undefined });
    expect(r.rest).toBe("до\nпосле");
  });
  it("обычный текст не трогает", () => {
    expect(extractB24Quotes("просто --- текст")).toEqual({ quotes: [], rest: "просто --- текст" });
  });
});

import { safeHref } from "../src/markup";
describe("ссылки из портала", () => {
  it("только безопасные схемы", () => {
    expect(safeHref("https://example.com")).toBe(true);
    expect(safeHref("javascript:alert(1)")).toBe(false);
    expect(safeHref("data:text/html,x")).toBe(false);
    expect(bbToHtml("[url=javascript:alert(1)]жми[/url]")).not.toContain("<a");
  });
});

describe("упоминания", () => {
  it("в архиве и запасном тексте — та же метка", () => {
    expect(bbToPlain("[USER=64]Мария Иванова[/USER] привет")).toBe("@Мария Иванова [64] привет");
  });
  it("метка из Telegram → упоминание портала", () => {
    expect(mentionsToBb("@Мария Иванова [64] посмотри договор")).toBe("[USER=64]Мария Иванова[/USER] посмотри договор");
    expect(mentionsToBb("Коллеги, @Иван Петров [7] и @Анна [8].")).toBe("Коллеги, [USER=7]Иван Петров[/USER] и [USER=8]Анна[/USER].");
    expect(mentionsToBb("@все, созвон в 15:00")).toBe("[USER=all]все[/USER], созвон в 15:00");
  });
  it("моноширинная обёртка метки снимается", () => {
    expect(mentionsToBb(entitiesToBb("@Анна [8] глянь", [{ type: "code", offset: 0, length: 9 }])))
      .toBe("[USER=8]Анна[/USER] глянь");
  });
  it("не трогает почту, @всем и блоки кода", () => {
    expect(mentionsToBb("пишите на a@b.ru [1]")).toBe("пишите на a@b.ru [1]");
    expect(mentionsToBb("@всем привет")).toBe("@всем привет");
    expect(mentionsToBb("[code]x = @Анна [8] + 1[/code]")).toBe("[code]x = @Анна [8] + 1[/code]");
    expect(mentionsToBb("@ivan глянь тикет [123]")).toBe("@ivan глянь тикет [123]");
    expect(mentionsToBb("@Ivan Petrov [5] ok")).toBe("[USER=5]Ivan Petrov[/USER] ok");
    expect(mentionsToBb("см. @Анна [8a]")).toBe("см. @Анна [8a]");
    expect(mentionsToBb("(@Анна-Мария О'Нил [12])")).toBe("([USER=12]Анна-Мария О'Нил[/USER])");
  });
  it("туда и обратно", () => {
    const html = bbToHtml("[USER=64]Мария Иванова[/USER] и [USER=all]все[/USER]");
    const seen = html.replace(/<[^>]+>/g, "");
    expect(mentionsToBb(seen)).toBe("[USER=64]Мария Иванова[/USER] и [USER=all]все[/USER]");
  });
});
