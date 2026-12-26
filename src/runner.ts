// Исполнитель портала: один Durable Object на портал. Всё делает по очереди, поэтому
// опрос портала и отправка в портал не гоняются друг с другом (защита от петли).
import { DurableObject } from "cloudflare:workers";
import { b24, download, Env, portalMessageUrl, portalWebhook, RetryLater, tg, TgError, tgForm } from "./api";
import { decide, fetchBalance, providerName } from "./balance";
import { formatSize, PlannedFile, planGroups, PortalFile, safeFileName, TG_DOWNLOAD_LIMIT, TgFile, tgFileOf } from "./files";
import { captionHeader, fitHtml } from "./format";
import { B24Quote, bbToHtml, bbToPlain, entitiesToBb, escapeHtml, extractB24Quotes, mentionsToBb, TgEntity } from "./markup";
import { buildRichMenu, Member, MENU_TTL_MS, parseChatCommand, richNotice } from "./menu";
import { pickBotReaction, PortalReaction, tgToB24Reaction } from "./reactions";
import { balanceHours, NIGHT_POLL_MS, pollInterval } from "./schedule";

const BALANCE_MS = 3_600_000; // баланс внешних кабинетов — раз в час
const MAX_ATTEMPTS = 5;
const ALBUM_QUIET_MS = 2_000; // альбом из Telegram считаем собранным после 2 секунд тишины

interface Portal {
  key: string;
  domain: string;
  owner_user_id: number;
  owner_name: string;
  enabled: number;
}
interface Link {
  id: number;
  portal_key: string;
  b24_chat_id: number;
  b24_disk_folder_id: number | null;
  tg_thread_id: number;
  created_at: string;
  title: string;
  enabled: number;
}

export class PortalRunner extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS tg_queue (
      update_id INTEGER PRIMARY KEY, payload TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, last_error TEXT)`);
    // Меню /chat и подсказки, которые надо удалить по сроку. Участников не храним — их спрашиваем у портала.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS menus (
      tg_message_id INTEGER PRIMARY KEY, thread_id INTEGER, expires_at INTEGER NOT NULL)`);
  }

  // Вызывается раз в минуту из расписания: будильник должен стоять всегда.
  async start(portalKey: string): Promise<void> {
    await this.ctx.storage.put("portalKey", portalKey);
    const at = await this.ctx.storage.getAlarm();
    if (at === null || at > Date.now() + 2 * NIGHT_POLL_MS) await this.ctx.storage.setAlarm(Date.now() + 1000);
  }

  // Досылка: прочитать последние сообщения привязанных чатов из истории портала и переслать то,
  // чего нет в архиве (после привязки), заодно сверить реакции. Очередь событий для этого не годится:
  // прочитанные события портал удаляет.
  async catchUp(portalKey: string): Promise<void> {
    await this.ctx.storage.put("portalKey", portalKey);
    await this.ctx.storage.put("catchUp", true);
    await this.ctx.storage.setAlarm(Date.now() + 500);
  }

  // Проверить балансы на ближайшем тике, не дожидаясь часа.
  async checkBalancesNow(portalKey: string): Promise<void> {
    await this.ctx.storage.put("portalKey", portalKey);
    await this.ctx.storage.put("balanceNow", true);
    await this.ctx.storage.setAlarm(Date.now() + 500);
  }

  // Состояние очереди из Telegram — для разбора сбоев (без текста сообщений).
  async queueState(): Promise<unknown> {
    const menus = this.sql.exec<any>("SELECT tg_message_id, thread_id, expires_at FROM menus ORDER BY expires_at").toArray()
      .map((r) => ({ ...r, expires_at: new Date(r.expires_at).toISOString() }));
    const queue = this.sql.exec<any>("SELECT update_id, attempts, next_at, last_error, payload FROM tg_queue ORDER BY update_id").toArray()
      .map((r) => {
        const u = JSON.parse(r.payload);
        const m = u.message ?? {};
        return { update_id: r.update_id, attempts: r.attempts, next_at: new Date(r.next_at).toISOString(), last_error: r.last_error,
          kinds: Object.keys(m).filter((k) => !["chat", "from", "text", "caption", "entities", "caption_entities"].includes(k)),
          media_group_id: m.media_group_id, sizes: [m.document?.file_size, m.video?.file_size, m.photo?.at(-1)?.file_size].filter(Boolean) };
      });
    return { queue, menus };
  }

  // Сообщение из Telegram: в очередь и будильник как можно скорее.
  async enqueueTg(portalKey: string, update: any): Promise<void> {
    await this.ctx.storage.put("portalKey", portalKey);
    this.sql.exec("INSERT OR IGNORE INTO tg_queue (update_id, payload) VALUES (?, ?)", update.update_id, JSON.stringify({ ...update, _rx: Date.now() }));
    const at = await this.ctx.storage.getAlarm();
    const soon = Date.now() + (update.message?.media_group_id ? ALBUM_QUIET_MS + 200 : 300);
    if (at === null || at > soon) await this.ctx.storage.setAlarm(soon);
  }

  // Запомнить сообщение бота, которое удалить через 10 минут (подсказка из index.ts).
  async trackMenu(portalKey: string, tgMessageId: number, threadId: number | null): Promise<void> {
    await this.ctx.storage.put("portalKey", portalKey);
    this.sql.exec("INSERT OR REPLACE INTO menus (tg_message_id, thread_id, expires_at) VALUES (?, ?, ?)", tgMessageId, threadId, Date.now() + MENU_TTL_MS);
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + pollInterval(Date.now()));
  }

  async alarm(): Promise<void> {
    try {
      await this.expireMenus(); // первым шагом: работает, даже если портал выключен
      const key = await this.ctx.storage.get<string>("portalKey");
      if (!key) return;
      const portal = await this.env.DB.prepare("SELECT * FROM portals WHERE key = ?").bind(key).first<Portal>();
      if (!portal || !portal.enabled) return;
      await this.processTelegramQueue(portal);
      await this.pollPortal(portal);
      if (await this.ctx.storage.get("catchUp")) {
        await this.ctx.storage.delete("catchUp");
        await this.runCatchUp(portal, 50, true);
      } else if (Date.now() - ((await this.ctx.storage.get<number>("lightCatchUpAt")) ?? 0) >= 60_000) {
        // Сеть безопасности: не всякое сообщение даёт событие (например, отправленное через API).
        await this.ctx.storage.put("lightCatchUpAt", Date.now());
        await this.runCatchUp(portal, 10, false);
      }
      await this.checkBalances(portal);
    } catch (e) {
      console.error("alarm", String(e));
    } finally {
      const wake = this.wakeAt ?? Infinity;
      this.wakeAt = undefined;
      await this.ctx.storage.setAlarm(Math.min(Date.now() + pollInterval(Date.now()), Math.max(wake, Date.now() + 200)));
    }
  }

  private wakeAt?: number;

  // ---------- Telegram → портал ----------

  private async processTelegramQueue(portal: Portal): Promise<void> {
    const rows = this.sql.exec<{ update_id: number; payload: string; attempts: number; next_at: number }>(
      "SELECT update_id, payload, attempts, next_at FROM tg_queue ORDER BY update_id").toArray()
      .map((r) => ({ ...r, update: JSON.parse(r.payload) }));
    const done = new Set<number>();
    for (const row of rows) {
      if (done.has(row.update_id)) continue;
      const group = row.update.message?.media_group_id;
      const unit = group ? rows.filter((r) => r.update.message?.media_group_id === group) : [row];
      unit.forEach((r) => done.add(r.update_id));
      if (unit.some((r) => r.next_at > Date.now())) continue;
      if (group) {
        const last = Math.max(...unit.map((r) => r.update._rx ?? 0));
        if (Date.now() - last < ALBUM_QUIET_MS) {
          this.wakeAt = Math.min(this.wakeAt ?? Infinity, last + ALBUM_QUIET_MS + 100);
          continue; // альбом ещё досылается
        }
      }
      const ids = unit.map((r) => r.update_id);
      try {
        await this.sendToPortal(portal, unit.map((r) => r.update));
        for (const id of ids) this.sql.exec("DELETE FROM tg_queue WHERE update_id = ?", id);
      } catch (e) {
        const attempts = row.attempts + 1;
        const delay = e instanceof RetryLater ? e.delayMs : [60, 120, 300, 900, 3600][Math.min(attempts - 1, 4)] * 1000;
        if (attempts >= MAX_ATTEMPTS && !(e instanceof RetryLater && attempts < MAX_ATTEMPTS * 3)) {
          for (const id of ids) this.sql.exec("DELETE FROM tg_queue WHERE update_id = ?", id);
          await this.notifyOwner(`Мост: не удалось передать сообщение в портал ${portal.key}: ${String(e).slice(0, 300)}`, row.update.message);
        } else {
          console.error("tg update", row.update_id, String(e));
          for (const id of ids) this.sql.exec("UPDATE tg_queue SET attempts = ?, next_at = ?, last_error = ? WHERE update_id = ?",
            attempts, Date.now() + delay, String(e).slice(0, 500), id);
        }
        if (e instanceof RetryLater) break; // пределы — остальное тоже подождёт, порядок сохраняется
      }
    }
  }

  private async sendToPortal(portal: Portal, updates: any[]): Promise<void> {
    if (updates[0].message_reaction) return this.syncReactionToPortal(portal, updates[0].message_reaction);
    const msgs: any[] = updates.map((u) => u.message).filter(Boolean).sort((a, b) => a.message_id - b.message_id);
    if (!msgs.length) return;
    const first = msgs[0];
    const link = await this.env.DB.prepare("SELECT * FROM links WHERE tg_thread_id = ? AND portal_key = ? AND enabled = 1")
      .bind(first.message_thread_id, portal.key).first<Link>();
    if (!link) return;
    const webhook = portalWebhook(this.env, portal.key);

    // Команда меню в портал не уходит.
    const cmd = msgs.length === 1 && first.text ? parseChatCommand(first.text) : null;
    if (cmd) return this.openMenu(portal, link, first, cmd.filter);

    // Подпись альбома — у одного из элементов (обычно у первого).
    const withText = msgs.find((m) => (m.text ?? m.caption ?? "").trim()) ?? first;
    const text: string = withText.text ?? withText.caption ?? "";
    const entities: TgEntity[] = withText.entities ?? withText.caption_entities ?? [];

    // Файлы: до 20 МБ бот скачивает, больше — не может (облачный Bot API).
    const files = msgs.map((m) => tgFileOf(m)).filter((f): f is TgFile => !!f);
    const ok = files.filter((f) => f.size <= TG_DOWNLOAD_LIMIT);
    const tooBig = files.filter((f) => f.size > TG_DOWNLOAD_LIMIT);
    const chatUrl = portalMessageUrl(portal.domain, link.b24_chat_id);
    const tooBigNote = () => this.replyInTopic(link, first.message_id,
      `${tooBig.length === 1 ? "Файл" : "Файлы"} ${tooBig.map((f) => `«${f.name}», ${formatSize(f.size)}`).join("; ")} — ` +
      `больше 20 МБ, бот не может передать ${tooBig.length === 1 ? "его" : "их"} в портал. ` +
      (ok.length || text.trim() ? "Остальное отправлено. " : "В портал ничего не отправлено. ") +
      `Загрузите ${tooBig.length === 1 ? "файл" : "файлы"} в чат сами через браузер.`, chatUrl, "Перейти в чат");
    if (files.length && !ok.length && !text.trim()) {
      // Передавать нечего: ни файлов, которые бот может скачать, ни текста.
      await tooBigNote();
      return;
    }
    if (!files.length && !text.trim()) return;

    // Метки «@Имя [id]» становятся упоминаниями; цитата добавляется после — в ней метки не трогаем.
    let bb = mentionsToBb(entitiesToBb(text, entities));
    const quote: string | undefined = first.quote?.text;
    if (quote) bb = quote.split("\n").map((l: string) => `>>${l}`).join("\n") + (bb ? "\n" + bb : "");

    // Ответ на сообщение (но не «ответ» на сам топик — так Telegram помечает обычные сообщения в топике).
    const rt = first.reply_to_message;
    let replyB24: number | undefined;
    if (rt && rt.message_id !== first.message_thread_id) {
      const r = await this.env.DB.prepare(
        "SELECT m.b24_message_id AS id FROM message_pairs p JOIN messages m ON m.id = p.message_id WHERE p.tg_message_id = ?")
        .bind(rt.message_id).first<{ id: number }>();
      replyB24 = r?.id ?? undefined;
    }

    let b24Id: number;
    const uploaded: Array<{ b24_file_id: number; name: string; size: number; tg_file_id: string }> = [];
    if (ok.length) {
      let folderId = link.b24_disk_folder_id;
      if (!folderId) folderId = Number((await b24<any>(webhook, "im.disk.folder.get", { CHAT_ID: link.b24_chat_id })).ID);
      for (const f of ok) {
        const id = await this.uploadTelegramFileToPortal(webhook, folderId, f);
        uploaded.push({ b24_file_id: id, name: f.name, size: f.size, tg_file_id: f.fileId });
      }
      const params: Record<string, unknown> = { CHAT_ID: link.b24_chat_id, UPLOAD_ID: uploaded.map((u) => u.b24_file_id), MESSAGE: bb };
      if (replyB24) params.REPLY_ID = replyB24;
      const res = await b24<any>(webhook, "im.disk.file.commit", params);
      b24Id = await this.findCommittedMessage(webhook, link, res, uploaded[0].b24_file_id);
    } else {
      const params: Record<string, unknown> = { DIALOG_ID: `chat${link.b24_chat_id}`, MESSAGE: bb };
      if (replyB24) params.REPLY_ID = replyB24;
      b24Id = await b24<number>(webhook, "im.message.add", params);
    }

    const ins = await this.env.DB.prepare(`INSERT INTO messages
      (link_id, origin, b24_message_id, author_id, author_name, sent_at, text_plain, text_source, reply_to_b24, quote_text, files)
      VALUES (?, 'tg', ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
      .bind(link.id, b24Id, portal.owner_user_id, portal.owner_name, new Date(first.date * 1000).toISOString(),
        bbToPlain(bb), bb, replyB24 ?? null, quote ?? null, uploaded.length ? JSON.stringify(uploaded) : null).first<{ id: number }>();
    for (const [part, m] of msgs.entries()) {
      await this.env.DB.prepare("INSERT OR IGNORE INTO message_pairs (tg_message_id, message_id, part) VALUES (?, ?, ?)")
        .bind(m.message_id, ins!.id, part).run();
    }
    if (tooBig.length) await tooBigNote();
  }

  private async uploadTelegramFileToPortal(webhook: string, folderId: number, f: TgFile): Promise<number> {
    let path: string;
    try {
      path = (await tg<{ file_path: string }>(this.env, "getFile", { file_id: f.fileId })).file_path;
    } catch (e) {
      if (e instanceof TgError && /too big/i.test(e.description)) throw new Error(`файл «${f.name}» больше 20 МБ`);
      throw e;
    }
    const blob = await download(`https://api.telegram.org/file/bot${this.env.TG_BOT_TOKEN}/${path}`, "Telegram getFile");
    const target = await b24<{ uploadUrl: string; field: string }>(webhook, "disk.folder.uploadfile",
      { id: folderId, data: { NAME: safeFileName(f.name) }, generateUniqueName: true });
    const form = new FormData();
    form.append(target.field, new File([blob], safeFileName(f.name), { type: f.mime }));
    let res: Response;
    try {
      res = await fetch(target.uploadUrl, { method: "POST", body: form });
    } catch (e) {
      throw new RetryLater(`загрузка на Диск: сеть: ${String(e)}`);
    }
    const body: any = await res.json().catch(() => ({}));
    if (!body?.result?.ID) throw new Error(`загрузка на Диск: ${res.status} ${body?.error ?? ""}`);
    return Number(body.result.ID);
  }

  // im.disk.file.commit не отдаёт номер сообщения явно — ищем его в ответе или в последних сообщениях чата.
  private async findCommittedMessage(webhook: string, link: Link, res: any, firstFileId: number): Promise<number> {
    const fromRes = Object.values(res?.FILES ?? {}).map((f: any) => Number(f?.messageId ?? f?.MESSAGE_ID)).find((n) => n > 0)
      ?? Number(res?.MESSAGE_ID ?? 0);
    if (fromRes > 0) return fromRes;
    for (let i = 0; i < 3; i++) {
      const recent = await b24<any>(webhook, "im.dialog.messages.get", { DIALOG_ID: `chat${link.b24_chat_id}`, LIMIT: 10 });
      const hit = (recent.messages ?? []).find((m: any) => (m.params?.FILE_ID ?? []).map(Number).includes(firstFileId));
      if (hit) return Number(hit.id);
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("не найдено сообщение с отправленными файлами");
  }

  // ---------- портал → Telegram ----------

  private async pollPortal(portal: Portal): Promise<void> {
    const webhook = portalWebhook(this.env, portal.key);
    // Первый запуск — с начала очереди (портал хранит её 24 часа). Пересылается только то,
    // что написано после привязки чата (см. handleEvent), повторы отсекает архив.
    let offset = (await this.ctx.storage.get<number>("offset")) ?? 0;
    const links = (await this.env.DB.prepare("SELECT * FROM links WHERE portal_key = ? AND enabled = 1").bind(portal.key).all<Link>()).results;
    const byChat = new Map(links.map((l) => [Number(l.b24_chat_id), l]));

    for (let page = 0; page < 5; page++) {
      type EventPage = { events: any[]; nextOffset: number; hasMore: boolean };
      const res: EventPage = await b24<EventPage>(webhook, "im.v2.Event.get", { offset, limit: 50 });
      for (const ev of (res.events ?? []) as any[]) {
        try {
          await this.handleEvent(portal, byChat, ev);
        } catch (e) {
          if (e instanceof RetryLater) return; // offset не двигаем — повторим через 10 секунд
          const key = `evAttempts:${ev.eventId}`;
          const n = ((await this.ctx.storage.get<number>(key)) ?? 0) + 1;
          if (n < MAX_ATTEMPTS) {
            await this.ctx.storage.put(key, n);
            console.error("event", ev.eventId, String(e));
            return;
          }
          await this.ctx.storage.delete(key);
          await this.notifyOwner(`Мост: событие портала ${portal.key} №${ev.eventId} пропущено после ${n} попыток: ${String(e).slice(0, 300)}`);
        }
        offset = Number(ev.eventId) + 1;
        await this.ctx.storage.put("offset", offset);
      }
      if (res.nextOffset) {
        offset = Math.max(offset!, Number(res.nextOffset));
        await this.ctx.storage.put("offset", offset);
      }
      if (!res.hasMore) return;
    }
  }

  private async runCatchUp(portal: Portal, limit: number, withReactions: boolean): Promise<void> {
    const webhook = portalWebhook(this.env, portal.key);
    const links = (await this.env.DB.prepare("SELECT * FROM links WHERE portal_key = ? AND enabled = 1").bind(portal.key).all<Link>()).results;
    const byChat = new Map(links.map((l) => [Number(l.b24_chat_id), l]));
    for (const link of links) {
      const res = await b24<any>(webhook, "im.dialog.messages.get", { DIALOG_ID: `chat${link.b24_chat_id}`, LIMIT: limit });
      const users = new Map<number, any>((res.users ?? []).map((u: any) => [Number(u.id), u]));
      const msgs = [...(res.messages ?? [])].sort((a, b) => a.id - b.id);
      for (const m of msgs) {
        const u = users.get(Number(m.author_id)) ?? {};
        await this.handleEvent(portal, byChat, {
          type: "ONIMV2MESSAGEADD",
          data: {
            message: { id: m.id, chatId: link.b24_chat_id, authorId: m.author_id, date: m.date, text: m.text, params: m.params ?? {}, isSystem: !Number(m.author_id) },
            user: { id: m.author_id, firstName: u.first_name, lastName: u.last_name, name: u.name },
          },
        });
      }
      if (withReactions) for (const m of msgs) await this.syncReactionToTelegram(portal, link, Number(m.id));
    }
  }

  private async handleEvent(portal: Portal, byChat: Map<number, Link>, ev: any): Promise<void> {
    const m = ev.data?.message;
    if (!m) return;
    const link = byChat.get(Number(m.chatId));
    if (!link) return;
    if (ev.type === "ONIMV2REACTIONCHANGE") return this.syncReactionToTelegram(portal, link, Number(m.id));
    if (ev.type !== "ONIMV2MESSAGEADD") return; // правка и удаление — следующие шаги
    // Написанное до привязки чата не пересылаем.
    if (m.date && Date.parse(m.date) < Date.parse(link.created_at.replace(" ", "T") + "Z")) return;
    if (m.isSystem || !Number(m.authorId)) return;

    // Уже в архиве: либо отправлено мостом из Telegram (петля), либо повтор события.
    const known = await this.env.DB.prepare("SELECT id FROM messages WHERE link_id = ? AND b24_message_id = ?")
      .bind(link.id, m.id).first();
    if (known) return;

    const user = ev.data.user ?? { id: m.authorId };
    const author = { id: Number(user.id), firstName: user.firstName, lastName: user.lastName, name: user.name };
    const url = portalMessageUrl(portal.domain, link.b24_chat_id, m.id);
    const textBb: string = m.text ?? "";
    const files: string[] = Array.isArray(m.params?.FILE_ID) ? m.params.FILE_ID : [];
    // Цитаты портала вынимаем из текста: в Telegram — настоящая цитата-ответ или блок цитаты.
    const { quotes, rest } = extractB24Quotes(textBb);
    const bodyHtml = bbToHtml(rest);
    const bodyPlain = bbToPlain(rest);

    const replyB24 = m.params?.REPLY_ID ? Number(m.params.REPLY_ID) : undefined;
    let replyTg: number | undefined;
    if (replyB24) {
      const r = await this.env.DB.prepare(`SELECT p.tg_message_id AS id FROM message_pairs p JOIN messages ms ON ms.id = p.message_id
        WHERE ms.link_id = ? AND ms.b24_message_id = ? ORDER BY p.part LIMIT 1`).bind(link.id, replyB24).first<{ id: number }>();
      replyTg = r?.id;
    }

    // Цитата сообщения, которое прошло через мост и на которое нет отдельного ответа, —
    // становится ответом с выделенным куском (родная цитата Telegram).
    let nativeQuote: { tgId: number; text: string } | undefined;
    const q0 = quotes[0];
    if (!replyTg && q0?.messageId) {
      const r = await this.env.DB.prepare(`SELECT p.tg_message_id AS id FROM message_pairs p JOIN messages ms ON ms.id = p.message_id
        WHERE ms.b24_message_id = ? ORDER BY p.part LIMIT 1`).bind(q0.messageId).first<{ id: number }>();
      if (r) nativeQuote = { tgId: r.id, text: bbToPlain(q0.text).slice(0, 1024) };
    }
    const quoteBlocks = (list: B24Quote[]) => list.map((q) =>
      `<blockquote><b>${escapeHtml(q.author)}</b>\n${bbToHtml(q.text)}</blockquote>`).join("\n");
    const quotePlain = (list: B24Quote[]) => list.map((q) => `«${q.author}: ${bbToPlain(q.text)}»`).join("\n");

    const header = captionHeader(author, url);
    const base: Record<string, unknown> = {
      chat_id: Number(this.env.TG_OWNER_ID),
      message_thread_id: link.tg_thread_id,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    };
    const send = async (useNative: boolean) => {
      const shown = useNative ? quotes.slice(1) : quotes;
      const qHtml = quoteBlocks(shown);
      const html = [qHtml, bodyHtml].filter(Boolean).join("\n");
      const plain = [quotePlain(shown), bodyPlain].filter(Boolean).join("\n");
      const reply = useNative && nativeQuote
        ? { message_id: nativeQuote.tgId, quote: nativeQuote.text, allow_sending_without_reply: true }
        : replyTg ? { message_id: replyTg, allow_sending_without_reply: true } : undefined;
      const p = { ...base, ...(reply ? { reply_parameters: reply } : {}) };
      try {
        return await tg(this.env, "sendMessage", { ...p, text: fitHtml(header, html, plain, 4096).html });
      } catch (e) {
        if (!(e instanceof TgError) || !/parse entities/i.test(e.description)) throw e;
        // Разметка не разобралась — голым текстом, подпись-ссылка остаётся.
        return await tg(this.env, "sendMessage", { ...p, text: fitHtml(header, escapeHtml(plain), plain, 4096).html });
      }
    };
    let sentIds: number[];
    let fileInfo: any[] | null = null;
    if (files.length) {
      const r = await this.sendPortalFiles(portal, link, m, files.map(Number), {
        header, quotesHtml: quoteBlocks(quotes), quotesPlain: quotePlain(quotes), bodyHtml, bodyPlain, base,
        reply: replyTg ? { message_id: replyTg, allow_sending_without_reply: true } : undefined, url,
      });
      sentIds = r.ids;
      fileInfo = r.files;
    } else {
      let sent: any;
      try {
        sent = await send(!!nativeQuote);
      } catch (e) {
        // Telegram не принял кусок цитаты (текст не совпал) — цитата блоком.
        if (!nativeQuote || !(e instanceof TgError) || !/quote/i.test(e.description)) throw e;
        sent = await send(false);
      }
      sentIds = [sent.message_id];
    }

    const ins = await this.env.DB.prepare(`INSERT OR IGNORE INTO messages
      (link_id, origin, b24_message_id, author_id, author_name, sent_at, text_plain, text_source, reply_to_b24, files)
      VALUES (?, 'b24', ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
      .bind(link.id, m.id, author.id, header.replace(/<[^>]+>/g, ""), new Date(m.date ? Date.parse(m.date) : Date.now()).toISOString(),
        [quotePlain(quotes), bbToPlain(rest)].filter(Boolean).join("\n"), textBb, replyB24 ?? null, fileInfo ? JSON.stringify(fileInfo) : null)
      .first<{ id: number }>();
    if (ins) {
      for (const [part, id] of sentIds.entries()) {
        await this.env.DB.prepare("INSERT OR IGNORE INTO message_pairs (tg_message_id, message_id, part) VALUES (?, ?, ?)")
          .bind(id, ins.id, part).run();
      }
    }
  }

  // Файлы сообщения портала → Telegram: альбомами, подпись с разметкой и ответ — у первого.
  private async sendPortalFiles(portal: Portal, link: Link, m: any, fileIds: number[], o: {
    header: string; quotesHtml: string; quotesPlain: string; bodyHtml: string; bodyPlain: string;
    base: Record<string, unknown>; reply?: Record<string, unknown>; url: string;
  }): Promise<{ ids: number[]; files: any[] }> {
    const webhook = portalWebhook(this.env, portal.key);
    const hist = await b24<any>(webhook, "im.dialog.messages.get", { DIALOG_ID: `chat${link.b24_chat_id}`, FIRST_ID: Number(m.id) - 1, LIMIT: 1 });
    const meta: PortalFile[] = fileIds.map((id) => {
      const f = (hist.files ?? []).find((x: any) => Number(x.id) === id);
      return f ? { id, name: f.name, type: f.type, size: Number(f.size), extension: f.extension ?? "" }
        : { id, name: `file_${id}`, type: "file", size: 0, extension: "" };
    });
    const { groups, tooBig } = planGroups(meta);
    const ids: number[] = [];
    const chat = Number(this.env.TG_OWNER_ID);
    const thread = link.tg_thread_id;

    const tooBigLine = tooBig.length
      ? `Файлы слишком большие для Telegram: ${tooBig.map((f) => `${f.name} (${formatSize(f.size)})`).join(", ")}` : "";
    const html = [o.quotesHtml, o.bodyHtml, tooBigLine ? `<i>${escapeHtml(tooBigLine)}</i>` : ""].filter(Boolean).join("\n");
    const plain = [o.quotesPlain, o.bodyPlain, tooBigLine].filter(Boolean).join("\n");
    const button = { inline_keyboard: [[{ text: "Перейти к сообщению", url: o.url }]] };

    // Подпись к файлу — до 1024 символов. Длиннее или если отправлять нечего — отдельным сообщением.
    const captionFits = groups.length > 0 && fitHtml(o.header, html, plain, 1024).html.length <= 1024 && !fitHtml(o.header, html, plain, 1024).plain;
    let reply = o.reply;
    let buttonPlaced = false;
    if (!captionFits) {
      const p: Record<string, unknown> = { ...o.base, text: fitHtml(o.header, html, plain, 4096).html, ...(reply ? { reply_parameters: reply } : {}) };
      if (!groups.length || tooBig.length) {
        p.reply_markup = button;
        buttonPlaced = true;
      }
      let sent: any;
      try {
        sent = await tg(this.env, "sendMessage", p);
      } catch (e) {
        if (!(e instanceof TgError) || !/parse entities/i.test(e.description)) throw e;
        sent = await tg(this.env, "sendMessage", { ...p, text: fitHtml(o.header, escapeHtml(plain), plain, 4096).html });
      }
      ids.push(sent.message_id);
      reply = undefined;
    }

    const filesInfo: any[] = [];
    for (const [gi, group] of groups.entries()) {
      const caption = gi === 0 ? (captionFits ? fitHtml(o.header, html, plain, 1024).html : o.header) : "";
      const blobs: Blob[] = [];
      for (const f of group) {
        const d = await b24<{ downloadUrl: string }>(webhook, "im.v2.File.download", { fileId: f.id });
        blobs.push(await download(d.downloadUrl, `файл портала ${f.id}`));
      }
      const build = (cap: string) => {
        const form = new FormData();
        form.append("chat_id", String(chat));
        form.append("message_thread_id", String(thread));
        if (gi === 0 && reply) form.append("reply_parameters", JSON.stringify(reply));
        if (group.length === 1) {
          const f = group[0];
          form.append(f.kind, new File([blobs[0]], safeFileName(f.name)));
          if (cap) {
            form.append("caption", cap);
            form.append("parse_mode", "HTML");
          }
          if (gi === 0 && tooBig.length && !buttonPlaced) form.append("reply_markup", JSON.stringify(button));
        } else {
          const media = group.map((f, i) => ({
            type: f.kind, media: `attach://f${i}`,
            ...(i === 0 && cap ? { caption: cap, parse_mode: "HTML" } : {}),
          }));
          form.append("media", JSON.stringify(media));
          group.forEach((f, i) => form.append(`f${i}`, new File([blobs[i]], safeFileName(f.name))));
        }
        return form;
      };
      if (gi === 0 && group.length === 1 && tooBig.length) buttonPlaced = true;
      const method = group.length === 1 ? ({ photo: "sendPhoto", video: "sendVideo", audio: "sendAudio", document: "sendDocument" } as const)[group[0].kind] : "sendMediaGroup";
      let res: any;
      try {
        res = await tgForm(this.env, method, build(caption));
      } catch (e) {
        if (!caption || !(e instanceof TgError) || !/parse entities/i.test(e.description)) throw e;
        res = await tgForm(this.env, method, build(escapeHtml(plain).slice(0, 1000)));
      }
      const sent: any[] = Array.isArray(res) ? res : [res];
      sent.forEach((s, i) => {
        ids.push(s.message_id);
        const media = s.photo ? s.photo[s.photo.length - 1] : s.video ?? s.audio ?? s.document;
        filesInfo.push({ b24_file_id: group[i]?.id, name: group[i]?.name, size: group[i]?.size, tg_file_id: media?.file_id });
      });
    }
    // У альбома кнопки не бывает — пометка о больших файлах с кнопкой отдельным ответом на альбом.
    if (tooBig.length && !buttonPlaced) {
      const s2 = await tg(this.env, "sendMessage", { ...o.base, text: escapeHtml(tooBigLine), reply_markup: button,
        reply_parameters: { message_id: ids[0], allow_sending_without_reply: true } });
      ids.push(s2.message_id);
    }
    for (const f of tooBig) filesInfo.push({ b24_file_id: f.id, name: f.name, size: f.size, too_big: true });
    return { ids, files: filesInfo };
  }

  // ---------- реакции ----------

  // Портал → Telegram: бот ставит одну реакцию — самую частую в портале.
  private async syncReactionToTelegram(portal: Portal, link: Link, b24MessageId: number): Promise<void> {
    const row = await this.env.DB.prepare(`SELECT m.id, m.reactions, p.tg_message_id FROM messages m
      JOIN message_pairs p ON p.message_id = m.id WHERE m.link_id = ? AND m.b24_message_id = ? ORDER BY p.part LIMIT 1`)
      .bind(link.id, b24MessageId).first<{ id: number; reactions: string | null; tg_message_id: number }>();
    if (!row) return; // сообщение не проходило через мост
    const webhook = portalWebhook(this.env, portal.key);
    const list: PortalReaction[] = [];
    let lastId: number | undefined;
    for (let page = 0; page < 10; page++) {
      const res = await b24<{ reactions: any[]; hasNextPage: boolean }>(webhook, "im.v2.Chat.Message.Reaction.tail",
        lastId ? { messageId: b24MessageId, filter: { lastId } } : { messageId: b24MessageId });
      for (const r of res.reactions ?? []) list.push({ userId: Number(r.userId), reaction: r.reaction, dateCreate: r.dateCreate });
      if (!res.hasNextPage || !res.reactions?.length) break;
      lastId = Number(res.reactions[res.reactions.length - 1].id);
    }
    const state = row.reactions ? JSON.parse(row.reactions) : {};
    const mirrored = new Set<string>(state.ownerFromTg ?? []);
    const emoji = pickBotReaction(list, portal.owner_user_id, mirrored);
    if ((state.bot ?? null) === (emoji ?? null)) return;
    await tg(this.env, "setMessageReaction", {
      chat_id: Number(this.env.TG_OWNER_ID), message_id: row.tg_message_id,
      reaction: emoji ? [{ type: "emoji", emoji }] : [],
    });
    state.bot = emoji ?? null;
    state.portal = list.map((r) => [r.userId, r.reaction]);
    await this.env.DB.prepare("UPDATE messages SET reactions = ? WHERE id = ?").bind(JSON.stringify(state), row.id).run();
  }

  // Telegram → портал: реакции владельца ставятся в портале от его имени.
  private async syncReactionToPortal(portal: Portal, mr: any): Promise<void> {
    const row = await this.env.DB.prepare(`SELECT m.id, m.b24_message_id, m.reactions FROM message_pairs p
      JOIN messages m ON m.id = p.message_id WHERE p.tg_message_id = ?`).bind(mr.message_id)
      .first<{ id: number; b24_message_id: number; reactions: string | null }>();
    if (!row) return;
    const codes = (list: any[]) => new Set((list ?? []).filter((r) => r.type === "emoji").map((r) => tgToB24Reaction(r.emoji)).filter((c): c is string => !!c));
    const before = codes(mr.old_reaction);
    const after = codes(mr.new_reaction);
    const webhook = portalWebhook(this.env, portal.key);
    const tolerate = (e: unknown) => {
      if (!/ALREADY|NOT_FOUND|NOT_EXIST/i.test(String(e))) throw e;
    };
    for (const c of after) if (!before.has(c)) await b24(webhook, "im.v2.Chat.Message.Reaction.add", { messageId: row.b24_message_id, reaction: c }).catch(tolerate);
    for (const c of before) if (!after.has(c)) await b24(webhook, "im.v2.Chat.Message.Reaction.delete", { messageId: row.b24_message_id, reaction: c }).catch(tolerate);
    const state = row.reactions ? JSON.parse(row.reactions) : {};
    state.ownerFromTg = [...after];
    await this.env.DB.prepare("UPDATE messages SET reactions = ? WHERE id = ?").bind(JSON.stringify(state), row.id).run();
  }

  // ---------- меню /chat ----------

  // Команда удаляется, старое меню топика тоже; участников спрашиваем у портала сейчас.
  private async openMenu(portal: Portal, link: Link, cmd: any, filter: string): Promise<void> {
    const chatId = Number(this.env.TG_OWNER_ID);
    await this.deleteTg(cmd.message_id);
    for (const r of this.sql.exec<{ tg_message_id: number }>("SELECT tg_message_id FROM menus WHERE thread_id = ?", link.tg_thread_id).toArray()) {
      if (await this.deleteTg(r.tg_message_id)) this.sql.exec("DELETE FROM menus WHERE tg_message_id = ?", r.tg_message_id);
    }
    const chatUrl = portalMessageUrl(portal.domain, link.b24_chat_id);
    const where = { chat_id: chatId, message_thread_id: link.tg_thread_id };
    let html: string;
    try {
      const webhook = portalWebhook(this.env, portal.key);
      const dialog = `chat${link.b24_chat_id}`;
      const info = await b24<any>(webhook, "im.dialog.get", { DIALOG_ID: dialog }).catch(() => null);
      const members: Member[] = [];
      let lastId = 0;
      for (let page = 0; page < 5; page++) { // до 1000 человек
        const res = await b24<Member[]>(webhook, "im.dialog.users.list", { DIALOG_ID: dialog, LIMIT: 200, LAST_ID: lastId });
        const list = Array.isArray(res) ? res : [];
        members.push(...list);
        if (list.length < 200) break;
        lastId = Number(list[list.length - 1].id);
      }
      html = buildRichMenu({ title: (info?.name as string) || link.title, members, ownerId: portal.owner_user_id, filter }, chatUrl);
    } catch (e) {
      html = richNotice(`Не удалось получить участников чата из портала: ${String(e).slice(0, 200)}`, chatUrl);
    }
    const sent = await tg(this.env, "sendRichMessage", { ...where, rich_message: { html, skip_entity_detection: true } });
    this.sql.exec("INSERT OR REPLACE INTO menus (tg_message_id, thread_id, expires_at) VALUES (?, ?, ?)",
      sent.message_id, link.tg_thread_id, Date.now() + MENU_TTL_MS);
  }

  // Удалить меню с истёкшим сроком. Telegram недоступен — попробуем на следующем тике.
  private async expireMenus(): Promise<void> {
    const due = this.sql.exec<{ tg_message_id: number }>("SELECT tg_message_id FROM menus WHERE expires_at <= ?", Date.now()).toArray();
    for (const r of due) {
      try {
        await this.deleteTg(r.tg_message_id, true);
      } catch (e) {
        if (e instanceof RetryLater) return;
      }
      this.sql.exec("DELETE FROM menus WHERE tg_message_id = ?", r.tg_message_id);
    }
  }

  // true — удалено или его уже нет. Ошибку сети пробрасываем только по просьбе.
  private async deleteTg(messageId: number, throwRetry = false): Promise<boolean> {
    try {
      await tg(this.env, "deleteMessage", { chat_id: Number(this.env.TG_OWNER_ID), message_id: messageId });
      return true;
    } catch (e) {
      if (e instanceof RetryLater && throwRetry) throw e;
      return e instanceof TgError && /not found/i.test(e.description);
    }
  }

  // ---------- баланс внешних кабинетов ----------

  // Предупреждения уходят в чат портала от имени владельца; в Telegram их привезёт обычный опрос.
  private async checkBalances(portal: Portal): Promise<void> {
    const now = Date.now();
    const forced = await this.ctx.storage.get("balanceNow");
    if (!forced && (!balanceHours(now) || now - ((await this.ctx.storage.get<number>("balanceAt")) ?? 0) < BALANCE_MS)) return;
    await this.ctx.storage.delete("balanceNow");
    await this.ctx.storage.put("balanceAt", now);
    const rows = (await this.env.DB.prepare(`SELECT b.id, b.provider, b.secret_name, b.level, b.balance, b.fails, l.b24_chat_id
      FROM balances b JOIN links l ON l.id = b.link_id WHERE l.portal_key = ? AND l.enabled = 1 AND b.enabled = 1`).bind(portal.key)
      .all<{ id: number; provider: string; secret_name: string; level: number; balance: number | null; fails: number; b24_chat_id: number }>()).results;
    for (const row of rows) {
      const name = providerName(row.provider);
      try {
        const key = this.env[row.secret_name];
        if (typeof key !== "string" || !key) throw new Error(`нет секрета ${row.secret_name}`);
        const next = decide(name, row, await fetchBalance(row.provider, key));
        if (next.text) {
          await b24(portalWebhook(this.env, portal.key), "im.message.add", { DIALOG_ID: `chat${row.b24_chat_id}`, MESSAGE: next.text });
        }
        await this.env.DB.prepare("UPDATE balances SET level = ?, balance = ?, checked_at = datetime('now'), fails = 0 WHERE id = ?")
          .bind(next.level, next.balance, row.id).run();
      } catch (e) {
        console.error("balance", portal.key, row.provider, String(e));
        await this.env.DB.prepare("UPDATE balances SET fails = fails + 1 WHERE id = ?").bind(row.id).run();
        if (row.fails + 1 === 3) {
          await this.notifyOwner(`Мост: баланс ${name} (${portal.key}) не проверяется, 3 попытки подряд: ${String(e).slice(0, 300)}`);
        }
      }
    }
  }

  // ---------- служебное ----------

  private async replyInTopic(link: Link, replyTo: number, text: string, url: string, button: string): Promise<void> {
    await tg(this.env, "sendMessage", {
      chat_id: Number(this.env.TG_OWNER_ID),
      message_thread_id: link.tg_thread_id,
      text,
      reply_parameters: { message_id: replyTo, allow_sending_without_reply: true },
      reply_markup: { inline_keyboard: [[{ text: button, url }]] },
    });
  }

  private async notifyOwner(text: string, msg?: any): Promise<void> {
    try {
      const p: Record<string, unknown> = { chat_id: Number(this.env.TG_OWNER_ID), text };
      if (msg?.message_thread_id) {
        p.message_thread_id = msg.message_thread_id;
        p.reply_parameters = { message_id: msg.message_id, allow_sending_without_reply: true };
      }
      await tg(this.env, "sendMessage", p);
    } catch (e) {
      console.error("notifyOwner", String(e));
    }
  }
}
