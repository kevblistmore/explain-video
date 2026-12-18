import React from "react";
import {
  AbsoluteFill,
  Sequence,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { LessonProps, Scene } from "./types";
import { activeStep } from "./beats";
import { CompareScene } from "./scenes/CompareScene";
import { TimelineScene } from "./scenes/TimelineScene";
import { CauseEffectScene } from "./scenes/CauseEffectScene";
import { CodeFocusScene } from "./scenes/CodeFocusScene";
import { EventLoopScene } from "./scenes/EventLoopScene";
import { CacheBoxScene } from "./scenes/CacheBoxScene";
import { InterleaveLanesScene } from "./scenes/InterleaveLanesScene";
import { QueueTrackScene } from "./scenes/QueueTrackScene";
import { PubSubFanoutScene } from "./scenes/PubSubFanoutScene";
import { RetryLadderScene } from "./scenes/RetryLadderScene";
import { GenericScene } from "./scenes/GenericScene";
import { StageScene } from "./scenes/StageScene";

const BG = "#fafaf8";
const INK = "#1c1c1e";
const MUTED = "#5a5a64";
const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif';

// Right-panel diagram region (matches the Python renderer's geometry).
const PANEL = {
  left: 930,
  top: 230,
  width: 920,
  height: 475,
};

function Header({
  title,
  subtitle,
  totalFrames,
}: {
  title: string;
  subtitle?: string;
  totalFrames: number;
}) {
  const frame = useCurrentFrame();
  const progress =
    totalFrames > 0 ? Math.min(1, Math.max(0, frame / totalFrames)) : 0;
  return (
    <div style={{ position: "absolute", left: 70, top: 32, right: 70 }}>
      <div
        style={{
          fontSize: 52,
          color: INK,
          fontWeight: 700,
          lineHeight: 1.05,
        }}
      >
        {title}
      </div>
      {subtitle && (
        <div
          style={{
            fontSize: 30,
            color: MUTED,
            marginTop: 16,
            lineHeight: 1.3,
          }}
        >
          {subtitle}
        </div>
      )}
      <div
        style={{
          marginTop: 26,
          height: 16,
          backgroundColor: "#e6e6eb",
          borderRadius: 8,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${progress * 100}%`,
            height: "100%",
            backgroundColor: "#789bd2",
            transition: "none",
          }}
        />
      </div>
    </div>
  );
}

function Caption({ scene }: { scene: Scene }) {
  const frame = useCurrentFrame();
  // Karaoke caption: show only the beat being spoken right now, so the text
  // tracks the voice instead of showing the whole scene's narration at once.
  const beats = scene.beats;
  let text = scene.narration;
  if (beats && beats.length > 0) {
    const { index } = activeStep(scene, frame, beats.length);
    text = beats[Math.min(index, beats.length - 1)];
  }
  return (
    <div
      style={{
        position: "absolute",
        left: 70,
        right: 70,
        bottom: 70,
        padding: "30px 34px",
        backgroundColor: "#1c1e24",
        borderRadius: 28,
      }}
    >
      <div style={{ fontSize: 22, color: "#b4b9c4", marginBottom: 12 }}>
        Teacher narration
      </div>
      <div
        style={{
          fontSize: 30,
          color: "#fff",
          lineHeight: 1.4,
        }}
      >
        {text}
      </div>
    </div>
  );
}

function LessonCard({
  scene,
  index,
  total,
  metaphor,
}: {
  scene: Scene;
  index: number;
  total: number;
  metaphor?: string;
}) {
  const crux = scene.takeaway || scene.state || scene.visual || "";
  return (
    <div
      style={{
        position: "absolute",
        left: 225,
        top: 230,
        width: 665,
        height: PANEL.height,
        backgroundColor: "#fff",
        borderRadius: 28,
        border: "2px solid #c4c4cd",
        padding: 34,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div style={{ fontSize: 22, color: "#7e7e87", marginBottom: 8 }}>
        Lesson step {index + 1}/{total}
      </div>
      <div
        style={{
          fontSize: 38,
          color: INK,
          fontWeight: 700,
          marginBottom: 22,
          lineHeight: 1.15,
        }}
      >
        {scene.title}
      </div>
      <div
        style={{
          fontSize: 26,
          color: MUTED,
          lineHeight: 1.4,
          flex: 1,
        }}
      >
        {crux}
      </div>
      {metaphor && (
        <div
          style={{
            marginTop: 16,
            padding: "14px 20px",
            backgroundColor: "#f2ebff",
            border: "1px solid #d7caeb",
            borderRadius: 16,
            fontSize: 18,
            color: "#2a2a30",
          }}
        >
          {metaphor}
        </div>
      )}
    </div>
  );
}

function BlockView({ scene }: { scene: Scene }) {
  const diagram = scene.diagram;
  return diagram === "compare" ? (
    <CompareScene scene={scene} />
  ) : diagram === "timeline" ? (
    <TimelineScene scene={scene} />
  ) : diagram === "cause_effect" ? (
    <CauseEffectScene scene={scene} />
  ) : diagram === "event_loop" ? (
    <EventLoopScene scene={scene} />
  ) : diagram === "cache_box" ? (
    <CacheBoxScene scene={scene} />
  ) : diagram === "interleave_lanes" ? (
    <InterleaveLanesScene scene={scene} />
  ) : diagram === "queue_track" ? (
    <QueueTrackScene scene={scene} />
  ) : diagram === "pubsub_fanout" ? (
    <PubSubFanoutScene scene={scene} />
  ) : diagram === "retry_ladder" ? (
    <RetryLadderScene scene={scene} />
  ) : diagram === "code_focus" || (scene.code && !diagram) ? (
    <CodeFocusScene scene={scene} />
  ) : (
    <GenericScene scene={scene} />
  );
}

// Split layout: two block slots spanning the full content width. Blocks are
// authored at 920x475 and scaled uniformly to fit each slot.
const SPLIT = {
  titleY: 232,
  top: 282,
  bottom: 705,
  leftX: 70,
  rightX: 970,
  slotW: 880,
};
const SPLIT_SCALE = Math.min(
  SPLIT.slotW / PANEL.width,
  (SPLIT.bottom - SPLIT.top) / PANEL.height
);

function ScaledBlock({ scene, x }: { scene: Scene; x: number }) {
  const pad = (SPLIT.slotW - PANEL.width * SPLIT_SCALE) / 2;
  return (
    <div
      style={{
        position: "absolute",
        left: x + pad,
        top: SPLIT.top,
        width: PANEL.width,
        height: PANEL.height,
        transform: `scale(${SPLIT_SCALE})`,
        transformOrigin: "top left",
      }}
    >
      <BlockView scene={scene} />
    </div>
  );
}

function SceneFrame({
  scene,
  index,
  total,
  metaphor,
}: {
  scene: Scene;
  index: number;
  total: number;
  metaphor?: string;
}) {
  if (scene.layout === "split" && scene.secondary) {
    // Synthetic Scene for the secondary block: its own diagram/config riding
    // on the primary's timing so both blocks animate over the same window.
    const secondaryScene: Scene = {
      ...scene.secondary,
      title: scene.title,
      narration: scene.narration,
      startFrame: scene.startFrame,
      durationInFrames: scene.durationInFrames,
      beatStartFrames: scene.beatStartFrames,
    };
    return (
      <>
        <div
          style={{
            position: "absolute",
            left: SPLIT.leftX,
            top: SPLIT.titleY,
            right: 70,
            display: "flex",
            alignItems: "baseline",
            gap: 18,
          }}
        >
          <div style={{ fontSize: 22, color: "#7e7e87" }}>
            Lesson step {index + 1}/{total}
          </div>
          <div style={{ fontSize: 30, fontWeight: 700, color: INK }}>
            {scene.title}
          </div>
        </div>
        <ScaledBlock scene={scene} x={SPLIT.leftX} />
        <ScaledBlock scene={secondaryScene} x={SPLIT.rightX} />
        <Caption scene={scene} />
      </>
    );
  }

  return (
    <>
      <LessonCard
        scene={scene}
        index={index}
        total={total}
        metaphor={metaphor}
      />
      <div style={{ position: "absolute", left: PANEL.left, top: PANEL.top }}>
        <BlockView scene={scene} />
      </div>
      <Caption scene={scene} />
    </>
  );
}

export const Lesson: React.FC<LessonProps> = ({
  title,
  subtitle,
  scenes,
  totalDurationInFrames,
  metaphor,
  symbols,
}) => {
  return (
    <AbsoluteFill
      style={{ backgroundColor: BG, fontFamily: FONT_STACK }}
    >
      {(scenes.length === 0 || scenes.some((scene) => scene.diagram !== "stage")) && (
        <Header title={title} subtitle={subtitle} totalFrames={totalDurationInFrames} />
      )}
      {scenes.map((scene, i) => (
        <Sequence
          key={i}
          from={scene.startFrame}
          durationInFrames={scene.durationInFrames}
          layout="none"
        >
          {scene.diagram === "stage" ? (
            <StageScene scene={scene} symbols={symbols} totalFrames={totalDurationInFrames} />
          ) : (
            <SceneFrame scene={scene} index={i} total={scenes.length} metaphor={metaphor} />
          )}
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
