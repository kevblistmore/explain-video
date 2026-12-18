import React from "react";
import { useCurrentFrame, useVideoConfig, spring, interpolate } from "remotion";
import type { Scene, RetryAttempt, RetryAttemptResult } from "../types";
import { COLORS } from "../types";

const PANEL_W = 920;
const PANEL_H = 475;

const INK = "#1c1c1e";
const MUTED = "#5a5a64";
const MONO = 'Menlo, Monaco, "SF Mono", Consolas, monospace';

// Semantic accents, matching the sibling scenes: green = success,
// red = failure, amber = backing off / pushed back.
const GREEN_EDGE = "#508764";
const GREEN_TEXT = "#2f5e41";
const AMBER_EDGE = "#c98a4b";
const AMBER_TEXT = "#9c5a1d";
const RED_EDGE = "#c4604f";
const RED_TEXT = "#a33d2f";
const CALM_EDGE = "#c4c4cd";
const SOFT_EDGE = "#d6d6dd";

// Geometry: header band on top, the ladder in the middle, note strip below.
const LADDER_TOP = 96;
const LADDER_H = 308; // bottom edge 404, clear of the note strip at 418
const ROW_X = 28;
const ROW_RIGHT = 892;
const BADGE_COL_W = 168; // "attempt N" pills, left column
const RESULT_COL_W = 112; // ok / fail / timeout pills, right-aligned zone
const CONN_X0 = ROW_X + BADGE_COL_W + 8; // connector start (204)
const CONN_X1 = ROW_RIGHT - RESULT_COL_W - 8; // connector end (772)
const CONN_HEAD_W = 11;
const SPINE_X = 47; // vertical rail running through the attempt badges

// Backoff bars share a left edge on the spine; each successive bar is ×1.8
// wider than the previous — the growing width IS the exponential lesson.
const BACKOFF_X = SPINE_X - 1;
const BACKOFF_BASE_W = 120;
const BACKOFF_GROWTH = 1.8;
const BACKOFF_MAX_W = 420;

function resultVisual(result: RetryAttemptResult): {
  bg: string;
  border: string;
  text: string;
  label: string;
} {
  switch (result) {
    case "ok":
      return { bg: COLORS.GREEN, border: GREEN_EDGE, text: GREEN_TEXT, label: "✓ ok" };
    case "timeout":
      return { bg: COLORS.ORANGE, border: AMBER_EDGE, text: AMBER_TEXT, label: "timeout" };
    case "gave_up":
      // Outline-only: the call is over, nothing came back to fill the pill.
      return { bg: "#ffffff", border: RED_EDGE, text: RED_TEXT, label: "gave up" };
    case "fail":
    default:
      return { bg: COLORS.RED, border: RED_EDGE, text: RED_TEXT, label: "✕ fail" };
  }
}

type AttemptRow = {
  kind: "attempt";
  attempt: RetryAttempt;
  attemptIdx: number;
  beat: number;
  y: number;
  h: number;
};

type BackoffRow = {
  kind: "backoff";
  label: string;
  backoffIdx: number;
  beat: number;
  y: number;
  h: number;
};

type LadderRow = AttemptRow | BackoffRow;

export const RetryLadderScene: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cfg = scene.retry_ladder;
  const title = cfg?.title || "Retry ladder";
  const attempts: RetryAttempt[] = cfg?.attempts || [];

  // ----- Row layout -------------------------------------------------------
  // Attempt rungs get more height than backoff rows (weight 1.6 : 1.0); caps
  // keep a sparse ladder from ballooning, and the whole block centers
  // vertically so 1-2 attempts sit mid-panel instead of hugging the top.
  const backoffCount = attempts.filter(
    (a, i) => a.backoff && i < attempts.length - 1,
  ).length;
  const weightSum = Math.max(0.001, 1.6 * attempts.length + backoffCount);
  const unit = LADDER_H / weightSum;
  const attemptH = Math.min(86, 1.6 * unit);
  const backoffH = Math.min(52, unit);

  const rows: LadderRow[] = [];
  let beatCounter = 0;
  let backoffCounter = 0;
  attempts.forEach((attempt, i) => {
    rows.push({ kind: "attempt", attempt, attemptIdx: i, beat: beatCounter++, y: 0, h: attemptH });
    // Per contract, a backoff renders between this attempt and the NEXT one —
    // a trailing backoff on the final attempt has no "next" and is skipped.
    if (attempt.backoff && i < attempts.length - 1) {
      rows.push({
        kind: "backoff",
        label: attempt.backoff,
        backoffIdx: backoffCounter++,
        beat: beatCounter++,
        y: 0,
        h: backoffH,
      });
    }
  });
  const totalH = rows.reduce((s, r) => s + r.h, 0);
  let cursorY = LADDER_TOP + Math.max(0, (LADDER_H - totalH) / 2);
  let spineTop = 0;
  let spineBottom = 0;
  for (const r of rows) {
    r.y = cursorY;
    cursorY += r.h;
    if (r.kind === "attempt") {
      if (spineTop === 0) spineTop = r.y + r.h / 2;
      spineBottom = r.y + r.h / 2;
    }
  }

  // ----- Reveal timeline --------------------------------------------------
  // Continuous reveal, top to bottom (like interleave_lanes): every rung and
  // every backoff bar is one beat; beats split the first ~85% of the scene
  // evenly and the remainder is a hold with everything on screen.
  const totalBeats = Math.max(1, beatCounter);
  const sweepFrames = Math.max(1, scene.durationInFrames * 0.85);
  const framesPerBeat = sweepFrames / totalBeats;
  const beatFrame = (beat: number) => beat * framesPerBeat;

  // Top-right ticker: how many attempts have fired so far.
  let revealedAttempts = 0;
  for (const r of rows) {
    if (r.kind === "attempt" && frame >= beatFrame(r.beat)) revealedAttempts++;
  }
  revealedAttempts = Math.min(attempts.length, Math.max(1, revealedAttempts));

  // Note strip narrates the LATEST revealed attempt that carries a note.
  let activeNote: { beat: number; note: string } | null = null;
  for (const r of rows) {
    if (r.kind !== "attempt" || !r.attempt.note) continue;
    if (frame >= beatFrame(r.beat)) activeNote = { beat: r.beat, note: r.attempt.note };
  }
  const noteOpacity = activeNote
    ? interpolate(frame - beatFrame(activeNote.beat), [2, 10], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 0;

  const headerSpring = spring({ frame, fps, config: { damping: 14, stiffness: 80 } });
  const chipsIn = spring({
    frame: frame - 3,
    fps,
    config: { damping: 14, stiffness: 100 },
  });

  // Dense sizing kicks in when many attempts squeeze the rows.
  const densePill = attemptH < 40;
  const pillH = densePill ? 24 : 32;
  const badgeFont = densePill ? 12 : 15;
  const detailFont = densePill ? 12 : 15;
  const resultFont = densePill ? 13 : 16;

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
      {attempts.length > 0 && (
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
          attempt {revealedAttempts}/{attempts.length}
        </div>
      )}

      {/* Target + policy chips under the title. */}
      {(cfg?.target || cfg?.policy) && (
        <div
          style={{
            position: "absolute",
            left: 28,
            top: 57,
            display: "flex",
            alignItems: "center",
            gap: 10,
            opacity: chipsIn,
          }}
        >
          {cfg?.target && (
            <div
              style={{
                height: 28,
                lineHeight: "24px",
                padding: "0 12px",
                backgroundColor: "#ffffff",
                border: `2px solid ${CALM_EDGE}`,
                borderRadius: 10,
                boxSizing: "border-box",
                fontFamily: MONO,
                fontSize: 14,
                color: INK,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                maxWidth: 330,
              }}
            >
              {cfg.target}
            </div>
          )}
          {cfg?.policy && (
            <div
              style={{
                height: 28,
                lineHeight: "25px",
                padding: "0 12px",
                backgroundColor: "#f6f6f3",
                border: "1.5px solid #e3e3e8",
                borderRadius: 10,
                boxSizing: "border-box",
                fontFamily: MONO,
                fontSize: 14,
                color: MUTED,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                maxWidth: 480,
              }}
            >
              {cfg.policy}
            </div>
          )}
        </div>
      )}

      {attempts.length === 0 && (
        <div
          style={{
            position: "absolute",
            left: ROW_X,
            top: LADDER_TOP,
            width: ROW_RIGHT - ROW_X,
            height: LADDER_H,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 17,
            fontStyle: "italic",
            color: MUTED,
          }}
        >
          Supply retry_ladder.attempts in the visual plan.
        </div>
      )}

      {/* Vertical rail tying the rungs into one storyline. */}
      {attempts.length > 1 && (
        <div
          style={{
            position: "absolute",
            left: SPINE_X - 1,
            top: spineTop,
            width: 2,
            height: Math.max(0, spineBottom - spineTop),
            backgroundColor: "#e8e8ec",
          }}
        />
      )}

      {rows.map((row) => {
        const local = frame - beatFrame(row.beat);

        if (row.kind === "backoff") {
          const grow = spring({
            frame: local,
            fps,
            config: { damping: 14, stiffness: 100 },
          });
          if (grow <= 0.001) return null;
          const fullW = Math.min(
            BACKOFF_MAX_W,
            BACKOFF_BASE_W * Math.pow(BACKOFF_GROWTH, row.backoffIdx),
          );
          const barW = Math.max(0, fullW * grow);
          const barH = Math.max(14, Math.min(28, row.h - 8));
          const labelOpacity = interpolate(local, [6, 14], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          return (
            <div
              key={`backoff-${row.backoffIdx}`}
              style={{
                position: "absolute",
                left: BACKOFF_X,
                top: row.y + row.h / 2 - barH / 2,
                width: barW,
                height: barH,
                backgroundColor: COLORS.ORANGE,
                border: `2px solid ${AMBER_EDGE}`,
                borderRadius: 8,
                boxSizing: "border-box",
                overflow: "hidden",
                display: "flex",
                alignItems: "center",
              }}
            >
              <div
                style={{
                  paddingLeft: 10,
                  fontFamily: MONO,
                  fontSize: barH < 22 ? 11 : 13,
                  fontWeight: 700,
                  color: AMBER_TEXT,
                  whiteSpace: "nowrap",
                  opacity: labelOpacity,
                }}
              >
                {row.label}
              </div>
            </div>
          );
        }

        // ----- Attempt rung -----
        const centerY = row.y + row.h / 2;
        const badgeIn = spring({
          frame: local,
          fps,
          config: { damping: 14, stiffness: 110 },
        });
        if (badgeIn <= 0.001) return null;
        const detailIn = spring({
          frame: local - 6,
          fps,
          config: { damping: 14, stiffness: 120 },
        });
        const isFinalOk =
          row.attemptIdx === attempts.length - 1 && row.attempt.result === "ok";
        // The successful landing gets a touch more snap + a brief green ring.
        const resultIn = spring({
          frame: local - 10,
          fps,
          config: isFinalOk
            ? { damping: 12, stiffness: 150 }
            : { damping: 14, stiffness: 120 },
        });
        const ring = isFinalOk
          ? interpolate(local - 10, [0, 8, 36], [0, 9, 0], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            })
          : 0;
        const connProgress = interpolate(local, [3, 16], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });
        const lineLen = Math.max(0, (CONN_X1 - CONN_X0 - CONN_HEAD_W) * connProgress);
        const v = resultVisual(row.attempt.result);
        const label = row.attempt.label || `attempt ${row.attemptIdx + 1}`;

        return (
          <React.Fragment key={`attempt-${row.attemptIdx}`}>
            {/* Connector: the call going out toward its result. */}
            <div
              style={{
                position: "absolute",
                left: CONN_X0,
                top: centerY - 1.5,
                width: lineLen,
                height: 3,
                borderRadius: 2,
                backgroundColor: "#cfcfd8",
              }}
            />
            {connProgress > 0.02 && (
              <div
                style={{
                  position: "absolute",
                  left: CONN_X0 + lineLen,
                  top: centerY - 7,
                  width: 0,
                  height: 0,
                  borderTop: "7px solid transparent",
                  borderBottom: "7px solid transparent",
                  borderLeft: `${CONN_HEAD_W}px solid #cfcfd8`,
                }}
              />
            )}

            {/* Attempt badge. */}
            <div
              style={{
                position: "absolute",
                left: ROW_X,
                top: centerY - pillH / 2,
                height: pillH,
                lineHeight: `${pillH - 4}px`,
                maxWidth: BADGE_COL_W,
                padding: "0 12px",
                backgroundColor: "#ffffff",
                border: `2px solid ${CALM_EDGE}`,
                borderRadius: 11,
                boxSizing: "border-box",
                fontFamily: MONO,
                fontSize: badgeFont,
                fontWeight: 700,
                color: INK,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                opacity: badgeIn,
                transform: `scale(${0.8 + 0.2 * badgeIn})`,
                transformOrigin: "left center",
              }}
            >
              {label}
            </div>

            {/* Detail chip riding the connector. */}
            {row.attempt.detail && detailIn > 0.001 && (
              <div
                style={{
                  position: "absolute",
                  left: CONN_X0,
                  top: centerY - pillH / 2,
                  width: CONN_X1 - CONN_X0,
                  height: pillH,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <div
                  style={{
                    height: pillH,
                    lineHeight: `${pillH - 4}px`,
                    maxWidth: CONN_X1 - CONN_X0 - 48,
                    padding: "0 12px",
                    backgroundColor: "#ffffff",
                    border: `2px solid ${SOFT_EDGE}`,
                    borderRadius: 11,
                    boxSizing: "border-box",
                    fontFamily: MONO,
                    fontSize: detailFont,
                    color: INK,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    opacity: detailIn,
                    transform: `scale(${0.8 + 0.2 * detailIn})`,
                  }}
                >
                  {row.attempt.detail}
                </div>
              </div>
            )}

            {/* Result badge in the right-aligned result zone. */}
            {resultIn > 0.001 && (
              <div
                style={{
                  position: "absolute",
                  left: ROW_RIGHT - RESULT_COL_W,
                  top: centerY - pillH / 2,
                  width: RESULT_COL_W,
                  height: pillH,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <div
                  style={{
                    height: pillH,
                    lineHeight: `${pillH - 4}px`,
                    padding: "0 13px",
                    backgroundColor: v.bg,
                    border: `2px solid ${v.border}`,
                    borderRadius: 11,
                    boxSizing: "border-box",
                    fontFamily: MONO,
                    fontSize: resultFont,
                    fontWeight: 700,
                    color: v.text,
                    whiteSpace: "nowrap",
                    opacity: resultIn,
                    transform: `scale(${0.8 + 0.2 * resultIn})`,
                    boxShadow:
                      ring > 0.2
                        ? `0 0 0 ${ring}px rgba(80, 135, 100, 0.28)`
                        : "none",
                  }}
                >
                  {v.label}
                </div>
              </div>
            )}
          </React.Fragment>
        );
      })}

      {/* Note strip — narrates the latest revealed attempt. */}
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
