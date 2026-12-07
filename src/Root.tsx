import React from "react";
import { Composition } from "remotion";
import { DURATION_30S, FPS, HEIGHT, WIDTH } from "./contracts";
import { Explainer30 } from "./scenes/Explainer30";
import { CharacterGallery } from "./character/Gallery";
import { WorldGallery, WORLD_GALLERY_FRAMES } from "./world/WorldGallery";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="Explainer30" component={Explainer30} durationInFrames={DURATION_30S} fps={FPS} width={WIDTH} height={HEIGHT} />
    <Composition id="CharacterGallery" component={CharacterGallery} durationInFrames={96} fps={FPS} width={WIDTH} height={HEIGHT} />
    <Composition id="WorldGallery" component={WorldGallery} durationInFrames={WORLD_GALLERY_FRAMES} fps={FPS} width={WIDTH} height={HEIGHT} />
  </>
);
