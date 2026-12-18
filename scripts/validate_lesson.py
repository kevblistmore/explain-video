#!/usr/bin/env python3
"""Validate the diagnosis/lesson/visual-plan trio for the explain-video skill.

Usage:
  python3 validate_lesson.py <slug-prefix>

Where <slug-prefix> is a path without extension. The validator looks for:
  <slug>.diagnosis.json
  <slug>.lesson.json
  <slug>.visual-plan.json

Exits 0 on pass, 1 on fail. All errors are printed before exit.
"""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path
from typing import Any, Dict, List

DIAGRAM_VALUES = {
    "compare",
    "timeline",
    "cause_effect",
    "code_focus",
    "event_loop",
    "cache_box",
    "interleave_lanes",
    "queue_track",
    "pubsub_fanout",
    "retry_ladder",
    "generic",
    "stage",
}
LEGACY_DIAGRAMS = DIAGRAM_VALUES - {"stage"}
COLOR_NAMES = ("BLUE", "GREEN", "ORANGE", "RED", "PURPLE", "YELLOW", "CARD")
COMPARE_PANEL = {"title": str, "body": str, "footer?": str, "color?": COLOR_NAMES}
BLOCK_CONFIGS = {
    "compare": {"left": COMPARE_PANEL, "right": COMPARE_PANEL},
    "timeline": {"title?": str, "steps": [str]},
    "cause_effect": {
        "header?": str,
        "cards": [{"title": str, "body": str, "color?": COLOR_NAMES}],
    },
    "event_loop": {
        "title?": str,
        "steps": [{
            "stack?": [str], "webapis?": [str], "micro?": [str], "macro?": [str],
            "note?": str, "highlight?": ("stack", "webapis", "micro", "macro"),
        }],
    },
    "cache_box": {
        "title?": str, "store?": str, "capacity?": float,
        "steps": [{
            "entries": [{"key": str, "value?": str, "state?": ("fresh", "stale", "hit", "evicted"), "ttl?": str}],
            "op?": {"type": ("read", "write"), "key": str, "result?": ("hit", "miss", "stale")},
            "note?": str,
        }],
    },
    "interleave_lanes": {
        "title?": str, "maxT?": float,
        "lanes": [{
            "name": str,
            "ops": [{"t": int, "label": str, "kind?": ("read", "write", "compute"), "note?": str}],
        }],
        "shared?": {"name": str, "snapshots": [{"t": int, "value": str}]},
    },
    "queue_track": {
        "title?": str, "mode?": ("queue", "deque"), "producer?": str, "consumer?": str,
        "steps": [{
            "values": [str],
            "op?": {"type": ("enqueue", "dequeue", "enqueueFront", "dequeueBack"), "value?": str},
            "note?": str, "highlight?": int,
        }],
    },
    "pubsub_fanout": {
        "title?": str, "publisher": str, "topic": str,
        "steps": [{
            "event?": str, "phase?": ("publish", "topic", "fanout", "settled"), "note?": str,
            "subscribers": [{"label": str, "status?": ("idle", "ok", "slow", "error", "busy"), "detail?": str}],
        }],
    },
    "retry_ladder": {
        "title?": str, "target?": str, "policy?": str,
        "attempts": [{
            "label?": str, "result": ("ok", "fail", "timeout", "gave_up"),
            "detail?": str, "note?": str, "backoff?": str,
        }],
    },
}
IDENTITY_KEYS = {"x", "y", "scale", "rotate", "opacity"}
SHAPE_KEYS = {"fill", "stroke", "sw"}
NODE_KEYS = {
    "rect": {"w", "h", "radius"} | SHAPE_KEYS,
    "circle": {"r"} | SHAPE_KEYS,
    "path": {"d", "draw"} | SHAPE_KEYS,
    "text": {"text", "size", "weight", "font", "anchor", "tracking", "fill"},
    "group": {"children"},
    "use": {"name"},
}
REQUIRED_NODE_KEYS = {
    "rect": {"w", "h"},
    "circle": {"r"},
    "path": {"d"},
    "text": {"text"},
    "group": {"children"},
    "use": {"name"},
}
COLOR = re.compile(r"#(?:[0-9a-fA-F]{6})")
PATH_COORDINATE = re.compile(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[Ee][+-]?[0-9]+)?")
PATH_SEPARATOR = re.compile(r"[ \t\r\n]*")
PATH_COMMANDS = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "S": 4, "Q": 4, "T": 2, "A": 7, "Z": 0}
MAX_EXPANDED_NODES = 5000
DOC_SPEAK_PATTERNS = [
    r"^this (code|function|method) does",
    r"^the (code|function|method) does",
    r"^we will (look at|examine|cover|discuss)",
    r"^this (lesson|video|tutorial)",
    r"^in this (lesson|video|tutorial)",
]


def _err(msg: str) -> Dict[str, str]:
    return {"level": "error", "msg": msg}


def _warn(msg: str) -> Dict[str, str]:
    return {"level": "warn", "msg": msg}


def _word_count(s: str) -> int:
    return len(re.findall(r"[A-Za-z0-9_']+", s or ""))


def _line_count(s: str) -> int:
    return 0 if not s else len([line for line in str(s).splitlines() if line.strip()])


def _smells_like_doc_speak(s: str) -> bool:
    s = (s or "").strip().lower()
    return any(re.match(p, s) for p in DOC_SPEAK_PATTERNS)


def _load_json(path: Path) -> Dict[str, Any]:
    if not path.exists():
        raise FileNotFoundError(f"missing file: {path}")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (ValueError, RecursionError) as e:
        raise ValueError(f"invalid JSON in {path.name}: {e}") from e
    if not isinstance(data, dict):
        raise ValueError(f"{path.name} must contain a JSON object")
    return data


def validate_diagnosis(data: Dict[str, Any]) -> List[Dict[str, str]]:
    issues: List[Dict[str, str]] = []
    required = ["concept", "core_bug", "why_user_is_confused", "fix"]
    for key in required:
        if not data.get(key):
            issues.append(_err(f"diagnosis: missing required field `{key}`"))

    for key in ("moving_parts", "critical_timeline"):
        if not _string_list(data.get(key), minimum=3):
            issues.append(_err(f"diagnosis: `{key}` must be an array of at least 3 nonempty strings"))

    core_bug = str(data.get("core_bug", ""))
    if len(core_bug) > 320:
        issues.append(_err(f"diagnosis: `core_bug` is {len(core_bug)} chars; trim to ≤320 so it fits in narration"))
    if _smells_like_doc_speak(core_bug):
        issues.append(_warn("diagnosis: `core_bug` reads like documentation. Rewrite as the failure mechanism, not what the code does."))

    return issues


def validate_lesson(data: Dict[str, Any]) -> List[Dict[str, str]]:
    issues: List[Dict[str, str]] = []
    required = ["lesson_title", "learning_goal", "audience", "hook", "mental_model", "takeaway"]
    for key in required:
        if not data.get(key):
            issues.append(_err(f"lesson: missing required field `{key}`"))

    mm = data.get("mental_model") or {}
    if not isinstance(mm, dict):
        issues.append(_err("lesson: `mental_model` must be an object"))
        mm = {}
    if not mm.get("metaphor"):
        issues.append(_err("lesson: `mental_model.metaphor` is missing"))
    if not isinstance(mm.get("mapping"), dict) or len(mm.get("mapping", {})) == 0:
        issues.append(_err("lesson: `mental_model.mapping` must have at least one metaphor↔reality entry"))

    if not _string_list(data.get("lesson_arc"), minimum=3):
        issues.append(_err("lesson: `lesson_arc` must be an array of at least 3 nonempty strings"))

    hook = str(data.get("hook", ""))
    if _smells_like_doc_speak(hook):
        issues.append(_err("lesson: `hook` reads like 'we will discuss X'. The hook is the surprise, not the topic."))
    if hook and _word_count(hook) > 40:
        issues.append(_warn(f"lesson: `hook` is {_word_count(hook)} words. Tighten to ≤25 for impact."))

    return issues


def _nonempty_text(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _string_list(value: Any, minimum: int) -> bool:
    return isinstance(value, list) and len(value) >= minimum and all(map(_nonempty_text, value))


def _number(value: Any) -> bool:
    return type(value) in (int, float) and -sys.float_info.max <= value <= sys.float_info.max


def _positive(value: Any) -> bool:
    return _number(value) and value > 0


def _validate_config(value: Any, schema: Any, where: str) -> None:
    """Check fields read by a legacy renderer. A suffix ? marks optional fields."""
    if isinstance(schema, dict):
        if not isinstance(value, dict):
            raise ValueError(f"{where} must be an object")
        for key, child_schema in schema.items():
            field = key.removesuffix("?")
            if field in value:
                _validate_config(value[field], child_schema, f"{where}.{field}")
            elif not key.endswith("?"):
                raise ValueError(f"{where}.{field} is required")
    elif isinstance(schema, list):
        if not isinstance(value, list):
            raise ValueError(f"{where} must be an array")
        for index, item in enumerate(value):
            _validate_config(item, schema[0], f"{where}[{index}]")
    elif isinstance(schema, tuple):
        if value not in schema:
            raise ValueError(f"{where} must be one of {', '.join(schema)}")
    elif schema is str and not isinstance(value, str):
        raise ValueError(f"{where} must be a string")
    elif schema is int and (type(value) is not int or value < 0):
        raise ValueError(f"{where} must be a nonnegative integer")
    elif schema is float and not _positive(value):
        raise ValueError(f"{where} must be a positive finite number")


def _validate_legacy_block(block: Dict[str, Any], where: str, *, secondary: bool) -> None:
    diagram = block.get("diagram")
    if secondary and diagram == "stage":
        raise ValueError(f"{where}.diagram cannot use Stage as a secondary visual")
    allowed = LEGACY_DIAGRAMS if secondary else DIAGRAM_VALUES
    if (secondary or "diagram" in block) and (not isinstance(diagram, str) or diagram not in allowed):
        raise ValueError(f"{where}.diagram must be one of {', '.join(sorted(allowed))}")
    for field, schema in BLOCK_CONFIGS.items():
        if field not in block:
            continue
        config = block[field]
        loc = f"{where}.{field}"
        _validate_config(config, schema, loc)
        for collection in ("steps", "cards", "lanes", "attempts"):
            if collection in schema and not config[collection]:
                raise ValueError(f"{loc}.{collection} must contain at least one entry")
        if field == "queue_track":
            for index, step in enumerate(config["steps"]):
                if "highlight" in step and step["highlight"] >= len(step["values"]):
                    raise ValueError(f"{loc}.steps[{index}].highlight must refer to a queue value")


def _validate_render_fields(scenes: List[Any], warn_missing: bool) -> List[Dict[str, str]]:
    issues = []
    for index, scene in enumerate(scenes, 1):
        if not isinstance(scene, dict):
            continue
        where = f"visual-plan: scene {index}"
        for key in ("duration_s", "duration_ms"):
            if key in scene and not _positive(scene[key]):
                issues.append(_err(f"{where}: {key} must be a positive finite number"))
        try:
            _validate_legacy_block(scene, where, secondary=False)
            if "secondary" in scene:
                block = scene["secondary"]
                if not isinstance(block, dict):
                    raise ValueError(f"{where}.secondary must be an object")
                _validate_legacy_block(block, f"{where}.secondary", secondary=True)
        except ValueError as error:
            issues.append(_err(str(error)))
            continue
        diagram = scene.get("diagram")
        if warn_missing and diagram in BLOCK_CONFIGS and diagram not in scene:
            issues.append(_warn(f"{where}: {diagram} config omitted; renderer defaults will be used"))
    return issues


def _check_keys(data: Any, keys: set, where: str) -> None:
    if not isinstance(data, dict):
        raise ValueError(f"{where} must be an object")
    unknown = sorted(data.keys() - keys)
    if unknown:
        raise ValueError(f"{where} has unsupported fields: {', '.join(unknown)}")


def _check_properties(node: Dict[str, Any], keys: set, where: str) -> None:
    for key in keys & node.keys():
        value = node[key]
        if not _number(value):
            raise ValueError(f"{where}.{key} must be a finite number")
        if key in {"opacity", "draw"} and not 0 <= value <= 1:
            raise ValueError(f"{where}.{key} must be between 0 and 1")
        if key in {"scale", "radius", "sw"} and value < 0:
            raise ValueError(f"{where}.{key} must be nonnegative")
        if key in {"w", "h", "r", "size"} and value <= 0:
            raise ValueError(f"{where}.{key} must be positive")
        if key == "weight" and not 1 <= value <= 1000:
            raise ValueError(f"{where}.weight must be between 1 and 1000")


def _check_path(value: Any, where: str) -> None:
    if not _nonempty_text(value) or value.strip(" \t\r\n")[0] not in "Mm":
        raise ValueError(f"{where} must begin with an SVG move command")
    path = value.strip(" \t\r\n")
    cursor = 0
    command = ""
    while cursor < len(path):
        explicit = path[cursor].upper() in PATH_COMMANDS
        if explicit:
            command = path[cursor].upper()
            cursor += 1
        if not command:
            raise ValueError(f"{where} requires an SVG command at character {cursor + 1}")
        for argument in range(PATH_COMMANDS[command]):
            cursor = PATH_SEPARATOR.match(path, cursor).end()
            if (argument or not explicit) and path[cursor:cursor + 1] == ",":
                cursor = PATH_SEPARATOR.match(path, cursor + 1).end()
            if command == "A" and argument in (3, 4):
                if path[cursor:cursor + 1] not in ("0", "1"):
                    raise ValueError(f"{where} requires a 0 or 1 arc flag at character {cursor + 1}")
                cursor += 1
            else:
                coordinate = PATH_COORDINATE.match(path, cursor)
                if coordinate is None or not math.isfinite(float(coordinate[0])):
                    raise ValueError(f"{where} requires a finite SVG coordinate at character {cursor + 1}")
                cursor = coordinate.end()
        if command == "Z":
            command = ""
        elif command == "M":
            command = "L"  # Additional coordinate pairs after moveto imply lineto.
        cursor = PATH_SEPARATOR.match(path, cursor).end()


def _inspect_nodes(nodes: Any, beats: int | None, where: str) -> tuple[int, list[str]]:
    if not isinstance(nodes, list):
        raise ValueError(f"{where} must be an array")
    count = 0
    uses = []
    for index, node in enumerate(nodes, 1):
        loc = f"{where}[{index}]"
        kind = node.get("kind") if isinstance(node, dict) else None
        if not isinstance(kind, str) or kind not in NODE_KEYS:
            raise ValueError(f"{loc}.kind must be one of {', '.join(NODE_KEYS)}")
        _check_keys(node, NODE_KEYS[kind] | IDENTITY_KEYS | {"kind", "frames"}, loc)
        missing = sorted(REQUIRED_NODE_KEYS[kind] - node.keys())
        if missing:
            raise ValueError(f"{loc} is missing fields: {', '.join(missing)}")
        _check_properties(node, IDENTITY_KEYS | {"w", "h", "r", "radius", "draw", "sw", "size", "weight", "tracking"}, loc)
        for field in ("fill", "stroke"):
            if field not in node:
                continue
            color = node[field]
            if not isinstance(color, str) or (color != "none" and not COLOR.fullmatch(color)):
                raise ValueError(f"{loc}.{field} must be a six-digit hex color or 'none'")
        if kind == "path":
            _check_path(node["d"], f"{loc}.d")
        if kind == "text":
            if not isinstance(node["text"], str) or any(c in node["text"] for c in "\r\n\u2028\u2029"):
                raise ValueError(f"{loc}.text must be a single-line string")
            if node.get("font", "sans") not in ("sans", "mono", "serif"):
                raise ValueError(f"{loc}.font must be sans, mono or serif")
            if node.get("anchor", "start") not in ("start", "middle", "end"):
                raise ValueError(f"{loc}.anchor must be start, middle or end")
        count += 1
        if kind == "group":
            children, refs = _inspect_nodes(node["children"], beats, f"{loc}.children")
            count += children
            uses.extend(refs)
        if kind == "use":
            if not _nonempty_text(node["name"]):
                raise ValueError(f"{loc}.name must be a nonempty symbol name")
            uses.append(node["name"])
        if count > MAX_EXPANDED_NODES:
            raise ValueError(f"{where} exceeds {MAX_EXPANDED_NODES} nodes")
        if "frames" in node:
            _check_frames(node["frames"], kind, beats, f"{loc}.frames")
    return count, uses


def _check_frames(frames: Any, kind: str, beats: int | None, where: str) -> None:
    if beats is None:
        raise ValueError(f"{where} is not allowed in a static symbol")
    if not isinstance(frames, list):
        raise ValueError(f"{where} must be an array")
    keys = IDENTITY_KEYS | ({"draw"} if kind == "path" else set())
    prev = -1
    for seq, frame in enumerate(frames, 1):
        loc = f"{where}[{seq}]"
        _check_keys(frame, keys | {"at", "ease"}, loc)
        at = frame.get("at")
        if not _number(at) or not 0 <= at <= beats or at <= prev:
            raise ValueError(f"{loc}.at must increase within 0..{beats}")
        if frame.get("ease", "smooth") not in ("smooth", "linear", "out", "hold"):
            raise ValueError(f"{loc}.ease must be smooth, linear, out or hold")
        _check_properties(frame, keys, loc)
        prev = at


def validate_stage_scenes(data: Dict[str, Any], *, warn_missing: bool = False) -> List[Dict[str, str]]:
    """Validate render fields and Stage payloads before narration or output cleanup."""
    scenes = data.get("scenes")
    if not isinstance(scenes, list):
        return []
    issues = _validate_render_fields(scenes, warn_missing)
    stage_scenes = [(index, scene) for index, scene in enumerate(scenes, 1)
                    if isinstance(scene, dict) and (scene.get("diagram") == "stage" or "stage" in scene)]
    if not stage_scenes:
        return issues
    for key in ("title", "core_crux"):
        if not _nonempty_text(data.get(key)):
            issues.append(_err(f"visual-plan: {key} must be a nonempty string for Stage"))
    try:
        symbols = data.get("symbols", {})
        if not isinstance(symbols, dict):
            raise ValueError("symbols must be an object")
        symbol_nodes = {
            name: _inspect_nodes(nodes, None, f"symbols.{name}")
            for name, nodes in symbols.items()
        }
        expanded_symbols = {}
        visiting = set()

        def expand(name: str) -> int:
            if name in expanded_symbols:
                return expanded_symbols[name]
            if name not in symbol_nodes:
                raise ValueError(f"unknown symbol {name!r}")
            if name in visiting:
                raise ValueError(f"cyclic reference to symbol {name!r}")
            visiting.add(name)
            count, refs = symbol_nodes[name]
            for ref in refs:
                count += expand(ref)
                if count > MAX_EXPANDED_NODES:
                    break
            visiting.remove(name)
            expanded_symbols[name] = count
            return count

        for name in symbol_nodes:
            if not _nonempty_text(name):
                raise ValueError("symbol names must be nonempty")
            if expand(name) > MAX_EXPANDED_NODES:
                raise ValueError(f"symbol {name!r} exceeds {MAX_EXPANDED_NODES} expanded nodes")
    except (ValueError, RecursionError) as error:
        return issues + [_err(f"visual-plan: symbols: {error}")]

    for index, scene in stage_scenes:
        loc = f"visual-plan: scene {index}"
        try:
            if scene.get("diagram") != "stage":
                raise ValueError("`stage` requires diagram 'stage'")
            if "layout" in scene or "secondary" in scene:
                raise ValueError("Stage does not support layout or secondary visuals")
            if not _nonempty_text(scene.get("title")):
                raise ValueError("title must be a nonempty string")
            beats = scene.get("beats")
            if not isinstance(beats, list) or not 1 <= len(beats) <= 12 or any(
                not _nonempty_text(beat)
                or len(beat) > 100
                or beat != beat.strip()
                or any(c in beat for c in "\r\n\u2028\u2029")
                for beat in beats
            ):
                raise ValueError("beats must contain 1–12 single-line strings of 1–100 characters")
            if scene.get("narration") != " ".join(beats):
                raise ValueError("narration must equal the beats joined by single spaces")
            if "duration_s" not in scene:
                raise ValueError("duration_s is required")
            stage = scene.get("stage")
            _check_keys(stage, {"background", "layers"}, "stage")
            background = stage.get("background")
            if not isinstance(background, str) or not COLOR.fullmatch(background):
                raise ValueError("stage.background must be a six-digit hex color")
            layers = stage.get("layers")
            if not isinstance(layers, list) or not layers:
                raise ValueError("stage.layers must be a nonempty array")
            count, refs = _inspect_nodes(layers, len(beats), "stage.layers")
            for ref in refs:
                count += expand(ref)
                if count > MAX_EXPANDED_NODES:
                    raise ValueError(f"stage.layers exceeds {MAX_EXPANDED_NODES} expanded nodes")
        except (ValueError, RecursionError) as error:
            issues.append(_err(f"{loc}: {error}"))
    return issues


def validate_focus_lines(data: Dict[str, Any]) -> List[Dict[str, str]]:
    issues = []
    for index, scene in enumerate(data["scenes"], 1):
        if not isinstance(scene, dict) or "focusLines" not in scene:
            continue
        lines = scene["focusLines"]
        beats = scene.get("beats")
        code = scene.get("code")
        code_lines = len(code.split("\n")) if _nonempty_text(code) else 0
        if scene.get("diagram") != "code_focus":
            issues.append(_err(f"visual-plan: scene {index}: focusLines requires diagram 'code_focus'"))
        elif not isinstance(beats, list) or not beats or not all(map(_nonempty_text, beats)):
            issues.append(_err(f"visual-plan: scene {index}: focusLines requires explicit nonempty beats"))
        elif not isinstance(lines, list) or len(lines) != len(beats) or any(
            type(line) is not int or not 0 <= line <= code_lines for line in lines
        ):
            issues.append(_err(
                f"visual-plan: scene {index}: focusLines must contain one integer per beat in 0..{code_lines}"
            ))
    return issues


def validate_visual_plan(data: Dict[str, Any]) -> List[Dict[str, str]]:
    issues: List[Dict[str, str]] = []
    if not data.get("title"):
        issues.append(_err("visual-plan: missing `title`"))
    if not data.get("core_crux"):
        issues.append(_err("visual-plan: missing `core_crux`"))

    scenes = data.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        issues.append(_err("visual-plan: `scenes` must be a non-empty array"))
        return issues

    if not (5 <= len(scenes) <= 8):
        issues.append(_err(f"visual-plan: scene count should be 5–8 (have {len(scenes)})"))

    total_duration = 0.0
    final_idx = len(scenes) - 1
    has_takeaway = False
    for i, scene in enumerate(scenes):
        prefix = f"visual-plan: scene {i + 1}"
        if not isinstance(scene, dict):
            issues.append(_err(f"{prefix}: must be an object"))
            continue
        if not scene.get("title"):
            issues.append(_err(f"{prefix}: missing `title`"))
        if not scene.get("narration"):
            issues.append(_err(f"{prefix}: missing `narration`"))

        narration = str(scene.get("narration", ""))
        wc = _word_count(narration)
        if narration and not (12 <= wc <= 60):
            issues.append(_warn(f"{prefix}: narration is {wc} words; aim for 15–50 (spoken pacing)"))

        if _smells_like_doc_speak(narration):
            issues.append(_err(f"{prefix}: narration sounds like documentation. Rewrite in teacher voice."))

        code = str(scene.get("code", ""))
        if code and _line_count(code) > 4:
            issues.append(_err(f"{prefix}: code block is {_line_count(code)} lines; trim to ≤4"))

        if _positive(scene.get("duration_s")):
            total_duration += scene["duration_s"]
        elif _positive(scene.get("duration_ms")):
            total_duration += scene["duration_ms"] / 1000

        if i == final_idx and scene.get("takeaway"):
            has_takeaway = True

    if not has_takeaway:
        issues.append(_err("visual-plan: final scene must include a `takeaway` (the transferable rule)"))

    if total_duration and not (50 <= total_duration <= 130):
        issues.append(_warn(f"visual-plan: total duration_s sums to {total_duration:.1f}s; aim for 60–120s"))

    return issues + validate_stage_scenes(data, warn_missing=True) + validate_focus_lines(data)


def validate_alignment(diagnosis, lesson, plan):
    """Catch stale authoring artifacts before a full stage lesson render."""
    scenes = plan.get("scenes")
    if not isinstance(scenes, list) or not scenes or not all(
        isinstance(s, dict) and s.get("diagram") == "stage" and _string_list(s.get("beats"), 1)
        for s in scenes
    ):
        return []
    pairs = [
        ("lesson title", lesson.get("lesson_title"), plan.get("title")),
        ("mechanism", diagnosis.get("core_bug"), plan.get("core_crux")),
        ("opening beat", lesson.get("hook"), scenes[0]["beats"][0]),
        ("final takeaway", lesson.get("takeaway"), scenes[-1].get("takeaway")),
        ("spoken rule", lesson.get("takeaway"), scenes[-1]["beats"][-1]),
    ]
    errors = [_err(f"trio: {field} differs between planning and rendered material")
              for field, planned, actual in pairs if planned != actual]
    for i, s in enumerate(scenes, 1):
        layers = (s.get("stage") or {}).get("layers", []) if isinstance(s.get("stage"), dict) else []
        def has_motion(items):
            return any(layer.get("frames") or has_motion(layer.get("children", []))
                       for layer in items if isinstance(layer, dict))
        if not has_motion(layers):
            errors.append(_warn(f"scene {i}: static composition. Check whether a state change is missing."))
    return errors


def main(argv: List[str]) -> int:
    if len(argv) != 1:
        print("Usage: validate_lesson.py <slug-prefix>", file=sys.stderr)
        return 2
    prefix = Path(argv[0]).expanduser().resolve()

    paths = {stage: prefix.parent / f"{prefix.name}.{stage}.json"
             for stage in ("diagnosis", "lesson", "visual-plan")}

    print(f"Validating {prefix.name}.{{diagnosis,lesson,visual-plan}}.json in {prefix.parent}/")
    all_issues: List[Dict[str, str]] = []

    try:
        diagnosis = _load_json(paths["diagnosis"])
        all_issues += validate_diagnosis(diagnosis)
    except (FileNotFoundError, ValueError) as e:
        all_issues.append(_err(str(e)))

    try:
        lesson = _load_json(paths["lesson"])
        all_issues += validate_lesson(lesson)
    except (FileNotFoundError, ValueError) as e:
        all_issues.append(_err(str(e)))

    try:
        vplan = _load_json(paths["visual-plan"])
        all_issues += validate_visual_plan(vplan)
    except (FileNotFoundError, ValueError) as e:
        all_issues.append(_err(str(e)))

    if not any(i["level"] == "error" for i in all_issues):
        all_issues += validate_alignment(diagnosis, lesson, vplan)

    errors = [i for i in all_issues if i["level"] == "error"]
    warnings = [i for i in all_issues if i["level"] == "warn"]

    for w in warnings:
        print(f"  warn: {w['msg']}")
    for e in errors:
        print(f"  ERROR: {e['msg']}")

    if errors:
        print(f"\nFAIL — {len(errors)} error(s), {len(warnings)} warning(s). Fix errors before rendering.")
        return 1

    print(f"\nPASS — 0 errors, {len(warnings)} warning(s). Safe to render.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
