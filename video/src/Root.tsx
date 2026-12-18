// Сборка ролика: сцены идут подряд, длительность каждой — речь диктора плюс пауза.
import React from "react";
import { Composition, Sequence, staticFile } from "remotion";
import { Audio } from "@remotion/media";
import timing from "./timing.json";
import { SCENES } from "./scenes";

export const FPS = 30;
const LEAD = 0.35; // тишина перед речью
const TAIL = 0.75; // пауза после речи
const frames = (sec: number) => Math.round(sec * FPS);
const LAST_HOLD = 3; // финальный кадр с QR-кодом держим дольше, чтобы успеть навести камеру
const plan = timing.map((t, i) => ({ ...t, len: frames(LEAD + t.duration + TAIL + (i === timing.length - 1 ? LAST_HOLD : 0)) }));
const total = plan.reduce((a, p) => a + p.len, 0);

const Bridge: React.FC = () => {
  let from = 0;
  return (
    <>
      {plan.map((p) => {
        const Scene = SCENES[p.id];
        const start = from;
        from += p.len;
        const cues = Object.fromEntries(Object.entries(p.cues).map(([k, v]) => [k, (v as number) + LEAD]));
        return (
          <Sequence key={p.id} from={start} durationInFrames={p.len} premountFor={FPS}>
            <Scene cues={cues} />
            {p.audio && (
              <Sequence from={frames(LEAD)} layout="none">
                <Audio src={staticFile((p as { src?: string }).src ?? `audio/${p.id}.mp3`)} />
              </Sequence>
            )}
          </Sequence>
        );
      })}
    </>
  );
};

export const Root: React.FC = () => (
  <Composition id="Bridge" component={Bridge} durationInFrames={total} fps={FPS} width={1920} height={1080} />
);
