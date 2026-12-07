import React, { useMemo } from "react";
import { useCurrentFrame } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { WorldProps } from "../contracts";

/* Camera: fov 40 at (0, 2.29, 9) looking level -> a character 5.1 world-units tall standing at z=0
   is ~560px tall with its feet at ~85% of frame height (y~612). Keep x in [-1.3, 1.3] at z in [-2, 2] free. */
const CAM_Y = 2.29;
const CAM_Z = 9;

const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);

type Mood = "neutral" | "bull" | "bear";
const MOODS: Record<Mood, { key: string; rim: string; amb: string; fog: string; glow: string }> = {
  neutral: { key: "#ffb869", rim: "#7fa4ff", amb: "#6a74a8", fog: "#1d2444", glow: "#ffb35a" },
  bull: { key: "#ffc27a", rim: "#3fe0c5", amb: "#6a8fa0", fog: "#15303a", glow: "#35e07a" },
  bear: { key: "#ff6b5e", rim: "#ff3b4a", amb: "#7a4a6a", fog: "#2a1020", glow: "#ff3b3b" },
};

/* ---------- procedural textures (deterministic, canvas) ---------- */
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function skylineTex(seed: number, top: string, mid: string, bot: string, bright = 1) {
  return canvasTex(1024, 512, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, top);
    gr.addColorStop(0.65, mid);
    gr.addColorStop(1, bot);
    g.fillStyle = gr;
    g.fillRect(0, 0, 1024, 512);
    g.fillStyle = "rgba(255,255,255,0.8)";
    for (let i = 0; i < 40; i++) g.fillRect(hash(seed + i) * 1024, hash(seed + i + 99) * 200, 2, 2);
    for (let layer = 0; layer < 3; layer++) {
      const shade = ["#2a2f5a", "#202448", "#151833"][layer];
      let x = -20;
      let i = 0;
      while (x < 1030) {
        const w = 40 + hash(seed + layer * 50 + i) * 70;
        const h = 90 + hash(seed + layer * 70 + i + 7) * (160 + layer * 20) - layer * 20;
        const y = 512 - h - (2 - layer) * 15;
        g.fillStyle = shade;
        g.fillRect(x, y, w, 512 - y);
        for (let wy = y + 12; wy < 500; wy += 16)
          for (let wx = x + 8; wx < x + w - 8; wx += 14) {
            const r = hash(seed * 3 + wx * 1.3 + wy * 0.7 + layer);
            if (r > 0.45) {
              g.fillStyle = r > 0.8 ? `rgba(120,200,255,${0.6 * bright})` : `rgba(255,${190 + r * 40},110,${(0.5 + 0.4 * r) * bright})`;
              g.fillRect(wx, wy, 6, 8);
            }
          }
        x += w + 4 + hash(seed + i) * 10;
        i++;
      }
    }
  });
}
function glowTex(color = "#ffffff") {
  return canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, color);
    gr.addColorStop(0.35, color + "aa");
    gr.addColorStop(1, color + "00");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  });
}
function shadowTex() {
  return canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(0,0,0,0.55)");
    gr.addColorStop(0.6, "rgba(0,0,0,0.25)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  });
}

/* ---------- small building blocks ---------- */
type V3 = [number, number, number];
const Box: React.FC<{ p: V3; s: V3; c: string; e?: string; ei?: number; r?: V3; rough?: number }> = ({ p, s, c, e, ei = 1, r, rough = 0.85 }) => (
  <mesh position={p} scale={s} rotation={r} castShadow receiveShadow>
    <boxGeometry args={[1, 1, 1]} />
    <meshStandardMaterial color={c} emissive={e ?? "#000"} emissiveIntensity={e ? ei : 0} roughness={rough} flatShading />
  </mesh>
);
const Cyl: React.FC<{ p: V3; r: number; h: number; c: string; e?: string; ei?: number; rot?: V3; seg?: number; metal?: number }> = ({ p, r, h, c, e, ei = 1, rot, seg = 24, metal = 0 }) => (
  <mesh position={p} rotation={rot} castShadow receiveShadow>
    <cylinderGeometry args={[r, r, h, seg]} />
    <meshStandardMaterial color={c} emissive={e ?? "#000"} emissiveIntensity={e ? ei : 0} roughness={0.5} metalness={metal} flatShading />
  </mesh>
);
const Plane: React.FC<{ p: V3; s: [number, number]; map?: THREE.Texture; c?: string; rot?: V3; basic?: boolean; add?: boolean; op?: number }> = ({ p, s, map, c = "#fff", rot, basic, add, op = 1 }) => (
  <mesh position={p} rotation={rot}>
    <planeGeometry args={s} />
    {basic ? (
      <meshBasicMaterial map={map} color={c} transparent={op < 1 || !!add || !!map} opacity={op} blending={add ? THREE.AdditiveBlending : THREE.NormalBlending} depthWrite={!add} toneMapped={false} />
    ) : (
      <meshStandardMaterial map={map} color={c} roughness={0.95} />
    )}
  </mesh>
);
const Glow: React.FC<{ p: V3; size: number; color: string; op?: number; tex: THREE.Texture }> = ({ p, size, color, op = 0.7, tex }) => (
  <sprite position={p} scale={[size, size, 1]}>
    <spriteMaterial map={tex} color={color} transparent opacity={op} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
  </sprite>
);

/* ---------- floating dust / bokeh ---------- */
const Dust: React.FC<{ frame: number; color: string; tex: THREE.Texture; n?: number }> = ({ frame, color, tex, n = 34 }) => (
  <>
    {Array.from({ length: n }, (_, i) => {
      const z = -9 + hash(i * 3.1) * 10;
      const spreadX = 9 + (-z) * 0.45;
      const x = (hash(i * 7.7) * 2 - 1) * spreadX + Math.sin(frame * 0.02 + i) * 0.4;
      const range = 9;
      const y = ((hash(i * 5.3) * range + frame * (0.012 + hash(i) * 0.02)) % range) - 0.5;
      const size = 0.12 + hash(i * 9.1) * 0.3 + (z < -4 ? 0.25 : 0);
      const tw = 0.5 + 0.5 * Math.sin(frame * 0.05 + i * 2);
      return <Glow key={i} p={[x, y, z]} size={size} color={color} op={(0.1 + 0.2 * tw) * (z > 1 ? 0.5 : 1)} tex={tex} />;
    })}
  </>
);

/* ---------- SCENES ---------- */
const Floor: React.FC<{ c: string; z?: number; rough?: number; metal?: number }> = ({ c, z = -4, rough = 0.9, metal = 0 }) => (
  <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, z]} receiveShadow>
    <planeGeometry args={[60, 40]} />
    <meshStandardMaterial color={c} roughness={rough} metalness={metal} />
  </mesh>
);

const Room: React.FC<{ frame: number; mood: Mood; tex: Record<string, THREE.Texture> }> = ({ frame, tex }) => {
  const flick = 1 + 0.03 * Math.sin(frame * 0.3) * Math.sin(frame * 0.11);
  return (
    <group>
      <Floor c="#4c465e" />
      <Plane p={[0, 6, -6]} s={[40, 14]} c="#3a4780" rot={[0, 0, 0]} />
      <Box p={[0, 0.1, -5.95]} s={[40, 0.25, 0.1]} c="#1e2548" />
      {/* rug */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, -1]}>
        <circleGeometry args={[4.2, 40]} />
        <meshStandardMaterial color="#5a4466" roughness={1} />
      </mesh>
      {/* window with dusk city */}
      <group position={[3.0, 4.9, -5.9]}>
        <Box p={[0, 0, -0.02]} s={[4.6, 3.8, 0.08]} c="#171a33" />
        <Plane p={[0, 0, 0.03]} s={[4.2, 3.4]} map={tex.sky} basic />
        <Box p={[0, 0, 0.06]} s={[0.1, 3.4, 0.06]} c="#171a33" />
        <Box p={[0, 0, 0.06]} s={[4.2, 0.1, 0.06]} c="#171a33" />
      </group>
      <Plane p={[-1.7, 6.5, -5.8]} s={[2.4, 2.6]} c="#27305a" basic op={0.0} />
      {/* poster */}
      <Box p={[-3.1, 4.9, -5.9]} s={[2.1, 2.7, 0.08]} c="#1a1d38" />
      <Box p={[-3.1, 4.9, -5.85]} s={[1.8, 2.4, 0.05]} c="#cfd0e0" />
      {[0, 1, 2, 3].map((i) => <Box key={i} p={[-3.7 + i * 0.45, 4.2 + (0.3 + i * 0.25), -5.8]} s={[0.3, 0.6 + i * 0.5, 0.04]} c="#6e7cb0" />)}
      {/* bookshelf left */}
      <group position={[-7.3, 0, -5.1]}>
        <Box p={[0, 3.3, 0]} s={[3, 6.6, 1.2]} c="#8a5230" />
        {[0.9, 2.4, 3.9, 5.4].map((y, r) => (
          <group key={y}>
            <Box p={[0, y, 0.15]} s={[2.6, 1.3, 1]} c="#3a2214" />
            {Array.from({ length: 8 }, (_, i) => {
              const hh = 0.8 + hash(r * 9 + i) * 0.45;
              const cols = ["#27508a", "#8a4a27", "#2f7a6a", "#b7933b", "#5a3a7a"];
              return <Box key={i} p={[-1 + i * 0.28, y - 0.6 + hh / 2, 0.55]} s={[0.22, hh, 0.7]} c={cols[Math.floor(hash(r * 5 + i * 3) * 5)]} r={[0, 0, i === 6 && r === 1 ? 0.2 : 0]} />;
            })}
          </group>
        ))}
        {/* hanging plant */}
        <Cyl p={[0, 7.0, 0.1]} r={0.4} h={0.6} c="#a25a38" seg={10} />
        {Array.from({ length: 9 }, (_, i) => (
          <mesh key={i} position={[(hash(i) - 0.5) * 0.9, 7.4 + hash(i + 4) * 0.3 - (i % 3) * 0.7, 0.5]} scale={[0.35, 0.28, 0.1]}>
            <icosahedronGeometry args={[1, 0]} />
            <meshStandardMaterial color={i % 2 ? "#6ea83a" : "#4a8a3a"} flatShading />
          </mesh>
        ))}
      </group>
      {/* desk right */}
      <group position={[6.4, 0, -4.2]}>
        <Box p={[0, 3.0, 0]} s={[4.2, 0.2, 2]} c="#b4743c" />
        {[[-1.9, -0.8], [1.9, -0.8], [-1.9, 0.8], [1.9, 0.8]].map(([x, z], i) => <Box key={i} p={[x, 1.5, z]} s={[0.15, 3, 0.15]} c="#1b1d2a" />)}
        {/* laptop */}
        <Box p={[0.3, 3.15, 0]} s={[1.5, 0.08, 1]} c="#9aa0b8" />
        <Box p={[0.3, 3.8, -0.45]} s={[1.5, 1.3, 0.06]} c="#2a2e45" r={[-0.2, 0, 0]} />
        <Plane p={[0.3, 3.82, -0.4]} s={[1.3, 1.1]} c="#12202a" rot={[-0.2, 0, 0]} basic />
        {[0, 1, 2, 3, 4].map((i) => <Box key={i} p={[-0.2 + i * 0.22, 3.5 + (0.1 + i * 0.12) / 2, -0.38]} s={[0.14, 0.1 + i * 0.12, 0.02]} c="#4cf08a" e="#4cf08a" ei={0.9} r={[-0.2, 0, 0]} />)}
        <Cyl p={[1.5, 3.4, 0.3]} r={0.22} h={0.4} c="#f2eee6" seg={14} />
        {/* lamp */}
        <Cyl p={[-1.3, 3.15, 0.2]} r={0.4} h={0.1} c="#20233a" seg={12} />
        <Box p={[-1.3, 4.1, 0.2]} s={[0.1, 1.9, 0.1]} c="#20233a" r={[0, 0, 0.1]} />
        <mesh position={[-1.1, 5.05, 0.2]} rotation={[0, 0, 0.5]} castShadow>
          <coneGeometry args={[0.55, 0.6, 14, 1, true]} />
          <meshStandardMaterial color="#2a2e4e" side={THREE.DoubleSide} flatShading />
        </mesh>
        <mesh position={[-1.0, 4.85, 0.2]}>
          <sphereGeometry args={[0.2, 12, 8]} />
          <meshBasicMaterial color="#ffe0a0" toneMapped={false} />
        </mesh>
        <Glow p={[-1, 4.8, 0.4]} size={5 * flick} color="#ffa94d" op={0.65} tex={tex.glow} />
        <pointLight position={[-1, 4.7, 0.8]} color="#ffa94d" intensity={55 * flick} distance={14} decay={1.6} />
        {/* plant */}
        <Cyl p={[2.2, 3.4, -0.3]} r={0.3} h={0.5} c="#c0683c" seg={10} />
        {[0, 1, 2, 3, 4].map((i) => <mesh key={i} position={[2.2 + (i - 2) * 0.15, 4 + (i % 2) * 0.2, -0.3]} rotation={[0, 0, (i - 2) * 0.35]} scale={[0.14, 0.8, 0.05]}><icosahedronGeometry args={[1, 0]} /><meshStandardMaterial color="#5f9c3a" flatShading /></mesh>)}
      </group>
      {/* chair */}
      <Box p={[5.8, 2, -1.6]} s={[1.3, 0.2, 1.3]} c="#9a6a4a" />
      <Box p={[5.8, 1, -1.6]} s={[0.12, 2, 0.12]} c="#6a4a30" />
      {/* light pools on floor / wall */}
      <Plane p={[-3.8, 0.02, -2.8]} s={[4, 2]} c="#ffb869" rot={[-Math.PI / 2, 0, 0]} basic add op={0.12} />
      <pointLight position={[-1, 5, 2]} color="#ffb869" intensity={30} distance={22} decay={1.4} />
    </group>
  );
};

const City: React.FC<{ frame: number; tex: Record<string, THREE.Texture> }> = ({ frame, tex }) => {
  const flick = 1 + 0.02 * Math.sin(frame * 0.4);
  return (
    <group>
      <Plane p={[0, 7, -22]} s={[90, 45]} map={tex.sky2} basic />
      <Plane p={[0, 5.5, -15]} s={[60, 20]} map={tex.sky} basic op={0.95} />
      {/* near buildings, sides */}
      {[[-10, 8, -9, 5, 16, 5], [-14.5, 6, -10, 4, 12, 4], [10, 7, -9, 5, 14, 5], [14.5, 9, -10, 4, 18, 4]].map(([x, y, z, w, h, d], i) => (
        <group key={i}>
          <Box p={[x, y, z]} s={[w, h, d]} c={i % 2 ? "#262a52" : "#1f2347"} />
          {Array.from({ length: 5 }, (_, r) => Array.from({ length: 3 }, (_, k) => hash(i * 30 + r * 4 + k) > 0.35 && (
            <Box key={r * 3 + k} p={[x - w / 2 + 0.9 + k * 1.4, y - h / 2 + 3 + r * 2.2, z + d / 2 + 0.02]} s={[0.7, 0.9, 0.04]} c="#ffd08a" e="#ffb55a" ei={1.2} />
          )))}
        </group>
      ))}
      {/* ground: street + sidewalk */}
      <Floor c="#2c2e47" z={-6} rough={0.7} />
      <Box p={[0, 0.02, -4.5]} s={[60, 0.04, 6]} c="#3b3b58" />
      <Box p={[0, 0.06, -7.6]} s={[60, 0.12, 0.3]} c="#585a7a" />
      {Array.from({ length: 9 }, (_, i) => <Box key={i} p={[-12 + i * 3, 0.03, -2.2]} s={[1.6, 0.02, 0.18]} c="#c9c7b4" />)}
      {/* lamp post */}
      <group position={[-5.6, 0, -4.4]}>
        <Cyl p={[0, 3, 0]} r={0.1} h={6} c="#1a1d33" seg={8} />
        <Box p={[0.5, 6, 0]} s={[1.2, 0.1, 0.1]} c="#1a1d33" />
        <mesh position={[1, 5.85, 0]}><sphereGeometry args={[0.3, 12, 8]} /><meshBasicMaterial color="#fff0c0" toneMapped={false} /></mesh>
        <Glow p={[1, 5.85, 0.3]} size={5 * flick} color="#ffb04a" op={0.75} tex={tex.glow} />
        <pointLight position={[1, 5.5, 0.8]} color="#ffb869" intensity={55} distance={16} decay={1.5} />
        <Plane p={[1.2, 0.03, 0.2]} s={[5, 3]} map={tex.glow} c="#ffb04a" rot={[-Math.PI / 2, 0, 0]} basic add op={0.5} />
      </group>
      {/* bench */}
      <group position={[5.8, 0, -3.8]}>
        <Box p={[0, 1.2, 0]} s={[3, 0.18, 0.9]} c="#a2683a" />
        <Box p={[0, 2, -0.4]} s={[3, 0.8, 0.12]} c="#8f5a32" />
        {[-1.3, 1.3].map((x) => <Box key={x} p={[x, 0.6, 0]} s={[0.12, 1.2, 0.8]} c="#1b1d2a" />)}
      </group>
      {/* tree */}
      <Cyl p={[9, 2, -4.5]} r={0.25} h={4} c="#5a3a28" seg={8} />
      <mesh position={[9, 5, -4.5]} scale={[1.7, 1.5, 1.7]}><icosahedronGeometry args={[1, 1]} /><meshStandardMaterial color="#4f8a46" flatShading /></mesh>
      <pointLight position={[0, 9, 4]} color="#ff9b6a" intensity={25} distance={30} decay={1.2} />
      <pointLight position={[0, 6, -10]} color="#6a7fff" intensity={20} distance={30} decay={1.2} />
    </group>
  );
};

const Stage: React.FC<{ frame: number; mood: Mood; tex: Record<string, THREE.Texture> }> = ({ frame, mood, tex }) => {
  const m = MOODS[mood === "neutral" ? "bull" : mood];
  const bull = mood !== "bear";
  const col = bull ? "#2cf07c" : "#ff3d3d";
  const N = 9;
  const heights = Array.from({ length: N }, (_, i) => {
    const t = i / (N - 1);
    const jitter = (hash(i * 4.2) - 0.5) * 0.7;
    return bull ? 0.8 + t * 4.4 + jitter : 5.4 - t * 4.4 + jitter;
  });
  const pulse = 0.85 + 0.15 * Math.sin(frame * 0.12);
  const arrowT = ease((frame - 8) / 22);
  const x0 = -6.6, x1 = 6.6, y0 = bull ? 1.6 : 7.0, y1 = bull ? 7.2 : 2.0;
  const ax = x0 + (x1 - x0) * arrowT, ay = y0 + (y1 - y0) * arrowT;
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const len = Math.hypot(ax - x0, ay - y0);
  return (
    <group>
      <Floor c="#12142a" rough={0.35} metal={0.4} />
      <Plane p={[0, 6, -9]} s={[60, 22]} c="#0c0e24" />
      {/* grid */}
      {[2, 4, 6, 8].map((y) => <Box key={y} p={[0, y, -8.9]} s={[24, 0.03, 0.02]} c="#2a3a66" e="#2a4a8a" ei={0.6} />)}
      <Plane p={[0, 0.02, -4]} s={[22, 9]} map={tex.glow} c={m.glow} rot={[-Math.PI / 2, 0, 0]} basic add op={bull ? 0.6 : 1} />
      {/* stage platform */}
      <Cyl p={[0, 0.1, -4]} r={9} h={0.2} c="#1a1d3a" seg={48} />
      {/* bars */}
      {heights.map((h, i) => {
        const g = ease((frame - i * 2.2) / 20);
        const hh = Math.max(0.01, h * g);
        const x = -6.4 + i * 1.6;
        return (
          <group key={i}>
            <mesh position={[x, hh / 2 + 0.2, -4.6]} castShadow>
              <boxGeometry args={[1.1, hh, 1.1]} />
              <meshStandardMaterial color={bull ? "#12803f" : "#8a1620"} emissive={col} emissiveIntensity={0.35 * pulse} roughness={0.5} flatShading />
            </mesh>
            <Box p={[x, hh + 0.22, -4.6]} s={[1.14, 0.06, 1.14]} c={bull ? "#9fffcf" : "#ffb0b0"} e={col} ei={0.8} />
          </group>
        );
      })}
      {/* arrow */}
      <group position={[x0, y0, -5.8]} rotation={[0, 0, ang]}>
        <mesh position={[len / 2, 0, 0]}>
          <boxGeometry args={[Math.max(len, 0.01), 0.22, 0.22]} />
          <meshBasicMaterial color={col} toneMapped={false} />
        </mesh>
      </group>
      <group position={[ax, ay, -5.8]} rotation={[0, 0, ang - Math.PI / 2]} scale={arrowT > 0.02 ? 1 : 0}>
        <mesh>
          <coneGeometry args={[0.6, 1.2, 4]} />
          <meshBasicMaterial color={col} toneMapped={false} />
        </mesh>
      </group>
      <Glow p={[ax, ay, -5]} size={4} color={col} op={0.55 * arrowT} tex={tex.glow} />
      <spotLight position={[-9, 9, 3]} angle={0.7} penumbra={1} color={m.rim} intensity={bull ? 120 : 110} distance={40} decay={1.6} target-position={[0, 2, -3]} />
      <spotLight position={[9, 9, 3]} angle={0.7} penumbra={1} color={m.rim} intensity={bull ? 110 : 100} distance={40} decay={1.6} target-position={[0, 2, -3]} />
      <pointLight position={[0, 5, -2]} color={col} intensity={bull ? 14 : 22} distance={18} decay={1.5} />
      <pointLight position={[0, 5, 6]} color="#fff0e0" intensity={6} distance={20} decay={1.5} />
      {/* spotlight cones, faint */}
      <Glow p={[-9, 9, -2]} size={7} color={m.rim} op={0.3} tex={tex.glow} />
      <Glow p={[9, 9, -2]} size={7} color={m.rim} op={0.3} tex={tex.glow} />
    </group>
  );
};

const Vault: React.FC<{ frame: number; tex: Record<string, THREE.Texture> }> = ({ frame, tex }) => {
  const gold = "#ffc233";
  const Stack: React.FC<{ x: number; z: number; maxN: number; seed: number }> = ({ x, z, maxN, seed }) => {
    const n = Math.floor(maxN * ease((frame - seed * 3) / 80));
    return (
      <group position={[x, 0, z]}>
        {Array.from({ length: n }, (_, i) => (
          <Cyl key={i} p={[Math.sin(i * 2.1 + seed) * 0.05, 0.12 + i * 0.2, Math.cos(i * 1.7 + seed) * 0.05]} r={0.75} h={0.17} c={i % 5 === 4 ? "#ffdc6a" : gold} e="#7a4a00" ei={0.35} seg={16} metal={0.7} />
        ))}
      </group>
    );
  };
  return (
    <group>
      <Floor c="#3a3446" rough={0.45} metal={0.25} />
      <Plane p={[0, 6, -7]} s={[50, 18]} c="#2f3552" />
      {Array.from({ length: 6 }, (_, i) => <Box key={i} p={[-11 + i * 4.4, 6, -6.95]} s={[0.08, 16, 0.05]} c="#232844" />)}
      {/* door */}
      <group position={[0, 5, -6]}>
        <mesh castShadow><torusGeometry args={[3.7, 0.4, 8, 36]} /><meshStandardMaterial color="#6d7488" metalness={0.8} roughness={0.35} flatShading /></mesh>
        <Cyl p={[0, 0, 0.1]} r={3.4} h={0.5} c="#8a93a8" rot={[Math.PI / 2, 0, 0]} seg={36} metal={0.85} />
        <Cyl p={[0, 0, 0.45]} r={2.3} h={0.15} c="#6d7488" rot={[Math.PI / 2, 0, 0]} seg={30} metal={0.85} />
        {/* wheel */}
        <group position={[0, 0, 0.7]} rotation={[0, 0, frame * 0.002]}>
          <Cyl p={[0, 0, 0]} r={0.55} h={0.3} c="#b8861c" rot={[Math.PI / 2, 0, 0]} seg={16} metal={0.5} />
          {[0, 1, 2, 3, 4, 5].map((i) => <Box key={i} p={[Math.cos((i * Math.PI) / 3) * 1.1, Math.sin((i * Math.PI) / 3) * 1.1, 0]} s={[1.9, 0.14, 0.14]} c="#b8861c" r={[0, 0, (i * Math.PI) / 3]} />)}
        </group>
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Cyl key={i} p={[Math.cos((i * Math.PI) / 4) * 3.0, Math.sin((i * Math.PI) / 4) * 3.0, 0.4]} r={0.16} h={0.3} c="#b8bfd2" rot={[Math.PI / 2, 0, 0]} seg={8} metal={0.9} />)}
        <Glow p={[0, 0, 1.2]} size={12} color="#ffc866" op={0.18} tex={tex.glow} />
      </group>
      {/* coin stacks */}
      <Stack x={-6.2} z={-2.6} maxN={22} seed={1} />
      <Stack x={-4.6} z={-3.2} maxN={14} seed={2} />
      <Stack x={-7.6} z={-3.6} maxN={9} seed={3} />
      <Stack x={6.2} z={-2.8} maxN={20} seed={4} />
      <Stack x={4.7} z={-3.4} maxN={12} seed={5} />
      <Stack x={7.8} z={-3.4} maxN={8} seed={6} />
      {/* sparkles */}
      {Array.from({ length: 26 }, (_, i) => {
        const side = i % 2 ? 1 : -1;
        const x = side * (3.2 + hash(i * 2.3) * 5.5);
        const y = 1.2 + ((hash(i * 4.7) * 8 + frame * 0.02) % 7);
        const tw = Math.max(0, Math.sin(frame * 0.18 + hash(i) * 20));
        const s = 0.08 + 0.3 * tw * (0.5 + hash(i + 3));
        return (
          <group key={i} position={[x, y, -2 - hash(i * 8) * 2]}>
            <Glow p={[0, 0, 0]} size={s * 3} color="#ffe9a0" op={0.6 * tw} tex={tex.glow} />
            <mesh rotation={[0, frame * 0.05, frame * 0.04 + i]} scale={s}>
              <octahedronGeometry args={[1, 0]} />
              <meshBasicMaterial color="#fff6c8" toneMapped={false} transparent opacity={tw} />
            </mesh>
          </group>
        );
      })}
      <pointLight position={[-5, 4, 1]} color="#ffc866" intensity={28} distance={16} decay={1.5} />
      <pointLight position={[5, 4, 1]} color="#ffc866" intensity={28} distance={16} decay={1.5} />
      <pointLight position={[0, 6, 3]} color="#ffe3b0" intensity={14} distance={20} decay={1.5} />
    </group>
  );
};

/* ---------- scene root inside the canvas ---------- */
const Rig: React.FC<{ frame: number; dolly: number }> = ({ frame, dolly }) => {
  const camera = useThree((s) => s.camera);
  const x = dolly * 0.9;
  camera.position.set(x, CAM_Y + Math.sin(frame * 0.018) * 0.04, CAM_Z - frame * 0.0008 * 0 + Math.sin(frame * 0.01) * 0.1);
  camera.lookAt(x * 0.4, CAM_Y, 0);
  camera.updateProjectionMatrix();
  return null;
};

const Inner: React.FC<WorldProps & { frame: number }> = ({ scene, mood = "neutral", camera, frame }) => {
  const m = MOODS[mood];
  const dolly = camera?.dolly ?? Math.sin(frame * 0.012) * 0.8;
  const tex = useMemo(
    () => ({
      sky: skylineTex(3, "#2a2f6e", "#c9667a", "#f0a060", 1),
      sky2: skylineTex(11, "#171b48", "#5a3f7a", "#e0805a", 1.1),
      glow: glowTex("#ffffff"),
      shadow: shadowTex(),
    }),
    [],
  );
  const fogCol = scene === "vault" ? "#2a2640" : scene === "city" ? "#3a2f58" : scene === "room" ? "#222a50" : "#0b0d22";
  return (
    <>
      <color attach="background" args={[fogCol]} />
      <fog attach="fog" args={[scene === "stage" ? m.fog : fogCol, 14, scene === "city" ? 45 : 32]} />
      <Rig frame={frame} dolly={dolly} />
      <ambientLight intensity={scene === "stage" ? 0.5 : 0.9} color={m.amb} />
      <hemisphereLight args={[scene === "stage" ? "#8aa0ff" : "#9fa8e0", "#5a3a4a", 0.7]} />
      <directionalLight position={[-4, 10, 8]} intensity={scene === "stage" ? 0.5 : 0.9} color={m.key} />
      {scene === "room" && <Room frame={frame} mood={mood} tex={tex} />}
      {scene === "city" && <City frame={frame} tex={tex} />}
      {scene === "stage" && <Stage frame={frame} mood={mood} tex={tex} />}
      {scene === "vault" && <Vault frame={frame} tex={tex} />}
      {/* soft contact-shadow blob where the character stands */}
      <Plane p={[0, 0.03, 0.1]} s={[3.4, 1.0]} map={tex.shadow} rot={[-Math.PI / 2, 0, 0]} basic />
      {mood === "bear" && scene !== "stage" && <Plane p={[0, 0.03, -2]} s={[16, 6]} map={tex.glow} c="#ff3b3b" rot={[-Math.PI / 2, 0, 0]} basic add op={0.55} />}
      <Dust frame={frame} color={scene === "stage" ? m.rim : "#ffd9a0"} tex={tex.glow} />
    </>
  );
};

const World: React.FC<WorldProps> = (props) => {
  const frame = useCurrentFrame();
  return (
    <ThreeCanvas width={1280} height={720} camera={{ position: [0, CAM_Y, CAM_Z], fov: 40, near: 0.1, far: 120 }} gl={{ antialias: true }} style={{ position: "absolute", inset: 0 }}>
      <Inner {...props} frame={frame} />
    </ThreeCanvas>
  );
};

export default World;
