import React from "react";
import { useCurrentFrame, useVideoConfig, spring, interpolate } from "remotion";
import type {
  Scene,
  InterleaveLane,
  LaneOp,
  LaneOpKind,
  SharedSnapshot,
} from "../types";
import { COLORS } from "../types";

const PANEL_W = 920;
const PANEL_H = 475;

const INK = "#1c1c1e";
const MUTED = "#5a5a64";
const MONO = 'Menlo, Monaco, "SF Mono", Consolas, monospace';

// Semantic accents: blue = reads, amber = writes, neutral = compute.
const BLUE_EDGE = "#5d7fa8";
const AMBER_EDGE = "#c98a4b";
const CALM_EDGE = "#c4c4cd";

// Geometry: lane-name column on the left, the time plot to its right.
// Rows span the full panel width so labels sit on their band.
const ROW_X = 28;
const ROW_RIGHT = 892;
const LABEL_W = 142;
const LANE_X = ROW_X + 150; // 178 — plot area starts after the label column
const LANE_W = ROW_RIGHT - LANE_X; // 714
const LANES_TOP = 66;
// Ticks are inset so a max-width tile centered on the first/last tick still
// stays inside the plot area.
const MAX_TILE_W = 174;
const TICK_PAD = MAX_TILE_W / 2 + 4;

function kindVisual(kind: LaneOpKind | undefined): { bg: string; border: string } {
  switch (kind) {
    case "read":
      return { bg: COLORS.BLUE, border: BLUE_EDGE };
    case "write":
      return { bg: COLORS.ORANGE, border: AMBER_EDGE };
    case "compute":
    default:
      return { bg: COLORS.CARD, border: CALM_EDGE };
  }
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export const InterleaveLanesScene: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cfg = scene.interleave_lanes;
  const title = cfg?.title || "Interleaved lanes";
  const lanes: InterleaveLane[] = (cfg?.lanes || []).slice(0, 4);
  const shared = cfg?.shared;
  const snapshots: SharedSnapshot[] = (shared?.snapshots || [])
    .slice()
    .sort((a, b) => a.t - b.t);
  const hasShared = !!shared && snapshots.length > 0;

  // Time axis length. Default covers every op AND every snapshot, so nothing
  // configured can fall off the right edge of the sweep.
  let maxEventT = -1;
  for (const lane of lanes) {
    for (const op of lane.ops || []) maxEventT = Math.max(maxEventT, op.t);
  }
  for (const s of snapshots) maxEventT = Math.max(maxEventT, s.t);
  const maxT =
    typeof cfg?.maxT === "number" && cfg.maxT > 0
      ? cfg.maxT
      : maxEventT >= 0
        ? maxEventT + 1
        : 1;

  // Continuous sweep: T runs 0..maxT over the first 90% of the scene, then
  // holds with everything revealed for the final stretch.
  const sweepFrames = Math.max(1, scene.durationInFrames * 0.9);
  const T = Math.min(maxT, (frame / sweepFrames) * maxT);
  const revealFrameOf = (t: number) => (t / maxT) * sweepFrames;

  // Tick i sits at the same x on every lane — vertical alignment across lanes
  // IS the interleaving moment, so x depends on t only.
  const tickSpacing = maxT > 1 ? (LANE_W - 2 * TICK_PAD) / (maxT - 1) : LANE_W / 2;
  const tickX = (t: number) =>
    maxT > 1 ? LANE_X + TICK_PAD + t * tickSpacing : LANE_X + LANE_W / 2;

  // Lanes claim the ticker's row when there is no shared-state ticker.
  const baselineY = hasShared ? 336 : 384;
  const laneCount = Math.max(1, lanes.length);
  const bandH = (baselineY - LANES_TOP) / laneCount;
  const tickerTop = 362;

  // Per-lane tile width cap: never wider than the gap to the nearest same-lane
  // neighbor, so dense lanes cannot overlap their own tiles.
  const laneTileW = lanes.map((lane) => {
    const ts = (lane.ops || []).map((o) => o.t).sort((a, b) => a - b);
    let minGap = Infinity;
    for (let i = 1; i < ts.length; i++) minGap = Math.min(minGap, ts[i] - ts[i - 1]);
    if (!isFinite(minGap)) return MAX_TILE_W;
    return Math.max(70, Math.min(MAX_TILE_W, minGap * tickSpacing - 10));
  });

  // Note strip shows the LATEST revealed op that carries a note; ties at the
  // same t resolve to the later lane in lane order. Plain loops (not forEach)
  // so TS control-flow tracks the accumulator assignment.
  let activeNote: { t: number; laneIdx: number; note: string } | null = null;
  for (let laneIdx = 0; laneIdx < lanes.length; laneIdx++) {
    for (const op of lanes[laneIdx].ops || []) {
      if (!op.note || T < op.t) continue;
      if (
        !activeNote ||
        op.t > activeNote.t ||
        (op.t === activeNote.t && laneIdx >= activeNote.laneIdx)
      ) {
        activeNote = { t: op.t, laneIdx, note: op.note };
      }
    }
  }
  const noteOpacity = activeNote
    ? interpolate(frame - revealFrameOf(activeNote.t), [0, 8], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 0;

  // Shared ticker: latest snapshot whose t has been swept past.
  let currentSnap: SharedSnapshot | null = null;
  for (const s of snapshots) if (s.t <= T) currentSnap = s;
  const changeLocal = currentSnap ? frame - revealFrameOf(currentSnap.t) : 0;
  // Brief outline pulse + pop when the value flips — amber, the write accent.
  const chipPop = spring({
    frame: changeLocal,
    fps,
    config: { damping: 14, stiffness: 120 },
  });
  const ring = interpolate(changeLocal, [0, 6, 24], [0, 7, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // "Now" cursor sweeps the plot with T; past the last tick it glides to the
  // right edge and rests there through the hold.
  const cursorX = Math.min(
    LANE_X + LANE_W - 2,
    maxT > 1 ? tickX(0) + T * tickSpacing : tickX(0) + (T / maxT) * (LANE_W / 2),
  );

  const headerSpring = spring({ frame, fps, config: { damping: 14, stiffness: 80 } });
  const hasOps = lanes.some((lane) => (lane.ops || []).length > 0);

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
          fontFamily: MONO,
          fontSize: 16,
          color: MUTED,
        }}
      >
        t = {Math.min(Math.floor(T), maxT - 1)}
      </div>

      {lanes.length === 0 && (
        <div
          style={{
            position: "absolute",
            left: ROW_X,
            top: LANES_TOP,
            width: ROW_RIGHT - ROW_X,
            height: baselineY - LANES_TOP,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 17,
            fontStyle: "italic",
            color: MUTED,
          }}
        >
          Supply interleave_lanes.lanes in the visual plan.
        </div>
      )}

      {/* Lane bands — alternating ultra-light fills separate the rows. */}
      {lanes.map((lane, i) => (
        <div
          key={`band-${i}`}
          style={{
            position: "absolute",
            left: ROW_X,
            top: LANES_TOP + i * bandH,
            width: ROW_RIGHT - ROW_X,
            height: bandH,
            backgroundColor: i % 2 === 1 ? "#f5f5f0" : "transparent",
            borderRadius: 10,
          }}
        />
      ))}

      {/* Tick gridlines + axis. */}
      {lanes.length > 0 &&
        Array.from({ length: maxT }).map((_, t) => (
          <div
            key={`grid-${t}`}
            style={{
              position: "absolute",
              left: tickX(t) - 0.5,
              top: LANES_TOP + 4,
              width: 1,
              height: baselineY - LANES_TOP - 4,
              backgroundColor: "#e8e8ec",
            }}
          />
        ))}
      {lanes.length > 0 && (
        <div
          style={{
            position: "absolute",
            left: LANE_X,
            top: baselineY,
            width: LANE_W,
            height: 1,
            backgroundColor: "#d2d2da",
          }}
        />
      )}
      {lanes.length > 0 &&
        Array.from({ length: maxT }).map((_, t) => (
          <div
            key={`tick-${t}`}
            style={{
              position: "absolute",
              left: tickX(t) - 24,
              top: baselineY + 6,
              width: 48,
              textAlign: "center",
              fontFamily: MONO,
              fontSize: 12,
              color: MUTED,
            }}
          >
            t{t}
          </div>
        ))}
      {lanes.length > 0 && (
        <div
          style={{
            position: "absolute",
            left: ROW_RIGHT - 70,
            top: baselineY + 6,
            width: 70,
            textAlign: "right",
            fontFamily: MONO,
            fontSize: 12,
            color: MUTED,
          }}
        >
          → time
        </div>
      )}

      {/* "Now" cursor — subtle vertical sweep marking T. */}
      {lanes.length > 0 && hasOps && (
        <div
          style={{
            position: "absolute",
            left: cursorX - 1,
            top: LANES_TOP + 2,
            width: 2,
            height: baselineY - LANES_TOP - 4,
            backgroundColor: "#c3c3ce",
            borderRadius: 1,
            opacity: 0.85,
          }}
        />
      )}

      {/* Lane name labels. */}
      {lanes.map((lane, i) => (
        <div
          key={`label-${i}`}
          style={{
            position: "absolute",
            left: ROW_X + 12,
            top: LANES_TOP + i * bandH,
            width: LABEL_W,
            height: bandH,
            display: "flex",
            alignItems: "center",
            fontSize: 16,
            fontWeight: 700,
            lineHeight: 1.15,
            color: MUTED,
          }}
        >
          {lane.name}
        </div>
      ))}

      {/* Op tiles — revealed as the sweep reaches their tick; tiles sharing a
          tick land on exactly the same x across lanes. */}
      {lanes.map((lane, laneIdx) =>
        (lane.ops || []).map((op: LaneOp, j) => {
          const appear = spring({
            frame: frame - revealFrameOf(op.t),
            fps,
            config: { damping: 14, stiffness: 110 },
          });
          if (appear <= 0.001) return null;
          const v = kindVisual(op.kind);
          const w = laneTileW[laneIdx];
          return (
            <div
              key={`op-${laneIdx}-${j}`}
              style={{
                position: "absolute",
                left: tickX(op.t) - w / 2,
                top: LANES_TOP + laneIdx * bandH + 3,
                width: w,
                height: bandH - 6,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  maxWidth: "100%",
                  padding: "6px 8px",
                  backgroundColor: v.bg,
                  border: `2px solid ${v.border}`,
                  borderRadius: 11,
                  fontFamily: MONO,
                  fontSize: 15,
                  lineHeight: 1.25,
                  color: INK,
                  textAlign: "center",
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                  wordBreak: "break-word",
                  boxSizing: "border-box",
                  opacity: appear,
                  transform: `scale(${0.8 + 0.2 * appear})`,
                }}
              >
                {op.label}
              </div>
            </div>
          );
        }),
      )}

      {/* Shared-state ticker pinned under the lanes. */}
      {hasShared && (
        <div
          style={{
            position: "absolute",
            left: ROW_X,
            top: tickerTop,
            width: ROW_RIGHT - ROW_X,
            height: 40,
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "0 14px",
            backgroundColor: "#fbfbf9",
            border: "1.5px solid #e3e3e8",
            borderRadius: 12,
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              fontFamily: MONO,
              fontSize: 15,
              fontWeight: 700,
              color: MUTED,
              whiteSpace: "nowrap",
            }}
          >
            {shared!.name}:
          </div>
          {currentSnap ? (
            <div
              style={{
                padding: "3px 12px",
                backgroundColor: "#ffffff",
                border: `2px solid ${CALM_EDGE}`,
                borderRadius: 10,
                fontFamily: MONO,
                fontSize: 15,
                color: INK,
                whiteSpace: "nowrap",
                opacity: chipPop,
                transform: `scale(${0.88 + 0.12 * chipPop})`,
                transformOrigin: "left center",
                boxShadow: ring > 0.2 ? `0 0 0 ${ring}px rgba(201, 138, 75, 0.35)` : "none",
              }}
            >
              {truncate(currentSnap.value, 40)}
            </div>
          ) : (
            <div
              style={{
                fontFamily: MONO,
                fontSize: 15,
                color: MUTED,
                opacity: 0.6,
              }}
            >
              —
            </div>
          )}
        </div>
      )}

      {/* Note strip — narrates the latest revealed op. */}
      {activeNote && (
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
              fontSize: activeNote.note.length > 72 ? 17 : 20,
              color: INK,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {activeNote.note}
          </div>
        </div>
      )}
    </div>
  );
};
