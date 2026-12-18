import { describe, expect, it } from "vitest";
import { b24ToTgReaction, pickBotReaction, tgToB24Reaction, TG_ALLOWED } from "../src/reactions";

describe("реакции", () => {
  it("73 эмодзи Telegram", () => expect(TG_ALLOWED.size).toBe(73));
  it("точные пары в обе стороны", () => {
    expect(b24ToTgReaction("like")).toBe("👍");
    expect(b24ToTgReaction("fire")).toBe("🔥");
    expect(tgToB24Reaction("👍")).toBe("like");
    expect(tgToB24Reaction("❤️")).toBe("redHeart"); // с FE0F тоже
  });
  it("нет в Telegram — запасная", () => {
    expect(b24ToTgReaction("whiteHeavyCheckMark")).toBe("👌");
    expect(b24ToTgReaction("lightBulb")).toBe("⚡");
  });
  it("у каждого кода портала есть реакция для бота", async () => {
    const map = (await import("../reactions-map.json")).default as any;
    for (const code of Object.keys(map.b24_to_tg)) expect(b24ToTgReaction(code), code).toBeDefined();
  });
  it("самая частая, при равенстве — свежая", () => {
    const l = [
      { userId: 2, reaction: "like", dateCreate: "2026-12-18T10:00:00" },
      { userId: 3, reaction: "like", dateCreate: "2026-12-18T10:01:00" },
      { userId: 4, reaction: "fire", dateCreate: "2026-12-18T10:05:00" },
    ];
    expect(pickBotReaction(l, 1, new Set())).toBe("👍");
    expect(pickBotReaction(l.slice(1), 1, new Set())).toBe("🔥");
  });
  it("реакции владельца, пришедшие из Telegram, не считаются", () => {
    const l = [{ userId: 1, reaction: "fire", dateCreate: "2026-12-18T10:00:00" }];
    expect(pickBotReaction(l, 1, new Set(["fire"]))).toBeUndefined();
    expect(pickBotReaction(l, 1, new Set())).toBe("🔥");
  });
});
