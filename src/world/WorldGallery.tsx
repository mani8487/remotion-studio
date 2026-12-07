import React from "react";
import { Sequence } from "remotion";
import World from "./World";
import type { WorldScene } from "../contracts";

const SCENES: WorldScene[] = ["stage", "room", "city", "vault"];
const MOODS = ["neutral", "bull", "bear"] as const;
const ITEMS = SCENES.flatMap((scene) => MOODS.map((mood) => ({ scene, mood })));
export const WORLD_GALLERY_FRAMES = ITEMS.length * 24;

/** 1280x720 verification comp: every scene x mood, 24 frames each (a floor-line guide + 560px marker is drawn). */
export const WorldGallery: React.FC = () => (
  <>
    {ITEMS.map((it, i) => (
      <Sequence key={i} from={i * 24} durationInFrames={24}>
        <World scene={it.scene} mood={it.mood} />
      </Sequence>
    ))}
  </>
);
export default WorldGallery;
