import React from "react";
import { useCurrentFrame, useVideoConfig, spring, interpolate } from "remotion";
import type { Scene } from "../types";

const PANEL_W = 920;
const PANEL_H = 475;

export const TimelineScene: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cfg = scene.timeline;
  const title = cfg?.title || "Timeline";
  const stepsRaw = cfg?.steps || ["1", "2", "3", "4", "5"];
  const steps = stepsRaw.slice(0, 7);
  const N = Math.max(steps.length, 2);

  // Cursor position as a float over [0, N). With beat timing it tracks which
  // step's narration is being spoken (plus smooth progress into it); without
  // it, it sweeps evenly across the scene.
  let activeF: number;
  const starts = scene.beatStartFrames;
  if (starts && starts.length > 0) {
    let b = 0;
    for (let i = 0; i < starts.length; i++) {
      if (frame >= starts[i]) b = i;
      else break;
    }
    const segStart = starts[b];
    const segEnd = b + 1 < starts.length ? starts[b + 1] : scene.durationInFrames;
    const within = segEnd > segStart ? Math.min(1, (frame - segStart) / (segEnd - segStart)) : 1;
    const beatToStep = starts.length === N ? 1 : N / starts.length;
    activeF = Math.min(N - 0.3, (b + within) * beatToStep);
  } else {
    const sceneEnd = Math.max(scene.durationInFrames - fps * 0.5, 1);
    activeF = Math.min(1, frame / sceneEnd) * (N - 0.3);
  }

  const headerSpring = spring({ frame, fps, config: { damping: 14, stiffness: 80 } });

  const lineY = 250;
  const padX = 80;
  const usableW = PANEL_W - padX * 2;
  const dotX = (i: number) => padX + (usableW * i) / Math.max(N - 1, 1);
  const labelFontSize = N > 5 ? 16 : 19;

  return (
    <div style={{
      width: PANEL_W,
      height: PANEL_H,
      position: "relative",
      backgroundColor: "#fffffc",
      border: "2px solid #c4c4cd",
      borderRadius: 26,
      boxSizing: "border-box",
    }}>
      <div style={{
        position: "absolute",
        left: 28,
        top: 22,
        fontSize: 26,
        fontWeight: 700,
        color: "#1c1c1e",
        opacity: headerSpring,
      }}>{title}</div>

      <div style={{
        position: "absolute",
        left: padX,
        top: lineY - 4,
        width: usableW,
        height: 8,
        backgroundColor: "#5f5f69",
        borderRadius: 4,
      }} />

      {steps.map((step, i) => {
        const isActive = i <= activeF;
        const x = dotX(i);
        const dotSpring = spring({ frame: frame - i * 6, fps, config: { damping: 14, stiffness: 100 } });
        const labelLines = wrap(step, labelFontSize >= 18 ? 16 : 18).slice(0, 2);
        return (
          <React.Fragment key={i}>
            <div style={{
              position: "absolute",
              left: x - 28,
              top: lineY - 28,
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: isActive ? "#e7ffee" : "#ffffff",
              border: `4px solid ${isActive ? "#508764" : "#c4c4cd"}`,
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              fontSize: 22,
              color: "#1c1c1e",
              transform: `scale(${dotSpring})`,
              boxSizing: "border-box",
            }}>{i + 1}</div>
            <div style={{
              position: "absolute",
              left: x - 100,
              top: lineY + 38,
              width: 200,
              textAlign: "center",
              fontSize: labelFontSize,
              color: "#5a5a64",
              lineHeight: 1.2,
              opacity: dotSpring,
            }}>
              {labelLines.map((l, k) => (<div key={k}>{l}</div>))}
            </div>
          </React.Fragment>
        );
      })}

      {(() => {
        const x = dotX(Math.min(activeF, N - 1));
        return (
          <div style={{
            position: "absolute",
            left: x - 18,
            top: lineY - 64,
            width: 0,
            height: 0,
            borderLeft: "18px solid transparent",
            borderRight: "18px solid transparent",
            borderTop: "32px solid #ffb060",
            opacity: headerSpring,
          }} />
        );
      })()}
    </div>
  );
};

function wrap(text: string, maxChars: number): string[] {
  const words = (text || "").split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length <= maxChars) {
      cur = (cur + " " + w).trim();
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [text];
}
