// Вход моста. Снаружи — только вебхук Telegram. Битрикс24 мост опрашивает сам (runner.ts).
import { Env, tg, TgError } from "./api";
import { isStartCommand, parseChatCommand, richNotice } from "./menu";
export { PortalRunner } from "./runner";

function notFound(): Response {
  return new Response("Not found", { status: 404 });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function startAll(env: Env): Promise<number> {
  const rows = (await env.DB.prepare("SELECT key FROM portals WHERE enabled = 1").all<{ key: string }>()).results;
  for (const r of rows) await env.RUNNER.get(env.RUNNER.idFromName(r.key)).start(r.key);
  return rows.length;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // Ручной запуск исполнителей (после привязки чата), тот же секрет, что у вебхука.
    if (req.method === "POST" && url.pathname === `/kick/${env.TG_PATH_SECRET}`) {
      if (!timingSafeEqual(req.headers.get("X-Bridge-Secret") ?? "", env.TG_WEBHOOK_SECRET)) return notFound();
      const queueKey = url.searchParams.get("queue");
      if (queueKey) {
        return Response.json(await env.RUNNER.get(env.RUNNER.idFromName(queueKey)).queueState());
      }
      const catchUpKey = url.searchParams.get("catchup");
      if (catchUpKey) {
        await env.RUNNER.get(env.RUNNER.idFromName(catchUpKey)).catchUp(catchUpKey);
        return new Response(`catch-up ${catchUpKey}`);
      }
      const balanceKey = url.searchParams.get("balance");
      if (balanceKey) {
        await env.RUNNER.get(env.RUNNER.idFromName(balanceKey)).checkBalancesNow(balanceKey);
        return new Response(`balance ${balanceKey}`);
      }
      const n = await startAll(env);
      return new Response(`started ${n}`);
    }
    if (req.method !== "POST" || url.pathname !== `/tg/${env.TG_PATH_SECRET}`) return notFound();
    if (!timingSafeEqual(req.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "", env.TG_WEBHOOK_SECRET)) return notFound();

    const update: any = await req.json().catch(() => null);
    if (!update || typeof update.update_id !== "number") return new Response("ok");

    // Дубль — Telegram повторил то, что уже принято.
    const ins = await env.DB.prepare("INSERT OR IGNORE INTO tg_updates (update_id) VALUES (?)").bind(update.update_id).run();
    if (!ins.meta.changes) return new Response("ok");

    const owner = String(env.TG_OWNER_ID);

    // Реакция владельца: портал находим по сообщению, к которому она относится.
    const mr = update.message_reaction;
    if (mr) {
      if (String(mr.user?.id) !== owner || String(mr.chat?.id) !== owner) return new Response("ok");
      const r = await env.DB.prepare(`SELECT l.portal_key FROM message_pairs p JOIN messages m ON m.id = p.message_id
        JOIN links l ON l.id = m.link_id WHERE p.tg_message_id = ? AND l.enabled = 1`).bind(mr.message_id).first<{ portal_key: string }>();
      if (r) await env.RUNNER.get(env.RUNNER.idFromName(r.portal_key)).enqueueTg(r.portal_key, update);
      return new Response("ok");
    }

    // Кнопка «Закрыть» под меню — удалить это сообщение. Исполнитель не нужен:
    // если меню ещё числится у него, по сроку он получит «нет такого сообщения» и забудет его.
    const cq = update.callback_query;
    if (cq) {
      if (String(cq.from?.id) !== owner) return new Response("ok");
      let gone = true;
      if (cq.data === "close" && cq.message) {
        gone = await tg(env, "deleteMessage", { chat_id: cq.message.chat.id, message_id: cq.message.message_id })
          .then(() => true, (e) => e instanceof TgError && /not found/i.test(e.description));
      }
      await tg(env, "answerCallbackQuery", { callback_query_id: cq.id, ...(gone ? {} : { text: "Не получилось удалить — удалите сообщение вручную" }) })
        .catch(() => undefined);
      return new Response("ok");
    }

    const msg = update.message;
    if (!msg) return new Response("ok"); // правки — следующие шаги
    // Бот работает только с владельцем и только в личке. Остальным — молчание.
    if (String(msg.from?.id) !== owner || String(msg.chat?.id) !== owner) return new Response("ok");
    if (msg.forum_topic_created || msg.forum_topic_edited) return new Response("ok");

    const thread = msg.is_topic_message ? msg.message_thread_id : undefined;
    const link = thread
      ? await env.DB.prepare("SELECT portal_key FROM links WHERE tg_thread_id = ? AND enabled = 1").bind(thread).first<{ portal_key: string }>()
      : null;
    if (isStartCommand(msg.text ?? "")) return new Response("ok");
    if (!link && parseChatCommand(msg.text ?? "")) {
      // Меню — только в топике привязанного чата. Команду убираем, подсказка удалится сама.
      await tg(env, "deleteMessage", { chat_id: Number(owner), message_id: msg.message_id }).catch(() => undefined);
      const hint = await tg(env, "sendRichMessage", {
        chat_id: Number(owner),
        ...(thread ? { message_thread_id: thread } : {}),
        rich_message: { html: richNotice((thread ? "Этот топик не привязан к чату портала. " : "") +
          "Меню открывается в топике нужного чата: зайдите в топик и отправьте /chat."), skip_entity_detection: true },
      }).catch(() => null);
      const any = await env.DB.prepare("SELECT key FROM portals WHERE enabled = 1 ORDER BY key LIMIT 1").first<{ key: string }>();
      if (hint && any) await env.RUNNER.get(env.RUNNER.idFromName(any.key)).trackMenu(any.key, hint.message_id, thread ?? null);
      return new Response("ok");
    }
    if (!link) {
      await tg(env, "sendMessage", {
        chat_id: Number(owner),
        ...(thread ? { message_thread_id: thread } : {}),
        text: thread ? "Этот топик не привязан к чату портала — сообщение никуда не отправлено." : "Пишите в топик нужного чата — сообщение никуда не отправлено.",
        reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true },
      }).catch(() => undefined);
      return new Response("ok");
    }

    const stub = env.RUNNER.get(env.RUNNER.idFromName(link.portal_key));
    await stub.enqueueTg(link.portal_key, update);
    return new Response("ok");
  },

  // Раз в минуту: убедиться, что у каждого включённого портала тикает будильник опроса.
  async scheduled(_ctrl: ScheduledController, env: Env): Promise<void> {
    await startAll(env);
  },
} satisfies ExportedHandler<Env>;
