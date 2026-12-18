#!/usr/bin/env node
// Запасная озвучка через OpenAI — на случай, когда ElevenLabs недоступен.
//
//   OPENAI_API_KEY=… [OPENAI_BASE_URL=https://api.openai.com] node scripts/narrate-openai.mjs
//
// Звук кладётся в public/audio-openai/, чтобы не смешивать с голосом ElevenLabs из public/audio/.
// Время якорных слов берётся из распознавания готового звука (whisper-1, по словам);
// если распознать не вышло — пропорционально месту слова в тексте.
// Итог — src/timing.json. Чтобы переозвучить сцену, удалите её mp3.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.env.OPENAI_TTS_DIR ?? "audio-openai";
if (!/^[A-Za-z0-9_-]+$/.test(DIR)) { console.error("OPENAI_TTS_DIR: только имя папки внутри public/, без путей"); process.exit(2); }
const outDir = join(root, "public", DIR);
mkdirSync(outDir, { recursive: true });
const scenes = JSON.parse(readFileSync(join(root, "narration.json"), "utf8"));
const key = process.env.OPENAI_API_KEY;
if (!key) { console.error("Не задана переменная окружения OPENAI_API_KEY"); process.exit(2); }
// Ключ уходит только по https: адрес из окружения проверяется до первого запроса.
const baseUrl = new URL(process.env.OPENAI_BASE_URL ?? "https://api.openai.com");
if (baseUrl.protocol !== "https:") { console.error("OPENAI_BASE_URL должен начинаться с https://"); process.exit(2); }
const base = baseUrl.origin + baseUrl.pathname.replace(/\/+$/, "").replace(/\/v1$/, "");
const VOICE = process.env.OPENAI_TTS_VOICE ?? "ash";
const MODEL = process.env.OPENAI_TTS_MODEL ?? "gpt-4o-mini-tts";
const STYLE = process.env.OPENAI_TTS_STYLE ?? "Официальный диктор, русский язык, московское произношение. Подача сухая, нейтральная, деловая: без эмоций, без восторга, без вопросительных и восходящих интонаций, без актёрской игры. Темп быстрый и ровный, как в выпуске новостей. Паузы между предложениями короткие.";

const plain = (s) => s.replace(/\u0301/g, ""); // знаки ударения нужны только ElevenLabs
const norm = (w) => w.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]/g, "");

async function speak(text, file) {
  const res = await fetch(`${base}/v1/audio/speech`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, voice: VOICE, input: text, instructions: STYLE, response_format: "mp3" }),
  });
  if (!res.ok) throw new Error(`озвучка: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

async function words(file) {
  const form = new FormData();
  form.set("file", new Blob([readFileSync(file)], { type: "audio/mpeg" }), "scene.mp3");
  form.set("model", "whisper-1");
  form.set("language", "ru");
  form.set("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  const res = await fetch(`${base}/v1/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${process.env.OPENAI_ASR_KEY ?? key}` }, body: form });
  if (!res.ok) throw new Error(`распознавание: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).words ?? [];
}

const timing = [];
for (const s of scenes) {
  if (!/^[A-Za-z0-9_-]+$/.test(s.id)) throw new Error(`недопустимый id сцены: ${s.id}`);
  const text = plain(s.text);
  const mp3 = join(outDir, `${s.id}.mp3`);
  const meta = join(outDir, `${s.id}.words.json`);
  if (!existsSync(mp3)) { await speak(text, mp3); console.log(`+ ${s.id}`); }
  const duration = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3], { encoding: "utf8" }).trim());
  if (!existsSync(meta)) {
    try { writeFileSync(meta, JSON.stringify(await words(mp3))); } catch (e) { console.log(`  ${s.id}: ${e.message}`); }
  }
  const heard = existsSync(meta) ? JSON.parse(readFileSync(meta, "utf8")) : [];
  const cues = {};
  let from = 0;
  let exact = 0;
  for (const [name, anchorRaw] of Object.entries(s.cues ?? {})) {
    const anchor = plain(anchorRaw);
    const idx = text.indexOf(anchor);
    if (idx < 0) throw new Error(`${s.id}: якорь «${anchor}» не найден в тексте`);
    const [w1, w2] = anchor.split(/\s+/).map(norm);
    let hit = -1;
    for (let i = from; i < heard.length; i++) {
      const a = norm(heard[i].word);
      if (a.slice(0, 4) === w1.slice(0, 4) && (!w2 || !heard[i + 1] || norm(heard[i + 1].word).slice(0, 3) === w2.slice(0, 3))) { hit = i; break; }
    }
    if (hit >= 0) { cues[name] = Math.round(heard[hit].start * 100) / 100; from = hit; exact++; }
    else cues[name] = Math.round((idx / text.length) * duration * 100) / 100;
  }
  console.log(`  ${s.id}: ${duration.toFixed(2)} с, якорей по звуку ${exact} из ${Object.keys(cues).length}`);
  timing.push({ id: s.id, audio: true, src: `${DIR}/${s.id}.mp3`, duration: Math.round(duration * 100) / 100, cues });
}
writeFileSync(join(root, "src", "timing.json"), JSON.stringify(timing, null, 2) + "\n");
console.log(`тайминги: речь ${timing.reduce((a, t) => a + t.duration, 0).toFixed(1)} с`);
