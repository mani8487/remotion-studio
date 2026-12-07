import React, { useId } from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CharacterProps } from "../contracts";
import { HeadFront, HeadSide } from "./Face";
import {
  ANKLE_Y, ARM_K, C, EXPR, HIPS, HIP_Y, L_ARM, L_LEG, OL, SHOULDERS, V2, View,
  blinkAmount, defaultExpression, ik, poseJoints, talkAmount, ArmJ, LegJ, ExprP,
} from "./rig";

const HEAD_S = 1.14;

/**
 * Character rig notes
 * - Root div is (0.6*height) x height; the character's feet sit exactly on the div's bottom edge when standing
 *   (foot rotation is compensated, see rig.groundAnkleY). Centered horizontally on the div.
 * - Air-dancer wobble is a stateless layer (rig.ts finish()): harmonics of 96 frames with per-limb delays, so every
 *   pose loops cleanly with its own period (idle/think/point/slump 96, walk/excited 24-48, panic 12).
 * - `point` / `think` raise their arm with an entry spring from frame 0 (overshoots ~20%). startFrame > 0 skips
 *   that spring (arm is already raised), startFrame = 0 plays it.
 * - Headroom (measured over a full loop, topmost hair/hand/fx pixel above the div top, as a fraction of height; front/side):
 *   idle 0.175/0.164, think 0.157/0.146, point 0.170/0.155 (+entry spring), slump 0.095/0.023, walk 0.162/0.155,
 *   panic 0.170/0.143 (incl. shock lines), excited >= 0.29 (measurement frame clipped; jump + raised hand + arcs).
 *   Keep >= 0.30*height free above the div for excited, 0.20 for everything else. Feet stay on the bottom edge (+-0.005).
 * - Wobble layer: legs ripple via 3 delayed lateral points (hip->ankle), torso bends via skewX (J.shear), head/hair lag.
 * - `point` limits: the arms are stubby (reach ~170 design units = 0.17*height from the shoulder), so the pointing
 *   hand reaches about 0.17*height forward/up of the shoulder plus a 0.06*height finger. Headroom: keep ~0.1*height
 *   free above the character (hair + head bounce reach -0.07*height above the div top) and ~0.25*height free to the
 *   pointing side. Pointing is aimed forward-up (~45 deg), not at specific targets.
 */
const OUT = { stroke: C.outline, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

/** rubber-hose limb through a bent middle joint */
const hose = (s: V2, k: V2, e: V2) => `M ${s[0]} ${s[1]} Q ${2 * k[0] - (s[0] + e[0]) / 2} ${2 * k[1] - (s[1] + e[1]) / 2} ${e[0]} ${e[1]}`;
const lerp2 = (a: V2, b: V2, t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** smooth (Catmull-Rom -> cubic bezier) path through points */
const smooth = (p: V2[]) => {
  let d = `M ${p[0][0]} ${p[0][1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], e = p[Math.min(p.length - 1, i + 2)];
    d += ` C ${b[0] + (c[0] - a[0]) / 6} ${b[1] + (c[1] - a[1]) / 6} ${c[0] - (e[0] - b[0]) / 6} ${c[1] - (e[1] - b[1]) / 6} ${c[0]} ${c[1]}`;
  }
  return d;
};

const Tube: React.FC<{ d: string; w: number; fill: string }> = ({ d, w, fill }) => (
  <>
    <path d={d} fill="none" {...OUT} strokeWidth={w + OL * 2} />
    <path d={d} fill="none" stroke={fill} strokeWidth={w} strokeLinecap="round" />
  </>
);

const Shoe: React.FC<{ x: number; y: number; rot: number; view: View; far?: boolean; side?: number }> = ({ x, y, rot, view, far, side = 1 }) => {
  const fill = far ? C.shoeSh : C.shoe;
  if (view === "side") {
    return (
      <g transform={`translate(${x} ${y}) rotate(${rot})`}>
        <path d="M -38 -10 C -52 20 -46 52 -30 62 L 80 64 C 118 64 132 46 116 30 C 100 16 72 18 48 0 C 40 -8 38 -16 38 -16 Z" fill={fill} {...OUT} strokeWidth={OL * 0.9} />
        <path d="M -40 48 L 118 50" fill="none" stroke="#B8B8C4" strokeWidth={5} strokeLinecap="round" />
        <path d="M 40 0 Q 52 -2 60 6 M 26 -6 Q 38 -8 46 2" fill="none" stroke="#B8B8C4" strokeWidth={4} strokeLinecap="round" />
        <path d="M 82 20 Q 100 30 96 48" fill="none" stroke="#B8B8C4" strokeWidth={4} strokeLinecap="round" />
      </g>
    );
  }
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <path d="M -48 -8 C -64 30 -58 60 -28 64 L 36 64 C 68 64 70 30 54 -6 C 36 -18 -34 -18 -48 -8 Z" fill={fill} {...OUT} strokeWidth={OL * 0.9} />
      <path d="M -50 50 L 56 50" fill="none" stroke="#B8B8C4" strokeWidth={5} strokeLinecap="round" />
      <path d={`M ${-30 * side} 22 Q 0 4 ${30 * side} 22`} fill="none" stroke="#B8B8C4" strokeWidth={4} strokeLinecap="round" />
    </g>
  );
};

const Hand: React.FC<{ at: V2; far?: boolean; from?: V2; point?: boolean }> = ({ at, far, from, point }) => {
  const fill = far ? C.skinSh : C.skin;
  let finger: React.ReactNode = null;
  if (point && from) {
    const a = Math.atan2(at[1] - from[1], at[0] - from[0]);
    finger = (
      <g transform={`translate(${at[0]} ${at[1]}) rotate(${(a * 180) / Math.PI})`}>
        <path d="M 8 -6 L 64 -5" fill="none" {...OUT} strokeWidth={17 + OL * 2} />
        <path d="M 8 -6 L 64 -5" fill="none" stroke={fill} strokeWidth={17} strokeLinecap="round" />
      </g>
    );
  }
  return (
    <g>
      {finger}
      <circle cx={at[0]} cy={at[1]} r={29} fill={fill} {...OUT} strokeWidth={OL} />
      <path d={`M ${at[0] - 12} ${at[1] + 8} Q ${at[0]} ${at[1] + 16} ${at[0] + 12} ${at[1] + 8}`} fill="none" stroke={C.skinSh} strokeWidth={4} strokeLinecap="round" opacity={far ? 0 : 0.8} />
    </g>
  );
};

const Arm: React.FC<{ s: V2; a: ArmJ; far?: boolean; view: View }> = ({ s, a, far, view }) => {
  // stubby arms: pull the pose's hand target toward the shoulder
  const t: V2 = a.point ? [s[0] + (a.hx - s[0]) * 0.74, s[1] + (a.hy - s[1]) * 0.74] : [s[0] + (a.hx - s[0]) * ARM_K, s[1] + (a.hy - s[1]) * ARM_K];
  const k = ik(s, t, L_ARM, L_ARM, a.dir);
  const skin = far ? C.skinSh : C.skin;
  const shirt = far ? C.shirtSh : C.shirt;
  // short tapered cloth sleeve: wide at the shoulder, hugging the stubby arm at the cuff
  const ang = Math.atan2(k[1] - s[1], k[0] - s[0]);
  const dx = Math.cos(ang), dy = Math.sin(ang);
  const nx = -dy, ny = dx;
  const len = 40;
  const w0 = view === "front" ? 23 : 25; // half width at the shoulder
  const w1 = 16; // half width at the cuff (arm tube is 21 wide + outline)
  const ex = s[0] + dx * len, ey = s[1] + dy * len;
  const P = (x: number, y: number, o: number, off: number): string => `${x + nx * o + dx * off} ${y + ny * o + dy * off}`;
  const sleeve =
    `M ${P(s[0], s[1], w0, 0)} L ${P(ex, ey, w1, 0)} Q ${P(ex, ey, 0, 4)} ${P(ex, ey, -w1, 0)} L ${P(s[0], s[1], -w0, 0)} ` +
    `Q ${P(s[0], s[1], 0, -w0 * 1.1)} ${P(s[0], s[1], w0, 0)} Z`;
  const line = far ? C.shirt : C.shirtSh;
  return (
    <g>
      <Tube d={hose(s, k, t)} w={21} fill={skin} />
      <Hand at={t} far={far} from={k} point={a.point} />
      <path d={sleeve} fill={shirt} {...OUT} strokeWidth={OL} />
      {/* small cuff line only */}
      <path d={`M ${P(ex, ey, w1 - 3, -5)} L ${P(ex, ey, -(w1 - 3), -5)}`} stroke={line} strokeWidth={4} strokeLinecap="round" fill="none" />
    </g>
  );
};

const Face = (view: View, uid: string, e: ExprP, blink: number, look: V2, talk: number | null, t: number, kick: number, loop: number) =>
  view === "front" ? <HeadFront uid={uid} e={e} blink={blink} look={look} talk={talk} t={t} kick={kick} loop={loop} />
    : <HeadSide uid={uid} e={e} blink={blink} look={look} talk={talk} t={t} kick={kick} loop={loop} />;

const Fx: React.FC<{ t: number; fx: { shock: number; sweat: number; arcs: number; arcSide: number; speed: number }; view: View; hx: number; hy: number }> = ({ t, fx, view, hx, hy }) => {
  const els: React.ReactNode[] = [];
  if (fx.shock) {
    const jig = (t % 3) * 5;
    const angs = view === "front" ? [-158, -135, -112, -68, -45, -22] : [-130, -105, -80, -55, -30];
    angs.forEach((deg, i) => {
      const a = (deg * Math.PI) / 180;
      const r0 = 196 + jig + (i % 2) * 8;
      const r1 = r0 + 36 - (i % 2) * 8;
      const x0 = hx + Math.cos(a) * r0 * (view === "front" ? 1.05 : 1);
      const y0 = hy + Math.sin(a) * r0;
      const x1 = hx + Math.cos(a) * r1 * (view === "front" ? 1.05 : 1);
      const y1 = hy + Math.sin(a) * r1;
      els.push(
        <g key={`s${i}`}>
          <line x1={x0} y1={y0} x2={x1} y2={y1} stroke={C.outline} strokeWidth={13} strokeLinecap="round" />
          <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="#fff" strokeWidth={6} strokeLinecap="round" />
        </g>,
      );
    });
  }
  if (fx.sweat) {
    [0, 1, 2].forEach((i) => {
      const p = ((t + i * 4) % 12) / 12;
      const dir = i === 1 ? 1 : -1;
      const x = hx + dir * (150 + 70 * p) + (i === 2 ? 30 : 0);
      const y = hy - 60 + i * 28 - 50 * p + 160 * p * p;
      els.push(
        <path key={`w${i}`} transform={`translate(${x} ${y}) rotate(${dir * 25})`} opacity={1 - p * p}
          d="M 0 -20 Q 14 4 0 12 Q -14 4 0 -20 Z" fill="#7FD3FF" {...OUT} strokeWidth={4} />,
      );
    });
  }
  return <g>{els}</g>;
};

const Arcs: React.FC<{ J: ReturnType<typeof poseJoints>; k: number; view: View }> = ({ J, k, view }) => {
  if (k <= 0.02) return null;
  const a = J.arms[J.fx.arcSide === -1 ? 0 : 1];
  const sh = SHOULDERS[view][J.fx.arcSide === -1 ? 0 : 1];
  const hx = a.hx + J.bx, hy = a.hy + J.by;
  const o = view === "front" ? J.fx.arcSide : 1;
  return (
    <g opacity={Math.min(1, k * 1.2)} stroke="#fff" strokeLinecap="round" fill="none">
      <path d={`M ${hx + o * 46} ${hy + 40} Q ${hx + o * 66} ${hy - 4} ${hx + o * 38} ${hy - 46}`} strokeWidth={7} />
      <path d={`M ${hx + o * 66} ${hy + 60} Q ${hx + o * 96} ${hy + 6} ${hx + o * 62} ${hy - 58}`} strokeWidth={5} opacity={0.7} />
      <path d={`M ${hx - o * 50} ${hy - 20} l ${-o * 14} -14 M ${hx - o * 56} ${hy + 6} l ${-o * 20} 0`} strokeWidth={5} />
      <circle cx={sh[0]} cy={sh[1]} r={0} />
    </g>
  );
};

const Character: React.FC<CharacterProps> = ({
  pose, expression, facing = 1, startFrame = 0, height = 560, talking = false,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const t = frame + startFrame;
  const view: View = facing === 0 ? "front" : "side";
  const raise = spring({ frame: startFrame > 0 ? frame + 120 : frame, fps, config: { damping: 9, stiffness: 140, mass: 0.7 } });
  const J = poseJoints(pose, view, { t, raise, entry: startFrame > 0 ? 999 : frame });
  const e = EXPR[expression ?? defaultExpression(pose)];
  const blink = blinkAmount(t);
  const talk = talking ? talkAmount(frame + startFrame) : null;
  const scale = height / 1000;
  const front = view === "front";

  const hipX = HIPS[view];
  const sh = SHOULDERS[view];
  const legsData = J.legs.map((l: LegJ, i: number) => {
    const hip: V2 = [hipX[i] + J.bx, HIP_Y + J.by];
    const ank: V2 = [l.ax, l.ay];
    let knee = ik(hip, ank, L_LEG, L_LEG, l.dir);
    // front view: the IK knee only gives a subtle static outward bow (motion comes from the travelling wave)
    if (front) knee = lerp2(lerp2(hip, ank, 0.5), knee, 0.3);
    // travelling wave: 3 points along the leg pushed sideways with growing delay hip -> ankle
    const dl = Math.max(1, Math.hypot(ank[0] - hip[0], ank[1] - hip[1]));
    const nx = -(ank[1] - hip[1]) / dl, ny = (ank[0] - hip[0]) / dl;
    const ctl: V2 = [2 * knee[0] - (hip[0] + ank[0]) / 2, 2 * knee[1] - (hip[1] + ank[1]) / 2];
    const w = l.wave ?? [0, 0, 0];
    const pts: V2[] = [hip, ...[0.25, 0.5, 0.75].map((u, j): V2 => {
      const q = 1 - u;
      return [
        q * q * hip[0] + 2 * q * u * ctl[0] + u * u * ank[0] + nx * w[j],
        q * q * hip[1] + 2 * q * u * ctl[1] + u * u * ank[1] + ny * w[j],
      ];
    }), ank];
    return { hip, ank, knee, l, d: smooth(pts) };
  });
  const farIdx = front ? -1 : 1; // in side view leg/arm index 1 is the far one
  const legOrder = front ? [0, 1] : [1, 0];

  const shortsLeg = (i: number) => {
    const { hip, knee } = legsData[i];
    const e2 = lerp2(hip, knee, 0.2);
    return `M ${hip[0] - J.bx} ${hip[1] - J.by} L ${e2[0] - J.bx} ${e2[1] - J.by}`;
  };

  const headTransform = `translate(${J.headDX} ${J.headDY}) rotate(${J.headRot} 0 296) translate(0 296) scale(${HEAD_S}) translate(0 -296)`;
  const sleeveCol = (far: boolean) => (far ? C.shirtSh : C.shirt);
  void sleeveCol;

  const headEl = (
    <g transform={headTransform}>{Face(view, rawId, e, blink, J.look, talk, t, J.kick, J.loop)}</g>
  );

  const flip = facing === -1 ? -1 : 1;
  const W = 760 * scale;

  return (
    <div style={{ position: "relative", width: height * 0.6, height, pointerEvents: "none" }}>
      <svg
        width={W}
        height={1180 * scale}
        viewBox="-380 -120 760 1180"
        style={{ position: "absolute", left: "50%", marginLeft: -W / 2, top: -120 * scale, overflow: "visible" }}
      >
        <g transform={`scale(${flip} 1)`}>
          <g transform={`translate(0 ${1000}) scale(${J.sqx} ${J.sqy}) translate(0 ${-1000})`}>
            {/* legs */}
            {legOrder.map((i) => {
              const { ank, l, d } = legsData[i];
              const far = !front && i === farIdx;
              return (
                <g key={`leg${i}`}>
                  <Tube d={d} w={26} fill={far ? C.skinSh : C.skin} />
                  <Shoe x={ank[0]} y={ank[1]} rot={l.rot} view={view} far={far} side={i === 0 ? -1 : 1} />
                </g>
              );
            })}
            {/* shorts */}
            <g transform={`translate(${J.bx} ${J.by})`}>
              {(front ? [0, 1] : [1, 0]).map((i) => (
                <Tube key={`sh${i}`} d={shortsLeg(i)} w={front ? 62 : 54} fill={!front && i === 1 ? C.shortsSh : C.shorts} />
              ))}
              <path
                d={front ? "M -80 490 L 80 490 L 88 560 Q 0 584 -88 560 Z" : "M -52 490 L 54 490 L 60 556 Q 0 580 -56 558 Z"}
                fill={C.shorts} {...OUT} strokeWidth={OL}
              />
              {(front ? [0, 1] : [1, 0]).map((i) => (
                <path key={`shf${i}`} d={shortsLeg(i)} fill="none" stroke={!front && i === 1 ? C.shortsSh : C.shorts} strokeWidth={front ? 62 : 54} strokeLinecap="round" />
              ))}
              <path d={front ? "M -78 496 L 78 496 L 82 556 Q 0 578 -82 556 Z" : "M -50 496 L 52 496 L 56 554 Q 0 575 -52 556 Z"} fill={C.shorts} />
              {front && <path d="M -2 500 L 0 574" stroke={C.shortsSh} strokeWidth={5} />}
            </g>
            {/* torso + head + arms, rotated about the pelvis */}
            <g transform={`translate(${J.bx} ${J.by}) rotate(${J.lean} 0 ${HIP_Y}) translate(0 ${HIP_Y}) skewX(${J.shear}) translate(0 ${-HIP_Y})`}>
              {!front && <Arm s={sh[1]} a={J.arms[1]} far view={view} />}
              <rect x={-21} y={262} width={42} height={70} rx={16} fill={C.skin} {...OUT} strokeWidth={OL} />
              {front ? (
                <g>
                  <path d="M -76 326 Q -40 306 0 312 Q 40 306 76 326 Q 86 420 82 508 Q 0 526 -82 508 Q -86 420 -76 326 Z" fill={C.shirt} {...OUT} strokeWidth={OL} />
                  <path d="M -30 310 Q 0 338 30 310" fill="none" stroke={C.shirtSh} strokeWidth={9} strokeLinecap="round" />
                  <path d="M -80 492 Q 0 510 80 492" fill="none" stroke={C.shirtSh} strokeWidth={7} strokeLinecap="round" />
                  <path d="M -50 420 Q -40 450 -52 484 M 40 400 Q 52 430 44 476 M -14 470 Q 0 480 18 472" fill="none" stroke={C.shirtSh} strokeWidth={6} strokeLinecap="round" />
                </g>
              ) : (
                <g>
                  <path d="M -46 326 Q 0 306 48 326 Q 58 420 56 490 Q 54 504 48 508 Q 0 524 -50 508 Q -58 420 -46 326 Z" fill={C.shirt} {...OUT} strokeWidth={OL} />
                  <path d="M -12 310 Q 18 332 34 314" fill="none" stroke={C.shirtSh} strokeWidth={9} strokeLinecap="round" />
                  <path d="M -52 492 Q 0 508 54 492" fill="none" stroke={C.shirtSh} strokeWidth={7} strokeLinecap="round" />
                  <path d="M -30 420 Q -18 450 -34 486 M 20 400 Q 34 430 28 476" fill="none" stroke={C.shirtSh} strokeWidth={6} strokeLinecap="round" />
                </g>
              )}
              {front && J.armOverHead !== 1 && <Arm s={sh[0]} a={J.arms[0]} view={view} />}
              {front && J.armOverHead !== 1 && <Arm s={sh[1]} a={J.arms[1]} view={view} />}
              {front && J.armOverHead === 1 && <Arm s={sh[0]} a={J.arms[0]} view={view} />}
              {headEl}
              {front && J.armOverHead === 1 && <Arm s={sh[1]} a={J.arms[1]} view={view} />}
              {!front && <Arm s={sh[0]} a={J.arms[0]} view={view} />}
            </g>
            <g transform={`translate(${J.bx} ${J.by})`}>
              <Fx t={t} fx={J.fx} view={view} hx={J.headDX} hy={165 + J.headDY} />
            </g>
            <Arcs J={J} k={J.fx.arcs} view={view} />
          </g>
        </g>
      </svg>
    </div>
  );
};

export default Character;
export { Character };
void ANKLE_Y; void L_LEG;
