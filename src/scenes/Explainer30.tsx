import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { FPS, HEIGHT, MUSIC_FILE, WIDTH, Pose, Expression, WorldScene } from "../contracts";
import Character from "../character/Character";
import World from "../world/World";


const GROUND_Y = 612; // feet line agreed with the world camera (85% of frame)

type Beat = {
  from: number; // seconds
  to: number;
  scene: WorldScene;
  mood: "neutral" | "bull" | "bear";
  pose: Pose;
  expression: Expression;
  facing: 1 | -1 | 0;
  talking?: boolean;
  caption: string;
  /** character centre x at start/end of the beat */
  x: [number, number];
  height?: number;
};

const BEATS: Beat[] = [
  { from: 0, to: 4, scene: "room", mood: "neutral", pose: "excited", expression: "happy", facing: 0, talking: true, caption: "Meet Rohan. He just discovered investing.", x: [640, 640], height: 500 },
  { from: 4, to: 9, scene: "city", mood: "bull", pose: "walk", expression: "happy", facing: 1, caption: "He walks straight toward the green chart...", x: [200, 900] },
  { from: 9, to: 14, scene: "stage", mood: "bull", pose: "idle", expression: "smirk", facing: 0, caption: "Everything goes up. Easy money, right?", x: [400, 400] },
  { from: 14, to: 17, scene: "stage", mood: "bear", pose: "panic", expression: "shocked", facing: 0, caption: "Then the market turns red.", x: [400, 400] },
  { from: 17, to: 20, scene: "stage", mood: "bear", pose: "slump", expression: "sad", facing: 0, caption: "He sold at the bottom.", x: [400, 400] },
  { from: 20, to: 23, scene: "room", mood: "neutral", pose: "think", expression: "smirk", facing: 0, talking: true, caption: "The fix is boring...", x: [640, 640] },
  { from: 23, to: 26, scene: "room", mood: "neutral", pose: "point", expression: "happy", facing: 0, talking: true, caption: "Buy slowly. Hold long.", x: [560, 560] },
  { from: 26, to: 30, scene: "vault", mood: "bull", pose: "excited", expression: "happy", facing: 0, talking: true, caption: "Follow for more money explainers.", x: [400, 400], height: 500 },
];

const BeatView: React.FC<{ b: Beat }> = ({ b }) => {
  const frame = useCurrentFrame();
  const len = (b.to - b.from) * FPS;
  const x = interpolate(frame, [0, len], b.x, { extrapolateRight: "clamp" });
  const fade = Math.min(1, frame / 6);
  const h = b.height ?? 560;
  return (
    <AbsoluteFill style={{ opacity: fade }}>
      <World scene={b.scene} mood={b.mood} shadowX={x} />
      <div style={{ position: "absolute", left: x - h * 0.3, top: GROUND_Y - h, width: h * 0.6, height: h }}>
        <Character pose={b.pose} expression={b.expression} facing={b.facing} height={h} talking={b.talking} />
      </div>
      <div style={{ position: "absolute", bottom: 36, width: WIDTH, textAlign: "center", fontFamily: "Arial, sans-serif", fontWeight: 800, fontSize: 40, color: "#fff", textShadow: "0 3px 10px rgba(0,0,0,.85)" }}>
        {b.caption}
      </div>
    </AbsoluteFill>
  );
};

export const Explainer30: React.FC = () => (
  <AbsoluteFill style={{ background: "#0b0f1d", width: WIDTH, height: HEIGHT }}>
    {BEATS.map((b) => (
      <Sequence key={b.from} from={b.from * FPS} durationInFrames={(b.to - b.from) * FPS}>
        <BeatView b={b} />
      </Sequence>
    ))}
    <Audio src={staticFile(MUSIC_FILE)} />
  </AbsoluteFill>
);
