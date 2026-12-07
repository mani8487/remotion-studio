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

/** wave = lateral offsets (design units) of 3 points at 25/50/75% of the leg: a travelling wave hip -> ankle */
export type LegJ = { ax: number; ay: number; rot: number; dir: number; bow?: number; wave?: [number, number, number] };
export type ArmJ = { hx: number; hy: number; dir: number; point?: boolean };
export type Joints = {
  bx: number;
  by: number;
  lean: number;
  shear: number; // torso bend (skewX degrees about the pelvis): upper body lags the hips
  headRot: number;
  headDX: number;
  headDY: number;
  sqx: number;
  sqy: number;
  legs: [LegJ, LegJ];
  arms: [ArmJ, ArmJ];
  armOverHead?: 0 | 1;
  look: V2;
  loop: number; // loop length of this pose in frames (96 divisible)
  kick: number; // hair-tuft kick in degrees (lagged head motion)
  fx: { shock: number; sweat: number; arcs: number; arcSide: number; speed: number };
};

export const HIP_Y = 520;
export const GROUND = 1000;
/** ankle height of a flat standing foot (sole bottom + outline sits on y=1000 = bottom edge of the div) */
export const ANKLE_Y = 933;
export const L_LEG = 208;
/** stubby air-dancer arms: each bone is short; pose hand targets are pulled toward the shoulder by ARM_K */
export const L_ARM = 86;
export const ARM_K = 0.62;
/** sole contact points (ankle-local) used to keep a rotated foot exactly on the ground */
const SOLE: Record<View, V2[]> = { front: [[-50, 62], [52, 62]], side: [[-30, 64], [112, 64]] };
/** ankle y that puts the lowest sole point of a foot rotated by `rot` degrees on the ground */
export function groundAnkleY(rot: number, v: View): number {
  const r = (rot * Math.PI) / 180;
  let low = -1e9;
  for (const [x, y] of SOLE[v]) low = Math.max(low, x * Math.sin(r) + y * Math.cos(r));
  return GROUND - 3 - low;
}
export const HIPS: Record<View, [number, number]> = { front: [-34, 34], side: [7, -7] };
export const SHOULDERS: Record<View, [V2, V2]> = {
  front: [[-62, 334], [62, 334]],
  side: [[6, 336], [-2, 336]],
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
  bx: 0, by: 0, lean: 0, shear: 0, headRot: 0, headDX: 0, headDY: 0, sqx: 1, sqy: 1,
  legs: [{ ax: 0, ay: ANKLE_Y, rot: 0, dir: 1 }, { ax: 0, ay: ANKLE_Y, rot: 0, dir: -1 }],
  arms: [{ hx: 0, hy: 0, dir: 1 }, { hx: 0, hy: 0, dir: -1 }],
  look: [0, 0],
  kick: 0,
  loop: 96,
  fx: { shock: 0, sweat: 0, arcs: 0, arcSide: 1, speed: 0 },
});

/** t = pose loop frame, raise = 0..1(+overshoot) entry spring, entry = frames since the pose started (999 = no entry) */
export type Ctx = { t: number; raise: number; entry?: number };

export function defaultExpression(p: Pose): Expression {
  switch (p) {
    case "panic": return "shocked";
    case "slump": return "sad";
    case "think": return "smirk";
    case "idle": case "walk": case "excited": case "point": return "happy";
  }
}

/** air-dancer sway: sum of harmonics of 96 (loop-safe), delayed by `lag` frames to give follow-through down the body chain */
let P = 96; // loop period used by W for the pose being evaluated (harmonics P, P/2, P/3 all divide it)
const W = (t: number, lag: number, ph = 0) =>
  0.7 * sn(t - lag, P, ph) + 0.45 * sn(t - lag, P / 2, ph * 1.7 + 0.9) + 0.3 * sn(t - lag, P / 3, ph * 0.6 + 2.1);
const WAMP: Record<Pose, number> = { idle: 1, think: 0.85, point: 0.75, slump: 0.85, panic: 0.6, excited: 0.6, walk: 0.55 };
const LOOP: Record<Pose, number> = { idle: 96, think: 96, point: 96, slump: 96, panic: 12, excited: 48, walk: 24 };

/** wobble + ground contact layer applied on top of every pose */
function finish(p: Pose, v: View, J: Joints, t: number, entry: number): Joints {
  const a = WAMP[p];
  const F = v === "front";
  // damped spring overshoot after the pose starts (decays to nothing in ~50 frames)
  P = LOOP[p];
  J.loop = P;
  const E = entry < 80 && p !== "walk" && p !== "excited" ? Math.exp(-entry / 9) * sn(entry, 16) : 0;
  J.bx += (F ? 20 : 13) * a * W(t, 0) + 10 * E;
  J.by += 7 * a * sn(t, P / 2, 0.4) + 8 * a * sn(t, P / 3, 1.3); // springy knees/hips
  // squash & stretch of the whole tube (scaled about the ground, so feet stay planted)
  const sq = a * (0.5 * sn(t - 2, P / 2, 1.1) + 0.5 * sn(t - 2, P / 3, 0.2));
  J.sqy += 0.035 * sq;
  J.sqx -= 0.025 * sq;
  J.lean += 6 * a * W(t, 3, 0.5) + 6 * E;
  J.shear += 8 * a * W(t, 6, 0.9) + 4 * E; // chest bends after the hips
  J.headRot += 12 * a * W(t, 9, 1) - 9 * E;
  J.headDX += 14 * a * W(t, 11, 0.4);
  J.headDY += 7 * a * sn(t - 8, P / 2, 2);
  J.kick = 28 * a * W(t, 13, 2) - 16 * E + J.headRot * -0.35;
  const hand = (A: ArmJ, i: number) => {
    if (A.point) {
      A.hx += 9 * a * W(t, 6 + i * 2, i);
      A.hy += 6 * a * W(t, 8, i + 1);
      return;
    }
    A.hx += (F ? 36 : 26) * a * W(t, 5 + i * 3, i * 1.3) * (F ? (i === 0 ? -1 : 1) * 0.6 + 0.4 : 1);
    A.hy += 22 * a * W(t, 8 + i * 3, i * 0.9 + 1.2) + 26 * E;
  };
  J.arms.forEach(hand);
  J.legs.forEach((l, i) => {
    // noodle ripple: delay grows hip -> ankle so the wave travels down the leg; the ankle itself stays planted
    const ph = i * 2.2 + 0.3;
    l.wave = [20 * a * W(t, 3, ph), 30 * a * W(t, 7, ph), 22 * a * W(t, 11, ph)];
    l.bow = 0;
    l.ay = groundAnkleY(l.rot, v) - (ANKLE_Y - l.ay);
  });
  return J;
}

export function poseJoints(p: Pose, v: View, ctx: Ctx): Joints {
  return finish(p, v, rawJoints(p, v, ctx), ctx.t, ctx.entry ?? 999);
}

function rawJoints(p: Pose, v: View, { t, raise }: Ctx): Joints {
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
      const S = 100;
      // foot roll: heel strike (toes up) -> flat -> heel lift -> toe push-off -> toes dropped in swing -> toes up again
      const keys = [0, 0.1, 0.3, 0.4, 0.5, 0.6, 0.75, 0.9, 1];
      const rots = [-18, 0, 0, 9, 30, 22, 4, -14, -18];
      const leg = (u0: number): LegJ => {
        const u = ((u0 % 1) + 1) % 1;
        let x: number;
        let lift = 0;
        if (u < 0.5) {
          x = S * (1 - 4 * u);
        } else {
          const w = (u - 0.5) / 0.5;
          const e = w * w * (3 - 2 * w);
          x = -S + 2 * S * e;
          lift = 66 * Math.sin(Math.PI * Math.pow(w, 0.75));
        }
        return { ax: x, ay: ANKLE_Y - lift, rot: interpolate(u, keys, rots), dir: -1 };
      };
      if (F) {
        const lift = (u: number) => 70 * Math.max(0, Math.sin(TAU * u));
        J.legs[0] = { ax: -46, ay: ANKLE_Y - lift(ph), rot: -5, dir: 1 };
        J.legs[1] = { ax: 46, ay: ANKLE_Y - lift(ph + 0.5), rot: 5, dir: -1 };
        J.by = -9 * cs(t, 12) + 3;
        J.bx = 9 * sn(t, 24);
        J.lean = 2.5 * sn(t, 24);
        J.headRot = -3 * sn(t - 2, 24);
        J.arms[0] = { hx: -118, hy: 520 - 40 * sn(t - 2, 24, Math.PI), dir: 1 };
        J.arms[1] = { hx: 118, hy: 520 - 40 * sn(t - 2, 24), dir: -1 };
      } else {
        J.legs[0] = leg(ph);
        J.legs[1] = leg(ph + 0.5);
        // down at contact, up at passing
        J.by = 11 * Math.cos(2 * TAU * ph) + 2;
        J.bx = 5 * Math.cos(2 * TAU * (ph - 0.1));
        J.lean = 1.5 + 1.8 * Math.cos(2 * TAU * (ph - 0.05));
        J.headRot = -1 + 2.2 * Math.cos(2 * TAU * (ph - 0.18));
        J.headDY = 3 * Math.cos(2 * TAU * (ph - 0.2));
        const arm = (c: number, k: number): ArmJ => ({
          hx: 14 + c * 96,
          hy: 520 - 52 * Math.max(0, c) - 6 * Math.max(0, -c),
          dir: k,
        });
        // arms lag the legs by 2 frames and swing opposite to them
        const pa = TAU * (ph - 2 / 24);
        J.arms[0] = arm(-Math.cos(pa), 1);
        J.arms[1] = arm(Math.cos(pa), 1);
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
        J.arms[0] = { hx: -150 + 4 * sv, hy: 120 + 8 * w1, dir: -1 };
        J.arms[1] = { hx: 150 - 4 * sv, hy: 120 + 8 * w2, dir: 1 };
      } else {
        J.legs[0] = { ax: 34 + 4 * w1, ay: ANKLE_Y - 5 * Math.max(0, w1), rot: 0, dir: -1 };
        J.legs[1] = { ax: -26 + 4 * w2, ay: ANKLE_Y - 5 * Math.max(0, w2), rot: 0, dir: -1 };
        J.arms[0] = { hx: 96 + 3 * sv, hy: 170 + 8 * w1, dir: 1 };
        J.arms[1] = { hx: 70 + 3 * sv, hy: 190 + 8 * w2, dir: 1 };
      }
      J.look = [0, 0.1];
      J.fx.shock = 1;
      J.fx.sweat = 1;
      break;
    }
    case "slump": {
      const br = sn(t, 96);
      const sg = Math.max(0, sn(t, 96, -1.6));
      J.by = (F ? 12 : 56) + 3 * br + 5 * sg;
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
