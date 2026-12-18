#!/usr/bin/env node
// Озвучка ролика через ElevenLabs и расчёт таймингов сцен.
//
//   node scripts/narrate.mjs --list                  показать голоса учётной записи
//   node scripts/narrate.mjs --voice "часть имени"   озвучить сцены этим голосом
//   node scripts/narrate.mjs --estimate              без озвучки: оценить длительность по длине текста
//
// Ключ — только из переменной окружения ELEVENLABS_API_KEY, в файлы не пишется.
// Готовые сцены не переозвучиваются: чтобы переделать сцену, удалите public/audio/<id>.mp3.
// Итог — src/timing.json: длительность каждой сцены и время якорных слов (cues) из narration.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const audioDir = join(root, "public", "audio");
mkdirSync(audioDir, { recursive: true });
const scenes = JSON.parse(readFileSync(join(root, "narration.json"), "utf8"));
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const estimateOnly = args.includes("--estimate");
const MODEL_ID = process.env.ELEVENLABS_MODEL_ID ?? "eleven_multilingual_v2";
const API = "https://api.elevenlabs.io";

function apiKey() {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key || !/^[\x21-\x7e]+$/.test(key)) {
    console.error("Не задана переменная окружения ELEVENLABS_API_KEY (или в ней не ключ).");
    process.exit(2);
  }
  return key;
}

async function listVoices() {
  const res = await fetch(`${API}/v2/voices?page_size=100`, { headers: { "xi-api-key": apiKey() } });
  if (!res.ok) throw new Error(`голоса: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).voices ?? [];
}

if (args.includes("--list")) {
  for (const v of await listVoices()) console.log(`${v.voice_id}  ${v.name}  [${v.category ?? ""}]`);
  process.exit(0);
}

// Время якорного слова: по разметке символов от ElevenLabs или пропорционально месту в тексте.
function cueTimes(scene, duration, alignment) {
  const out = {};
  for (const [name, anchor] of Object.entries(scene.cues ?? {})) {
    const idx = scene.text.indexOf(anchor);
    if (idx < 0) throw new Error(`${scene.id}: якорь «${anchor}» не найден в тексте`);
    const t = alignment ? alignment.character_start_times_seconds[idx] : (idx / scene.text.length) * duration;
    out[name] = Math.round(t * 100) / 100;
  }
  return out;
}

let voiceId = process.env.ELEVENLABS_VOICE_ID;
if (!estimateOnly && !voiceId) {
  const want = opt("--voice");
  if (!want) { console.error('Укажите голос: --voice "часть имени" или ELEVENLABS_VOICE_ID. Список: --list'); process.exit(2); }
  const found = (await listVoices()).filter((v) => v.name.toLowerCase().includes(want.toLowerCase()));
  if (found.length !== 1) {
    console.error(found.length ? `Под «${want}» подходят несколько голосов:` : `Голос «${want}» не найден.`);
    for (const v of found) console.error(`  ${v.voice_id}  ${v.name}`);
    process.exit(2);
  }
  voiceId = found[0].voice_id;
  console.log(`голос: ${found[0].name}`);
}

const timing = [];
for (let i = 0; i < scenes.length; i++) {
  const s = scenes[i];
  if (!/^[A-Za-z0-9_-]+$/.test(s.id)) throw new Error(`недопустимый id сцены: ${s.id}`);
  const mp3 = join(audioDir, `${s.id}.mp3`);
  const meta = join(audioDir, `${s.id}.json`);
  if (!estimateOnly && !existsSync(mp3)) {
    const res = await fetch(`${API}/v1/text-to-speech/${voiceId}/with-timestamps?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": apiKey(), "content-type": "application/json" },
      body: JSON.stringify({
        text: s.text, model_id: MODEL_ID, language_code: MODEL_ID === "eleven_multilingual_v2" ? undefined : "ru",
        previous_text: scenes[i - 1]?.text, next_text: scenes[i + 1]?.text,
        voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true },
      }),
    });
    if (!res.ok) { console.error(`! ${s.id}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`); process.exit(1); }
    const body = await res.json();
    writeFileSync(mp3, Buffer.from(body.audio_base64, "base64"));
    writeFileSync(meta, JSON.stringify(body.alignment));
    console.log(`+ ${s.id}`);
  }
  if (existsSync(mp3) && existsSync(meta)) {
    const al = JSON.parse(readFileSync(meta, "utf8"));
    const duration = Math.max(...al.character_end_times_seconds);
    timing.push({ id: s.id, audio: true, duration: Math.round(duration * 100) / 100, cues: cueTimes(s, duration, al) });
  } else {
    const duration = Math.round((s.text.length / 14.5 + 0.4) * 100) / 100;
    timing.push({ id: s.id, audio: false, duration, cues: cueTimes(s, duration, null) });
  }
}
writeFileSync(join(root, "src", "timing.json"), JSON.stringify(timing, null, 2) + "\n");
const total = timing.reduce((a, t) => a + t.duration, 0);
console.log(`тайминги: ${timing.length} сцен, речь ${total.toFixed(1)} с, с озвучкой: ${timing.filter((t) => t.audio).length}`);
