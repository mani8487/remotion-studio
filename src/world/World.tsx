import React, { useMemo } from "react";
import { useCurrentFrame } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { WorldProps } from "../contracts";

/** World props + optional x (in px, 0..1280) of the character's feet so the contact shadow follows him. */
export type WorldPropsX = WorldProps & { shadowX?: number };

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
  t.anisotropy = 8;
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
    gr.addColorStop(0, "rgba(0,0,0,0.95)");
    gr.addColorStop(0.5, "rgba(0,0,0,0.6)");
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

/* ---------- extra procedural textures ---------- */
type FloorKind = "grid" | "wood" | "tile" | "pave" | "road";
function floorTex(kind: FloorKind, rep: [number, number]) {
  const t = canvasTex(512, 512, (g) => {
    if (kind === "grid") {
      const gr = g.createLinearGradient(0, 0, 0, 512);
      gr.addColorStop(0, "#101540");
      gr.addColorStop(1, "#0a0d2c");
      g.fillStyle = gr;
      g.fillRect(0, 0, 512, 512);
      g.strokeStyle = "rgba(90,140,255,0.85)";
      g.lineWidth = 5;
      g.strokeRect(0, 0, 512, 512);
      g.strokeStyle = "rgba(90,140,255,0.28)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(256, 0); g.lineTo(256, 512); g.moveTo(0, 256); g.lineTo(512, 256);
      g.stroke();
    } else if (kind === "wood") {
      for (let i = 0; i < 8; i++) {
        const l = 0.3 + hash(i * 3.3) * 0.12;
        g.fillStyle = `hsl(${22 + hash(i) * 8},${48}%,${l * 100}%)`;
        g.fillRect(i * 64, 0, 64, 512);
        g.fillStyle = "rgba(0,0,0,0.12)";
        for (let k = 0; k < 7; k++) g.fillRect(i * 64 + 4 + hash(i * 9 + k) * 52, 0, 1.5, 512);
        const sy = hash(i * 5.1) * 512;
        g.fillStyle = "rgba(20,8,0,0.7)";
        g.fillRect(i * 64, sy, 64, 3);
        g.fillRect(i * 64, (sy + 256) % 512, 64, 3);
        g.fillStyle = "rgba(20,8,0,0.8)";
        g.fillRect(i * 64, 0, 3, 512);
      }
    } else if (kind === "tile") {
      for (let a = 0; a < 2; a++)
        for (let b = 0; b < 2; b++) {
          g.fillStyle = (a + b) % 2 ? "#4a4262" : "#6a5f80";
          g.fillRect(a * 256, b * 256, 256, 256);
        }
      g.strokeStyle = "#b08a3a";
      g.lineWidth = 3;
      g.strokeRect(0, 0, 512, 512);
      g.beginPath(); g.moveTo(256, 0); g.lineTo(256, 512); g.moveTo(0, 256); g.lineTo(512, 256); g.stroke();
    } else if (kind === "pave") {
      g.fillStyle = "#4a4a68";
      g.fillRect(0, 0, 512, 512);
      for (let a = 0; a < 2; a++)
        for (let b = 0; b < 2; b++) {
          g.fillStyle = `hsl(245,14%,${30 + hash(a * 3 + b) * 8}%)`;
          g.fillRect(a * 256 + 4, b * 256 + 4, 248, 248);
        }
      g.fillStyle = "rgba(0,0,0,0.35)";
      g.fillRect(0, 0, 512, 6); g.fillRect(0, 254, 512, 6); g.fillRect(0, 0, 6, 512); g.fillRect(254, 0, 6, 512);
    } else {
      g.fillStyle = "#23253c";
      g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 1400; i++) {
        g.fillStyle = `rgba(255,255,255,${hash(i) * 0.07})`;
        g.fillRect(hash(i * 2.1) * 512, hash(i * 3.7) * 512, 2, 2);
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep[0], rep[1]);
  t.anisotropy = 16;
  return t;
}
function wallTex() {
  return canvasTex(512, 512, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, "#35336e");
    gr.addColorStop(0.55, "#58487e");
    gr.addColorStop(1, "#a0645c");
    g.fillStyle = gr;
    g.fillRect(0, 0, 512, 512);
    const rg = g.createRadialGradient(330, 300, 10, 330, 300, 300);
    rg.addColorStop(0, "rgba(255,190,110,0.35)");
    rg.addColorStop(1, "rgba(255,190,110,0)");
    g.fillStyle = rg;
    g.fillRect(0, 0, 512, 512);
    g.fillStyle = "rgba(255,255,255,0.035)";
    for (let i = 0; i < 16; i++) g.fillRect(i * 32, 0, 14, 512);
    g.fillStyle = "rgba(20,10,40,0.35)"; // wainscot
    g.fillRect(0, 440, 512, 72);
    g.fillStyle = "rgba(255,220,180,0.25)";
    g.fillRect(0, 438, 512, 3);
  });
}
function rugTex() {
  return canvasTex(512, 288, (g) => {
    g.fillStyle = "#d9a25a"; g.fillRect(0, 0, 512, 288);
    g.fillStyle = "#2f5470"; g.fillRect(14, 14, 484, 260);
    g.strokeStyle = "#e8c98a"; g.lineWidth = 4; g.strokeRect(26, 26, 460, 236);
    g.fillStyle = "#c95a4a";
    for (let i = 0; i < 5; i++) {
      const cx = 66 + i * 95;
      g.beginPath(); g.moveTo(cx, 144 - 60); g.lineTo(cx + 40, 144); g.lineTo(cx, 144 + 60); g.lineTo(cx - 40, 144); g.closePath(); g.fill();
      g.fillStyle = "#e8c98a"; g.beginPath(); g.moveTo(cx, 144 - 22); g.lineTo(cx + 15, 144); g.lineTo(cx, 144 + 22); g.lineTo(cx - 15, 144); g.closePath(); g.fill();
      g.fillStyle = "#c95a4a";
    }
  });
}
function chartPosterTex() {
  return canvasTex(256, 320, (g) => {
    g.fillStyle = "#14182e"; g.fillRect(0, 0, 256, 320);
    g.strokeStyle = "rgba(120,150,255,0.3)"; g.lineWidth = 1;
    for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(20, 40 + i * 44); g.lineTo(236, 40 + i * 44); g.stroke(); }
    for (let i = 0; i < 6; i++) { g.fillStyle = i < 4 ? "#2cd070" : "#e04050"; const h = [50, 80, 110, 150, 120, 70][i]; g.fillRect(30 + i * 34, 280 - h, 22, h); }
    g.strokeStyle = "#ffd36a"; g.lineWidth = 5; g.beginPath(); g.moveTo(30, 230); g.lineTo(90, 190); g.lineTo(140, 150); g.lineTo(190, 90); g.lineTo(225, 60); g.stroke();
    g.fillStyle = "#ffd36a"; g.font = "bold 22px sans-serif"; g.fillText("BUY • HOLD", 40, 28);
  });
}
function buildingTex(seed: number, w: number, h: number, litP: number, wall: string, tintLit: string) {
  const PPU = 40;
  const W = Math.round(w * PPU), H = Math.round(h * PPU);
  const mk = (emissive: boolean) =>
    canvasTex(W, H, (g) => {
      g.fillStyle = emissive ? "#000" : wall;
      g.fillRect(0, 0, W, H);
      const cw = 1.5 * PPU, ch = 1.9 * PPU;
      const cols = Math.max(1, Math.floor(W / cw));
      const padX = (W - cols * cw) / 2;
      for (let r = 0; r * ch + ch < H - 0.8 * PPU; r++)
        for (let c = 0; c < cols; c++) {
          const x = padX + c * cw + 0.3 * PPU, y = H - (r + 1) * ch - 0.2 * PPU + 0.1 * PPU;
          const rr = hash(seed * 13.1 + r * 7.7 + c * 2.3);
          if (emissive) {
            if (rr < litP) {
              g.fillStyle = rr < litP * 0.18 ? "#8fd8ff" : tintLit;
              g.globalAlpha = 0.7 + 0.3 * hash(rr * 99);
              g.fillRect(x, y, 0.7 * PPU, 0.95 * PPU);
              g.globalAlpha = 1;
            }
          } else {
            g.fillStyle = "rgba(10,12,30,0.9)";
            g.fillRect(x, y, 0.7 * PPU, 0.95 * PPU);
          }
        }
      if (!emissive) {
        g.fillStyle = "rgba(255,255,255,0.07)";
        for (let r = 0; r * ch < H; r++) g.fillRect(0, H - r * ch - 3, W, 3);
        g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(0, 0, 4, H);
      }
    });
  return { base: mk(false), emi: mk(true) };
}

/* ---------- SCENES ---------- */
const Floor: React.FC<{ kind: FloorKind; rep?: [number, number]; z?: number; rough?: number; metal?: number; op?: number; c?: string }> = ({ kind, rep = [15, 10], z = -4, rough = 0.9, metal = 0, op = 1, c = "#ffffff" }) => {
  const t = useMemo(() => floorTex(kind, rep), [kind]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, z]} receiveShadow>
      <planeGeometry args={[60, 40]} />
      <meshStandardMaterial map={t} color={c} roughness={rough} metalness={metal} transparent={op < 1} opacity={op} />
    </mesh>
  );
};
const HorizonLine: React.FC<{ z: number; color: string; ei?: number; w?: number }> = ({ z, color, ei = 1, w = 0.12 }) => (
  <mesh position={[0, 0.03, z]} rotation={[-Math.PI / 2, 0, 0]}>
    <planeGeometry args={[80, w]} />
    <meshBasicMaterial color={color} toneMapped={false} transparent opacity={0.9 * ei} blending={THREE.AdditiveBlending} depthWrite={false} />
  </mesh>
);

/* ROOM ------------------------------------------------------------------ */
const Room: React.FC<{ frame: number; mood: Mood; tex: Record<string, THREE.Texture> }> = ({ frame, tex }) => {
  const flick = 1 + 0.03 * Math.sin(frame * 0.3) * Math.sin(frame * 0.11);
  const sway = Math.sin(frame * 0.05) * 0.06;
  return (
    <group>
      <Floor kind="wood" rough={0.55} metal={0.05} z={-4} />
      <Plane p={[0, 6, -6]} s={[40, 14]} map={tex.wall} basic />
      <Box p={[0, 0.2, -5.93]} s={[40, 0.4, 0.1]} c="#2a2140" />
      {/* rug */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, -0.3]}>
        <planeGeometry args={[7, 3.9]} />
        <meshStandardMaterial map={tex.rug} roughness={1} />
      </mesh>
      {/* window with dusk city */}
      <group position={[4.3, 4.9, -5.9]}>
        <Box p={[0, 0, -0.02]} s={[4.6, 3.8, 0.08]} c="#171a33" />
        <Plane p={[0, 0, 0.03]} s={[4.2, 3.4]} map={tex.sky} basic />
        <Box p={[0, 0, 0.06]} s={[0.1, 3.4, 0.06]} c="#171a33" />
        <Box p={[0, 0, 0.06]} s={[4.2, 0.1, 0.06]} c="#171a33" />
        <Box p={[0, -1.95, 0.15]} s={[4.9, 0.14, 0.4]} c="#7a5a44" />
      </group>
      {/* chart poster */}
      <group position={[-4.0, 4.7, -5.9]}>
        <Box p={[0, 0, 0]} s={[2.4, 3.0, 0.08]} c="#2a1c14" />
        <Plane p={[0, 0, 0.05]} s={[2.15, 2.7]} map={tex.poster} basic />
      </group>
      {/* fairy lights across the top */}
      {Array.from({ length: 22 }, (_, i) => {
        const x = -7.6 + i * 0.72;
        const y = 7.5 - 0.35 * (1 - Math.pow(x / 7.8, 2)) - 0.02 * i % 1;
        const tw = 0.65 + 0.35 * Math.sin(frame * 0.12 + i * 1.7);
        return (
          <group key={i}>
            <mesh position={[x, y, -5.8]}><sphereGeometry args={[0.07, 8, 6]} /><meshBasicMaterial color={i % 3 ? "#ffd58a" : "#ffb0a0"} toneMapped={false} /></mesh>
            <Glow p={[x, y, -5.7]} size={0.7} color="#ffc070" op={0.55 * tw} tex={tex.glow} />
          </group>
        );
      })}
      <Box p={[0, 7.55, -5.85]} s={[17, 0.02, 0.02]} c="#20203a" />
      {/* pendant lamp, upper left of centre */}
      <group position={[-1.7 + sway * 0.3, 0, -5.4]}>
        <Box p={[0, 7.4, 0]} s={[0.03, 2.8, 0.03]} c="#14142a" />
        <mesh position={[0, 6.0, 0]}><coneGeometry args={[0.62, 0.55, 20, 1, true]} /><meshStandardMaterial color="#c8704a" side={THREE.DoubleSide} emissive="#ff9a50" emissiveIntensity={0.5} flatShading /></mesh>
        <mesh position={[0, 5.9, 0]}><sphereGeometry args={[0.2, 12, 8]} /><meshBasicMaterial color="#fff0c0" toneMapped={false} /></mesh>
        <Glow p={[0, 5.8, 0.4]} size={4.2 * flick} color="#ffa94d" op={0.55} tex={tex.glow} />
        <pointLight position={[0, 5.5, 1]} color="#ffa94d" intensity={25 * flick} distance={12} decay={1.6} />
      </group>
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
        <Box p={[0.3, 3.15, 0]} s={[1.5, 0.08, 1]} c="#9aa0b8" />
        <Box p={[0.3, 3.8, -0.45]} s={[1.5, 1.3, 0.06]} c="#2a2e45" r={[-0.2, 0, 0]} />
        <Plane p={[0.3, 3.82, -0.4]} s={[1.3, 1.1]} c="#12202a" rot={[-0.2, 0, 0]} basic />
        {[0, 1, 2, 3, 4].map((i) => <Box key={i} p={[-0.2 + i * 0.22, 3.5 + (0.1 + i * 0.12) / 2, -0.38]} s={[0.14, 0.1 + i * 0.12, 0.02]} c="#4cf08a" e="#4cf08a" ei={0.9} r={[-0.2, 0, 0]} />)}
        <Cyl p={[1.5, 3.4, 0.3]} r={0.22} h={0.4} c="#f2eee6" seg={14} />
        <Cyl p={[-1.3, 3.15, 0.2]} r={0.4} h={0.1} c="#20233a" seg={12} />
        <Box p={[-1.3, 4.1, 0.2]} s={[0.1, 1.9, 0.1]} c="#20233a" r={[0, 0, 0.1]} />
        <mesh position={[-1.1, 5.05, 0.2]} rotation={[0, 0, 0.5]} castShadow>
          <coneGeometry args={[0.55, 0.6, 14, 1, true]} />
          <meshStandardMaterial color="#2a2e4e" side={THREE.DoubleSide} flatShading />
        </mesh>
        <mesh position={[-1.0, 4.85, 0.2]}><sphereGeometry args={[0.2, 12, 8]} /><meshBasicMaterial color="#ffe0a0" toneMapped={false} /></mesh>
        <Glow p={[-1, 4.8, 0.4]} size={5 * flick} color="#ffa94d" op={0.65} tex={tex.glow} />
        <pointLight position={[-1, 4.7, 0.8]} color="#ffa94d" intensity={55 * flick} distance={14} decay={1.6} />
        <Cyl p={[2.2, 3.4, -0.3]} r={0.3} h={0.5} c="#c0683c" seg={10} />
        {[0, 1, 2, 3, 4].map((i) => <mesh key={i} position={[2.2 + (i - 2) * 0.15, 4 + (i % 2) * 0.2, -0.3]} rotation={[0, 0, (i - 2) * 0.35]} scale={[0.14, 0.8, 0.05]}><icosahedronGeometry args={[1, 0]} /><meshStandardMaterial color="#5f9c3a" flatShading /></mesh>)}
      </group>
      {/* sofa, foreground right (cropped like the reference) */}
      <group position={[6.6, 0, -1.2]}>
        <Box p={[0, 0.7, 0]} s={[3.6, 1.1, 1.9]} c="#7a6a8a" />
        <Box p={[0, 1.9, -0.7]} s={[3.6, 1.5, 0.55]} c="#6a5c7c" />
        <Box p={[-1.9, 1.3, 0]} s={[0.4, 1.8, 1.9]} c="#5e5270" />
        <Box p={[0, 1.4, 0.1]} s={[3.0, 0.4, 1.4]} c="#8a7a9a" />
      </group>
      {/* foreground plant, left */}
      <group position={[-5.0, 0, 0.6]}>
        <Cyl p={[0, 0.6, 0]} r={0.55} h={1.2} c="#b2603a" seg={12} />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <mesh key={i} position={[(i - 3) * 0.2, 2.1 + (i % 3) * 0.4, 0]} rotation={[0, 0, (i - 3) * 0.28]} scale={[0.32, 1.1, 0.12]}><icosahedronGeometry args={[1, 0]} /><meshStandardMaterial color={i % 2 ? "#4f9a3a" : "#3b7a34"} flatShading /></mesh>
        ))}
      </group>
      <Plane p={[-3.8, 0.02, -2.8]} s={[5, 2.5]} map={tex.glow} c="#ffb869" rot={[-Math.PI / 2, 0, 0]} basic add op={0.3} />
      <pointLight position={[-1, 5, 2]} color="#ffb869" intensity={30} distance={22} decay={1.4} />
    </group>
  );
};

/* CITY ------------------------------------------------------------------ */
const Building: React.FC<{ x: number; z: number; w: number; h: number; d: number; seed: number; litP?: number; wall?: string; lit?: string; frame: number; glow: THREE.Texture; roof?: number }> = ({ x, z, w, h, d, seed, litP = 0.6, wall = "#2a2e58", lit = "#ffc878", frame, glow, roof = 0 }) => {
  const t = useMemo(() => buildingTex(seed, w, h, litP, wall, lit), [litP]);
  const blink = Math.sin(frame * 0.2 + seed) > 0.2 ? 1 : 0.15;
  const top = h;
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, h / 2, 0]} castShadow>
        <boxGeometry args={[w, h, d]} />
        {[0, 1, 2, 3, 5].map((i) => <meshStandardMaterial key={i} attach={`material-${i}`} color={i === 2 ? "#1a1d3a" : wall} flatShading />)}
        <meshStandardMaterial attach="material-4" map={t.base} emissiveMap={t.emi} emissive="#ffffff" emissiveIntensity={0.8} roughness={0.8} />
      </mesh>
      <Box p={[0, top + 0.15, 0]} s={[w + 0.3, 0.3, d + 0.3]} c="#171a38" />
      {roof === 0 && (
        <>
          <Box p={[-w * 0.15, top + 0.9, 0]} s={[w * 0.5, 1.2, d * 0.6]} c="#20244a" />
          <Cyl p={[w * 0.3, top + 0.9, 0.3]} r={0.45} h={1.0} c="#4a3a40" seg={8} />
          <mesh position={[w * 0.3, top + 1.7, 0.3]}><coneGeometry args={[0.55, 0.5, 8]} /><meshStandardMaterial color="#2a2028" flatShading /></mesh>
        </>
      )}
      {roof === 1 && (
        <>
          <Cyl p={[0, top + 1.8, 0]} r={0.04} h={3.2} c="#8a90b0" seg={6} />
          <Box p={[0, top + 1.0, 0]} s={[w * 0.4, 0.8, d * 0.5]} c="#252a52" />
          <Glow p={[0, top + 3.4, 0.1]} size={0.9} color="#ff3040" op={blink * 0.9} tex={glow} />
        </>
      )}
      {roof === 2 && (
        <>
          <mesh position={[0, top + 1.2, 0]} rotation={[0, Math.PI / 4, 0]}><coneGeometry args={[Math.min(w, d) * 0.75, 2.2, 4]} /><meshStandardMaterial color="#3a2a44" flatShading /></mesh>
          <Box p={[w * 0.28, top + 0.6, d * 0.2]} s={[0.9, 0.9, 0.9]} c="#2a2f5a" />
        </>
      )}
      {roof === 3 && (
        <>
          {[-1, 0, 1].map((k) => <Box key={k} p={[k * w * 0.28, top + 0.65, 0]} s={[w * 0.2, 0.7, d * 0.5]} c="#2b3060" />)}
          <Box p={[0, top + 1.5, 0]} s={[w * 0.5, 0.25, d * 0.55]} c="#c24a5a" e="#ff4a5a" ei={0.6} />
        </>
      )}
    </group>
  );
};

const City: React.FC<{ frame: number; mood: Mood; tex: Record<string, THREE.Texture> }> = ({ frame, mood, tex }) => {
  const flick = 1 + 0.02 * Math.sin(frame * 0.4);
  const bear = mood === "bear";
  const litP = bear ? 0.3 : 0.62;
  const wall = bear ? "#3a2440" : mood === "bull" ? "#223a56" : "#2a2e58";
  const lit = bear ? "#ff8a6a" : mood === "bull" ? "#ffe9a8" : "#ffc878";
  const B = [
    { x: -11.4, z: -8, w: 4.4, h: 15, d: 4.5, seed: 1, roof: 1 },
    { x: -8.2, z: -14, w: 3.6, h: 10, d: 4, seed: 2, roof: 0 },
    { x: -14, z: -9, w: 4, h: 12, d: 4, seed: 3, roof: 3 },
    { x: 11.2, z: -8, w: 4.6, h: 12.5, d: 4.5, seed: 4, roof: 2 },
    { x: 8.6, z: -15, w: 3.8, h: 16, d: 4, seed: 5, roof: 1 },
    { x: 14, z: -9, w: 4, h: 17, d: 4, seed: 6, roof: 0 },
    { x: -3.2, z: -17, w: 3.4, h: 9, d: 3, seed: 7, roof: 3 },
    { x: 2.8, z: -18, w: 3.6, h: 12, d: 3, seed: 8, roof: 0 },
  ];
  return (
    <group>
      <Plane p={[0, 7, -24]} s={[90, 45]} map={tex.sky2} basic />
      <Plane p={[0, 5.5, -20]} s={[60, 20]} map={tex.sky} basic op={0.95} />
      {B.map((b) => <Building key={b.seed} {...b} litP={litP} wall={b.z < -11 ? "#1c2044" : wall} lit={lit} frame={frame} glow={tex.glow} />)}
      {/* ground: pavement (where he walks), curb, road */}
      <Floor kind="pave" rep={[15, 10]} z={-4} rough={0.75} metal={0.05} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, -7.3]}>
        <planeGeometry args={[60, 4.6]} />
        <meshStandardMaterial map={tex.road} roughness={0.6} metalness={0.15} />
      </mesh>
      <Box p={[0, 0.09, -4.9]} s={[60, 0.18, 0.35]} c="#6a6c90" />
      {Array.from({ length: 12 }, (_, i) => <Box key={i} p={[-17 + i * 3.2, 0.05, -7.3]} s={[1.8, 0.02, 0.16]} c="#e6dfa8" />)}
      {/* lamp post */}
      <group position={[-5.6, 0, -4.4]}>
        <Cyl p={[0, 3, 0]} r={0.1} h={6} c="#1a1d33" seg={8} />
        <Box p={[0.5, 6, 0]} s={[1.2, 0.1, 0.1]} c="#1a1d33" />
        <mesh position={[1, 5.85, 0]}><sphereGeometry args={[0.3, 12, 8]} /><meshBasicMaterial color="#fff0c0" toneMapped={false} /></mesh>
        <Glow p={[1, 5.85, 0.3]} size={5 * flick} color="#ffb04a" op={0.75} tex={tex.glow} />
        <pointLight position={[1, 5.5, 0.8]} color="#ffb869" intensity={55} distance={16} decay={1.5} />
        <Plane p={[1.2, 0.03, 0.8]} s={[6, 4]} map={tex.glow} c="#ffb04a" rot={[-Math.PI / 2, 0, 0]} basic add op={0.5} />
      </group>
      {/* bench */}
      <group position={[3.9, 0, -4.0]}>
        <Box p={[0, 1.2, 0]} s={[3, 0.18, 0.9]} c="#a2683a" />
        <Box p={[0, 2, -0.4]} s={[3, 0.8, 0.12]} c="#8f5a32" />
        {[-1.3, 1.3].map((x) => <Box key={x} p={[x, 0.6, 0]} s={[0.12, 1.2, 0.8]} c="#1b1d2a" />)}
      </group>
      {/* tree (kept inside the frame) */}
      <Cyl p={[6.9, 1.8, -4.4]} r={0.22} h={3.6} c="#5a3a28" seg={8} />
      <mesh position={[6.9, 4.5, -4.4]} scale={[1.45, 1.3, 1.45]}><icosahedronGeometry args={[1, 1]} /><meshStandardMaterial color={bear ? "#6a5a44" : "#4f8a46"} flatShading /></mesh>
      <mesh position={[7.4, 3.8, -4.1]} scale={[0.9, 0.8, 0.9]}><icosahedronGeometry args={[1, 1]} /><meshStandardMaterial color={bear ? "#5a4a3a" : "#3f7a3e"} flatShading /></mesh>
      {/* street lamp glows far */}
      {[-9, 9].map((x) => <Glow key={x} p={[x, 3.2, -7]} size={2.4} color="#ffb869" op={0.5} tex={tex.glow} />)}
      <pointLight position={[0, 9, 4]} color={bear ? "#ff6a5a" : "#ff9b6a"} intensity={25} distance={30} decay={1.2} />
      <pointLight position={[0, 6, -10]} color={bear ? "#ff3a5a" : "#6a7fff"} intensity={20} distance={30} decay={1.2} />
    </group>
  );
};

/* STAGE ----------------------------------------------------------------- */
const easeBack = (x: number) => {
  const t = clamp01(x);
  const c1 = 1.5, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const Stage: React.FC<{ frame: number; mood: Mood; tex: Record<string, THREE.Texture>; sx: number }> = ({ frame, mood, tex, sx }) => {
  const m = MOODS[mood === "neutral" ? "bull" : mood];
  const bull = mood !== "bear";
  const N = 9;
  const bullH = Array.from({ length: N }, (_, i) => 0.7 + (i / (N - 1)) * 4.0 + (hash(i * 4.2) - 0.5) * 0.6);
  const bearH = Array.from({ length: N }, (_, i) => 4.7 - (i / (N - 1)) * 4.0 + (hash(i * 4.2) - 0.5) * 0.6);
  const crash = ease(frame / 20); // 0 -> 1 over ~20 frames
  const flash = bull ? 0 : Math.max(0, 1 - frame / 14);
  const pulse = 0.85 + 0.15 * Math.sin(frame * 0.12);
  const colG = new THREE.Color("#2cf07c"), colR = new THREE.Color("#ff3d3d");
  const col = bull ? colG : colG.clone().lerp(colR, crash);
  const colS = "#" + col.getHexString();
  const dark = new THREE.Color(bull ? "#0f6a38" : "#0f6a38").lerp(new THREE.Color("#7a1218"), bull ? 0 : crash);
  const shake = bull ? 0 : Math.sin(frame * 2.1) * 0.06 * Math.max(0, 1 - frame / 16);
  const BX = 0.1, SP = 0.95, BW = 0.72, BZ = -4.6;
  const arrowT = bull ? ease((frame - 8) / 22) : ease(frame / 22);
  const x0 = -0.3, x1 = 7.9, y0 = bull ? 1.8 : 6.6, y1 = bull ? 6.7 : 1.4;
  const ax = x0 + (x1 - x0) * arrowT, ay = y0 + (y1 - y0) * arrowT;
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const len = Math.hypot(ax - x0, ay - y0);
  const edgeGeo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), []);
  const bars = Array.from({ length: N }, (_, i) => {
    const g = bull ? easeBack((frame - i * 2.6) / 18) : 1;
    const base = bull ? bullH[i] : bullH[i] + (bearH[i] - bullH[i]) * crash;
    const grow = bull ? g : clamp01(frame / 4);
    const hh = Math.max(0.02, base * grow);
    return { hh, x: BX + i * SP };
  });
  return (
    <group position={[shake, 0, 0]}>
      <Floor kind="grid" rep={[30, 20]} rough={0.25} metal={0.5} op={0.78} z={-4} />
      <Plane p={[0, 6, -10]} s={[70, 24]} c="#080a1e" />
      <HorizonLine z={-9.9} color={m.glow} ei={0.9} w={0.18} />
      {[2, 4, 6, 8].map((y) => <Box key={y} p={[0, y, -9.9]} s={[40, 0.03, 0.02]} c="#2a3a66" e="#2a4a8a" ei={0.5} />)}
      {/* chart back-panel on the right */}
      <Plane p={[4.0, 4.0, -6.3]} s={[9.4, 6.6]} c="#0e1a3c" basic op={0.55} />
      {[1, 2, 3, 4, 5, 6].map((k) => <Box key={k} p={[4.0, 0.7 + k * 1.0, -6.2]} s={[9.4, 0.02, 0.02]} c="#3a5aa8" e="#3a6ad0" ei={0.7} />)}
      {/* big pool of light + neon ring under the character */}
      <Plane p={[sx, 0.03, 0]} s={[6.2, 3.8]} map={tex.glow} c={m.glow} rot={[-Math.PI / 2, 0, 0]} basic add op={0.5} />
      <mesh position={[sx, 0.035, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[1, 0.56, 1]}>
        <ringGeometry args={[2.55, 2.7, 64]} />
        <meshBasicMaterial color={colS} toneMapped={false} transparent opacity={0.9} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh position={[sx, 0.034, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[1, 0.56, 1]}>
        <ringGeometry args={[1.75, 1.82, 64]} />
        <meshBasicMaterial color={colS} toneMapped={false} transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      {/* chart floor glow */}
      <Plane p={[4.0, 0.03, -4.4]} s={[10, 3.4]} map={tex.glow} c={colS} rot={[-Math.PI / 2, 0, 0]} basic add op={0.55} />
      {/* bars: glass + emissive core + edge lines, with mirrored reflections */}
      {bars.map(({ hh, x }, i) => (
        <group key={i}>
          <mesh position={[x, hh / 2 + 0.02, BZ]} castShadow>
            <boxGeometry args={[BW, hh, BW]} />
            <meshStandardMaterial color={"#" + dark.getHexString()} emissive={colS} emissiveIntensity={0.75 * pulse} roughness={0.12} metalness={0.2} transparent opacity={0.72} />
          </mesh>
          <mesh position={[x, hh / 2 + 0.02, BZ]}>
            <boxGeometry args={[BW * 0.38, hh * 0.98, BW * 0.38]} />
            <meshBasicMaterial color={colS} toneMapped={false} transparent opacity={0.55} blending={THREE.AdditiveBlending} depthWrite={false} />
          </mesh>
          <lineSegments position={[x, hh / 2 + 0.02, BZ]} scale={[BW, hh, BW]} geometry={edgeGeo}>
            <lineBasicMaterial color={bull ? "#c8ffe0" : "#ffd0d0"} toneMapped={false} />
          </lineSegments>
          <Box p={[x, hh + 0.05, BZ]} s={[BW + 0.04, 0.07, BW + 0.04]} c={bull ? "#d0ffe6" : "#ffd0d0"} e={colS} ei={1.2} />
          <Glow p={[x, hh + 0.2, BZ + 0.6]} size={1.6} color={colS} op={0.35} tex={tex.glow} />
          {/* reflection: mirrored below the floor, seen through the translucent floor */}
          <mesh position={[x, -hh / 2 - 0.02, BZ]}>
            <boxGeometry args={[BW, hh, BW]} />
            <meshBasicMaterial color={colS} toneMapped={false} transparent opacity={0.55} />
          </mesh>
        </group>
      ))}
      {/* arrow */}
      <group position={[x0, y0, -5.9]} rotation={[0, 0, ang]}>
        <mesh position={[len / 2, 0, 0]}><boxGeometry args={[Math.max(len, 0.01), 0.2, 0.2]} /><meshBasicMaterial color={colS} toneMapped={false} /></mesh>
        <mesh position={[len / 2, 0, -0.05]}><boxGeometry args={[Math.max(len, 0.01), 0.55, 0.05]} /><meshBasicMaterial color={colS} toneMapped={false} transparent opacity={0.25} blending={THREE.AdditiveBlending} depthWrite={false} /></mesh>
      </group>
      <group position={[ax, ay, -5.9]} rotation={[0, 0, ang - Math.PI / 2]} scale={arrowT > 0.02 ? 1 : 0}>
        <mesh><coneGeometry args={[0.55, 1.1, 4]} /><meshBasicMaterial color={colS} toneMapped={false} /></mesh>
      </group>
      <Glow p={[ax, ay, -5]} size={4} color={colS} op={0.5 * arrowT} tex={tex.glow} />
      {/* red crash flash */}
      {!bull && <Plane p={[0, 3, -3]} s={[40, 20]} c="#ff2030" basic add op={0.22 * flash} />}
      <spotLight position={[-9, 9, 3]} angle={0.7} penumbra={1} color={m.rim} intensity={bull ? 120 : 110} distance={40} decay={1.6} target-position={[0, 2, -3]} />
      <spotLight position={[9, 9, 3]} angle={0.7} penumbra={1} color={m.rim} intensity={bull ? 110 : 100} distance={40} decay={1.6} target-position={[0, 2, -3]} />
      <pointLight position={[4, 5, -2]} color={colS} intensity={bull ? 14 : 22} distance={18} decay={1.5} />
      <pointLight position={[sx, 5, 6]} color="#fff0e0" intensity={8} distance={20} decay={1.5} />
      <Glow p={[-9, 9, -2]} size={7} color={m.rim} op={0.3} tex={tex.glow} />
      <Glow p={[9, 9, -2]} size={7} color={m.rim} op={0.3} tex={tex.glow} />
    </group>
  );
};

/* VAULT ----------------------------------------------------------------- */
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
  const DX = 3.2, DY = 4.1, DS = 0.76;
  return (
    <group>
      <Floor kind="tile" rep={[15, 10]} rough={0.3} metal={0.35} z={-4} />
      <Plane p={[0, 6, -7]} s={[50, 18]} c="#2f3552" />
      <Box p={[0, 0.25, -6.95]} s={[50, 0.5, 0.1]} c="#1a1e38" />
      {Array.from({ length: 8 }, (_, i) => <Box key={i} p={[-14 + i * 4.0, 6, -6.95]} s={[0.1, 16, 0.05]} c="#232844" />)}
      {Array.from({ length: 3 }, (_, i) => <Box key={i} p={[-10 + i * 3, 7.2 - (i % 2) * 0.1, -6.9]} s={[0.9, 0.9, 0.05]} c="#2a3050" e="#ffc866" ei={0.15} />)}
      {/* safe-deposit wall on the left */}
      {Array.from({ length: 4 }, (_, r) => Array.from({ length: 8 }, (_, k) => (
        <group key={r * 8 + k} position={[-10.2 + k * 1.15, 1.9 + r * 1.05, -6.85]}>
          <Box p={[0, 0, 0]} s={[1.05, 0.95, 0.08]} c={(r + k) % 2 ? "#6a728c" : "#5a627c"} rough={0.4} />
          <Box p={[0, 0.12, 0.05]} s={[0.55, 0.08, 0.03]} c="#20243a" />
          <Cyl p={[0, -0.2, 0.07]} r={0.07} h={0.06} c="#d8b050" rot={[Math.PI / 2, 0, 0]} seg={8} metal={0.8} />
        </group>
      )))}
      {/* door, offset right */}
      <group position={[DX, DY, -6]} scale={DS}>
        <mesh castShadow><torusGeometry args={[3.7, 0.4, 8, 36]} /><meshStandardMaterial color="#6d7488" metalness={0.8} roughness={0.35} flatShading /></mesh>
        <Cyl p={[0, 0, 0.1]} r={3.4} h={0.5} c="#8a93a8" rot={[Math.PI / 2, 0, 0]} seg={36} metal={0.85} />
        <Cyl p={[0, 0, 0.45]} r={2.3} h={0.15} c="#6d7488" rot={[Math.PI / 2, 0, 0]} seg={30} metal={0.85} />
        <group position={[0, 0, 0.7]} rotation={[0, 0, frame * 0.002]}>
          <Cyl p={[0, 0, 0]} r={0.55} h={0.3} c="#b8861c" rot={[Math.PI / 2, 0, 0]} seg={16} metal={0.5} />
          {[0, 1, 2, 3, 4, 5].map((i) => <Box key={i} p={[Math.cos((i * Math.PI) / 3) * 1.1, Math.sin((i * Math.PI) / 3) * 1.1, 0]} s={[1.9, 0.14, 0.14]} c="#b8861c" r={[0, 0, (i * Math.PI) / 3]} />)}
        </group>
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Cyl key={i} p={[Math.cos((i * Math.PI) / 4) * 3.0, Math.sin((i * Math.PI) / 4) * 3.0, 0.4]} r={0.16} h={0.3} c="#b8bfd2" rot={[Math.PI / 2, 0, 0]} seg={8} metal={0.9} />)}
        <Glow p={[0, 0, 1.2]} size={12} color="#ffc866" op={0.2} tex={tex.glow} />
      </group>
      {/* plinth the door sits on */}
      <Box p={[DX, 0.45, -5.6]} s={[8.2, 0.9, 1.6]} c="#585e86" />
      {/* gold bars in front of door */}
      {[0, 1, 2].map((r) => Array.from({ length: 3 - r }, (_, k) => (
        <Box key={r * 5 + k} p={[2.6 + k * 0.95 + r * 0.47, 0.18 + r * 0.34, -3.4]} s={[0.85, 0.3, 0.45]} c="#ffcf40" e="#7a4a00" ei={0.4} rough={0.3} />
      )))}
      {/* coin stacks: mostly right of centre, a few small ones left */}
      <Stack x={5.8} z={-2.4} maxN={22} seed={1} />
      <Stack x={7.0} z={-3.4} maxN={14} seed={2} />
      <Stack x={4.4} z={-2.0} maxN={9} seed={3} />
      <Stack x={-5.8} z={-3.2} maxN={10} seed={4} />
      <Stack x={-4.5} z={-3.9} maxN={6} seed={5} />
      {Array.from({ length: 26 }, (_, i) => {
        const x = -3 + hash(i * 2.3) * 11;
        const y = 1.2 + ((hash(i * 4.7) * 8 + frame * 0.02) % 7);
        const tw = Math.max(0, Math.sin(frame * 0.18 + hash(i) * 20));
        const s = 0.08 + 0.3 * tw * (0.5 + hash(i + 3));
        return (
          <group key={i} position={[x, y, -2 - hash(i * 8) * 2]}>
            <Glow p={[0, 0, 0]} size={s * 3} color="#ffe9a0" op={0.6 * tw} tex={tex.glow} />
            <mesh rotation={[0, frame * 0.05, frame * 0.04 + i]} scale={s}><octahedronGeometry args={[1, 0]} /><meshBasicMaterial color="#fff6c8" toneMapped={false} transparent opacity={tw} /></mesh>
          </group>
        );
      })}
      <Plane p={[DX, 0.03, -3.4]} s={[9, 5]} map={tex.glow} c="#ffc866" rot={[-Math.PI / 2, 0, 0]} basic add op={0.3} />
      <pointLight position={[-5, 4, 1]} color="#ffc866" intensity={18} distance={16} decay={1.5} />
      <pointLight position={[6, 4, 1]} color="#ffc866" intensity={34} distance={16} decay={1.5} />
      <pointLight position={[0, 6, 3]} color="#ffe3b0" intensity={14} distance={20} decay={1.5} />
    </group>
  );
};

/* ---------- scene root inside the canvas ---------- */
const Rig: React.FC<{ frame: number; dolly: number }> = ({ frame, dolly }) => {
  const camera = useThree((s) => s.camera);
  const x = dolly * 0.9;
  camera.position.set(x, CAM_Y + Math.sin(frame * 0.018) * 0.04, CAM_Z + Math.sin(frame * 0.01) * 0.1);
  camera.lookAt(x * 0.4, CAM_Y, 0);
  camera.updateProjectionMatrix();
  return null;
};

const PX_PER_UNIT = 109.8; // at z=0 (character plane)
const Inner: React.FC<WorldPropsX & { frame: number }> = ({ scene, mood = "neutral", camera, frame, shadowX = 640 }) => {
  const m = MOODS[mood];
  const dolly = camera?.dolly ?? Math.sin(frame * 0.012) * 0.8;
  const tex = useMemo(() => {
    const bear = mood === "bear", bull = mood === "bull";
    return {
      sky: bear ? skylineTex(3, "#2a0f2a", "#a8304a", "#ff8a50", 0.8) : bull ? skylineTex(3, "#12306a", "#3aa0a0", "#ffd080", 1) : skylineTex(3, "#2a2f6e", "#c9667a", "#f0a060", 1),
      sky2: bear ? skylineTex(11, "#1a0818", "#6a2030", "#d04a3a", 0.8) : bull ? skylineTex(11, "#0e2a58", "#2f7a8a", "#e8b060", 1.1) : skylineTex(11, "#171b48", "#5a3f7a", "#e0805a", 1.1),
      glow: glowTex("#ffffff"),
      shadow: shadowTex(),
      wall: wallTex(),
      rug: rugTex(),
      poster: chartPosterTex(),
      road: floorTex("road", [15, 3]),
    };
  }, [mood]);
  const base = scene === "vault" ? "#2a2640" : scene === "city" ? "#3a2f58" : scene === "room" ? "#222a50" : "#0b0d22";
  const fogCol = scene === "stage" ? m.fog : "#" + new THREE.Color(base).lerp(new THREE.Color(mood === "bear" ? "#5a1428" : mood === "bull" ? "#14504a" : base), mood === "bear" ? 0.55 : mood === "bull" ? 0.22 : 0).getHexString();
  const sx = (shadowX - 640) / PX_PER_UNIT + dolly * 0.9 * 0.4;
  return (
    <>
      <color attach="background" args={[fogCol]} />
      <fog attach="fog" args={[fogCol, scene === "city" ? 20 : 14, scene === "city" ? 55 : 32]} />
      <Rig frame={frame} dolly={dolly} />
      <ambientLight intensity={scene === "stage" ? 0.5 : 0.9} color={m.amb} />
      <hemisphereLight args={[scene === "stage" ? "#8aa0ff" : "#9fa8e0", "#5a3a4a", 0.7]} />
      <directionalLight position={[-4, 10, 8]} intensity={scene === "stage" ? 0.5 : 0.9} color={m.key} />
      {scene === "room" && <Room frame={frame} mood={mood} tex={tex} />}
      {scene === "city" && <City frame={frame} mood={mood} tex={tex} />}
      {scene === "stage" && <Stage frame={frame} mood={mood} tex={tex} sx={sx} />}
      {scene === "vault" && <Vault frame={frame} tex={tex} />}
      {/* contact shadow: wide soft pass + tight dark core, follows shadowX */}
      <mesh position={[sx, 0.045, 0.05]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={20}>
        <planeGeometry args={[5.4, 3.0]} />
        <meshBasicMaterial map={tex.shadow} transparent opacity={0.75} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position={[sx, 0.05, 0.0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={21}>
        <planeGeometry args={[2.9, 1.5]} />
        <meshBasicMaterial map={tex.shadow} transparent opacity={0.95} depthWrite={false} toneMapped={false} />
      </mesh>
      {mood === "bear" && scene !== "stage" && <Plane p={[0, 0.04, -2]} s={[18, 7]} map={tex.glow} c="#ff3b3b" rot={[-Math.PI / 2, 0, 0]} basic add op={0.4} />}
      <Dust frame={frame} color={scene === "stage" ? m.rim : "#ffd9a0"} tex={tex.glow} />
    </>
  );
};

const World: React.FC<WorldPropsX> = (props) => {
  const frame = useCurrentFrame();
  return (
    <ThreeCanvas width={1280} height={720} camera={{ position: [0, CAM_Y, CAM_Z], fov: 40, near: 0.1, far: 120 }} gl={{ antialias: true }} style={{ position: "absolute", inset: 0 }}>
      <Inner {...props} frame={frame} />
    </ThreeCanvas>
  );
};

export default World;
