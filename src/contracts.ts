// SHARED CONTRACT — owned by the lead. Agents must NOT edit this file; ask the lead if a change is needed.
export const FPS = 24;
export const WIDTH = 1280;
export const HEIGHT = 720;
export const DURATION_30S = FPS * 30; // 720 frames

export type Pose = "idle" | "walk" | "panic" | "slump" | "excited" | "point" | "think";
export type Expression = "happy" | "shocked" | "sad" | "smirk" | "worried" | "talk";

/** Character.tsx (owner: animation agent). Rendered as a 2D layered rig, placed by the lead inside the scene. */
export type CharacterProps = {
  pose: Pose;
  expression?: Expression;
  /** facing direction: 1 = faces right (side view), -1 = left, 0 = front view */
  facing?: 1 | -1 | 0;
  /** frame offset into the pose loop, so poses can start mid-cycle */
  startFrame?: number;
  /** total character height in px (default 560 at 720p) */
  height?: number;
  /** while true, mouth flaps in sync with speech */
  talking?: boolean;
};

/** World.tsx (owner: background agent). Fills the whole frame; character is drawn on top by the lead. */
export type WorldScene = "stage" | "room" | "city" | "vault";
export type WorldProps = {
  scene: WorldScene;
  /** mood tint of the lighting */
  mood?: "neutral" | "bull" | "bear";
  /** horizontal camera drift, -1..1 across the shot (default slow dolly) */
  camera?: { dolly?: number };
};

/** Music: background agent writes scripts/make-music.mjs which outputs public/audio/music.wav (30s, 24-bit or 16-bit, 44.1kHz). */
export const MUSIC_FILE = "audio/music.wav";
