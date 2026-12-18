// Общие детали ролика: цвета, шрифты, шестиугольник, появление по времени, каркас сцены.
import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont as loadManrope } from "@remotion/google-fonts/Manrope";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

export const FONT = loadManrope("normal", { weights: ["500", "700", "800"], subsets: ["cyrillic", "latin"] }).fontFamily;
export const MONO = loadMono("normal", { weights: ["500"], subsets: ["cyrillic", "latin"] }).fontFamily;

// Цвет закреплён за смыслом: коралловый — Битрикс24, фиолетовый — мост, синий — Telegram, розовый — человек.
export const C = {
  coral: "#E98C8C",
  pink: "#D56FA2",
  violet: "#9C6DC4",
  blue: "#4B74C5",
  ink: "#45454B",
  mute: "#8E8E99",
  line: "#E4E4EB",
  soft: "#F6F6F9",
  white: "#FFFFFF",
};
export const SHADOW = "0 18px 40px rgba(70, 70, 110, 0.13)";

// Прогресс появления 0→1, начиная с секунды `at` (время от начала сцены).
export function useAppear(at: number, config: { damping: number; stiffness?: number } = { damping: 200 }): number {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - at * fps, fps, config });
}

export const Pop: React.FC<{
  at: number;
  dy?: number;
  dx?: number;
  scale?: number;
  bounce?: boolean;
  style?: React.CSSProperties;
  children: React.ReactNode;
}> = ({ at, dy = 26, dx = 0, scale = 1, bounce = false, style, children }) => {
  const p = useAppear(at, bounce ? { damping: 16, stiffness: 180 } : { damping: 200 });
  const s = interpolate(p, [0, 1], [scale, 1]);
  return (
    <div
      style={{
        opacity: interpolate(p, [0, 0.6], [0, 1], { extrapolateRight: "clamp" }),
        transform: `translate(${(1 - p) * dx}px, ${(1 - p) * dy}px) scale(${s})`,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

// Шестиугольник остриём вверх со скруглёнными углами и тонким внешним контуром, как в шаблоне.
export const Hex: React.FC<{
  w: number;
  color: string;
  filled?: boolean;
  outline?: boolean;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}> = ({ w, color, filled = true, outline = true, style, children }) => {
  const h = w * 1.1547;
  const pad = w * 0.09; // место под внешний контур
  const r = w * 0.055; // радиус скругления
  const pts = (inset: number) => {
    const x0 = inset * 0.92, x1 = w - inset * 0.92;
    return [
      [w / 2, inset], [x1, h / 4 + inset / 2], [x1, (3 * h) / 4 - inset / 2],
      [w / 2, h - inset], [x0, (3 * h) / 4 - inset / 2], [x0, h / 4 + inset / 2],
    ].map(([x, y]) => `${x + pad},${y + pad}`).join(" ");
  };
  return (
    <div style={{ position: "relative", width: w + pad * 2, height: h + pad * 2, ...style }}>
      <svg width={w + pad * 2} height={h + pad * 2} style={{ position: "absolute", inset: 0, overflow: "visible", filter: filled ? "drop-shadow(0 16px 22px rgba(70,70,110,0.16))" : undefined }}>
        {outline && <polygon points={pts(-pad * 0.55)} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" opacity={0.75} />}
        <polygon points={pts(r)} fill={filled ? color : C.white} stroke={filled ? color : color} strokeWidth={filled ? r * 2 : 3} strokeLinejoin="round" />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", color: filled ? C.white : C.ink, fontFamily: FONT }}>
        {children}
      </div>
    </div>
  );
};

// Круглая метка с буквой или цифрой.
export const Badge: React.FC<{ color: string; size?: number; filled?: boolean; style?: React.CSSProperties; children: React.ReactNode }> = ({ color, size = 64, filled = false, style, children }) => (
  <div
    style={{
      width: size, height: size, borderRadius: size, boxSizing: "border-box",
      background: filled ? color : C.white, border: `3px solid ${color}`, color: filled ? C.white : color,
      display: "flex", alignItems: "center", justifyContent: "center",
      fontFamily: FONT, fontWeight: 800, fontSize: size * 0.42, boxShadow: "0 8px 18px rgba(70,70,110,0.14)", ...style,
    }}
  >
    {children}
  </div>
);

export const Chip: React.FC<{ color: string; mono?: boolean; style?: React.CSSProperties; children: React.ReactNode }> = ({ color, mono, style, children }) => (
  <div
    style={{
      padding: "12px 26px", borderRadius: 40, border: `2.5px solid ${color}`, color, background: C.white,
      fontFamily: mono ? MONO : FONT, fontWeight: mono ? 500 : 700, fontSize: 28, whiteSpace: "nowrap", ...style,
    }}
  >
    {children}
  </div>
);

// Каркас сцены: заголовок по центру, подзаголовок, нижняя линия с номером. Плавный вход и выход.
export const Stage: React.FC<{ n: number; title?: string; sub?: string; children: React.ReactNode }> = ({ n, title, sub, children }) => {
  const frame = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const fade = Math.round(0.35 * fps);
  const opacity = interpolate(frame, [0, fade, durationInFrames - fade, durationInFrames], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const head = useAppear(0.1);
  return (
    <AbsoluteFill style={{ background: C.white, fontFamily: FONT, color: C.ink, opacity }}>
      {title && (
        <div style={{ position: "absolute", top: 78, left: 0, right: 0, textAlign: "center", opacity: head, transform: `translateY(${(1 - head) * -14}px)` }}>
          <div style={{ fontSize: 66, fontWeight: 800, letterSpacing: -1 }}>{title}</div>
          {sub && <div style={{ fontSize: 30, fontWeight: 500, color: C.mute, marginTop: 14 }}>{sub}</div>}
        </div>
      )}
      {children}
      <div style={{ position: "absolute", left: 90, bottom: 62, display: "flex", alignItems: "center", gap: 22, color: C.mute, fontSize: 22, fontWeight: 500 }}>
        <div style={{ width: 150, height: 2, background: C.line }} />
        github.com/dsbulin/b24_tg_bridge
      </div>
      <div style={{ position: "absolute", left: 960 - 23, bottom: 46, width: 46, height: 46, transform: "rotate(45deg)", background: "#F6D9DC", borderRadius: 8 }} />
      <div style={{ position: "absolute", left: 960 - 40, bottom: 46, width: 80, height: 46, display: "flex", alignItems: "center", justifyContent: "center", color: C.pink, fontWeight: 800, fontSize: 20 }}>{n}</div>
    </AbsoluteFill>
  );
};

// Рисованное окно: шапка с тремя точками и подписью.
export const Win: React.FC<{ w: number; h: number; color: string; label: string; style?: React.CSSProperties; children?: React.ReactNode }> = ({ w, h, color, label, style, children }) => (
  <div style={{ width: w, height: h, borderRadius: 22, background: C.white, boxShadow: SHADOW, border: `2px solid ${C.line}`, overflow: "hidden", position: "relative", ...style }}>
    <div style={{ height: 58, background: color, display: "flex", alignItems: "center", padding: "0 22px", gap: 9 }}>
      {[0, 1, 2].map((i) => <div key={i} style={{ width: 13, height: 13, borderRadius: 13, background: "rgba(255,255,255,0.65)" }} />)}
      <div style={{ color: C.white, fontFamily: FONT, fontWeight: 700, fontSize: 23, marginLeft: 12, whiteSpace: "nowrap" }}>{label}</div>
    </div>
    {children}
  </div>
);

// Серая «строка текста» в макете.
export const Bar: React.FC<{ w: number; color?: string; h?: number; style?: React.CSSProperties }> = ({ w, color = C.line, h = 14, style }) => (
  <div style={{ width: w, height: h, borderRadius: h, background: color, ...style }} />
);
