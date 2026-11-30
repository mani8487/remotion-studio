import React from "react";
import { Composition, AbsoluteFill, useCurrentFrame } from "remotion";

const Test: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: "#F7F5EF", justifyContent: "center", alignItems: "center", fontFamily: "Arial" }}>
      <div style={{ fontSize: 96, fontWeight: 700, color: "#242424", opacity: Math.min(1, frame / 12) }}>
        Remotion install test
      </div>
    </AbsoluteFill>
  );
};

export const RemotionRoot: React.FC = () => (
  <Composition id="Test" component={Test} durationInFrames={48} fps={24} width={1280} height={720} />
);
