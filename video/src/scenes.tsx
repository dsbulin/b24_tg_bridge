// Десять сцен ролика. Каждая получает времена якорных слов диктора (cues, в секундах от начала сцены).
import React from "react";
import QRCode from "qrcode";
import { Easing, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Badge, Bar, C, Chip, FONT, Hex, MONO, Pop, SHADOW, Stage, useAppear, Win } from "./kit";

export type Cues = Record<string, number>;
type P = { cues: Cues };
const abs = (x: number, y: number, extra: React.CSSProperties = {}): React.CSSProperties => ({ position: "absolute", left: x, top: y, ...extra });

// Линия, которая дорисовывается с секунды `at`.
const Draw: React.FC<{ d: string; at: number; color: string; dash?: boolean; width?: number }> = ({ d, at, color, dash, width = 3 }) => {
  const p = useAppear(at);
  return (
    <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" pathLength={1}
      strokeDasharray={dash ? "0.02 0.025" : "1 1"} strokeDashoffset={dash ? 0 : 1 - p} opacity={dash ? p : 1} />
  );
};

// ───────────────────────── 1. Титул
export const S01: React.FC<P> = ({ cues }) => (
  <Stage n={1}>
    {[[250, 190, C.coral, 0.15], [1490, 150, C.blue, 0.3], [330, 650, C.violet, 0.45], [1420, 690, C.pink, 0.6]].map(([x, y, c, at], i) => (
      <Pop key={i} at={at as number} scale={0.6} dy={0} style={abs(x as number, y as number)}>
        <Hex w={150} color={c as string} filled={false} />
      </Pop>
    ))}
    <Pop at={0.1} scale={0.7} dy={0} bounce style={abs(960 - 110, 170)}>
      <Img src={staticFile("avatar.jpg")} style={{ width: 220, height: 220, borderRadius: 54, boxShadow: SHADOW }} />
    </Pop>
    <Pop at={cues.title + 0.25} style={abs(0, 440, { width: 1920, textAlign: "center" })}>
      <div style={{ fontSize: 118, fontWeight: 800, letterSpacing: -3 }}>Мост чатов</div>
    </Pop>
    <Pop at={cues.title + 0.9} style={abs(0, 600, { width: 1920, display: "flex", justifyContent: "center", alignItems: "center", gap: 30, fontSize: 60, fontWeight: 700 })}>
      <span style={{ color: C.coral }}>Битрикс24</span>
      <span style={{ color: C.violet }}>↔</span>
      <span style={{ color: C.blue }}>Telegram</span>
    </Pop>
    <div style={abs(0, 760, { width: 1920, display: "flex", justifyContent: "center", gap: 26 })}>
      <Pop at={cues.open}><Chip color={C.violet}>открытый код</Chip></Pop>
      <Pop at={cues.minutes}><Chip color={C.pink}>5 минут на установку</Chip></Pop>
    </div>
  </Stage>
);

// ───────────────────────── 2. Боль
const PortalWin: React.FC<{ name: string; at: number; grow: number; x: number; y: number; rot: number; late?: number }> = ({ name, at, grow, x, y, rot, late }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const unread = Math.max(0, Math.floor((t - grow) * 3.2));
  const lateP = useAppear(late ?? 9999);
  return (
    <Pop at={at} style={abs(x, y, { rotate: `${rot}deg` })}>
      <Win w={470} h={400} color={C.coral} label={name}>
        <div style={{ padding: 26, display: "flex", flexDirection: "column", gap: 20 }}>
          {[240, 320, 190].map((w, i) => (
            <div key={i} style={{ display: "flex", gap: 14, alignItems: "center" }}>
              <div style={{ width: 40, height: 40, borderRadius: 40, background: "#F7DADA" }} />
              <div style={{ display: "flex", flexDirection: "column", gap: 9 }}><Bar w={w * 0.5} color="#EFC4C4" h={12} /><Bar w={w} /></div>
            </div>
          ))}
          {late !== undefined && (
            <div style={{ marginTop: 4, padding: "16px 20px", borderRadius: 18, background: interpolate(lateP, [0, 1], [0, 1]) > 0.5 ? C.pink : C.soft, color: lateP > 0.5 ? C.white : C.mute, fontWeight: 700, fontSize: 23, transform: `scale(${1 + lateP * 0.05})` }}>
              «Срочно, нужен ответ»
            </div>
          )}
        </div>
        {unread > 0 && <Badge color={C.pink} filled size={62} style={{ position: "absolute", right: 16, top: 70 }}>{Math.min(unread, 99)}</Badge>}
      </Win>
    </Pop>
  );
};

export const S02: React.FC<P> = ({ cues }) => {
  const tabs = ["Клиент А", "Клиент Б", "Клиент В", "Клиент Г", "Клиент Д", "Клиент Е", "Клиент Ж"];
  return (
    <Stage n={2} title="Несколько порталов — несколько вкладок" sub="У каждого клиента свой Битрикс24 и свои чаты">
      <div style={abs(150, 250, { display: "flex", gap: 12 })}>
        {tabs.map((t, i) => (
          <Pop key={t} at={i < 3 ? cues.portals + i * 0.25 : cues.tabs + (i - 3) * 0.22} dy={14}>
            <div style={{ padding: "12px 26px", borderRadius: "16px 16px 0 0", background: i < 3 ? "#FBE4E4" : C.soft, border: `2px solid ${C.line}`, borderBottom: "none", fontSize: 24, fontWeight: 700, color: i < 3 ? C.coral : C.mute, whiteSpace: "nowrap" }}>{t}</div>
          </Pop>
        ))}
      </div>
      <PortalWin name="Портал · Клиент А" at={cues.portals} grow={cues.sink} x={190} y={410} rot={-5} />
      <PortalWin name="Портал · Клиент Б" at={cues.portals + 0.3} grow={cues.sink + 0.3} x={725} y={380} rot={0} late={cues.late} />
      <PortalWin name="Портал · Клиент В" at={cues.portals + 0.6} grow={cues.sink + 0.15} x={1260} y={410} rot={5} />
      <Pop at={cues.late + 0.15} bounce scale={0.6} dy={0} style={abs(0, 835, { width: 1920, display: "flex", justifyContent: "center" })}>
        <Chip color={C.pink} style={{ background: C.pink, color: C.white, fontSize: 30 }}>замечено через 3 часа</Chip>
      </Pop>
    </Stage>
  );
};

// ───────────────────────── 3. Решение
// Пилюля-сообщение, которая летит из точки в точку.
const Fly: React.FC<{ at: number; dur?: number; from: [number, number]; to: [number, number]; color: string; children: React.ReactNode }> = ({ at, dur = 0.8, from, to, color, children }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = interpolate(frame / fps, [at, at + dur], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  if (frame / fps < at || p >= 1) return null;
  return (
    <div style={abs(from[0] + (to[0] - from[0]) * p, from[1] + (to[1] - from[1]) * p, { transform: "translate(-50%, -50%)", opacity: interpolate(p, [0, 0.12, 0.88, 1], [0, 1, 1, 0]) })}>
      <div style={{ padding: "12px 24px", borderRadius: 30, background: color, color: C.white, fontSize: 25, fontWeight: 700, whiteSpace: "nowrap", boxShadow: SHADOW }}>{children}</div>
    </div>
  );
};

export const S03: React.FC<P> = ({ cues }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const topics = [["Клиент А · Проект", C.coral], ["Клиент Б · Поддержка", C.pink], ["Клиент В · Запуск", C.violet]] as const;
  const hy = [215, 425, 635]; // шестиугольники порталов; центр — y + 105
  const rowY = [422, 522, 622]; // центры строк топиков на экране
  const tIn = Math.min(cues.topics + 1.6, cues.reply - 2.4); // сообщение летит из портала Б в топик
  const tDive = cues.reply - 1.3; // погружение в топик
  const tType = cues.reply + 0.2; // печатаем ответ
  const tBack = cues.asYou; // ответ летит обратно в портал Б
  const arrived = t > tIn + 0.8;
  const dive = useAppear(tDive);
  const landed = useAppear(tBack + 0.8);
  const reply = "Согласовано, запускаем";
  const typed = reply.slice(0, Math.max(0, Math.round(((t - tType) / 0.9) * reply.length)));
  const sent = t > tBack;
  const dim = interpolate(dive, [0, 1], [1, 0.18]); // остальные порталы и линии гаснут: работаем с порталом Б
  return (
    <Stage n={3} title="Один чат портала — один топик в боте" sub="Все порталы — в одном личном чате с ботом в Telegram">
      {hy.map((y, i) => (
        <Pop key={i} at={0.25 + i * 0.18} dx={-30} dy={0} style={abs(170, y)}>
          <div style={{ opacity: i === 1 ? 1 : dim, transform: `scale(${i === 1 ? 1 + landed * 0.06 : 1})` }}>
            <Hex w={158} color={C.coral}><div style={{ fontSize: 25, fontWeight: 800, lineHeight: 1.2 }}>Портал<br />{"АБВ"[i]}</div></Hex>
          </div>
        </Pop>
      ))}
      <svg width={1920} height={1080} style={abs(0, 0)}>
        {hy.map((y, i) => (
          <g key={i} opacity={i === 1 ? 1 : dim}>
            <Draw at={cues.gather + 0.3 + i * 0.2} color={i === 1 ? C.pink : C.violet} width={i === 1 ? 4 : 3} d={`M 368 ${y + 105} C 640 ${y + 105}, 680 ${rowY[i]}, 940 ${rowY[i]}`} />
          </g>
        ))}
      </svg>
      <Pop at={cues.gather + 0.5} dx={40} dy={0} style={abs(940, 250)}>
        <Win w={680} h={560} color={C.blue} label="Telegram · личный чат с ботом">
          {/* Список топиков */}
          <div style={{ position: "absolute", left: 0, right: 0, top: 58, bottom: 0, opacity: 1 - dive, transform: `scale(${1 + dive * 0.25})`, transformOrigin: "50% 42%" }}>
            <Pop at={cues.topics - 0.2} dy={10} style={{ position: "absolute", left: 26, top: 22, fontSize: 24, fontWeight: 800, color: C.blue, letterSpacing: 0.5 }}>ТОПИКИ В БОТЕ · по одному на чат портала</Pop>
            {topics.map(([name, col], i) => (
              <Pop key={name} at={cues.topics + i * 0.3} dy={16} style={{ position: "absolute", left: 24, right: 24, top: 72 + i * 100 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "0 20px", height: 84, borderRadius: 18, background: i === 1 && arrived ? "#FBE3EE" : C.soft, border: `3px solid ${i === 1 && arrived ? C.pink : "transparent"}`, boxSizing: "border-box" }}>
                  <Badge color={col} filled size={50}>#</Badge>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 27, fontWeight: 700 }}>{name}</div>
                    <div style={{ fontSize: 20, fontWeight: 500, color: C.mute, marginTop: 4 }}>{i === 1 && arrived ? "Мария: Когда запускаем?" : "топик"}</div>
                  </div>
                  {i === 1 && arrived && <Badge color={C.pink} filled size={40}>1</Badge>}
                </div>
              </Pop>
            ))}
          </div>
          {/* Внутри топика */}
          <div style={{ position: "absolute", left: 0, right: 0, top: 58, bottom: 0, opacity: dive, transform: `scale(${0.86 + dive * 0.14})`, transformOrigin: "50% 42%", padding: "22px 26px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16, paddingBottom: 18, borderBottom: `2px solid ${C.line}` }}>
              <Badge color={C.pink} filled size={50}>#</Badge>
              <div style={{ fontSize: 29, fontWeight: 800 }}>Клиент Б · Поддержка</div>
              <div style={{ marginLeft: "auto", padding: "6px 16px", borderRadius: 20, background: "#FBE3EE", color: C.pink, fontSize: 20, fontWeight: 800 }}>топик в боте</div>
            </div>
            <div style={{ alignSelf: "flex-start", padding: "14px 22px", borderRadius: "22px 22px 22px 6px", background: C.soft }}>
              <div style={{ fontSize: 19, fontWeight: 800, color: C.coral }}>Мария Иванова · портал Б</div>
              <div style={{ fontSize: 27, fontWeight: 700, marginTop: 4 }}>Когда запускаем?</div>
            </div>
            {typed && (
              <div style={{ alignSelf: "flex-end", padding: "16px 24px", borderRadius: "22px 22px 6px 22px", background: C.blue, color: C.white, fontSize: 27, fontWeight: 700 }}>{typed}{!sent && typed.length < reply.length ? "▍" : ""}</div>
            )}
            {sent && <div style={{ alignSelf: "flex-end", fontSize: 21, fontWeight: 700, color: C.pink, opacity: landed }}>✓ ушло в чат портала Б</div>}
          </div>
        </Win>
      </Pop>
      <Fly at={tIn} from={[400, 530]} to={[930, 522]} color={C.coral}>Когда запускаем?</Fly>
      <Fly at={tBack} from={[930, 522]} to={[400, 530]} color={C.blue}>{reply}</Fly>
      <Pop at={tBack + 0.8} dy={16} bounce scale={0.85} style={abs(380, 585)}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "14px 22px", borderRadius: 22, background: C.white, border: `2.5px solid ${C.coral}`, boxShadow: SHADOW }}>
          <Badge color={C.pink} filled size={50}>Вы</Badge>
          <div>
            <div style={{ fontSize: 19, fontWeight: 800, color: C.coral }}>чат портала Б · от вашего имени</div>
            <div style={{ fontSize: 26, fontWeight: 700 }}>{reply}</div>
          </div>
        </div>
      </Pop>
    </Stage>
  );
};

// ───────────────────────── 4. Как устроено
const Flow: React.FC<{ x1: number; x2: number; y: number; at: number; color: string; back?: boolean }> = ({ x1, x2, y, at, color, back }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = useAppear(at);
  const t = Math.max(0, frame / fps - at);
  const dots = [0, 0.34, 0.67].map((o) => (t * 0.55 + o) % 1);
  return (
    <svg width={1920} height={1080} style={abs(0, 0)}>
      <line x1={x1} y1={y} x2={x1 + (x2 - x1) * p} y2={y} stroke={color} strokeWidth={3} strokeLinecap="round" opacity={0.55} />
      {p > 0.95 && dots.map((d, i) => {
        const k = back ? 1 - d : d;
        return <circle key={i} cx={x1 + (x2 - x1) * k} cy={y} r={9} fill={color} opacity={Math.sin(d * Math.PI)} />;
      })}
      {p > 0.95 && <path d={back ? `M ${x1 + 16} ${y - 11} L ${x1} ${y} L ${x1 + 16} ${y + 11}` : `M ${x2 - 16} ${y - 11} L ${x2} ${y} L ${x2 - 16} ${y + 11}`} fill="none" stroke={color} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
};

export const S04: React.FC<P> = ({ cues }) => {
  const nodes = [
    { x: 150, c: C.coral, name: "Битрикс24", sub: "чат портала", note: "очередь событий мессенджера", at: 0.3 },
    { x: 770, c: C.violet, name: "Мост", sub: "Cloudflare", note: "Workers · база D1 · архив", at: cues.cloud },
    { x: 1390, c: C.blue, name: "Telegram", sub: "топик", note: "личный чат с ботом", at: 0.6 },
  ];
  return (
    <Stage n={4} title="Как это устроено" sub="Мост стоит между порталом и Telegram">
      {nodes.map((n) => (
        <Pop key={n.name} at={n.at} scale={0.8} dy={0} style={abs(n.x, 300)}>
          <Hex w={320} color={n.c}>
            <div style={{ fontSize: 44, fontWeight: 800 }}>{n.name}</div>
            <div style={{ fontSize: 26, fontWeight: 500, opacity: 0.92, marginTop: 6 }}>{n.sub}</div>
          </Hex>
          <div style={{ textAlign: "center", fontSize: 25, fontWeight: 500, color: C.mute, marginTop: 6 }}>{n.note}</div>
        </Pop>
      ))}
      <Flow x1={540} x2={760} y={470} at={cues.poll} color={C.coral} />
      <Flow x1={1160} x2={1380} y={470} at={cues.forward} color={C.violet} />
      <Flow x1={1160} x2={1380} y={560} at={cues.back} color={C.blue} back />
      <Flow x1={540} x2={760} y={560} at={cues.back + 0.5} color={C.violet} back />
      <Pop at={cues.poll + 0.2} bounce scale={0.5} dy={0} style={abs(650 - 85, 350)}>
        <Badge color={C.coral} size={0} style={{ width: 170, height: 62, fontSize: 27, borderRadius: 40 }}>раз в 10 с</Badge>
      </Pop>
      <Pop at={cues.back + 0.3} style={abs(0, 850, { width: 1920, display: "flex", justifyContent: "center" })}>
        <Chip color={C.pink}>в портал сообщения уходят от вашего имени</Chip>
      </Pop>
    </Stage>
  );
};

// ───────────────────────── 5. Что переносится
export const S05: React.FC<P> = ({ cues }) => {
  const items = [
    ["Текст", "жирный, курсив,\nссылки, код", C.coral, cues.c1],
    ["Ответы\nи цитаты", "на то же\nсообщение", C.pink, cues.c2],
    ["Реакции", "в обе\nстороны", "#B76BB4", cues.c3],
    ["Файлы", "фото, видео,\nальбомы", C.violet, cues.c4],
    ["Архив", "с поиском,\nхранится у вас", C.blue, cues.c5],
  ] as const;
  const w = 310;
  return (
    <Stage n={5} title="Что переносится" sub="Почти всё, чем вы пользуетесь в рабочем чате">
      {items.map(([t, d, c, at], i) => (
        <Pop key={i} at={at} scale={0.75} dy={30} style={abs(96 + i * 338, 300)}>
          <Hex w={w} color={c}>
            <div style={{ fontSize: 36, fontWeight: 800, lineHeight: 1.15, whiteSpace: "pre-line" }}>{t}</div>
            <div style={{ fontSize: 23, fontWeight: 500, lineHeight: 1.3, marginTop: 12, whiteSpace: "pre-line", opacity: 0.95 }}>{d}</div>
          </Hex>
          <Badge color={c} size={70} style={{ position: "absolute", left: 4, top: 64 }}>{i + 1}</Badge>
        </Pop>
      ))}
      <Pop at={cues.c5 + 1.6} style={abs(0, 800, { width: 1920, display: "flex", justifyContent: "center", gap: 24 })}>
        <Chip color={C.violet}>большие файлы — ссылкой на сообщение</Chip>
        <Chip color={C.blue}>несколько порталов сразу</Chip>
      </Pop>
    </Stage>
  );
};

// ───────────────────────── 6. Чего не нужно
const Crossed: React.FC<{ at: number; x: number; label: string }> = ({ at, x, label }) => {
  const p = useAppear(at + 0.35);
  return (
    <Pop at={at} scale={0.8} dy={0} style={abs(x, 330)}>
      <Hex w={300} color="#C9C9D3" filled={false}>
        <div style={{ fontSize: 31, fontWeight: 700, color: C.mute, lineHeight: 1.2, whiteSpace: "pre-line" }}>{label}</div>
      </Hex>
      <svg width={354} height={400} style={{ position: "absolute", inset: 0 }}>
        <line x1={70} y1={90} x2={70 + 214 * p} y2={90 + 220 * p} stroke={C.coral} strokeWidth={9} strokeLinecap="round" />
      </svg>
    </Pop>
  );
};

export const S06: React.FC<P> = ({ cues }) => (
  <Stage n={6} title="На портал ничего не ставится" sub="Ни бота, ни приложения — только входящий вебхук">
    <Crossed at={cues.noBot} x={210} label={"Бот\nна портале"} />
    <Crossed at={cues.noApp} x={640} label={"Приложение\nиз маркетплейса"} />
    <Pop at={cues.hook} scale={0.7} dy={0} bounce style={abs(1180, 300)}>
      <Hex w={360} color={C.pink}>
        <div style={{ fontSize: 40, fontWeight: 800, lineHeight: 1.15 }}>Входящий<br />вебхук</div>
        <div style={{ display: "flex", gap: 12, marginTop: 18 }}>
          {["im", "disk"].map((s) => <div key={s} style={{ padding: "6px 20px", borderRadius: 30, background: "rgba(255,255,255,0.25)", fontFamily: MONO, fontSize: 26 }}>{s}</div>)}
        </div>
      </Hex>
    </Pop>
    <Pop at={cues.hook + 0.5} style={abs(1180, 760, { width: 425, textAlign: "center", fontSize: 25, color: C.mute, fontWeight: 500 })}>права: чаты и диск</Pop>
    <Pop at={cues.any} style={abs(0, 870, { width: 1920, display: "flex", justifyContent: "center" })}>
      <Chip color={C.violet}>подойдёт любому порталу, где можно создать входящий вебхук</Chip>
    </Pop>
  </Stage>
);

// ───────────────────────── 7. Установка
export const S07: React.FC<P> = ({ cues }) => {
  const steps = [
    ["База и выкатка", "wrangler deploy", C.coral, cues.k1],
    ["Бот в Telegram", "@BotFather → /newbot", C.pink, cues.k2],
    ["Вебхук на портале", "права: im, disk", "#B76BB4", cues.k3],
    ["Файл ключей", ".dev.vars", C.violet, cues.k4],
    ["Настройка", "node scripts/setup.mjs", "#7570C4", cues.k5],
    ["Первый чат", "node scripts/link.mjs", C.blue, cues.k6],
  ] as const;
  return (
    <Stage n={7} title="Установка — шесть шагов" sub="Своего сервера нет">
      <Pop at={cues.free} bounce scale={0.7} dy={0} style={abs(0, 262, { width: 1920, display: "flex", justifyContent: "center", gap: 20 })}>
        <Chip color={C.violet} style={{ background: C.violet, color: C.white, fontSize: 30 }}>Cloudflare Workers · бесплатный тариф</Chip>
      </Pop>
      {steps.map(([t, cmd, c, at], i) => (
        <Pop key={t} at={at} dy={30} style={abs(150 + (i % 3) * 550, 380 + Math.floor(i / 3) * 250)}>
          <div style={{ width: 520, height: 215, borderRadius: 26, background: C.white, boxShadow: SHADOW, border: `2px solid ${C.line}`, boxSizing: "border-box", padding: "28px 30px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <Badge color={c} filled size={62}>{i + 1}</Badge>
              <div style={{ fontSize: 34, fontWeight: 800 }}>{t}</div>
            </div>
            <div style={{ marginTop: 26, padding: "14px 20px", borderRadius: 14, background: C.soft, fontFamily: MONO, fontSize: 25, color: c, whiteSpace: "nowrap" }}>{cmd}</div>
          </div>
        </Pop>
      ))}
    </Stage>
  );
};

// ───────────────────────── 8. Через агента
export const S08: React.FC<P> = ({ cues }) => {
  const list = ["Зависимости и тесты", "База D1", "Выкатка моста", "Секреты Cloudflare", "Вебхук Telegram", "Привязка чата"];
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  return (
    <Stage n={8} title="Или поручите ИИ-агенту" sub="В репозитории лежат правила установки — AGENTS.md">
      <Pop at={0.3} dx={-40} dy={0} style={abs(170, 290)}>
        <Win w={760} h={560} color={C.violet} label="ИИ-агент">
          <div style={{ padding: 30, display: "flex", flexDirection: "column", gap: 24 }}>
            <Pop at={cues.file} dy={14} style={{ alignSelf: "flex-start" }}>
              <div style={{ padding: "12px 22px", borderRadius: 14, background: C.soft, fontFamily: MONO, fontSize: 26, color: C.violet }}>AGENTS.md</div>
            </Pop>
            <Pop at={cues.say + 0.5} dy={18} style={{ alignSelf: "flex-end" }}>
              <div style={{ padding: "18px 26px", borderRadius: "24px 24px 6px 24px", background: C.pink, color: C.white, fontSize: 31, fontWeight: 700 }}>Установи мост по AGENTS.md</div>
            </Pop>
            <Pop at={cues.run} dy={18} style={{ alignSelf: "flex-start" }}>
              <div style={{ padding: "18px 26px", borderRadius: "24px 24px 24px 6px", background: C.soft, fontSize: 28, fontWeight: 500, lineHeight: 1.35 }}>Ставлю по шагам, после каждого —<br />проверка.</div>
            </Pop>
            <Pop at={cues.keys} dy={18} style={{ alignSelf: "flex-start" }}>
              <div style={{ padding: "18px 26px", borderRadius: "24px 24px 24px 6px", background: C.soft, fontSize: 28, fontWeight: 500, lineHeight: 1.35, border: `2.5px solid ${C.pink}` }}>Впишите ключи в <span style={{ fontFamily: MONO, color: C.pink }}>.dev.vars</span> сами —<br />я их не вижу и не печатаю.</div>
            </Pop>
          </div>
        </Win>
      </Pop>
      <Pop at={cues.run - 0.2} dx={40} dy={0} style={abs(1040, 290)}>
        <div style={{ width: 700, height: 560, borderRadius: 26, background: C.white, boxShadow: SHADOW, border: `2px solid ${C.line}`, boxSizing: "border-box", padding: "34px 40px", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          {list.map((s, i) => {
            const done = t > cues.run + 0.35 + i * 0.42;
            return (
              <div key={s} style={{ display: "flex", alignItems: "center", gap: 22, fontSize: 32, fontWeight: 700, color: done ? C.ink : C.mute }}>
                <Badge color={done ? C.violet : "#C9C9D3"} filled={done} size={56}>{done ? "✓" : i + 1}</Badge>
                {s}
              </div>
            );
          })}
        </div>
      </Pop>
    </Stage>
  );
};

// ───────────────────────── 9. Честно
export const S09: React.FC<P> = ({ cues }) => {
  const cards = [
    ["10с", "Задержка до 10 секунд", "из портала в Telegram", C.coral, cues.q1],
    ["✕", "Без правок и удалений", "переносятся только новые сообщения", C.pink, cues.q2],
    ["1", "Бот отвечает только вам", "личный инструмент, а не общий чат", C.violet, cues.q3],
    ["✓", "Ключи и архив — у вас", "автору проекта ничего не передаётся", C.blue, cues.q4],
  ] as const;
  return (
    <Stage n={9} title="Честно об ограничениях" sub="Что стоит знать до установки">
      {cards.map(([b, t, d, c, at], i) => (
        <Pop key={t} at={at} dy={30} style={abs(180 + (i % 2) * 800, 300 + Math.floor(i / 2) * 285)}>
          <div style={{ width: 760, height: 240, borderRadius: 36, background: c, boxShadow: SHADOW, boxSizing: "border-box", padding: "0 44px 0 70px", color: C.white, display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <div style={{ fontSize: 40, fontWeight: 800 }}>{t}</div>
            <div style={{ fontSize: 27, fontWeight: 500, marginTop: 12, opacity: 0.95 }}>{d}</div>
          </div>
          <Badge color={c} size={92} style={{ position: "absolute", left: -46, top: 74, fontSize: b.length > 1 ? 30 : 40 }}>{b}</Badge>
        </Pop>
      ))}
    </Stage>
  );
};

// ───────────────────────── 10. Финал
const REPO_URL = "https://github.com/dsbulin/b24_tg_bridge";
const qr = QRCode.create(REPO_URL, { errorCorrectionLevel: "M" }).modules;

// QR-код рисуется квадратами: тёмное на белом, с полями — так его читает любая камера.
const Qr: React.FC<{ size: number }> = ({ size }) => {
  const n = qr.size;
  const quiet = 3;
  const cell = size / (n + quiet * 2);
  const rects: React.ReactNode[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (qr.data[y * n + x]) rects.push(<rect key={`${x}-${y}`} x={(x + quiet) * cell} y={(y + quiet) * cell} width={cell + 0.4} height={cell + 0.4} fill={C.ink} />);
  }
  return <svg width={size} height={size} style={{ background: C.white, display: "block" }}>{rects}</svg>;
};

export const S10: React.FC<P> = ({ cues }) => (
  <Stage n={10}>
    <Pop at={0.1} scale={0.7} dy={0} bounce style={abs(170, 190)}>
      <Img src={staticFile("avatar.jpg")} style={{ width: 150, height: 150, borderRadius: 38, boxShadow: SHADOW }} />
    </Pop>
    <Pop at={cues.code + 0.3} style={abs(170, 385, { fontSize: 104, fontWeight: 800, letterSpacing: -3 })}>Код открыт</Pop>
    <Pop at={cues.url} bounce scale={0.9} dy={0} style={abs(170, 560)}>
      <div style={{ padding: "22px 40px", borderRadius: 26, background: C.soft, border: `3px solid ${C.violet}`, fontFamily: MONO, fontSize: 42, color: C.violet, whiteSpace: "nowrap" }}>github.com/dsbulin/b24_tg_bridge</div>
    </Pop>
    <div style={abs(170, 720, { width: 1000, display: "flex", flexWrap: "wrap", gap: 20 })}>
      <Pop at={cues.take}><Chip color={C.coral}>лицензия MIT</Chip></Pop>
      <Pop at={cues.take + 0.2}><Chip color={C.pink}>без бота на портале</Chip></Pop>
      <Pop at={cues.take + 0.4}><Chip color={C.blue}>бесплатный тариф Cloudflare</Chip></Pop>
    </div>
    <Pop at={cues.url + 0.2} bounce scale={0.8} dy={0} style={abs(1250, 215)}>
      <div style={{ padding: 26, borderRadius: 40, background: C.white, border: `3px solid ${C.violet}`, boxShadow: SHADOW }}>
        <Qr size={440} />
        <div style={{ textAlign: "center", fontSize: 28, fontWeight: 700, color: C.violet, marginTop: 14 }}>наведите камеру</div>
      </div>
    </Pop>
  </Stage>
);

export const SCENES: Record<string, React.FC<P>> = { s01: S01, s02: S02, s03: S03, s04: S04, s05: S05, s06: S06, s07: S07, s08: S08, s09: S09, s10: S10 };
export const _font = FONT;
