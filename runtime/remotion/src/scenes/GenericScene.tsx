import React from "react";
import { useCurrentFrame, interpolate } from "remotion";
import type { Scene } from "../types";

const PANEL_W = 920;
const PANEL_H = 475;

export const GenericScene: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const visual =
    scene.visual ||
    scene.takeaway ||
    scene.state ||
    "Step through the concept one state change at a time.";
  const sceneEnd = Math.max(scene.durationInFrames - 6, 1);
  const progress = interpolate(frame, [0, sceneEnd], [0, 1], { extrapolateRight: "clamp" });
  const underlineW = (PANEL_W - 120) * progress;

  return (
    <div style={{
      width: PANEL_W,
      height: PANEL_H,
      backgroundColor: "#fffffc",
      border: "2px solid #c4c4cd",
      borderRadius: 26,
      padding: 30,
      position: "relative",
      boxSizing: "border-box",
    }}>
      <div style={{ fontSize: 25, fontWeight: 700, color: "#1c1c1e", marginBottom: 18 }}>Visual model</div>
      <div style={{ fontSize: 26, color: "#1c1c1e", lineHeight: 1.4 }}>{visual}</div>
      <div style={{
        position: "absolute",
        left: 60,
        bottom: 64,
        height: 9,
        width: underlineW,
        backgroundColor: "#377850",
        borderRadius: 5,
      }} />
    </div>
  );
};
