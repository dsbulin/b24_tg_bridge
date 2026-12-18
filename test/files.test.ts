import { describe, expect, it } from "vitest";
import { formatSize, planGroups, tgFileOf, tgKindFor } from "../src/files";

const MB = 1024 * 1024;
const f = (id: number, name: string, type: string, size: number) => ({ id, name, type, size, extension: name.split(".").pop()! });

describe("файлы портала → Telegram", () => {
  it("вид отправки", () => {
    expect(tgKindFor(f(1, "a.jpg", "image", MB))).toBe("photo");
    expect(tgKindFor(f(1, "a.png", "image", 11 * MB))).toBe("document"); // фото больше 10 МБ
    expect(tgKindFor(f(1, "a.mp4", "video", 30 * MB))).toBe("video");
    expect(tgKindFor(f(1, "a.pdf", "file", MB))).toBe("document");
    expect(tgKindFor(f(1, "a.zip", "file", 51 * MB))).toBeUndefined();
  });
  it("фото и видео вместе, документы отдельно, слишком большие — в список", () => {
    const r = planGroups([f(1, "a.jpg", "image", MB), f(2, "b.pdf", "file", MB), f(3, "c.mp4", "video", MB), f(4, "d.zip", "file", 60 * MB)]);
    expect(r.groups.map((g) => g.map((x) => x.id))).toEqual([[1, 3], [2]]);
    expect(r.tooBig.map((x) => x.id)).toEqual([4]);
  });
  it("11 фото — два альбома 10 + 1", () => {
    const r = planGroups(Array.from({ length: 11 }, (_, i) => f(i, `${i}.jpg`, "image", MB)));
    expect(r.groups.map((g) => g.length)).toEqual([10, 1]);
  });
  it("по объёму: три видео по 25 МБ — 2 + 1", () => {
    const r = planGroups([1, 2, 3].map((i) => f(i, `${i}.mp4`, "video", 25 * MB)));
    expect(r.groups.map((g) => g.length)).toEqual([2, 1]);
  });
  it("размер по-русски", () => {
    expect(formatSize(31807919)).toBe("30,3 МБ");
    expect(formatSize(1500)).toBe("1 КБ");
  });
});

describe("файлы Telegram → портал", () => {
  it("фото — самое крупное", () => {
    const r = tgFileOf({ message_id: 5, date: 1797584400, photo: [{ file_id: "s", file_size: 10 }, { file_id: "b", file_size: 900 }] });
    expect(r).toMatchObject({ fileId: "b", size: 900, mime: "image/jpeg" });
    expect(r!.name).toMatch(/^photo_\d{8}_\d{6}_5\.jpg$/);
  });
  it("документ сохраняет имя", () => {
    expect(tgFileOf({ message_id: 1, document: { file_id: "d", file_name: "отчёт.pdf", file_size: 5, mime_type: "application/pdf" } }))
      .toEqual({ fileId: "d", name: "отчёт.pdf", size: 5, mime: "application/pdf" });
  });
  it("текст без файла", () => expect(tgFileOf({ message_id: 1, text: "x" })).toBeUndefined());
});

import { safeFileName } from "../src/files";
describe("имя файла", () => {
  it("без путей и служебных символов", () => {
    expect(safeFileName("../../etc/passwd")).toBe("__.._etc_passwd");
    expect(safeFileName('a"b\nc.pdf')).toBe("a_b_c.pdf");
    expect(safeFileName("")).toBe("file");
    expect(safeFileName("отчёт.pdf")).toBe("отчёт.pdf");
  });
});
