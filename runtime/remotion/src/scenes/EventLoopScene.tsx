import React from "react";
import { activeStep } from "../beats";
import { useCurrentFrame, useVideoConfig, spring, interpolate } from "remotion";
import type { Scene, EventLoopRegion, EventLoopStep } from "../types";

const PANEL_W = 920;
const PANEL_H = 475;

const INK = "#1c1c1e";
const MUTED = "#5a5a64";
const MONO = 'Menlo, Monaco, "SF Mono", Consolas, monospace';

// Region geometry: call stack column on the left, the three async regions
// stacked on the right — mirrors the classic event-loop whiteboard drawing.
const REGIONS: Record<
  EventLoopRegion,
  { x: number; y: number; w: number; h: number; label: string }
> = {
  stack: { x: 28, y: 70, w: 240, h: 332, label: "Call stack" },
  webapis: { x: 296, y: 70, w: 596, h: 104, label: "Web APIs / timers" },
  micro: { x: 296, y: 188, w: 596, h: 100, label: "Microtask queue — drains first" },
  macro: { x: 296, y: 302, w: 596, h: 100, label: "Macrotask queue" },
};

function Chip({
  text,
  appear,
  highlighted,
}: {
  text: string;
  appear: number;
  highlighted: boolean;
}) {
  return (
    <div
      style={{
        padding: "7px 14px",
        backgroundColor: highlighted ? "#e7ffee" : "#ffffff",
        border: `2px solid ${highlighted ? "#508764" : "#c4c4cd"}`,
        borderRadius: 12,
        fontFamily: MONO,
        fontSize: 18,
        color: INK,
        whiteSpace: "nowrap",
        opacity: appear,
        transform: `scale(${0.8 + 0.2 * appear})`,
        boxSizing: "border-box",
      }}
    >
      {text}
    </div>
  );
}

function Region({
  region,
  items,
  highlighted,
  stepLocalFrame,
  fps,
}: {
  region: EventLoopRegion;
  items: string[];
  highlighted: boolean;
  stepLocalFrame: number;
  fps: number;
}) {
  const g = REGIONS[region];
  const isStack = region === "stack";
  return (
    <div
      style={{
        position: "absolute",
        left: g.x,
        top: g.y,
        width: g.w,
        height: g.h,
        backgroundColor: highlighted ? "#f3fff7" : "#fbfbf9",
        border: `2px solid ${highlighted ? "#508764" : "#d6d6dd"}`,
        borderRadius: 18,
        padding: "10px 14px",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        style={{
          fontSize: 16,
          fontWeight: 700,
          color: highlighted ? "#2f5e41" : MUTED,
          marginBottom: 6,
        }}
      >
        {g.label}
      </div>
      <div
        style={{
          flex: 1,
          display: "flex",
          // Stack renders bottom-up (last frame on top); queues run left-to-right.
          flexDirection: isStack ? "column-reverse" : "row",
          alignItems: isStack ? "stretch" : "center",
          justifyContent: "flex-start",
          gap: 8,
          overflow: "hidden",
        }}
      >
        {items.map((text, i) => {
          const appear = spring({
            frame: stepLocalFrame - i * 4,
            fps,
            config: { damping: 14, stiffness: 120 },
          });
          return (
            <Chip key={`${text}-${i}`} text={text} appear={appear} highlighted={highlighted} />
          );
        })}
      </div>
    </div>
  );
}

export const EventLoopScene: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cfg = scene.event_loop;
  const title = cfg?.title || "The event loop";
  const steps: EventLoopStep[] =
    cfg?.steps && cfg.steps.length > 0
      ? cfg.steps
      : [{ note: "Supply event_loop.steps in the visual plan.", stack: ["main()"] }];

  const { index: stepIdx, localFrame: stepLocalFrame } = activeStep(scene, frame, steps.length);
  const step = steps[stepIdx];

  const noteOpacity = interpolate(stepLocalFrame, [0, 8], [0, 1], {
    extrapolateRight: "clamp",
  });
  const headerSpring = spring({ frame, fps, config: { damping: 14, stiffness: 80 } });

  return (
    <div
      style={{
        width: PANEL_W,
        height: PANEL_H,
        position: "relative",
        backgroundColor: "#fffffc",
        border: "2px solid #c4c4cd",
        borderRadius: 26,
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 28,
          top: 22,
          fontSize: 24,
          fontWeight: 700,
          color: INK,
          opacity: headerSpring,
        }}
      >
        {title}
      </div>
      <div
        style={{
          position: "absolute",
          right: 28,
          top: 28,
          fontSize: 17,
          color: MUTED,
        }}
      >
        step {stepIdx + 1}/{steps.length}
      </div>

      {(Object.keys(REGIONS) as EventLoopRegion[]).map((region) => (
        <Region
          key={region}
          region={region}
          items={step[region] || []}
          highlighted={step.highlight === region}
          stepLocalFrame={stepLocalFrame}
          fps={fps}
        />
      ))}

      {step.note && (
        <div
          style={{
            position: "absolute",
            left: 28,
            right: 28,
            top: 418,
            height: 38,
            display: "flex",
            alignItems: "center",
            gap: 10,
            opacity: noteOpacity,
          }}
        >
          <div
            style={{
              width: 6,
              height: 26,
              borderRadius: 3,
              backgroundColor: "#508764",
            }}
          />
          <div style={{ fontSize: 20, color: INK }}>{step.note}</div>
        </div>
      )}
    </div>
  );
};
