import React from "react";
import { Composition } from "remotion";
import { Lesson } from "./Lesson";
import type { LessonProps } from "./types";

const defaultProps: LessonProps = {
  title: "code-movie",
  subtitle: "Pass --props=path/to/visual-plan.json to override.",
  scenes: [],
  totalDurationInFrames: 1800,
};

export const Root: React.FC = () => (
  <>
    <Composition
      id="Lesson"
      component={Lesson}
      defaultProps={defaultProps}
      fps={30}
      width={1920}
      height={1080}
      durationInFrames={1800}
      calculateMetadata={({ props }) => ({
        durationInFrames: props.totalDurationInFrames || 1800,
        fps: props.fps || 30,
      })}
    />
  </>
);
