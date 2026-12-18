import React from "react";
import { activeStep } from "../beats";
import { useCurrentFrame, useVideoConfig, spring, interpolate, Easing } from "remotion";
import type { Scene, QueueTrackOpType, QueueTrackStep } from "../types";
import { COLORS } from "../types";

const PANEL_W = 920;
const PANEL_H = 475;

const INK = "#1c1c1e";
const MUTED = "#5a5a64";
const MONO = 'Menlo, Monaco, "SF Mono", Consolas, monospace';

// Semantic accents: amber = new work arriving, green = progress (a drain).
const GREEN_EDGE = "#508764";
const GREEN_TEXT = "#2f5e41";
const AMBER_EDGE = "#c98a4b";
const AMBER_TEXT = "#9c5a1d";
const CALM_EDGE = "#d6d6dd";
const CALM_BG = "#fbfbf9";
const IDLE_ARROW = "#c4c4cd";

// Row geometry: consumer box | out channel | track | in channel | producer box.
// values[0] is the head and renders leftmost, right next to the exit — items
// flow right-to-left, mirroring the catalog's `in → [cells] → out` sketch.
const ROW_MID = 250;
const CONSUMER = { x: 28, w: 158 };
const PRODUCER = { x: 766, w: 126 };
const END_BOX = { top: ROW_MID - 52, h: 104 };
const TRACK = { x: 242, w: 468, h: 68, top: ROW_MID - 34 };
const TRACK_PAD_X = 12;
const TRACK_INNER_X = TRACK.x + 2 + TRACK_PAD_X;
const TRACK_INNER_W = TRACK.w - 4 - 2 * TRACK_PAD_X;
const CELL_H = 44;
const CELL_TOP = ROW_MID - CELL_H / 2;
const CELL_GAP = 10;
const CHAN_L = { x0: CONSUMER.x + CONSUMER.w, x1: TRACK.x };
const CHAN_R = { x0: TRACK.x + TRACK.w, x1: PRODUCER.x };

// Menlo's advance width is ~0.602em — close enough to lay cells out
// deterministically, which gives exact anchors for the head/tail labels
// and the departing ghost chip (no DOM measurement during render).
const MONO_ADV = 0.602;
const monoW = (chars: number, fs: number) => Math.ceil(chars * fs * MONO_ADV);
// Horizontal padding (2 × 12) + borders (2 × 2) around a cell's text.
const CELL_CHROME = 28;

type CellBox = { text: string; x: number; w: number };

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, Math.max(1, max - 1))}…` : s;
}

/** Fit cells into the track: prefer fontSize 16 with a 12-char budget, then
 * step the size and char budget down until the row fits (floor: 13px/5ch). */
function layoutCells(values: string[]): { cells: CellBox[]; fontSize: number } {
  const attempts = [
    { fs: 16, max: 12 },
    { fs: 15, max: 12 },
    { fs: 14, max: 11 },
    { fs: 13, max: 9 },
    { fs: 13, max: 7 },
    { fs: 13, max: 5 },
  ];
  let fs = attempts[0].fs;
  let texts: string[] = [];
  let widths: number[] = [];
  for (const att of attempts) {
    fs = att.fs;
    texts = values.map((v) => truncate(v, att.max));
    widths = texts.map((t) => monoW(t.length, att.fs) + CELL_CHROME);
    const total =
      widths.reduce((a, b) => a + b, 0) + CELL_GAP * Math.max(0, values.length - 1);
    if (total <= TRACK_INNER_W) break;
  }
  let x = TRACK_INNER_X;
  const cells = texts.map((text, i) => {
    const box = { text, x, w: widths[i] };
    x += widths[i] + CELL_GAP;
    return box;
  });
  return { cells, fontSize: fs };
}

/** Horizontal arrow in an end channel. `dir` is where the head points; the
 * line grows from the opposite side as `progress` runs 0→1. Idle stubs pass
 * progress=1 at low opacity so the topology is always readable. */
function ChannelArrow({
  left,
  width,
  y,
  dir,
  color,
  progress,
  lineH,
  opacity,
  headW,
}: {
  left: number;
  width: number;
  y: number;
  dir: "left" | "right";
  color: string;
  progress: number;
  lineH: number;
  opacity: number;
  headW: number;
}) {
  const len = Math.max(0, (width - headW) * progress);
  return (
    <div style={{ position: "absolute", left, top: y - 8, width, height: 16, opacity }}>
      <div
        style={{
          position: "absolute",
          ...(dir === "left" ? { right: 0 } : { left: 0 }),
          top: 8 - lineH / 2,
          width: len,
          height: lineH,
          borderRadius: 2,
          backgroundColor: color,
        }}
      />
      {progress > 0.02 && (
        <div
          style={{
            position: "absolute",
            ...(dir === "left" ? { right: len } : { left: len }),
            top: 1,
            width: 0,
            height: 0,
            borderTop: "7px solid transparent",
            borderBottom: "7px solid transparent",
            ...(dir === "left"
              ? { borderRight: `${headW}px solid ${color}` }
              : { borderLeft: `${headW}px solid ${color}` }),
          }}
        />
      )}
    </div>
  );
}

export const QueueTrackScene: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cfg = scene.queue_track;
  const title = cfg?.title || "Queue";
  const mode: "queue" | "deque" = cfg?.mode === "deque" ? "deque" : "queue";
  const steps: QueueTrackStep[] =
    cfg?.steps && cfg.steps.length > 0
      ? cfg.steps
      : [{ values: [], note: "Supply queue_track.steps in the visual plan." }];

  const { index: stepIdx, localFrame: stepLocalFrame } = activeStep(scene, frame, steps.length);
  const step = steps[stepIdx];
  const op = step.op;
  const opType: QueueTrackOpType | undefined = op?.type;

  // Cap at 6 chips; collapse anything beyond into a "+N" tail so the head
  // (the part that matters) always stays visible.
  const values = (step.values || []).map((v) => String(v));
  const overflow = values.length > 6;
  const visValues = overflow ? [...values.slice(0, 5), `+${values.length - 5}`] : values;
  const { cells, fontSize } = layoutCells(visValues);

  const isEnqOp = opType === "enqueue" || opType === "enqueueFront";
  const isDeqOp = opType === "dequeue" || opType === "dequeueBack";

  const highlightIdx =
    typeof step.highlight === "number" &&
    step.highlight >= 0 &&
    step.highlight < cells.length &&
    !(overflow && step.highlight >= 5)
      ? step.highlight
      : -1;

  const headerSpring = spring({ frame, fps, config: { damping: 14, stiffness: 80 } });
  const opAppear = spring({
    frame: stepLocalFrame,
    fps,
    config: { damping: 14, stiffness: 120 },
  });
  const arrowProgress = interpolate(stepLocalFrame, [4, 18], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const labelOpacity = interpolate(stepLocalFrame, [6, 14], [0, 1], {
    extrapolateRight: "clamp",
  });
  const noteOpacity = interpolate(stepLocalFrame, [0, 8], [0, 1], {
    extrapolateRight: "clamp",
  });
  // Gentle ring around the highlighted cell — one slow breath, nothing flashy.
  const pulse = 4 + 2.5 * Math.sin(stepLocalFrame / 3);
  // On dequeue steps, hold the remaining cells back a beat so the ghost chip
  // visibly leaves first, then the queue settles forward.
  const cellDelay = isDeqOp ? 6 : 0;

  // Arrow topology. Queue: one leftward arrow per channel (in at the tail,
  // out at the head). Deque: both channels get both directions, stacked.
  type ArrowSpec = {
    chan: { x0: number; x1: number };
    dir: "left" | "right";
    activeFor: QueueTrackOpType;
    y: number;
  };
  const leftwardY = mode === "deque" ? ROW_MID - 9 : ROW_MID;
  const rightwardY = mode === "deque" ? ROW_MID + 9 : ROW_MID + 9;
  const arrowSpecs: ArrowSpec[] = [
    { chan: CHAN_L, dir: "left", activeFor: "dequeue", y: leftwardY },
    { chan: CHAN_R, dir: "left", activeFor: "enqueue", y: leftwardY },
  ];
  if (mode === "deque") {
    arrowSpecs.push({ chan: CHAN_L, dir: "right", activeFor: "enqueueFront", y: rightwardY });
    arrowSpecs.push({ chan: CHAN_R, dir: "right", activeFor: "dequeueBack", y: rightwardY });
  } else if (opType === "enqueueFront" || opType === "dequeueBack") {
    // Contract allows deque ops even in queue mode — light them up ad hoc.
    arrowSpecs.push({
      chan: opType === "enqueueFront" ? CHAN_L : CHAN_R,
      dir: "right",
      activeFor: opType,
      y: rightwardY,
    });
  }
  const activeColor = isEnqOp ? AMBER_EDGE : GREEN_EDGE;

  // End-box tinting: the end the op touches picks up the op's accent.
  const leftEndActive = opType === "dequeue" || opType === "enqueueFront";
  const rightEndActive = opType === "enqueue" || opType === "dequeueBack";
  const tintBg = isEnqOp ? "#fff8ef" : "#f3fff7";
  const tintEdge = isEnqOp ? AMBER_EDGE : GREEN_EDGE;
  const tintText = isEnqOp ? AMBER_TEXT : GREEN_TEXT;

  // Departing ghost chip: the dequeued value slides out from UNDER the queue
  // (it renders beneath the cells) and rides the out-arrow across the channel,
  // fading out as it docks at the consuming box. Position eases out fast so it
  // clears the track wall early; opacity fades on linear time so it lingers
  // briefly at the dock before vanishing.
  const ghostText = isDeqOp && op?.value ? truncate(String(op.value), 12) : null;
  const ghostW = ghostText ? monoW(ghostText.length, 13) + 24 : 0;
  const ghostP = interpolate(stepLocalFrame, [4, 42], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const ghostPos = interpolate(stepLocalFrame, [4, 42], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const ghostOpacity = interpolate(ghostP, [0, 0.06, 0.55, 0.9], [0, 1, 1, 0], {
    extrapolateRight: "clamp",
  });
  const ghostExitsLeft = opType !== "dequeueBack";
  const ghostLeft = ghostExitsLeft
    ? interpolate(ghostPos, [0, 1], [TRACK.x - ghostW / 2, CHAN_L.x0 + 4 - ghostW / 2])
    : interpolate(ghostPos, [0, 1], [CHAN_R.x0 - ghostW / 2, CHAN_R.x1 - 4 - ghostW / 2]);

  const headCx = cells.length > 0 ? cells[0].x + cells[0].w / 2 : 0;
  const tailCx =
    cells.length > 0 ? cells[cells.length - 1].x + cells[cells.length - 1].w / 2 : 0;
  const endLabels =
    cells.length === 0
      ? []
      : cells.length === 1
        ? [{ cx: headCx, text: "head · tail" }]
        : [
            { cx: headCx, text: "head" },
            { cx: tailCx, text: "tail" },
          ];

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

      {/* Current operation, console-line style. Amber = new work, green = progress. */}
      {op && (
        <div
          style={{
            position: "absolute",
            left: 28,
            top: 58,
            display: "flex",
            alignItems: "center",
            padding: "5px 14px",
            backgroundColor: isEnqOp ? COLORS.ORANGE : COLORS.GREEN,
            border: `2px solid ${isEnqOp ? AMBER_EDGE : GREEN_EDGE}`,
            borderRadius: 12,
            fontFamily: MONO,
            fontSize: 17,
            color: INK,
            whiteSpace: "nowrap",
            opacity: opAppear,
            transform: `scale(${0.9 + 0.1 * opAppear})`,
            transformOrigin: "left center",
          }}
        >
          <span style={{ fontWeight: 700, color: isEnqOp ? AMBER_TEXT : GREEN_TEXT }}>
            {op.type}
          </span>
          <span>({op.value ? `"${truncate(String(op.value), 18)}"` : ""})</span>
        </div>
      )}

      {/* Consumer box — the head end (left). */}
      {cfg?.consumer && (
        <div
          style={{
            position: "absolute",
            left: CONSUMER.x,
            top: END_BOX.top,
            width: CONSUMER.w,
            height: END_BOX.h,
            backgroundColor: leftEndActive ? tintBg : CALM_BG,
            border: `2px solid ${leftEndActive ? tintEdge : CALM_EDGE}`,
            borderRadius: 14,
            padding: "10px 12px",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: leftEndActive ? tintText : MUTED,
              marginBottom: 5,
            }}
          >
            consumer
          </div>
          <div
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: INK,
              lineHeight: 1.3,
              overflow: "hidden",
              maxHeight: 60,
            }}
          >
            {cfg.consumer}
          </div>
        </div>
      )}

      {/* Producer box — the tail end (right). */}
      {cfg?.producer && (
        <div
          style={{
            position: "absolute",
            left: PRODUCER.x,
            top: END_BOX.top,
            width: PRODUCER.w,
            height: END_BOX.h,
            backgroundColor: rightEndActive ? tintBg : CALM_BG,
            border: `2px solid ${rightEndActive ? tintEdge : CALM_EDGE}`,
            borderRadius: 14,
            padding: "10px 12px",
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: rightEndActive ? tintText : MUTED,
              marginBottom: 5,
            }}
          >
            producer
          </div>
          <div
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: INK,
              lineHeight: 1.3,
              overflow: "hidden",
              maxHeight: 60,
            }}
          >
            {cfg.producer}
          </div>
        </div>
      )}

      {/* Channel captions: which end is which. */}
      <div
        style={{
          position: "absolute",
          left: CHAN_L.x0,
          width: CHAN_L.x1 - CHAN_L.x0,
          top: ROW_MID - 40,
          textAlign: "center",
          fontFamily: MONO,
          fontSize: 12,
          color: MUTED,
        }}
      >
        {mode === "deque" ? "front" : "out"}
      </div>
      <div
        style={{
          position: "absolute",
          left: CHAN_R.x0,
          width: CHAN_R.x1 - CHAN_R.x0,
          top: ROW_MID - 40,
          textAlign: "center",
          fontFamily: MONO,
          fontSize: 12,
          color: MUTED,
        }}
      >
        {mode === "deque" ? "back" : "in"}
      </div>

      {/* The track. */}
      <div
        style={{
          position: "absolute",
          left: TRACK.x,
          top: TRACK.top,
          width: TRACK.w,
          height: TRACK.h,
          backgroundColor: CALM_BG,
          border: `2px solid ${CALM_EDGE}`,
          borderRadius: 16,
          boxSizing: "border-box",
        }}
      />

      {/* Arrows: idle stubs always show the flow; the matching one lights up. */}
      {arrowSpecs.map((a, i) => {
        const left = a.chan.x0 + 7;
        const width = a.chan.x1 - a.chan.x0 - 14;
        const isActive = opType === a.activeFor;
        return (
          <React.Fragment key={`arrow-${i}`}>
            <ChannelArrow
              left={left}
              width={width}
              y={a.y}
              dir={a.dir}
              color={IDLE_ARROW}
              progress={1}
              lineH={2.5}
              opacity={isActive ? 0.25 : 0.45}
              headW={9}
            />
            {isActive && (
              <ChannelArrow
                left={left}
                width={width}
                y={a.y}
                dir={a.dir}
                color={activeColor}
                progress={arrowProgress}
                lineH={3.5}
                opacity={1}
                headW={11}
              />
            )}
          </React.Fragment>
        );
      })}

      {/* Departing value, sliding out along the active out-arrow. Rendered
          before the cells so it emerges from underneath the queue. */}
      {ghostText && (
        <div
          style={{
            position: "absolute",
            left: ghostLeft,
            top: ROW_MID - 16,
            height: 32,
            display: "flex",
            alignItems: "center",
            padding: "0 10px",
            backgroundColor: COLORS.GREEN,
            border: `2px solid ${GREEN_EDGE}`,
            borderRadius: 10,
            fontFamily: MONO,
            fontSize: 13,
            fontWeight: 700,
            color: GREEN_TEXT,
            whiteSpace: "nowrap",
            opacity: ghostOpacity,
            boxSizing: "border-box",
          }}
        >
          {ghostText}
        </div>
      )}

      {/* Cells, head-first from the left. */}
      {cells.map((c, i) => {
        const appear = spring({
          frame: stepLocalFrame - cellDelay - i * 4,
          fps,
          config: { damping: 14, stiffness: 120 },
        });
        const isHi = i === highlightIdx;
        const arriving =
          (opType === "enqueue" && i === cells.length - 1 && !overflow) ||
          (opType === "enqueueFront" && i === 0);
        const slide = arriving ? (1 - appear) * (opType === "enqueueFront" ? -26 : 26) : 0;
        return (
          <div
            key={`${c.text}-${i}`}
            style={{
              position: "absolute",
              left: c.x,
              top: CELL_TOP,
              width: c.w,
              height: CELL_H,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: isHi ? COLORS.GREEN : "#ffffff",
              border: `2px solid ${isHi ? GREEN_EDGE : "#c4c4cd"}`,
              borderRadius: 12,
              boxSizing: "border-box",
              fontFamily: MONO,
              fontSize,
              fontWeight: isHi ? 700 : 400,
              color: INK,
              whiteSpace: "nowrap",
              opacity: appear,
              transform: `translateX(${slide}px) scale(${0.8 + 0.2 * appear})`,
              boxShadow: isHi ? `0 0 0 ${pulse}px rgba(80, 135, 100, 0.25)` : "none",
            }}
          >
            {c.text}
          </div>
        );
      })}

      {/* Empty queue: a dashed slot where the cells would be. */}
      {cells.length === 0 && (
        <div
          style={{
            position: "absolute",
            left: TRACK_INNER_X,
            top: CELL_TOP,
            width: TRACK_INNER_W,
            height: CELL_H,
            border: "2px dashed #e3e3e8",
            borderRadius: 12,
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 16,
            fontStyle: "italic",
            color: MUTED,
          }}
        >
          empty
        </div>
      )}

      {/* head / tail markers under the track. */}
      {endLabels.map((l) => (
        <div
          key={l.text}
          style={{
            position: "absolute",
            left: l.cx,
            top: TRACK.top + TRACK.h + 8,
            transform: "translateX(-50%)",
            fontFamily: MONO,
            fontSize: 13,
            color: MUTED,
            whiteSpace: "nowrap",
            opacity: labelOpacity,
          }}
        >
          {l.text}
        </div>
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
          <div
            style={{
              fontSize: step.note.length > 72 ? 17 : 20,
              color: INK,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {step.note}
          </div>
        </div>
      )}
    </div>
  );
};
