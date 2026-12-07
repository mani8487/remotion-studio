import React from "react";
import { AbsoluteFill } from "remotion";
import type { Expression, Pose } from "../contracts";
import Character from "./Character";

const POSES: Pose[] = ["idle", "walk", "panic", "slump", "excited", "point", "think"];
const EXPRS: Expression[] = ["happy", "shocked", "sad", "smirk", "worried", "talk"];

const Cell: React.FC<{ label: string; w: number; children: React.ReactNode }> = ({ label, w, children }) => (
  <div style={{ width: w, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end" }}>
    <div style={{ height: 210, width: 1, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ width: 0, height: 0, position: "relative", display: "flex", justifyContent: "center" }}>
        <div style={{ position: "absolute", bottom: 0, left: -63 }}>{children}</div>
      </div>
    </div>
    <div style={{ font: "600 15px Arial", color: "#ddd", marginTop: 6 }}>{label}</div>
  </div>
);

/** 1280x720 labeled sheet: row 1 front poses, row 2 side poses, row 3 expressions (front, talking on last). */
export const CharacterGallery: React.FC = () => (
  <AbsoluteFill style={{ background: "#262a3b", flexDirection: "column", justifyContent: "space-around", padding: "10px 0" }}>
    <div style={{ display: "flex", justifyContent: "space-around" }}>
      {POSES.map((p) => (
        <Cell key={p} label={`${p} / front`} w={180}><Character pose={p} facing={0} height={170} startFrame={p === "idle" ? 0 : 6} /></Cell>
      ))}
    </div>
    <div style={{ display: "flex", justifyContent: "space-around" }}>
      {POSES.map((p) => (
        <Cell key={p} label={`${p} / side`} w={180}><Character pose={p} facing={1} height={170} startFrame={p === "walk" ? 3 : p === "excited" ? 4 : 6} /></Cell>
      ))}
    </div>
    <div style={{ display: "flex", justifyContent: "space-around" }}>
      {EXPRS.map((x) => (
        <Cell key={x} label={`expr: ${x}`} w={200}><Character pose="idle" expression={x} facing={0} height={170} talking={x === "talk"} /></Cell>
      ))}
    </div>
  </AbsoluteFill>
);
export default CharacterGallery;
