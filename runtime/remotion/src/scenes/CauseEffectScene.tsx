import React from "react";
import { useCurrentFrame, useVideoConfig, spring } from "remotion";
import type { Scene, ColorName } from "../types";
import { COLORS, colorOf } from "../types";

const PANEL_W = 920;
const PANEL_H = 475;
const DEFAULT_COLORS: ColorName[] = ["ORANGE", "RED", "GREEN", "PURPLE"];

export const CauseEffectScene: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cfg = scene.cause_effect;
  const header = cfg?.header || "Cause → effect → fix";
  const cards = (cfg?.cards || [
    { title: "Cause", body: "What triggers the bug.", color: "ORANGE" },
    { title: "Effect", body: "What goes wrong.", color: "RED" },
    { title: "Fix", body: "How to fix it.", color: "GREEN" },
  ]).slice(0, 4);

  const N = cards.length;
  const gap = 14;
  const arrowW = 38;
  const cardW = Math.max(140, Math.floor((PANEL_W - 56 - (N - 1) * (gap * 2 + arrowW)) / N));

  const headerSpring = spring({ frame, fps, config: { damping: 14, stiffness: 80 } });

  // Card i enters when its narration beat starts (if beats were timed), else on
  // a fixed 10-frame stagger.
  const starts = scene.beatStartFrames;
  const cardStartFrame = (i: number): number =>
    starts && starts.length > 0 ? starts[Math.min(i, starts.length - 1)] : i * 10;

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
        fontSize: 24,
        fontWeight: 700,
        color: "#1c1c1e",
        opacity: headerSpring,
      }}>{header}</div>

      <div style={{
        position: "absolute",
        left: 28,
        right: 28,
        top: 86,
        bottom: 36,
        display: "flex",
        alignItems: "stretch",
      }}>
        {cards.map((card, i) => {
          const cardSpring = spring({
            frame: frame - cardStartFrame(i),
            fps,
            config: { damping: 14, stiffness: 100 },
          });
          const bg = colorOf(card.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length], COLORS.ORANGE);
          return (
            <React.Fragment key={i}>
              <div style={{
                width: cardW,
                marginRight: i < N - 1 ? gap : 0,
                backgroundColor: bg,
                border: "2px solid #c4c4cd",
                borderRadius: 22,
                padding: 22,
                display: "flex",
                flexDirection: "column",
                opacity: cardSpring,
                transform: `translateY(${(1 - cardSpring) * 35}px)`,
                boxSizing: "border-box",
              }}>
                <div style={{ fontSize: 22, fontWeight: 700, color: "#1c1c1e", marginBottom: 12 }}>{card.title}</div>
                <div style={{ fontSize: 19, color: "#1c1c1e", lineHeight: 1.4 }}>{card.body}</div>
              </div>
              {i < N - 1 && (
                <div style={{
                  width: arrowW,
                  marginRight: gap,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 30,
                  color: "#5a5a64",
                  opacity: cardSpring,
                }}>→</div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
