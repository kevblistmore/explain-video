import React from "react";
import { useCurrentFrame, useVideoConfig, spring, interpolate } from "remotion";
import type { Scene } from "../types";
import { COLORS, colorOf } from "../types";

const PANEL_W = 920;
const PANEL_H = 475;

export const CompareScene: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cfg = scene.compare;
  const left = cfg?.left || { title: "Before", body: "What was assumed.", color: "BLUE" as const };
  const right = cfg?.right || { title: "After", body: "What actually happens.", color: "GREEN" as const };
  const leftBg = colorOf(left.color, COLORS.BLUE);
  const rightBg = colorOf(right.color, COLORS.GREEN);

  const leftSpring = spring({ frame, fps, config: { damping: 14, stiffness: 80 } });
  const rightSpring = spring({ frame: frame - 8, fps, config: { damping: 14, stiffness: 80 } });
  const meterFill = Math.max(0.1, Math.min(0.95, interpolate(frame, [0, scene.durationInFrames * 0.7], [0.1, 0.9], { extrapolateRight: "clamp" })));

  const cardW = (PANEL_W - 32) / 2;

  return (
    <div style={{ width: PANEL_W, height: PANEL_H, position: "relative" }}>
      <Card
        x={0}
        w={cardW}
        h={PANEL_H}
        bg={leftBg}
        animation={leftSpring}
        slideFrom={-30}
        title={left.title}
        body={left.body}
        footer={left.footer}
        meterFill={0.35}
        meterColor="#ffe8e8"
      />
      <Card
        x={cardW + 32}
        w={cardW}
        h={PANEL_H}
        bg={rightBg}
        animation={rightSpring}
        slideFrom={30}
        title={right.title}
        body={right.body}
        footer={right.footer}
        meterFill={meterFill}
        meterColor="#a8e6c0"
      />
    </div>
  );
};

function Card({
  x, w, h, bg, animation, slideFrom, title, body, footer, meterFill, meterColor,
}: {
  x: number; w: number; h: number; bg: string; animation: number; slideFrom: number;
  title: string; body: string; footer?: string; meterFill: number; meterColor: string;
}) {
  return (
    <div style={{
      position: "absolute",
      left: x,
      top: 0,
      width: w,
      height: h,
      backgroundColor: bg,
      border: "2px solid #c4c4cd",
      borderRadius: 26,
      padding: 28,
      opacity: animation,
      transform: `translateX(${(1 - animation) * slideFrom}px)`,
      boxSizing: "border-box",
    }}>
      <div style={{ fontSize: 26, fontWeight: 700, color: "#1c1c1e", marginBottom: 14 }}>{title}</div>
      <div style={{ fontSize: 22, color: "#5a5a64", lineHeight: 1.4 }}>{body}</div>
      {footer && (
        <div style={{ position: "absolute", left: 28, right: 28, bottom: 28 }}>
          <div style={{ height: 22, backgroundColor: "#e6e6eb", borderRadius: 11, overflow: "hidden", marginBottom: 8 }}>
            <div style={{ width: `${meterFill * 100}%`, height: "100%", backgroundColor: meterColor }} />
          </div>
          <div style={{ fontSize: 19, color: "#5a5a64" }}>{footer}</div>
        </div>
      )}
    </div>
  );
}
