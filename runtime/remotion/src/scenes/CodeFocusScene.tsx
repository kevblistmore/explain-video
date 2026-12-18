import React from "react";
import { useCurrentFrame, useVideoConfig, spring } from "remotion";
import type { Scene } from "../types";
import { avatarColor, monogram } from "../types";
import { activeStep } from "../beats";

const PANEL_W = 920;
const PANEL_H = 475;

function Avatar({ initials, color, size }: { initials: string; color: string; size: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        backgroundColor: color,
        color: "#fff",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif',
        fontSize: size * 0.42,
        fontWeight: 700,
        flexShrink: 0,
        boxSizing: "border-box",
      }}
    >
      {initials}
    </div>
  );
}

export const CodeFocusScene: React.FC<{ scene: Scene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const code = scene.code || "// no code provided";
  const lines = code.split("\n");

  const focusLines = Array.isArray(scene.focusLines) && scene.focusLines.length > 0 &&
    scene.focusLines.length === scene.beats?.length &&
    scene.focusLines.every((line) => Number.isInteger(line) && line >= 0 && line <= lines.length)
    ? scene.focusLines
    : undefined;
  const { index } = activeStep(scene, frame, focusLines?.length ?? lines.length);
  const activeIdx = focusLines ? focusLines[index] - 1 : index;

  // Cast = the real authors of this code (git blame). Drawn as avatar
  // characters; the lead author colours the per-line gutter tags.
  const cast = scene.cast || [];
  const colorByName: Record<string, string> = {};
  const initialsByName: Record<string, string> = {};
  cast.forEach((m) => {
    colorByName[m.name] = avatarColor(m.color);
    initialsByName[m.name] = m.initials || monogram(m.name);
  });
  const codeAuthors = scene.codeAuthors;
  const hasGutter = Array.isArray(codeAuthors) && codeAuthors.length > 0;

  const castIn = spring({ frame: frame - 6, fps, config: { damping: 14, stiffness: 90 } });

  return (
    <div
      style={{
        width: PANEL_W,
        height: PANEL_H,
        backgroundColor: "#f4f4f7",
        border: "2px solid #c0c0c8",
        borderRadius: 22,
        padding: 26,
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          fontSize: 22,
          fontWeight: 700,
          color: "#5a5a64",
          marginBottom: 16,
          fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif',
        }}
      >
        Code focus
      </div>

      <div
        style={{
          fontFamily: 'Menlo, Monaco, "SF Mono", Consolas, monospace',
          fontSize: 22,
          lineHeight: 1.6,
          color: "#2a2a30",
          flex: 1,
        }}
      >
        {lines.map((line, i) => {
          const author = hasGutter ? codeAuthors![i] : undefined;
          return (
            <div
              key={i}
              style={{
                position: "relative",
                backgroundColor: i === activeIdx ? "#fff8cd" : "transparent",
                borderRadius: 8,
                padding: "2px 10px",
                paddingRight: hasGutter ? 44 : 10,
                margin: "0 -10px",
                whiteSpace: "pre",
                transition: focusLines ? "none" : "background-color 200ms",
              }}
            >
              {line || " "}
              {author && colorByName[author] && (
                <span
                  style={{
                    position: "absolute",
                    right: 8,
                    top: "50%",
                    transform: "translateY(-50%)",
                  }}
                >
                  <Avatar
                    initials={initialsByName[author] || monogram(author)}
                    color={colorByName[author]}
                    size={24}
                  />
                </span>
              )}
            </div>
          );
        })}
      </div>

      {cast.length > 0 && (
        <div
          style={{
            marginTop: 14,
            paddingTop: 14,
            borderTop: "1px solid #d9d9e0",
            display: "flex",
            alignItems: "center",
            gap: 18,
            opacity: castIn,
            transform: `translateY(${(1 - castIn) * 8}px)`,
          }}
        >
          <div style={{ fontSize: 16, color: "#7e7e87", fontFamily: '-apple-system, system-ui, sans-serif' }}>
            Written by
          </div>
          {cast.map((m, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <Avatar
                initials={m.initials || monogram(m.name)}
                color={avatarColor(m.color)}
                size={34}
              />
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ fontSize: 17, fontWeight: 700, color: "#1c1c1e", fontFamily: '-apple-system, system-ui, sans-serif' }}>
                  {m.name}
                </div>
                {typeof m.lines === "number" && (
                  <div style={{ fontSize: 13, color: "#7e7e87", fontFamily: '-apple-system, system-ui, sans-serif' }}>
                    {m.lines} {m.lines === 1 ? "line" : "lines"}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
