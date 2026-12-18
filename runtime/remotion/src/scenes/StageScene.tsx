import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { beatBoundaries } from "../beats";
import { stageValueAt } from "../stage";
import type { StageNode, StageSymbols } from "../stage";
import type { Scene } from "../types";

const WIDTH = 1920;
const HEIGHT = 1080;
const FONTS = {
  sans: '"Helvetica Neue", Arial, sans-serif',
  mono: 'Menlo, "Courier New", monospace',
  serif: 'Georgia, "Times New Roman", serif',
};
const EMPTY_SYMBOLS: StageSymbols = {};
const HEX = /^#[0-9a-fA-F]{6}$/;
const PATH = /^\s*[Mm][MmLlHhVvCcSsQqTtAaZzEe0-9.,+\-\s]*$/;

function stagePaint(value: string | undefined, fallback: string): string {
  if (value === undefined) return fallback;
  if (value !== "none" && !HEX.test(value)) throw new Error(`Invalid stage color: ${value}`);
  return value;
}

function renderLayers(
  layers: StageNode[],
  symbols: StageSymbols,
  boundaries: number[],
  frame: number,
): React.ReactNode[] {
  let expanded = 0;
  const render = (node: StageNode, index: number, chain: string[]): React.ReactNode => {
    if (++expanded > 5000) throw new Error("Stage exceeds 5000 expanded nodes");
    if (chain.length && node.frames !== undefined) throw new Error("Stage symbols must be static");
    const x = stageValueAt(node, "x", 0, boundaries, frame);
    const y = stageValueAt(node, "y", 0, boundaries, frame);
    const scale = stageValueAt(node, "scale", 1, boundaries, frame);
    const rotate = stageValueAt(node, "rotate", 0, boundaries, frame);
    const opacity = stageValueAt(node, "opacity", 1, boundaries, frame);
    let content: React.ReactNode;

    if (node.kind === "group") {
      content = node.children.map((child, i) => render(child, i, chain));
    } else if (node.kind === "use") {
      if (chain.includes(node.name)) throw new Error(`Circular stage symbol: ${node.name}`);
      if (!Object.prototype.hasOwnProperty.call(symbols, node.name)) {
        throw new Error(`Unknown stage symbol: ${node.name}`);
      }
      const nextChain = [...chain, node.name];
      content = symbols[node.name].map((child, i) => render(child, i, nextChain));
    } else if (node.kind === "text") {
      content = (
        <text
          fill={stagePaint(node.fill, "#ffffff")}
          fontFamily={FONTS[node.font ?? "sans"]}
          fontSize={node.size ?? 42}
          fontWeight={node.weight ?? 600}
          letterSpacing={node.tracking ?? 0}
          textAnchor={node.anchor ?? "start"}
          xmlSpace="preserve"
        >
          {node.text}
        </text>
      );
    } else {
      const paint = {
        fill: stagePaint(node.fill, node.kind === "path" ? "none" : "#ffffff"),
        stroke: stagePaint(node.stroke, "none"),
        strokeWidth: node.sw ?? 1,
        strokeLinecap: "round" as const,
        strokeLinejoin: "round" as const,
      };
      switch (node.kind) {
        case "rect":
          content = <rect width={node.w} height={node.h} rx={node.radius ?? 0} {...paint} />;
          break;
        case "circle":
          content = <circle r={node.r} {...paint} />;
          break;
        case "path": {
          if (!PATH.test(node.d)) throw new Error("Invalid stage path data");
          const draw = stageValueAt(node, "draw", 1, boundaries, frame);
          content = (
            <path
              {...paint}
              d={node.d}
              pathLength={1}
              stroke={draw === 0 ? "none" : paint.stroke}
              strokeDasharray={draw < 1 ? "1 1" : undefined}
              strokeDashoffset={draw < 1 ? 1 - draw : undefined}
            />
          );
          break;
        }
        default:
          throw new Error("Unknown stage node kind");
      }
    }

    return (
      <g key={index} transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`} opacity={opacity}>
        {content}
      </g>
    );
  };
  return layers.map((node, i) => render(node, i, []));
}

export function StageScene({
  scene,
  symbols = EMPTY_SYMBOLS,
  totalFrames,
}: {
  scene: Scene;
  symbols?: StageSymbols;
  totalFrames: number;
}) {
  const frame = useCurrentFrame();
  const { beats, stage } = scene;
  if (!stage || !beats?.length) throw new Error("Stage scene requires artwork and narration beats");
  if (!HEX.test(stage.background)) throw new Error("Invalid stage background color");
  const boundaries = beatBoundaries(scene, beats.length);
  const nextBeat = boundaries.findIndex((start) => frame < start);
  const beatIndex = nextBeat === -1 ? beats.length - 1 : Math.max(0, nextBeat - 1);
  const progress = totalFrames > 1 ? Math.min(1, (scene.startFrame + frame) / (totalFrames - 1)) : 1;

  return (
    <AbsoluteFill>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT}>
        <rect width={WIDTH} height={HEIGHT} fill={stage.background} />
        {renderLayers(stage.layers, symbols, boundaries, frame)}
      </svg>
      <div
        style={{
          position: "absolute",
          inset: "920px 0 0",
          backgroundColor: "#101820",
          color: "#ffffff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: FONTS.sans,
          fontSize: 42,
          fontWeight: 500,
          lineHeight: 1.2,
          paddingBottom: 5,
          boxSizing: "border-box",
          textAlign: "center",
        }}
      >
        <div style={{ maxWidth: 1680, overflowWrap: "anywhere", textWrap: "balance" }}>
          {beats[beatIndex]}
        </div>
        <div style={{ position: "absolute", bottom: 0, left: 0, height: 5, width: `${progress * 100}%`, backgroundColor: "#7ee3be" }} />
      </div>
    </AbsoluteFill>
  );
}
