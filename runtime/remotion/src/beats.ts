import type { Scene } from "./types";

// Include the scene endpoint so a fractional beat can land inside the last beat.
export function beatBoundaries(scene: Scene, count: number): number[] {
  const end = scene.durationInFrames;
  const starts = scene.beatStartFrames;
  if (
    starts?.length === count && starts[0] === 0 &&
    starts.every((start, i) => Number.isInteger(start) && start < end && (i === 0 || start > starts[i - 1]))
  ) {
    return [...starts, end];
  }
  return Array.from({ length: count + 1 }, (_, i) => (i * end) / count);
}

export function frameAtBeat(beat: number, boundaries: number[]): number {
  const wholeBeat = Math.floor(beat);
  const start = boundaries[wholeBeat];
  const end = boundaries[wholeBeat + 1] ?? start;
  return start + (end - start) * (beat - wholeBeat);
}

/** Map each visual step to the measured speech timeline, then return elapsed frames within it. */
export function activeStep(scene: Scene, frame: number, stepCount: number): { index: number; localFrame: number } {
  const steps = Math.max(1, stepCount);
  const beatCount = scene.beatStartFrames?.length;
  if (!beatCount) {
    const framesPerStep = Math.max(1, scene.durationInFrames / steps);
    const index = Math.min(steps - 1, Math.max(0, Math.floor(frame / framesPerStep)));
    return { index, localFrame: Math.max(0, frame - index * framesPerStep) };
  }
  const boundaries = beatBoundaries(scene, beatCount);
  const startFor = (step: number) => frameAtBeat((step * beatCount) / steps, boundaries);
  let first = 0;
  let last = steps - 1;
  while (first < last) {
    const middle = Math.ceil((first + last) / 2);
    if (frame >= startFor(middle)) first = middle;
    else last = middle - 1;
  }
  return { index: first, localFrame: Math.max(0, frame - startFor(first)) };
}
