// Файлы и альбомы. Чистая часть (раскладка по альбомам, пределы) — здесь и в тестах;
// обращения к API — в runner.ts.

export const TG_DOWNLOAD_LIMIT = 20 * 1024 * 1024; // бот скачивает из Telegram не больше 20 МБ
export const TG_UPLOAD_LIMIT = 50 * 1024 * 1024; // бот отправляет в Telegram не больше 50 МБ
export const TG_PHOTO_LIMIT = 10 * 1024 * 1024; // фото больше 10 МБ — документом
const GROUP_BYTES = 60 * 1024 * 1024; // сколько байт держим в памяти на один альбом
const PHOTO_EXT = new Set(["jpg", "jpeg", "png", "webp"]);
const VIDEO_EXT = new Set(["mp4", "mov", "m4v"]);

export interface PortalFile {
  id: number;
  name: string;
  type: string; // image, video, audio, file
  size: number;
  extension: string;
}

export type TgKind = "photo" | "video" | "audio" | "document";

export interface PlannedFile extends PortalFile {
  kind: TgKind;
}

export function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} МБ`;
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

// Как отправить файл портала в Telegram; undefined — слишком большой.
export function tgKindFor(f: PortalFile): TgKind | undefined {
  if (f.size > TG_UPLOAD_LIMIT) return undefined;
  const ext = (f.extension || f.name.split(".").pop() || "").toLowerCase();
  if (f.type === "image" && PHOTO_EXT.has(ext) && f.size <= TG_PHOTO_LIMIT) return "photo";
  if (f.type === "video" && VIDEO_EXT.has(ext)) return "video";
  if (f.type === "audio" && ["mp3", "m4a"].includes(ext)) return "audio";
  return "document";
}

// Раскладка по альбомам Telegram: фото и видео вместе, документы отдельно, аудио отдельно;
// в альбоме до 10 штук и не больше GROUP_BYTES (всё держим в памяти обработчика).
export function planGroups(files: PortalFile[]): { groups: PlannedFile[][]; tooBig: PortalFile[] } {
  const tooBig: PortalFile[] = [];
  const buckets: Record<string, PlannedFile[]> = { visual: [], document: [], audio: [] };
  for (const f of files) {
    const kind = tgKindFor(f);
    if (!kind) {
      tooBig.push(f);
      continue;
    }
    const b = kind === "photo" || kind === "video" ? "visual" : kind;
    buckets[b].push({ ...f, kind });
  }
  const groups: PlannedFile[][] = [];
  for (const list of [buckets.visual, buckets.document, buckets.audio]) {
    let cur: PlannedFile[] = [];
    let bytes = 0;
    for (const f of list) {
      if (cur.length && (cur.length >= 10 || bytes + f.size > GROUP_BYTES)) {
        groups.push(cur);
        cur = [];
        bytes = 0;
      }
      cur.push(f);
      bytes += f.size;
    }
    if (cur.length) groups.push(cur);
  }
  return { groups, tooBig };
}

// Файл из сообщения Telegram: что качать, как назвать, сколько весит.
export interface TgFile {
  fileId: string;
  name: string;
  size: number;
  mime: string;
}

export function tgFileOf(msg: any): TgFile | undefined {
  const t = msg.date ?? Math.floor(Date.now() / 1000);
  const stamp = new Date(t * 1000).toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "_");
  if (msg.photo?.length) {
    const p = msg.photo.reduce((a: any, b: any) => ((b.file_size ?? 0) > (a.file_size ?? 0) ? b : a));
    return { fileId: p.file_id, name: `photo_${stamp}_${msg.message_id}.jpg`, size: p.file_size ?? 0, mime: "image/jpeg" };
  }
  const pick = (o: any, fallback: string, mime: string): TgFile => ({
    fileId: o.file_id, name: o.file_name || fallback, size: o.file_size ?? 0, mime: o.mime_type || mime,
  });
  if (msg.document) return pick(msg.document, `file_${stamp}`, "application/octet-stream");
  if (msg.video) return pick(msg.video, `video_${stamp}.mp4`, "video/mp4");
  if (msg.animation) return pick(msg.animation, `animation_${stamp}.mp4`, "video/mp4");
  if (msg.audio) return pick(msg.audio, `audio_${stamp}.mp3`, "audio/mpeg");
  if (msg.voice) return pick(msg.voice, `voice_${stamp}.ogg`, "audio/ogg");
  if (msg.video_note) return pick(msg.video_note, `video_note_${stamp}.mp4`, "video/mp4");
  if (msg.sticker) {
    const ext = msg.sticker.is_video ? "webm" : msg.sticker.is_animated ? "tgs" : "webp";
    return pick(msg.sticker, `sticker_${stamp}.${ext}`, "image/webp");
  }
  return undefined;
}

// Имя файла из чужих данных: без путей и служебных символов, не длиннее 200 знаков.
export function safeFileName(name: string): string {
  const s = name.replace(/[\\/\u0000-\u001f\u007f"]/g, "_").replace(/^\.+/, "_").trim().slice(0, 200);
  return s || "file";
}
