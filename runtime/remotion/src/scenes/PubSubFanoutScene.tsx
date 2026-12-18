import React from "react";
import { activeStep } from "../beats";
import { useCurrentFrame, useVideoConfig, spring, interpolate } from "remotion";
import type { Scene, PubSubStep, PubSubSubscriber, SubscriberStatus } from "../types";
import { COLORS } from "../types";

const PANEL_W = 920;
const PANEL_H = 475;

const INK = "#1c1c1e";
const MUTED = "#5a5a64";
const MONO = 'Menlo, Monaco, "SF Mono", Consolas, monospace';

// Semantic accents, mirroring CacheBoxScene's families.
const GREEN_EDGE = "#508764";
const GREEN_TEXT = "#2f5e41";
const AMBER_EDGE = "#c98a4b";
const AMBER_TEXT = "#9c5a1d";
const RED_EDGE = "#c4604f";
const RED_TEXT = "#a33d2f";
const PURPLE_EDGE = "#8d6fc0";
const PURPLE_SOFT_EDGE = "#cdbfe8";
const PURPLE_TEXT = "#5e4495";
const CALM_EDGE = "#d6d6dd";
const CALM_BG = "#fbfbf9";
const IDLE_DOT = "#b9b9c2";

// Geometry: publisher on the left, topic (dispatcher) in the middle, the
// subscriber column on the right — mirrors the catalog's pubsub_fanout sketch.
const PUB = { x: 28, w: 218, y: 196, h: 104 };
const TOPIC = { x: 306, w: 196, y: 184, h: 128 };
const SUBS = { x: 566, w: 326 };
const MID_Y = 248; // shared center line of publisher and topic boxes
const ROWS_TOP = 116;
const ROWS_BOTTOM = 404;
const SUBS_CAPTION_Y = 92;
// The event chip hovers just above whichever box currently holds the token.
const CHIP_OVER_PUB_Y = PUB.y - 42;
const CHIP_OVER_TOPIC_Y = TOPIC.y - 42;

// Fan-out timing (in step-local frames): dot i launches at FAN_START + i *
// FAN_STAGGER and lands FAN_TRAVEL frames later.
const FAN_START = 6;
const FAN_STAGGER = 3;
const FAN_TRAVEL = 14;

type StatusVisual = {
  bg: string;
  border: string;
  dot: string;
  text: string;
  ring: string;
};

const STATUS_VISUALS: Record<SubscriberStatus, StatusVisual> = {
  idle: { bg: "#ffffff", border: CALM_EDGE, dot: IDLE_DOT, text: MUTED, ring: "rgba(0, 0, 0, 0)" },
  ok: { bg: COLORS.GREEN, border: GREEN_EDGE, dot: GREEN_EDGE, text: GREEN_TEXT, ring: "rgba(80, 135, 100, 0.25)" },
  slow: { bg: COLORS.ORANGE, border: AMBER_EDGE, dot: AMBER_EDGE, text: AMBER_TEXT, ring: "rgba(201, 138, 75, 0.28)" },
  error: { bg: COLORS.RED, border: RED_EDGE, dot: RED_EDGE, text: RED_TEXT, ring: "rgba(196, 96, 79, 0.28)" },
  busy: { bg: COLORS.PURPLE, border: PURPLE_EDGE, dot: PURPLE_EDGE, text: PURPLE_TEXT, ring: "rgba(141, 111, 192, 0.25)" },
};

const statusOf = (sub: PubSubSubscriber): SubscriberStatus => sub.status || "idle";

/** Row layout for `count` subscribers: rows fill the column area, capped at a
 * comfortable height and vertically centered when there are few of them. */
function rowGeometry(count: number): { top: number; rowH: number; gap: number; centers: number[] } {
  const n = Math.max(1, count);
  const gap = n <= 4 ? 10 : 7;
  const areaH = ROWS_BOTTOM - ROWS_TOP;
  const rowH = Math.min(88, (areaH - (n - 1) * gap) / n);
  const stackH = n * rowH + (n - 1) * gap;
  const top = ROWS_TOP + (areaH - stackH) / 2;
  const centers = Array.from({ length: n }, (_, i) => top + i * (rowH + gap) + rowH / 2);
  return { top, rowH, gap, centers };
}

const ellipsis: React.CSSProperties = {
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

function EventChip({
  text,
  left,
  top,
  appear,
  dim,
}: {
  text: string;
  left: number;
  top: number;
  appear: number;
  dim: number;
}) {
  return (
    <div
      style={{
        position: "absolute",
        left,
        top,
        maxWidth: 250,
        padding: "5px 14px",
        backgroundColor: "#ffffff",
        border: "2px solid #c4c4cd",
        borderRadius: 12,
        fontFamily: MONO,
        fontSize: 15,
        fontWeight: 700,
        color: INK,
        boxSizing: "border-box",
        opacity: appear * dim,
        transform: `scale(${0.85 + 0.15 * appear})`,
        transformOrigin: "left center",
        ...ellipsis,
      }}
    >
      {text}
    </div>
  );
}

function SubscriberRow({
  sub,
  top,
  rowH,
  compact,
  appear,
  ring,
}: {
  sub: PubSubSubscriber;
  top: number;
  rowH: number;
  compact: boolean;
  appear: number;
  ring: number;
}) {
  const status = statusOf(sub);
  const v = STATUS_VISUALS[status];
  return (
    <div
      style={{
        position: "absolute",
        left: SUBS.x,
        top,
        width: SUBS.w,
        height: rowH,
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "0 14px",
        backgroundColor: v.bg,
        border: `2px solid ${v.border}`,
        borderRadius: 12,
        boxSizing: "border-box",
        opacity: appear,
        transform: `scale(${0.85 + 0.15 * appear})`,
        boxShadow: ring > 0.2 ? `0 0 0 ${ring}px ${v.ring}` : "none",
      }}
    >
      <div
        style={{
          width: 9,
          height: 9,
          borderRadius: "50%",
          backgroundColor: v.dot,
          flexShrink: 0,
        }}
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontFamily: MONO,
            fontSize: compact ? 14 : 16,
            fontWeight: 700,
            color: INK,
            ...ellipsis,
          }}
        >
          {sub.label}
        </div>
        {sub.detail && (
          <div
            style={{
              fontFamily: MONO,
              fontSize: compact ? 11.5 : 13,
              color: MUTED,
              marginTop: 1,
              ...ellipsis,
            }}
          >
            {sub.detail}
          </div>
        )}
      </div>
      {status !== "idle" && (
        <div
          style={{
            fontFamily: MONO,
            fontSize: 12,
            fontWeight: 700,
            color: v.text,
            flexShrink: 0,
          }}
        >
          {status}
        </div>
      )}
    </div>
  );
}

export const PubSubFanoutScene: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cfg = scene.pubsub_fanout;
  const title = cfg?.title || "Pub/sub fan-out";
  const publisher = cfg?.publisher || "Publisher";
  const topic = cfg?.topic || "Topic";
  const steps: PubSubStep[] =
    cfg?.steps && cfg.steps.length > 0
      ? cfg.steps
      : [{ subscribers: [], note: "Supply pubsub_fanout.steps in the visual plan." }];

  const { index: stepIdx, localFrame: stepLocalFrame } = activeStep(scene, frame, steps.length);
  const step = steps[stepIdx];
  const prevStep = stepIdx > 0 ? steps[stepIdx - 1] : undefined;

  // Where the token is this step. Missing phase: a chip with no phase sits at
  // the publisher; no chip at all means the statuses tell the story.
  const phase: NonNullable<PubSubStep["phase"]> =
    step.phase || (step.event ? "publish" : "settled");
  const subs = (step.subscribers || []).slice(0, 6);
  const geo = rowGeometry(subs.length);
  const compact = subs.length >= 5;

  // Edge anchor points.
  const pubStart = { x: PUB.x + PUB.w, y: MID_Y };
  const pubEnd = { x: TOPIC.x, y: MID_Y };
  const fanStart = { x: TOPIC.x + TOPIC.w, y: MID_Y };

  // Fan-out token progress per edge, staggered top to bottom.
  const fanProgress = subs.map((_, i) =>
    phase === "fanout"
      ? interpolate(
          stepLocalFrame,
          [FAN_START + i * FAN_STAGGER, FAN_START + i * FAN_STAGGER + FAN_TRAVEL],
          [0, 1],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
        )
      : 0,
  );
  const arrivalFrame = (i: number) => FAN_START + i * FAN_STAGGER + FAN_TRAVEL;

  // During fan-out a row keeps its previous-step look until its token lands —
  // the arrival is what flips the status. Other phases show statuses directly.
  const effectiveSubs: PubSubSubscriber[] = subs.map((sub, i) => {
    if (phase !== "fanout" || fanProgress[i] >= 1) return sub;
    const prev =
      prevStep?.subscribers?.find((p) => p.label === sub.label) ??
      prevStep?.subscribers?.[i];
    return prev ?? { label: sub.label, status: "idle" };
  });

  const headerSpring = spring({ frame, fps, config: { damping: 14, stiffness: 80 } });
  const chipAppear = spring({
    frame: stepLocalFrame,
    fps,
    config: { damping: 14, stiffness: 120 },
  });
  // In the topic phase the chip glides from the publisher to the topic box.
  const slide = spring({
    frame: stepLocalFrame,
    fps,
    config: { damping: 15, stiffness: 90 },
  });
  const noteOpacity = interpolate(stepLocalFrame, [0, 8], [0, 1], {
    extrapolateRight: "clamp",
  });
  // Publisher→topic wire lights up while the chip travels, then settles.
  const pubEdgeGlow =
    phase === "topic"
      ? Math.min(
          interpolate(stepLocalFrame, [0, 6], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
          interpolate(stepLocalFrame, [22, 36], [1, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }),
        )
      : 0;
  // The chip dims a touch as it splits into the travelling dots.
  const chipDim =
    phase === "fanout"
      ? interpolate(stepLocalFrame, [FAN_START, FAN_START + 18], [1, 0.55], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;

  const chipPos =
    phase === "topic"
      ? {
          left: PUB.x + (TOPIC.x - PUB.x) * slide,
          top: CHIP_OVER_PUB_Y + (CHIP_OVER_TOPIC_Y - CHIP_OVER_PUB_Y) * slide,
        }
      : phase === "fanout"
        ? { left: TOPIC.x, top: CHIP_OVER_TOPIC_Y }
        : { left: PUB.x, top: CHIP_OVER_PUB_Y };
  const showChip = Boolean(step.event) && phase !== "settled";

  const topicActive = phase === "topic" || phase === "fanout";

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

      {/* Wires: publisher → topic, topic → each subscriber. */}
      <svg
        width={PANEL_W}
        height={PANEL_H}
        viewBox={`0 0 ${PANEL_W} ${PANEL_H}`}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        <line
          x1={pubStart.x}
          y1={pubStart.y}
          x2={pubEnd.x}
          y2={pubEnd.y}
          stroke={CALM_EDGE}
          strokeWidth={2}
        />
        <polygon
          points={`${pubEnd.x},${pubEnd.y} ${pubEnd.x - 9},${pubEnd.y - 4.8} ${pubEnd.x - 9},${pubEnd.y + 4.8}`}
          fill={CALM_EDGE}
        />
        {pubEdgeGlow > 0.01 && (
          <g opacity={pubEdgeGlow}>
            <line
              x1={pubStart.x}
              y1={pubStart.y}
              x2={pubEnd.x}
              y2={pubEnd.y}
              stroke={GREEN_EDGE}
              strokeWidth={2.5}
            />
            <polygon
              points={`${pubEnd.x},${pubEnd.y} ${pubEnd.x - 9},${pubEnd.y - 4.8} ${pubEnd.x - 9},${pubEnd.y + 4.8}`}
              fill={GREEN_EDGE}
            />
          </g>
        )}

        {subs.map((sub, i) => {
          const end = { x: SUBS.x, y: geo.centers[i] };
          const angle = (Math.atan2(end.y - fanStart.y, end.x - fanStart.x) * 180) / Math.PI;
          const p = fanProgress[i];
          const dotX = fanStart.x + (end.x - fanStart.x) * p;
          const dotY = fanStart.y + (end.y - fanStart.y) * p;
          // Trail follows the dot, then relaxes once the token has landed.
          const trailFade =
            p >= 1
              ? interpolate(stepLocalFrame, [arrivalFrame(i) + 2, arrivalFrame(i) + 16], [1, 0], {
                  extrapolateLeft: "clamp",
                  extrapolateRight: "clamp",
                })
              : 1;
          return (
            <g key={`${sub.label}-${i}`}>
              <line
                x1={fanStart.x}
                y1={fanStart.y}
                x2={end.x}
                y2={end.y}
                stroke={CALM_EDGE}
                strokeWidth={2}
              />
              <polygon
                points="0,0 -9,-4.8 -9,4.8"
                fill={CALM_EDGE}
                transform={`translate(${end.x} ${end.y}) rotate(${angle})`}
              />
              {p > 0.01 && (
                <g opacity={trailFade}>
                  <line
                    x1={fanStart.x}
                    y1={fanStart.y}
                    x2={dotX}
                    y2={dotY}
                    stroke={GREEN_EDGE}
                    strokeWidth={2.5}
                  />
                  {p < 1 && (
                    <circle cx={dotX} cy={dotY} r={5.5} fill={GREEN_EDGE} stroke="#ffffff" strokeWidth={1.5} />
                  )}
                </g>
              )}
            </g>
          );
        })}
      </svg>

      {/* Publisher box — calm; the chip hovering above it is the action. */}
      <div
        style={{
          position: "absolute",
          left: PUB.x,
          top: PUB.y,
          width: PUB.w,
          height: PUB.h,
          backgroundColor: CALM_BG,
          border: `2px solid ${CALM_EDGE}`,
          borderRadius: 18,
          padding: "10px 14px",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div style={{ fontSize: 12, fontWeight: 700, color: MUTED, letterSpacing: 0.4 }}>
          publisher
        </div>
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            fontSize: 18,
            fontWeight: 700,
            color: INK,
            lineHeight: 1.25,
          }}
        >
          {publisher}
        </div>
      </div>

      {/* Topic box — the dispatcher, softly purple to mark its special role. */}
      <div
        style={{
          position: "absolute",
          left: TOPIC.x,
          top: TOPIC.y,
          width: TOPIC.w,
          height: TOPIC.h,
          backgroundColor: COLORS.PURPLE,
          border: `2px solid ${topicActive ? PURPLE_EDGE : PURPLE_SOFT_EDGE}`,
          borderRadius: 18,
          padding: "10px 14px",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            fontSize: 12,
            fontWeight: 700,
            color: topicActive ? PURPLE_TEXT : "#8c7ab0",
            letterSpacing: 0.4,
          }}
        >
          topic
        </div>
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            fontFamily: MONO,
            fontSize: 19,
            fontWeight: 700,
            color: INK,
            ...ellipsis,
          }}
        >
          {topic}
        </div>
      </div>

      {/* Subscriber column. */}
      <div
        style={{
          position: "absolute",
          left: SUBS.x,
          top: SUBS_CAPTION_Y,
          fontSize: 13,
          fontWeight: 700,
          color: MUTED,
          letterSpacing: 0.4,
        }}
      >
        subscribers{subs.length > 0 ? ` · ${subs.length}` : ""}
      </div>
      {effectiveSubs.map((sub, i) => {
        const arrived = fanProgress[i] >= 1;
        const ring =
          phase === "fanout" && arrived
            ? interpolate(stepLocalFrame, [arrivalFrame(i), arrivalFrame(i) + 14], [7, 0], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              })
            : 0;
        return (
          <SubscriberRow
            key={`${sub.label}-${i}`}
            sub={sub}
            top={geo.top + i * (geo.rowH + geo.gap)}
            rowH={geo.rowH}
            compact={compact}
            appear={spring({
              frame: frame - i * 4,
              fps,
              config: { damping: 14, stiffness: 120 },
            })}
            ring={ring}
          />
        );
      })}
      {subs.length === 0 && (
        <div
          style={{
            position: "absolute",
            left: SUBS.x,
            top: ROWS_TOP,
            width: SUBS.w,
            height: ROWS_BOTTOM - ROWS_TOP,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 17,
            fontStyle: "italic",
            color: MUTED,
          }}
        >
          (no subscribers)
        </div>
      )}

      {/* The event token. */}
      {showChip && step.event && (
        <EventChip
          text={step.event}
          left={chipPos.left}
          top={chipPos.top}
          appear={chipAppear}
          dim={chipDim}
        />
      )}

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
              ...ellipsis,
            }}
          >
            {step.note}
          </div>
        </div>
      )}
    </div>
  );
};
