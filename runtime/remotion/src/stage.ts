import { frameAtBeat } from "./beats";

type Motion = {
  x?: number;
  y?: number;
  scale?: number;
  rotate?: number;
  opacity?: number;
};

type StageFrame = Motion & {
  at: number;
  draw?: number;
  ease?: "smooth" | "linear" | "out" | "hold";
};

type StageBase = Motion & { frames?: StageFrame[] };
type Paint = { fill?: string; stroke?: string; sw?: number };

export type StageNode = StageBase & (
  | ({ kind: "rect"; w: number; h: number; radius?: number } & Paint)
  | ({ kind: "circle"; r: number } & Paint)
  | ({ kind: "path"; d: string; draw?: number } & Paint)
  | {
      kind: "text";
      text: string;
      size?: number;
      weight?: number;
      font?: "sans" | "mono" | "serif";
      anchor?: "start" | "middle" | "end";
      tracking?: number;
      fill?: string;
    }
  | { kind: "group"; children: StageNode[] }
  | { kind: "use"; name: string }
);

export type Stage = { background: string; layers: StageNode[] };
export type StageSymbols = Record<string, StageNode[]>;

type AnimatedProperty = keyof Motion | "draw";

export function stageValueAt(
  node: StageNode,
  property: AnimatedProperty,
  fallback: number,
  boundaries: number[],
  frame: number,
): number {
  let previousValue = property === "draw"
    ? (node.kind === "path" ? node.draw ?? fallback : fallback)
    : node[property] ?? fallback;
  let previousFrame = 0;

  for (const key of node.frames ?? []) {
    const value = key[property];
    if (value === undefined) continue;
    const keyFrame = frameAtBeat(key.at, boundaries);
    if (frame >= keyFrame) {
      previousValue = value;
      previousFrame = keyFrame;
      continue;
    }
    if (key.ease === "hold") return previousValue;
    const progress = Math.max(0, (frame - previousFrame) / (keyFrame - previousFrame));
    const eased = ease(progress, key.ease);
    return previousValue + (value - previousValue) * eased;
  }
  return previousValue;
}

function ease(progress: number, easing: StageFrame["ease"]): number {
  if (easing === "linear") return progress;
  if (easing === "out") return 1 - (1 - progress) ** 3;
  return progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
}
