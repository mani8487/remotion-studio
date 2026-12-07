import { interpolate } from "remotion";
import type { Expression, Pose } from "../contracts";

export const C = {
  skin: "#F2A65A",
  skinSh: "#D98A3F",
  hair: "#2B1A14",
  shirt: "#F5B800",
  shirtSh: "#D99A00",
  shorts: "#1F2A55",
  shortsSh: "#161F42",
  shoe: "#FFFFFF",
  shoeSh: "#E4E4EA",
  outline: "#1A120E",
  mouth: "#7A1F26",
  tongue: "#E8707A",
};
export const OL = 7; // outline thickness per side (design units; 1000 = full height)

export type V2 = [number, number];
export type View = "front" | "side";

export type LegJ = { ax: number; ay: number; rot: number; dir: number };
export type ArmJ = { hx: number; hy: number; dir: number; point?: boolean };
export type Joints = {
  bx: number;
  by: number;
  lean: number;
  headRot: number;
  headDX: number;
  headDY: number;
  sqx: number;
  sqy: number;
  legs: [LegJ, LegJ];
  arms: [ArmJ, ArmJ];
  armOverHead?: 0 | 1;
  look: V2;
  fx: { shock: number; sweat: number; arcs: number; arcSide: number; speed: number };
};

export const HIP_Y = 500;
export const GROUND = 1000;
export const ANKLE_Y = 938;
export const L_LEG = 221;
export const L_ARM = 120;
export const HIPS: Record<View, [number, number]> = { front: [-34, 34], side: [7, -7] };
export const SHOULDERS: Record<View, [V2, V2]> = {
  front: [[-68, 326], [68, 326]],
  side: [[6, 330], [-2, 330]],
};

const TAU = Math.PI * 2;
const sn = (t: number, period: number, ph = 0) => Math.sin((TAU * t) / period + ph);
const cs = (t: number, period: number, ph = 0) => Math.cos((TAU * t) / period + ph);

/** Two-bone IK: returns the middle joint (knee/elbow). dir flips the bend side. */
export function ik(s: V2, e: V2, l1: number, l2: number, dir: number): V2 {
  const dx = e[0] - s[0];
  const dy = e[1] - s[1];
  const d = Math.max(1, Math.hypot(dx, dy));
  const dc = Math.min(d, l1 + l2 - 0.5);
  const a = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dx / d;
  const uy = dy / d;
  return [s[0] + ux * a - uy * h * dir, s[1] + uy * a + ux * h * dir];
}

const base = (): Joints => ({
  bx: 0, by: 0, lean: 0, headRot: 0, headDX: 0, headDY: 0, sqx: 1, sqy: 1,
  legs: [{ ax: 0, ay: ANKLE_Y, rot: 0, dir: 1 }, { ax: 0, ay: ANKLE_Y, rot: 0, dir: -1 }],
  arms: [{ hx: 0, hy: 0, dir: 1 }, { hx: 0, hy: 0, dir: -1 }],
  look: [0, 0],
  fx: { shock: 0, sweat: 0, arcs: 0, arcSide: 1, speed: 0 },
});

export type Ctx = { t: number; raise: number };

export function defaultExpression(p: Pose): Expression {
  switch (p) {
    case "panic": return "shocked";
    case "slump": return "sad";
    case "think": return "smirk";
    case "idle": case "walk": case "excited": case "point": return "happy";
  }
}

export function poseJoints(p: Pose, v: View, { t, raise }: Ctx): Joints {
  const J = base();
  const F = v === "front";
  switch (p) {
    case "idle": {
      const s = sn(t, 96);
      const br = sn(t, 48);
      J.bx = 4 * s;
      J.by = 2.5 * br;
      J.lean = 0.8 * s + (F ? 0 : 1.5);
      J.headRot = 1.8 * sn(t, 96, 1.2);
      J.headDY = -1.5 * br;
      J.sqy = 1 + 0.006 * br;
      J.sqx = 1 - 0.003 * br;
      const sw = sn(t, 96, 0.8);
      if (F) {
        J.legs[0] = { ax: -50, ay: ANKLE_Y, rot: -5, dir: 1 };
        J.legs[1] = { ax: 50, ay: ANKLE_Y, rot: 5, dir: -1 };
        J.arms[0] = { hx: -122 + 3 * sw, hy: 528 + 2 * br, dir: 1 };
        J.arms[1] = { hx: 122 - 3 * sw, hy: 528 + 2 * br, dir: -1 };
      } else {
        J.legs[0] = { ax: 26, ay: ANKLE_Y, rot: 0, dir: -1 };
        J.legs[1] = { ax: -30, ay: ANKLE_Y, rot: 0, dir: -1 };
        J.arms[0] = { hx: 22 + 6 * sw, hy: 530 + 2 * br, dir: 1 };
        J.arms[1] = { hx: -2 - 5 * sw, hy: 525 + 2 * br, dir: 1 };
      }
      break;
    }
    case "walk": {
      const ph = (t % 24) / 24;
      const S = 112;
      const keys = [0, 0.3, 0.5, 0.7, 0.9, 1];
      const rots = [-12, 0, 28, 8, -18, -12];
      const leg = (u0: number): LegJ => {
        const u = ((u0 % 1) + 1) % 1;
        let x: number;
        let y = ANKLE_Y;
        if (u < 0.5) {
          x = S * (1 - 4 * u);
        } else {
          const w = (u - 0.5) / 0.5;
          const e = w * w * (3 - 2 * w);
          x = -S + 2 * S * e;
          y = ANKLE_Y - 80 * Math.sin(Math.PI * Math.pow(w, 0.8));
        }
        return { ax: x, ay: y, rot: interpolate(u, keys, rots), dir: -1 };
      };
      if (F) {
        const lift = (u: number) => 62 * Math.max(0, Math.sin(TAU * u));
        J.legs[0] = { ax: -46, ay: ANKLE_Y - lift(ph), rot: -5, dir: 1 };
        J.legs[1] = { ax: 46, ay: ANKLE_Y - lift(ph + 0.5), rot: 5, dir: -1 };
        J.by = -7 * cs(t, 12) + 3;
        J.bx = 8 * sn(t, 24);
        J.lean = 2 * sn(t, 24);
        J.headRot = -2.5 * sn(t, 24);
        J.arms[0] = { hx: -118, hy: 520 - 24 * sn(t, 24, Math.PI), dir: 1 };
        J.arms[1] = { hx: 118, hy: 520 - 24 * sn(t, 24), dir: -1 };
      } else {
        J.legs[0] = leg(ph);
        J.legs[1] = leg(ph + 0.5);
        J.by = -13 * Math.cos(2 * TAU * (ph - 0.25)) + 3;
        J.lean = 5 + 1.2 * Math.cos(2 * TAU * ph);
        J.headRot = -3 + 1.5 * Math.cos(2 * TAU * (ph - 0.1));
        J.headDY = 2 * Math.cos(2 * TAU * (ph - 0.25));
        const arm = (c: number, k: number): ArmJ => {
          const x = c * 82;
          return { hx: 14 + x, hy: 512 - 38 * Math.max(0, c) + 8 * Math.max(0, -c), dir: k };
        };
        J.arms[0] = arm(-Math.cos(TAU * ph), 1);
        J.arms[1] = arm(Math.cos(TAU * ph), 1);
        J.fx.speed = 1;
      }
      break;
    }
    case "panic": {
      const sh = sn(t, 4) * 5 + sn(t, 6, 1) * 2;
      const sv = sn(t, 3, 0.5);
      J.bx = sh;
      J.by = 7 + 3 * sv;
      J.lean = F ? 2 * sn(t, 4, 1) : -4 + 2 * sn(t, 4, 1);
      J.headRot = 3 * sn(t, 6, 0.4);
      J.headDX = 2 * sn(t, 3);
      J.sqy = 1 + 0.015 * sv;
      J.sqx = 1 - 0.015 * sv;
      const w1 = sn(t, 6);
      const w2 = sn(t, 6, Math.PI);
      if (F) {
        J.legs[0] = { ax: -54 + 5 * w1, ay: ANKLE_Y - 5 * Math.max(0, w1), rot: -6, dir: 1 };
        J.legs[1] = { ax: 54 + 5 * w2, ay: ANKLE_Y - 5 * Math.max(0, w2), rot: 6, dir: -1 };
        J.arms[0] = { hx: -132 + 4 * sv, hy: 292 + 4 * w1, dir: -1 };
        J.arms[1] = { hx: 132 - 4 * sv, hy: 292 + 4 * w2, dir: 1 };
      } else {
        J.legs[0] = { ax: 34 + 4 * w1, ay: ANKLE_Y - 5 * Math.max(0, w1), rot: 0, dir: -1 };
        J.legs[1] = { ax: -26 + 4 * w2, ay: ANKLE_Y - 5 * Math.max(0, w2), rot: 0, dir: -1 };
        J.arms[0] = { hx: 72 + 3 * sv, hy: 345 + 4 * w1, dir: 1 };
        J.arms[1] = { hx: 48 + 3 * sv, hy: 372 + 4 * w2, dir: 1 };
      }
      J.look = [0, 0.1];
      J.fx.shock = 1;
      J.fx.sweat = 1;
      break;
    }
    case "slump": {
      const br = sn(t, 96);
      const sg = Math.max(0, sn(t, 96, -1.6));
      J.by = (F ? 22 : 56) + 3 * br + 5 * sg;
      J.sqy = 0.975 + 0.012 * br;
      J.sqx = 1.02;
      J.headDY = 28 + 4 * br;
      J.headRot = F ? 6 + sn(t, 96, 1) : 8 + 1.5 * br;
      J.lean = F ? 2 * sn(t, 96) : 15 + 1.5 * br;
      const sw = sn(t, 96, 0.5);
      if (F) {
        J.legs[0] = { ax: -50, ay: ANKLE_Y, rot: -8, dir: 1 };
        J.legs[1] = { ax: 50, ay: ANKLE_Y, rot: 8, dir: -1 };
        J.arms[0] = { hx: -92 + 5 * sw, hy: 552 + 3 * br, dir: 1 };
        J.arms[1] = { hx: 92 - 5 * sw, hy: 552 + 3 * br, dir: -1 };
      } else {
        J.legs[0] = { ax: 34, ay: ANKLE_Y, rot: 0, dir: -1 };
        J.legs[1] = { ax: -6, ay: ANKLE_Y, rot: 0, dir: -1 };
        J.arms[0] = { hx: 24 + 8 * sw, hy: 548 + 3 * br, dir: 1 };
        J.arms[1] = { hx: 8 - 6 * sw, hy: 548 + 3 * br, dir: 1 };
      }
      J.look = [0, 0.7];
      break;
    }
    case "excited": {
      const ph = (t % 24) / 24;
      const air = 4 * ph * (1 - ph);
      const hgt = 95 * air;
      const sqz = Math.max(0, 1 - ph * 7) + Math.max(0, 1 - (1 - ph) * 5);
      J.by = -hgt + 34 * sqz;
      J.sqy = 1 - 0.13 * sqz + 0.08 * air;
      J.sqx = 1 + 0.09 * sqz - 0.04 * air;
      const alt = Math.floor((t % 48) / 24); // which arm pumps
      const pump = Math.sin(Math.PI * Math.min(1, ph * 1.3));
      J.lean = (F ? 3 : 4) * sn(t, 48);
      J.headRot = 4 * sn(t, 48, 0.5);
      const feetUp = hgt * 0.55 + 12 * Math.sin(Math.PI * air);
      const up = (a: number, b: number) => a + (b - a) * pump;
      if (F) {
        J.legs[0] = { ax: -50, ay: ANKLE_Y - feetUp, rot: -8, dir: 1 };
        J.legs[1] = { ax: 50, ay: ANKLE_Y - feetUp * 0.9, rot: 8, dir: -1 };
        const sA = alt === 0;
        J.arms[0] = sA ? { hx: up(-128, -112), hy: up(520, 90), dir: 1 } : { hx: -118, hy: 440 - 30 * air, dir: 1 };
        J.arms[1] = !sA ? { hx: up(128, 112), hy: up(520, 90), dir: -1 } : { hx: 118, hy: 440 - 30 * air, dir: -1 };
      } else {
        J.legs[0] = { ax: 40, ay: ANKLE_Y - feetUp, rot: 12, dir: -1 };
        J.legs[1] = { ax: -26, ay: ANKLE_Y - feetUp * 0.8, rot: -12, dir: -1 };
        const sA = alt === 0;
        J.arms[0] = sA ? { hx: up(30, 80), hy: up(520, 105), dir: 1 } : { hx: 60, hy: 440 - 30 * air, dir: 1 };
        J.arms[1] = !sA ? { hx: up(10, 56), hy: up(520, 125), dir: 1 } : { hx: 36, hy: 470 - 30 * air, dir: 1 };
      }
      J.fx.arcs = Math.max(0, Math.sin(Math.PI * Math.min(1, ph * 1.3)));
      J.fx.arcSide = alt === 0 ? -1 : 1;
      break;
    }
    case "point": {
      const b = sn(t, 48);
      J.bx = 3 * sn(t, 96);
      J.by = 2 * sn(t, 48, 1);
      J.lean = (F ? 1.5 : 4) + 1.2 * b;
      J.headRot = F ? -3 + 2 * sn(t, 96, 1) : -2 + 1.5 * b;
      const bob = 7 * sn(t, 48, 0.7);
      if (F) {
        J.legs[0] = { ax: -50, ay: ANKLE_Y, rot: -6, dir: 1 };
        J.legs[1] = { ax: 52, ay: ANKLE_Y, rot: 6, dir: -1 };
        J.arms[0] = { hx: -122, hy: 520, dir: 1 };
        J.arms[1] = { hx: 70 + raise * 222, hy: 520 - raise * 262 + bob * raise, dir: -1, point: true };
        J.arms[1].hx = 118 + (J.arms[1].hx - 118) * 1;
      } else {
        J.legs[0] = { ax: 30, ay: ANKLE_Y, rot: 0, dir: -1 };
        J.legs[1] = { ax: -28, ay: ANKLE_Y, rot: 0, dir: -1 };
        J.arms[0] = { hx: 22 + raise * 210, hy: 530 - raise * 235 + bob * raise, dir: -1, point: true };
        J.arms[1] = { hx: -4, hy: 526, dir: 1 };
      }
      J.look = [0.6, -0.1];
      break;
    }
    case "think": {
      const b = sn(t, 48);
      J.bx = 3 * sn(t, 96);
      J.by = 2 * sn(t, 48, 1);
      J.lean = (F ? -1 : 3) + 1 * b;
      J.headRot = F ? 7 + 1.5 * sn(t, 96) : 6 + 1.5 * sn(t, 96);
      const tap = 3 * sn(t, 24);
      if (F) {
        J.legs[0] = { ax: -46, ay: ANKLE_Y, rot: -6, dir: 1 };
        J.legs[1] = { ax: 54, ay: ANKLE_Y, rot: 6, dir: -1 };
        J.arms[1] = { hx: 118 + (30 - 118) * raise, hy: 520 + (292 + tap * 0.5 - 520) * raise, dir: -1 };
        J.arms[0] = { hx: -122 + (92 + 122) * raise, hy: 520 + (432 - 520) * raise, dir: 1 };
        J.armOverHead = 1;
      } else {
        J.legs[0] = { ax: 30, ay: ANKLE_Y, rot: 0, dir: -1 };
        J.legs[1] = { ax: -26, ay: ANKLE_Y, rot: 0, dir: -1 };
        J.arms[0] = { hx: 22 + (84 - 22) * raise, hy: 530 + (284 + tap * 0.5 - 530) * raise, dir: 1 };
        J.arms[1] = { hx: -2 + 70 * raise, hy: 526 - 100 * raise, dir: 1 };
        J.armOverHead = 0;
      }
      J.look = [0.5, -0.6];
      break;
    }
  }
  return J;
}

// ---------------------------------------------------------------- expressions
export type ExprP = {
  open: number; // 0..1.15 eye openness
  tilt: number; // lid tilt (outer lower)
  pupil: number;
  browY: [number, number]; // left,right vertical offset (neg = up)
  browTilt: [number, number]; // inner end lift
  mouth: { w: number; cl: number; cr: number; mt: number; h: number; round?: boolean };
};

export const EXPR: Record<Expression, ExprP> = {
  happy: { open: 1, tilt: 0, pupil: 1, browY: [-8, -8], browTilt: [0, 0], mouth: { w: 54, cl: -16, cr: -16, mt: 0, h: 40 } },
  shocked: { open: 1.12, tilt: 0, pupil: 0.55, browY: [-26, -26], browTilt: [4, 4], mouth: { w: 24, cl: 0, cr: 0, mt: 0, h: 54, round: true } },
  sad: { open: 0.78, tilt: 8, pupil: 1.05, browY: [6, 6], browTilt: [16, 16], mouth: { w: 34, cl: 16, cr: 16, mt: 0, h: 0 } },
  smirk: { open: 0.62, tilt: 0, pupil: 1, browY: [4, -16], browTilt: [0, 3], mouth: { w: 42, cl: 6, cr: -22, mt: 0, h: 0 } },
  worried: { open: 1, tilt: 3, pupil: 0.8, browY: [-2, -2], browTilt: [16, 16], mouth: { w: 36, cl: 10, cr: 10, mt: -6, h: 16 } },
  talk: { open: 1, tilt: 0, pupil: 1, browY: [-6, -6], browTilt: [0, 0], mouth: { w: 42, cl: -8, cr: -8, mt: 0, h: 14 } },
};

const SEQ = [0.15, 0.9, 0.5, 1, 0.25, 0.7, 0.05, 0.85, 0.6, 0.3, 1, 0.45, 0.8, 0.1];
export function talkAmount(frame: number): number {
  const i = Math.floor(frame / 2);
  const a = SEQ[i % SEQ.length];
  const b = SEQ[(i + 1) % SEQ.length];
  return a + (b - a) * ((frame % 2) / 2) * 0.6;
}

export function blinkAmount(t: number): number {
  const m = ((t % 96) + 96) % 96;
  const tri = (c: number, w: number) => Math.max(0, 1 - Math.abs(m - c) / w);
  return Math.min(1, Math.max(tri(42, 2.5), tri(88, 2)) * 1.4);
}
