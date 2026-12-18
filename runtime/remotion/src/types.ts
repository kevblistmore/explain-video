import type { Stage, StageSymbols } from "./stage";

export type DiagramType =
  | "compare"
  | "timeline"
  | "cause_effect"
  | "code_focus"
  | "event_loop"
  | "cache_box"
  | "interleave_lanes"
  | "queue_track"
  | "pubsub_fanout"
  | "retry_ladder"
  | "generic"
  | "stage";

export type ColorName =
  | "BLUE"
  | "GREEN"
  | "ORANGE"
  | "RED"
  | "PURPLE"
  | "YELLOW"
  | "CARD";

export type ComparePanel = {
  title: string;
  body: string;
  footer?: string;
  color?: ColorName;
};

export type CompareConfig = {
  left: ComparePanel;
  right: ComparePanel;
};

export type TimelineConfig = {
  title?: string;
  steps: string[];
};

export type CauseEffectCard = {
  title: string;
  body: string;
  color?: ColorName;
};

export type CauseEffectConfig = {
  header?: string;
  cards: CauseEffectCard[];
};

export type EventLoopRegion = "stack" | "webapis" | "micro" | "macro";

/** One snapshot of the JS runtime. The scene plays steps in order, splitting
 * the scene duration evenly; items spring in when their step begins. */
export type EventLoopStep = {
  /** Call stack, bottom-first — last entry renders on top. */
  stack?: string[];
  /** Timers / fetch / IO currently parked outside JS. */
  webapis?: string[];
  /** Microtask queue, front-first (drains before macrotasks). */
  micro?: string[];
  /** Macrotask queue, front-first. */
  macro?: string[];
  /** One-line caption shown under the diagram for this step. */
  note?: string;
  /** Region to outline as "where the action is" this step. */
  highlight?: EventLoopRegion;
};

export type EventLoopConfig = {
  title?: string;
  steps: EventLoopStep[];
};

export type CacheEntryState = "fresh" | "stale" | "hit" | "evicted";

export type CacheBoxEntry = {
  /** Cache key — rendered in mono; hashes can be abbreviated ("a0c7…1a8e"). */
  key: string;
  /** Short value preview, truncated by the renderer if long. */
  value?: string;
  /** Visual state: fresh (green tint), hit (green pulse outline), stale (orange), evicted (faded). Default fresh. */
  state?: CacheEntryState;
  /** Tiny badge, e.g. "ttl 30d" or "expired". */
  ttl?: string;
};

export type CacheBoxOp = {
  type: "read" | "write";
  key: string;
  /** Outcome of a read — drives the arrow between requester, cache, and store. */
  result?: "hit" | "miss" | "stale";
};

/** One snapshot of the cache. Same step pattern as EventLoopScene: steps split
 * the scene duration evenly; rows spring in when their step begins. */
export type CacheBoxStep = {
  entries: CacheBoxEntry[];
  op?: CacheBoxOp;
  note?: string;
};

export type CacheBoxConfig = {
  title?: string;
  /** Backing store label, e.g. "OpenAI API", "Postgres". Default "Backing store". */
  store?: string;
  /** Shown as "cap=N" next to the cache label when provided. */
  capacity?: number;
  steps: CacheBoxStep[];
};

export type LaneOpKind = "read" | "write" | "compute";

/** One operation tile on a lane. Unlike the snapshot-step scenes, this block
 * is continuously temporal: the scene reveals tiles left-to-right as its
 * progress sweeps the time axis. */
export type LaneOp = {
  /** Integer tick on the shared time axis, 0-based. Tiles on different lanes
   * with the same t ARE the interleaving moment. */
  t: number;
  /** Short tile text, e.g. 'read overlays = {}'. Mono-rendered. */
  label: string;
  /** read = blue family, write = orange family, compute = neutral. Default compute. */
  kind?: LaneOpKind;
  /** While this is the latest revealed op, this text shows in the note strip. */
  note?: string;
};

export type InterleaveLane = {
  /** Lane label, e.g. "React render", "Async agent". */
  name: string;
  ops: LaneOp[];
};

export type SharedSnapshot = {
  /** The snapshot becomes current at this tick. */
  t: number;
  value: string;
};

export type InterleaveLanesConfig = {
  title?: string;
  /** 2-4 lanes. */
  lanes: InterleaveLane[];
  /** Shared-state ticker pinned under the lanes; flashes when value changes. */
  shared?: { name: string; snapshots: SharedSnapshot[] };
  /** Time axis length in ticks. Default: max op t + 1. */
  maxT?: number;
};

export type QueueTrackOpType = "enqueue" | "dequeue" | "enqueueFront" | "dequeueBack";

/** One snapshot of the queue. Same step pattern as CacheBoxScene: steps split
 * the scene duration evenly. */
export type QueueTrackStep = {
  /** Contents head-first: index 0 is the head (leaves next, drawn left);
   * the last element is the tail (newest, drawn right). */
  values: string[];
  op?: { type: QueueTrackOpType; value?: string };
  note?: string;
  /** Index into values to emphasize, e.g. a head blocked on an ACK. */
  highlight?: number;
};

export type QueueTrackConfig = {
  title?: string;
  mode?: "queue" | "deque";
  /** Label at the tail end, e.g. "UI actions". */
  producer?: string;
  /** Label at the head end, e.g. "socket.send — awaits ACK". */
  consumer?: string;
  steps: QueueTrackStep[];
};

export type SubscriberStatus = "idle" | "ok" | "slow" | "error" | "busy";

export type PubSubSubscriber = {
  label: string;
  /** idle = calm, ok = green, slow = amber, error = red, busy = purple. Default idle. */
  status?: SubscriberStatus;
  /** Tiny secondary line, e.g. "isBusy() = true" or "LLM call in flight". */
  detail?: string;
};

/** One snapshot of the fan-out. Steps split the scene duration evenly
 * (CacheBoxScene pattern). `phase` says where the event token currently is. */
export type PubSubStep = {
  /** Event chip text, e.g. "state Δ (hotel added)". Omit when nothing is in flight. */
  event?: string;
  /** publish = token at the publisher; topic = token inside the topic box;
   * fanout = copies flying to every subscriber; settled = no token, statuses tell the story. */
  phase?: "publish" | "topic" | "fanout" | "settled";
  /** Full subscriber list for this step — statuses move the story forward. */
  subscribers: PubSubSubscriber[];
  note?: string;
};

export type PubSubFanoutConfig = {
  title?: string;
  /** Publisher label, e.g. "Bridge state change". */
  publisher: string;
  /** Topic / dispatcher label, e.g. "watcherPlex". */
  topic: string;
  steps: PubSubStep[];
};

export type RetryAttemptResult = "ok" | "fail" | "timeout" | "gave_up";

/** One rung of the retry ladder. Attempts reveal top-to-bottom as the scene
 * plays (continuous reveal, like interleave_lanes — one storyline). */
export type RetryAttempt = {
  /** Defaults to "attempt N". */
  label?: string;
  result: RetryAttemptResult;
  /** Short cause/latency chip, e.g. "429 rate limited" or "offer changed". */
  detail?: string;
  /** Shown in the note strip while this is the latest revealed attempt. */
  note?: string;
  /** Backoff label rendered between this attempt and the next, e.g. "wait 1s".
   * The wait bar's width grows with its position in the ladder. */
  backoff?: string;
};

export type RetryLadderConfig = {
  title?: string;
  /** What is being called, e.g. "Duffel bookings API". */
  target?: string;
  /** Policy chip under the title, e.g. "withRetry · max 3 · expo backoff + jitter". */
  policy?: string;
  attempts: RetryAttempt[];
};

/** The per-diagram config fields a block reads. Shared between the primary
 * scene and a split-layout secondary block. */
export type BlockConfigs = {
  compare?: CompareConfig;
  timeline?: TimelineConfig;
  cause_effect?: CauseEffectConfig;
  event_loop?: EventLoopConfig;
  cache_box?: CacheBoxConfig;
  interleave_lanes?: InterleaveLanesConfig;
  queue_track?: QueueTrackConfig;
  pubsub_fanout?: PubSubFanoutConfig;
  retry_ladder?: RetryLadderConfig;
};

/** Second block for layout: "split" scenes — its own diagram + config. */
export type SecondaryBlock = BlockConfigs & {
  diagram: DiagramType;
  /** Used by code_focus / generic fallbacks when the secondary needs them. */
  code?: string;
  visual?: string;
};

export type Scene = BlockConfigs & {
  title: string;
  narration: string;
  /** Narration split into beats — one spoken segment per visual step. When
   * present, the renderer synthesizes each beat separately and fills in
   * `beatStartFrames` so a step advances exactly when its beat is spoken. */
  beats?: string[];
  /** Scene-local start frame of each beat (computed by the renderer from the
   * measured per-beat audio). Step i becomes active at beatStartFrames[i]. */
  beatStartFrames?: number[];
  /** The real authors of the shown code (from git blame) — rendered as avatar
   * "characters" in a cast strip. Lead author (most lines) first. */
  cast?: CastMember[];
  /** Optional per-shown-line author name (parallel to `code` lines). When
   * present, code_focus draws a per-line author tag. Only use with verbatim
   * code — omit for paraphrased snippets. */
  codeAuthors?: string[];
  /** Explicit code_focus line per narration beat, one-based. Zero clears the highlight. */
  focusLines?: number[];
  /** "split" renders TWO blocks side by side across the full content width
   * (the lesson card hides for this scene). Default: single right-panel block. */
  layout?: "default" | "split";
  /** The right-hand block of a split scene; the scene's own diagram+config is the left. */
  secondary?: SecondaryBlock;
  visual?: string;
  code?: string;
  state?: string;
  takeaway?: string;
  diagram?: DiagramType;
  stage?: Stage;
  startFrame: number;
  durationInFrames: number;
};

export type LessonProps = {
  title: string;
  subtitle?: string;
  core_crux?: string;
  metaphor?: string;
  scenes: Scene[];
  symbols?: StageSymbols;
  totalDurationInFrames: number;
  /** Playback fps — must match the fps used to compute durationInFrames. */
  fps?: number;
};

// Color palette mirrors the Python renderer's constants for visual parity.
export const COLORS: Record<ColorName, string> = {
  BLUE: "#e7f1ff",
  GREEN: "#e7ffee",
  ORANGE: "#fff2e0",
  RED: "#ffe8e8",
  PURPLE: "#f2ebff",
  YELLOW: "#fff8cd",
  CARD: "#ffffff",
};

export const colorOf = (name: ColorName | undefined, fallback: string): string =>
  name && name in COLORS ? COLORS[name] : fallback;

/** A code author rendered as an avatar "character" (from git blame). */
export type CastMember = {
  name: string;
  /** 1-2 letter monogram; derived from name if omitted. */
  initials?: string;
  /** Avatar accent (saturated, drawn with white initials). */
  color?: ColorName;
  /** Lines this author contributed in the blamed region (for ordering/weight). */
  lines?: number;
};

/** Saturated avatar fills (white initials read well on these), keyed by the
 * same ColorName palette used elsewhere. */
export const AVATAR_COLORS: Record<ColorName, string> = {
  GREEN: "#508764",
  BLUE: "#5d7fa8",
  ORANGE: "#c98a4b",
  PURPLE: "#8d6fc0",
  RED: "#c4604f",
  YELLOW: "#b59a3a",
  CARD: "#5a5a64",
};

export const avatarColor = (name: ColorName | undefined, fallback = "#5a5a64"): string =>
  name && name in AVATAR_COLORS ? AVATAR_COLORS[name] : fallback;

export const monogram = (name: string): string => {
  const parts = name.replace(/\./g, " ").split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};
