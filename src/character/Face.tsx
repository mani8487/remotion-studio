import React from "react";
import { C, OL, ExprP, V2 } from "./rig";

export type FaceProps = {
  uid: string;
  e: ExprP;
  blink: number;
  look: V2;
  talk: number | null; // 0..1 mouth openness while talking
  t?: number; // loop frame (hair flutter)
  kick?: number; // hair kick in degrees
  loop?: number; // pose loop length (hair flutter period)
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
const TAU = Math.PI * 2;

/** one swoopy hair tuft rooted at (x,y), pointing along screen angle `dir` (deg), with a hooked tip */
type TuftDef = { x: number; y: number; dir: number; len: number; w: number; curl: number; gain: number };
const tuftPath = (len: number, w: number, curl: number) => {
  const tx = curl * len * 0.55;
  return `M ${-w} 10 C ${-w * 1.1} ${-len * 0.4} ${tx * 0.3 - w * 0.4} ${-len * 0.85} ${tx} ${-len}
    C ${tx * 0.9 + w * 0.7} ${-len * 0.72} ${w * 1.2} ${-len * 0.35} ${w} 10 Z`;
};
const Tufts: React.FC<{ defs: TuftDef[]; t: number; kick: number; loop: number }> = ({ defs, t, kick, loop }) => (
  <g fill={C.hair} {...OUT}>
    {defs.map((d, i) => {
      const flutter = 4.5 * Math.sin((TAU * (t - 3 - i * 1.7)) / loop + i * 1.3) + 2.5 * Math.sin((TAU * (t - 5 - i)) / (loop / 2) + i);
      const rot = d.dir + 90 + kick * d.gain + flutter * d.gain;
      return <path key={i} d={tuftPath(d.len, d.w, d.curl)} transform={`translate(${d.x} ${d.y}) rotate(${rot})`} />;
    })}
  </g>
);

const onCap = (deg: number, rx: number, ry: number, cy: number): [number, number] => [
  rx * Math.cos((deg * Math.PI) / 180), cy + ry * Math.sin((deg * Math.PI) / 180),
];
const mk = (deg: number, len: number, w: number, curl: number, gain: number, sweep: number, rx = 112, ry = 112, cy = 150): TuftDef => {
  const [x, y] = onCap(deg, rx, ry, cy);
  return { x, y, dir: deg + sweep, len, w, curl, gain };
};
// front: full swoopy crown, longer tufts sweep to the character's left (screen left), little curled flick at the front
const TUFTS_FRONT: TuftDef[] = [
  mk(-172, 96, 36, -1, 1.2, -14), mk(-140, 122, 40, -1, 1.4, -20), mk(-106, 110, 38, -0.8, 1.5, -12),
  mk(-76, 128, 40, -1, 1.3, -22), mk(-44, 100, 36, 0.5, 1.1, 0), mk(-14, 74, 30, 0.9, 0.9, 14),
  { x: -44, y: 74, dir: -112, len: 76, w: 22, curl: -1, gain: 1.6 }, // front flick
];
const TUFTS_SIDE: TuftDef[] = [
  mk(-66, 92, 34, 0.6, 1.2, 0, 118, 120, 160), mk(-96, 120, 40, -0.5, 1.4, -12, 118, 120, 160),
  mk(-128, 124, 40, -1, 1.5, -26, 118, 120, 160), mk(-160, 104, 38, -1, 1.2, -22, 118, 120, 160),
  mk(180, 80, 32, -0.9, 1.4, -10, 118, 120, 160),
  { x: 66, y: 62, dir: -70, len: 64, w: 20, curl: 0.9, gain: 1.6 },
];

const CAP_FRONT = "M -128 176 C -142 66 -84 22 0 22 C 84 22 142 66 128 176 L 112 182 L -112 182 Z";
const FRINGE_FRONT =
  "M -128 176 C -142 66 -84 22 0 22 C 84 22 142 66 128 176 L 112 182 C 110 150 100 120 90 100 " +
  "C 84 84 70 92 60 82 C 50 98 36 96 26 80 C 14 98 -4 98 -14 82 C -26 100 -50 100 -62 84 " +
  "C -72 98 -86 104 -90 112 C -100 130 -110 150 -112 182 Z";
const HAIR_SIDE_PATH =
  "M 98 74 C 84 20 20 6 -50 22 C -110 36 -138 100 -130 170 C -126 214 -106 238 -82 242 Q -52 246 -38 218 " +
  "L -30 178 L -26 132 C -10 100 20 86 50 84 C 70 82 88 96 98 80 Z";

// ------------------------------------------------------------------ heads
export const HeadFront: React.FC<FaceProps> = ({ uid, e, blink, look, talk, t = 0, kick = 0, loop = 96 }) => {
  const eyeY = 158;
  return (
    <g>
      <Ear x={-124} y={176} />
      <Ear x={124} y={176} flip={-1} />
      <Tufts defs={TUFTS_FRONT} t={t} kick={kick} loop={loop} />
      <path d={CAP_FRONT} fill={C.hair} {...OUT} />
      <ellipse cx={0} cy={168} rx={121} ry={124} fill={C.skin} {...OUT} />
      {/* hair over forehead */}
      <path d={FRINGE_FRONT} fill={C.hair} {...OUT} strokeWidth={OL} />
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

export const HeadSide: React.FC<FaceProps> = ({ uid, e, blink, look, talk, t = 0, kick = 0, loop = 96 }) => {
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
      <Tufts defs={TUFTS_SIDE} t={t} kick={kick} loop={loop} />
      <Ear x={-12} y={194} />
      <path d={HAIR_SIDE_PATH} fill={C.hair} {...OUT} />
      <Eye uid={uid} cx={56} cy={158} rx={36} ry={42} sign={1} e={e} blink={blink} look={[look[0] + 0.7, look[1]]} />
      <Brow x0={22} x1={92} y={112 + e.browY[1]} lift={e.browTilt[1]} />
      <g transform="translate(84 246)"><Mouth uid={uid} e={e} talk={talk} scale={0.55} /></g>
      <path d="M 138 188 Q 150 198 140 207" fill="none" stroke={C.skinSh} strokeWidth={5} strokeLinecap="round" />
    </g>
  );
};
