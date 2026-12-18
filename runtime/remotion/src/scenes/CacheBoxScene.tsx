import React from "react";
import { activeStep } from "../beats";
import { useCurrentFrame, useVideoConfig, spring, interpolate } from "remotion";
import type {
  Scene,
  CacheBoxEntry,
  CacheBoxOp,
  CacheBoxStep,
  CacheEntryState,
} from "../types";
import { COLORS } from "../types";

const PANEL_W = 920;
const PANEL_H = 475;

const INK = "#1c1c1e";
const MUTED = "#5a5a64";
const MONO = 'Menlo, Monaco, "SF Mono", Consolas, monospace';

// Semantic accents: green = cache-side win, amber = paying the backing store.
const GREEN_EDGE = "#508764";
const GREEN_SOFT_EDGE = "#a9d6b8";
const GREEN_TEXT = "#2f5e41";
const AMBER_EDGE = "#c98a4b";
const AMBER_TEXT = "#9c5a1d";
const RED_TEXT = "#a33d2f";
const CALM_EDGE = "#d6d6dd";
const CALM_BG = "#fbfbf9";

// Geometry: cache column on the left, backing store on the right, an arrow
// channel between them — mirrors the catalog's cache_box sketch.
const BOX_TOP = 104;
const BOX_H = 298;
const BOX_PAD = 12;
const CACHE_BOX = { x: 28, w: 470 };
const STORE_BOX = { x: 610, w: 282 };
const CHANNEL = { x: 506, w: 96, midY: BOX_TOP + BOX_H / 2 };
// Header line + margin above the slot list inside the cache box.
const HEADER_BAND = 27;
const SLOT_GAP = 8;

/** Vertical center of slot `i` when `rowCount` slots fill the cache box —
 * used to aim the flow arrow / hit label at the row the op touches. */
function slotCenterY(i: number, rowCount: number): number {
  const contentTop = BOX_TOP + BOX_PAD + HEADER_BAND;
  const contentH = BOX_H - 2 * BOX_PAD - HEADER_BAND;
  const rowH = (contentH - (rowCount - 1) * SLOT_GAP) / rowCount;
  return contentTop + i * (rowH + SLOT_GAP) + rowH / 2;
}

function stateVisual(state: CacheEntryState): {
  bg: string;
  border: string;
  opacity: number;
} {
  switch (state) {
    case "hit":
      return { bg: COLORS.GREEN, border: GREEN_EDGE, opacity: 1 };
    case "stale":
      return { bg: COLORS.ORANGE, border: AMBER_EDGE, opacity: 1 };
    case "evicted":
      return { bg: "#ffffff", border: CALM_EDGE, opacity: 0.35 };
    case "fresh":
    default:
      return { bg: COLORS.GREEN, border: GREEN_SOFT_EDGE, opacity: 1 };
  }
}

function resultColor(result: NonNullable<CacheBoxOp["result"]>): string {
  return result === "hit" ? GREEN_TEXT : result === "stale" ? RED_TEXT : AMBER_TEXT;
}

function EntryRow({
  entry,
  appear,
  pulse,
}: {
  entry: CacheBoxEntry;
  appear: number;
  pulse: number;
}) {
  const state = entry.state || "fresh";
  const v = stateVisual(state);
  const warnBadge = state === "stale";
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "0 14px",
        backgroundColor: v.bg,
        border: `2px solid ${v.border}`,
        borderRadius: 12,
        boxSizing: "border-box",
        opacity: v.opacity * appear,
        transform: `scale(${0.8 + 0.2 * appear})`,
        boxShadow:
          state === "hit" ? `0 0 0 ${pulse}px rgba(80, 135, 100, 0.25)` : "none",
      }}
    >
      <div
        style={{
          fontFamily: MONO,
          fontSize: 16,
          fontWeight: 700,
          color: INK,
          whiteSpace: "nowrap",
          textDecoration: state === "evicted" ? "line-through" : "none",
        }}
      >
        {entry.key}
      </div>
      <div
        style={{
          flex: 1,
          fontFamily: MONO,
          fontSize: 14,
          color: MUTED,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {entry.value || ""}
      </div>
      {entry.ttl && (
        <div
          style={{
            fontFamily: MONO,
            fontSize: 12,
            fontWeight: 700,
            padding: "3px 9px",
            borderRadius: 9,
            whiteSpace: "nowrap",
            backgroundColor: warnBadge ? COLORS.RED : "#f1f1ef",
            border: `1.5px solid ${warnBadge ? "#dca8a1" : CALM_EDGE}`,
            color: warnBadge ? RED_TEXT : MUTED,
          }}
        >
          {entry.ttl}
        </div>
      )}
    </div>
  );
}

function EmptySlot() {
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        border: "2px dashed #e3e3e8",
        borderRadius: 12,
        boxSizing: "border-box",
      }}
    />
  );
}

/** Horizontal arrow in the channel between cache and store; draws in left-to-
 * right for misses (cache → store) and right-to-left for writes (store → cache). */
function FlowArrow({
  toStore,
  label,
  color,
  textColor,
  progress,
  midY,
}: {
  toStore: boolean;
  label: string;
  color: string;
  textColor: string;
  progress: number;
  midY: number;
}) {
  const headW = 12;
  const lineLen = Math.max(0, (CHANNEL.w - headW) * progress);
  const lineTop = 34;
  return (
    <div
      style={{
        position: "absolute",
        left: CHANNEL.x,
        top: midY - 36,
        width: CHANNEL.w,
        height: 56,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 4,
          textAlign: "center",
          fontFamily: MONO,
          fontSize: 15,
          fontWeight: 700,
          color: textColor,
          opacity: progress,
        }}
      >
        {label}
      </div>
      <div
        style={{
          position: "absolute",
          ...(toStore ? { left: 0 } : { right: 0 }),
          top: lineTop,
          width: lineLen,
          height: 3,
          borderRadius: 2,
          backgroundColor: color,
        }}
      />
      {progress > 0.02 && (
        <div
          style={{
            position: "absolute",
            ...(toStore ? { left: lineLen } : { right: lineLen }),
            top: lineTop + 1.5 - 7,
            width: 0,
            height: 0,
            borderTop: "7px solid transparent",
            borderBottom: "7px solid transparent",
            ...(toStore
              ? { borderLeft: `${headW}px solid ${color}` }
              : { borderRight: `${headW}px solid ${color}` }),
          }}
        />
      )}
    </div>
  );
}

export const CacheBoxScene: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cfg = scene.cache_box;
  const title = cfg?.title || "Cache";
  const storeLabel = cfg?.store || "Backing store";
  const capacity =
    typeof cfg?.capacity === "number" && cfg.capacity > 0 ? cfg.capacity : undefined;
  const steps: CacheBoxStep[] =
    cfg?.steps && cfg.steps.length > 0
      ? cfg.steps
      : [{ entries: [], note: "Supply cache_box.steps in the visual plan." }];

  const { index: stepIdx, localFrame: stepLocalFrame } = activeStep(scene, frame, steps.length);
  const step = steps[stepIdx];
  const op = step.op;

  const entries = step.entries || [];
  const maxRows = capacity ? Math.min(capacity, 5) : 4;
  const visible = entries.slice(0, maxRows);
  const emptySlotCount = capacity ? Math.max(0, maxRows - visible.length) : 0;

  const isHitStep = op?.type === "read" && op.result === "hit";
  const isMissStep =
    op?.type === "read" && (op.result === "miss" || op.result === "stale");
  const isWriteStep = op?.type === "write";

  // Aim the flow indicator at the row the op touches; mid-channel when the
  // key is not in the cache (e.g. a miss against an empty cache).
  const slotCount = visible.length + emptySlotCount;
  const targetIdx = op
    ? visible.findIndex((e) => e.key === op.key)
    : -1;
  const flowY =
    targetIdx >= 0 && slotCount > 0
      ? slotCenterY(targetIdx, slotCount)
      : CHANNEL.midY;

  const headerSpring = spring({ frame, fps, config: { damping: 14, stiffness: 80 } });
  const opAppear = spring({
    frame: stepLocalFrame,
    fps,
    config: { damping: 14, stiffness: 120 },
  });
  const hitAppear = spring({
    frame: stepLocalFrame - 4,
    fps,
    config: { damping: 14, stiffness: 120 },
  });
  const arrowProgress = interpolate(stepLocalFrame, [6, 20], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const noteOpacity = interpolate(stepLocalFrame, [0, 8], [0, 1], {
    extrapolateRight: "clamp",
  });
  // Gentle ring around the hit row — one slow breath, nothing flashy.
  const pulse = 4 + 2.5 * Math.sin(stepLocalFrame / 3);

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

      {/* Current operation, console-line style. */}
      {op && (
        <div
          style={{
            position: "absolute",
            left: 28,
            top: 58,
            display: "flex",
            alignItems: "center",
            padding: "5px 14px",
            backgroundColor: "#ffffff",
            border: "2px solid #c4c4cd",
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
          <span>
            {op.type}(&quot;{op.key}&quot;)
          </span>
          {op.type === "read" && op.result && (
            <span style={{ color: resultColor(op.result), fontWeight: 700 }}>
              &nbsp;→ {op.result}
            </span>
          )}
        </div>
      )}

      {/* Cache box. */}
      <div
        style={{
          position: "absolute",
          left: CACHE_BOX.x,
          top: BOX_TOP,
          width: CACHE_BOX.w,
          height: BOX_H,
          backgroundColor: isHitStep ? "#f3fff7" : CALM_BG,
          border: `2px solid ${isHitStep ? GREEN_EDGE : CALM_EDGE}`,
          borderRadius: 18,
          padding: "12px 14px",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 10,
            marginBottom: 8,
          }}
        >
          <div
            style={{
              fontSize: 16,
              fontWeight: 700,
              color: isHitStep ? GREEN_TEXT : MUTED,
            }}
          >
            Cache
          </div>
          {capacity && (
            <div style={{ fontFamily: MONO, fontSize: 13, color: MUTED }}>
              cap={capacity}
            </div>
          )}
        </div>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {visible.map((entry, i) => (
            <EntryRow
              key={`${entry.key}-${i}`}
              entry={entry}
              appear={spring({
                frame: stepLocalFrame - i * 4,
                fps,
                config: { damping: 14, stiffness: 120 },
              })}
              pulse={pulse}
            />
          ))}
          {Array.from({ length: emptySlotCount }).map((_, i) => (
            <EmptySlot key={`slot-${i}`} />
          ))}
          {visible.length === 0 && emptySlotCount === 0 && (
            <div
              style={{
                flex: 1,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 17,
                fontStyle: "italic",
                color: MUTED,
              }}
            >
              (empty)
            </div>
          )}
        </div>
      </div>

      {/* Backing store — calm; tinted amber only when a miss goes out to it. */}
      <div
        style={{
          position: "absolute",
          left: STORE_BOX.x,
          top: BOX_TOP,
          width: STORE_BOX.w,
          height: BOX_H,
          backgroundColor: isMissStep ? "#fff8ef" : CALM_BG,
          border: `2px solid ${isMissStep ? AMBER_EDGE : CALM_EDGE}`,
          borderRadius: 18,
          padding: "12px 14px",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            fontSize: 16,
            fontWeight: 700,
            color: isMissStep ? AMBER_TEXT : MUTED,
          }}
        >
          Backing store
        </div>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 16,
          }}
        >
          <div style={{ fontSize: 21, fontWeight: 700, color: INK }}>
            {storeLabel}
          </div>
          <div
            style={{
              width: "68%",
              display: "flex",
              flexDirection: "column",
              gap: 7,
            }}
          >
            {[0.95, 0.8, 0.6].map((w, i) => (
              <div
                key={i}
                style={{
                  width: `${w * 100}%`,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: "#ebebe7",
                }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Flow between the boxes. */}
      {isMissStep && (
        <FlowArrow
          toStore
          label={op?.result === "stale" ? "stale" : "miss"}
          color={AMBER_EDGE}
          textColor={AMBER_TEXT}
          progress={arrowProgress}
          midY={flowY}
        />
      )}
      {isWriteStep && (
        <FlowArrow
          toStore={false}
          label="write"
          color={GREEN_EDGE}
          textColor={GREEN_TEXT}
          progress={arrowProgress}
          midY={flowY}
        />
      )}
      {isHitStep && (
        <div
          style={{
            position: "absolute",
            left: CHANNEL.x,
            top: flowY - 18,
            width: CHANNEL.w,
            display: "flex",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              padding: "5px 14px",
              backgroundColor: COLORS.GREEN,
              border: `2px solid ${GREEN_EDGE}`,
              borderRadius: 10,
              fontFamily: MONO,
              fontSize: 15,
              fontWeight: 700,
              color: GREEN_TEXT,
              opacity: hitAppear,
              transform: `scale(${0.8 + 0.2 * hitAppear})`,
            }}
          >
            hit
          </div>
        </div>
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
