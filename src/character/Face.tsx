import React from "react";
import { C, OL, ExprP, V2 } from "./rig";

export type FaceProps = {
  uid: string;
  e: ExprP;
  blink: number;
  look: V2;
  talk: number | null; // 0..1 mouth openness while talking
};

const OUT = { stroke: C.outline, strokeWidth: OL, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

// ------------------------------------------------------------------ mouth
const Mouth: React.FC<{ uid: string; e: ExprP; talk: number | null; scale?: number }> = ({ uid, e, talk, scale = 1 }) => {
  let { w, cl, cr, mt, h, round } = e.mouth;
  if (talk !== null) {
    round = false;
    h = 4 + talk * 34;
    w = w * (1.05 - 0.3 * talk);
    if (cl > 4) { cl = cl * 0.5; cr = cr * 0.5; }
  }
  w *= scale;
  const id = `m${uid}`;
  if (round) {
    return (
      <g>
        <ellipse cx={0} cy={h / 2} rx={w} ry={h / 2} fill={C.mouth} {...OUT} />
        <ellipse cx={0} cy={h * 0.78} rx={w * 0.62} ry={h * 0.2} fill={C.tongue} />
      </g>
    );
  }
  const avg = (cl + cr) / 2;
  const top = `M ${-w} ${cl} Q 0 ${2 * mt - avg} ${w} ${cr}`;
  if (h < 3) {
    return <path d={`${top}`} fill="none" {...OUT} strokeWidth={OL * 0.85} />;
  }
  const d = `${top} Q 0 ${2 * (mt + h) - avg} ${-w} ${cl} Z`;
  return (
    <g>
      <clipPath id={id}><path d={d} /></clipPath>
      <path d={d} fill={C.mouth} />
      <g clipPath={`url(#${id})`}>
        {h > 9 && <rect x={-w} y={mt - 14 - Math.abs(avg)} width={w * 2} height={Math.min(h * 0.38, 15) + 14 + Math.abs(avg)} fill="#fff" />}
        <ellipse cx={0} cy={mt + h + 3} rx={w * 0.55} ry={h * 0.42} fill={C.tongue} />
      </g>
      <path d={d} fill="none" {...OUT} />
    </g>
  );
};

// ------------------------------------------------------------------ eye
const Eye: React.FC<{
  uid: string; cx: number; cy: number; rx: number; ry: number; sign: number; e: ExprP; blink: number; look: V2;
}> = ({ uid, cx, cy, rx, sign, e, blink, look, ry }) => {
  const id = `e${uid}${sign}`;
  const open = Math.min(1.12, e.open);
  const rY = ry * (open > 1 ? open : 1);
  const cover = Math.min(1, Math.max(1 - open, blink));
  const closed = cover > 0.9;
  const lidY = cy - rY + 2 * rY * cover;
  const tilt = e.tilt;
  const px = cx + look[0] * 10 + sign * -1;
  const py = cy + look[1] * 12 + 3;
  const pr = 12.5 * e.pupil;
  if (closed) {
    return <path d={`M ${cx - rx} ${cy + 6} Q ${cx} ${cy + 20} ${cx + rx} ${cy + 6}`} fill="none" {...OUT} />;
  }
  const o = sign;
  const poly = `${cx + o * (rx + 8)},${cy - rY - 10} ${cx - o * (rx + 8)},${cy - rY - 10} ${cx - o * (rx + 8)},${lidY - tilt} ${cx + o * (rx + 8)},${lidY + tilt}`;
  return (
    <g>
      <clipPath id={id}><ellipse cx={cx} cy={cy} rx={rx} ry={rY} /></clipPath>
      <ellipse cx={cx} cy={cy} rx={rx} ry={rY} fill="#fff" />
      <g clipPath={`url(#${id})`}>
        <circle cx={px} cy={py} r={pr} fill="#0d0907" />
        <circle cx={px - pr * 0.35} cy={py - pr * 0.4} r={pr * 0.3} fill="#fff" />
        {cover > 0.02 && (
          <>
            <polygon points={poly} fill={C.skin} />
            <line x1={cx + o * (rx + 8)} y1={lidY + tilt} x2={cx - o * (rx + 8)} y2={lidY - tilt} stroke={C.outline} strokeWidth={OL * 0.8} />
          </>
        )}
      </g>
      <ellipse cx={cx} cy={cy} rx={rx} ry={rY} fill="none" {...OUT} strokeWidth={OL * 0.85} />
    </g>
  );
};

const Brow: React.FC<{ x0: number; x1: number; y: number; lift: number }> = ({ x0, x1, y, lift }) => (
  <path
    d={`M ${x0} ${y - lift} Q ${(x0 + x1) / 2} ${y - lift * 0.5 - 12} ${x1} ${y + lift * 0.3}`}
    fill="none" stroke={C.hair} strokeWidth={14} strokeLinecap="round"
  />
);

const Ear: React.FC<{ x: number; y: number; flip?: number }> = ({ x, y, flip = 1 }) => (
  <g transform={`translate(${x} ${y})`}>
    <ellipse cx={0} cy={0} rx={22} ry={29} fill={C.skin} {...OUT} />
    <path d={`M ${-4 * flip} -12 Q ${8 * flip} 0 ${-4 * flip} 14`} fill="none" stroke={C.skinSh} strokeWidth={6} strokeLinecap="round" />
  </g>
);

// ------------------------------------------------------------------ hair
const pt = (cx: number, cy: number, rx: number, ry: number, deg: number): V2 => [
  cx + rx * Math.cos((deg * Math.PI) / 180),
  cy + ry * Math.sin((deg * Math.PI) / 180),
];

function spikePath(cx: number, cy: number, rx: number, ry: number, from: number, to: number, n: number, jit: number[], sweep: number): string {
  const step = (to - from) / n;
  let d = "";
  for (let i = 0; i < n; i++) {
    const a0 = from + i * step;
    const a1 = a0 + step;
    const b0 = pt(cx, cy, rx, ry, a0);
    const b1 = pt(cx, cy, rx, ry, a1);
    const k = jit[i % jit.length];
    const tip = pt(cx, cy, rx * k, ry * k, a0 + step * 0.5 + sweep);
    if (i === 0) d += `M ${b0[0]} ${b0[1]} `;
    const c0: V2 = [(b0[0] + tip[0]) / 2 - sweep * 0.3, (b0[1] + tip[1]) / 2];
    d += `Q ${c0[0]} ${c0[1]} ${tip[0]} ${tip[1]} Q ${(tip[0] + b1[0]) / 2 + 3} ${(tip[1] + b1[1]) / 2 + 6} ${b1[0]} ${b1[1]} `;
  }
  return d;
}

const JIT = [1.2, 1.34, 1.24, 1.42, 1.26, 1.38, 1.22, 1.32, 1.2];
const HAIR_FRONT =
  spikePath(0, 156, 126, 132, 188, 352, 9, JIT, 6) +
  "L 130 176 L 124 140 L 112 120 L 96 78 L 72 102 L 38 62 L 8 96 L -28 58 L -62 98 L -98 72 L -118 118 L -126 150 Z";

const HAIR_SIDE =
  spikePath(0, 156, 124, 128, -52, -214, 9, JIT, -8) +
  "L -112 224 Q -78 236 -48 214 L -30 178 L -22 120 L 14 92 L 52 80 L 84 96 L 96 74 Q 90 64 60 54 Z";

// ------------------------------------------------------------------ heads
export const HeadFront: React.FC<FaceProps> = ({ uid, e, blink, look, talk }) => {
  const eyeY = 158;
  return (
    <g>
      <Ear x={-124} y={176} />
      <Ear x={124} y={176} flip={-1} />
      <path d={HAIR_FRONT} fill={C.hair} {...OUT} />
      <ellipse cx={0} cy={168} rx={121} ry={124} fill={C.skin} {...OUT} />
      {/* hair over forehead */}
      <path d={HAIR_FRONT} fill={C.hair} {...OUT} strokeWidth={OL} />
      <path d="M -100 150 Q -60 190 0 192" fill="none" stroke="none" />
      <Eye uid={uid} cx={-42} cy={eyeY} rx={35} ry={40} sign={-1} e={e} blink={blink} look={look} />
      <Eye uid={uid} cx={42} cy={eyeY} rx={35} ry={40} sign={1} e={e} blink={blink} look={look} />
      <Brow x0={-8} x1={-74} y={eyeY - 52 + e.browY[0]} lift={e.browTilt[0]} />
      <Brow x0={8} x1={74} y={eyeY - 52 + e.browY[1]} lift={e.browTilt[1]} />
      <path d="M -7 204 Q 4 218 14 205" fill="none" stroke={C.skinSh} strokeWidth={6} strokeLinecap="round" />
      <g transform="translate(0 244)"><Mouth uid={uid} e={e} talk={talk} /></g>
      <path d="M -88 222 Q -96 226 -92 234" fill="none" stroke={C.skinSh} strokeWidth={5} strokeLinecap="round" />
    </g>
  );
};

export const HeadSide: React.FC<FaceProps> = ({ uid, e, blink, look, talk }) => {
  const shapes = (
    <>
      <circle cx={0} cy={168} r={120} />
      <ellipse cx={126} cy={196} rx={24} ry={20} />
      <ellipse cx={58} cy={238} rx={66} ry={44} />
    </>
  );
  return (
    <g>
      <g fill={C.skin} stroke={C.outline} strokeWidth={OL * 2} strokeLinejoin="round">{shapes}</g>
      <g fill={C.skin}>{shapes}</g>
      <Ear x={-12} y={194} />
      <path d={HAIR_SIDE} fill={C.hair} {...OUT} />
      <Eye uid={uid} cx={56} cy={158} rx={36} ry={42} sign={1} e={e} blink={blink} look={[look[0] + 0.7, look[1]]} />
      <Brow x0={22} x1={92} y={112 + e.browY[1]} lift={e.browTilt[1]} />
      <g transform="translate(84 246)"><Mouth uid={uid} e={e} talk={talk} scale={0.55} /></g>
      <path d="M 138 188 Q 150 198 140 207" fill="none" stroke={C.skinSh} strokeWidth={5} strokeLinecap="round" />
    </g>
  );
};
