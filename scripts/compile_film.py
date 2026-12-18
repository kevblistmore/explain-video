#!/usr/bin/env python3
"""Compile a spoken and acted film source into the explain-video Stage trio."""
from __future__ import annotations

import argparse
from dataclasses import dataclass, field
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from validate_lesson import (
    _check_keys,
    _number,
    _smells_like_doc_speak,
    validate_alignment,
    validate_diagnosis,
    validate_lesson,
    validate_stage_scenes,
)

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from studio import scene, select_example, use


FILM_TEXT = {"prompt", "title", "concept", "misconception", "mechanism", "rule"}
FILM_FIELDS = FILM_TEXT | {"evidence", "examples", "views", "symbols", "slots", "scenes"}
PLACEMENT_ACTIONS = ("show", "move", "hide")
EMPHASIS_ACTIONS = ("dim", "focus")
DIMMED = 0.30


def _required_fields(data, fields, where):
    _check_keys(data, fields, where)
    missing = fields - data.keys()
    if missing:
        raise ValueError(f"{where} is missing fields: {', '.join(sorted(missing))}")


def _text(value, where):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{where} must be a nonempty string")
    return value


def _strings(value, where, *, minimum=1):
    if not isinstance(value, list) or len(value) < minimum:
        raise ValueError(f"{where} must be an array of at least {minimum} strings")
    return [_text(item, f"{where}[{i}]") for i, item in enumerate(value, 1)]


def _map(value, where):
    if not isinstance(value, dict):
        raise ValueError(f"{where} must be an object")
    for name in value:
        _text(name, f"{where} key")
    return value


def _choice(value, where):
    _required_fields(value, {"required", "candidates"}, where)
    required = _strings(value["required"], f"{where}.required")
    candidates = value["candidates"]
    if not isinstance(candidates, list) or len(candidates) < 2:
        raise ValueError(f"{where}.candidates must contain at least two alternatives")
    names = set()
    for i, candidate in enumerate(candidates, 1):
        location = f"{where}.candidates[{i}]"
        _required_fields(candidate, {"name", "parts", "evidence"}, location)
        name = _text(candidate["name"], f"{location}.name")
        if name in names:
            raise ValueError(f"{location} repeats candidate {name!r}")
        names.add(name)
        _strings(candidate["parts"], f"{location}.parts")
        evidence = _map(candidate["evidence"], f"{location}.evidence")
        for fact, support in evidence.items():
            _text(support, f"{location}.evidence.{fact}")
    try:
        return select_example(required, candidates)
    except ValueError as error:
        raise ValueError(f"{where}: {error}") from error


@dataclass
class Actor:
    layer: dict
    slot: str | None = None
    opacity: float = 1
    frames: dict[float, dict] = field(default_factory=dict)

    def key(self, at, **pose):
        self.frames.setdefault(at, {"at": at}).update(pose)

    def freeze(self):
        if self.frames:
            return {**self.layer, "frames": [self.frames[at] for at in sorted(self.frames)]}
        return self.layer


def _actions(beat, slots, symbols, where):
    actions = {}
    for action in (*PLACEMENT_ACTIONS, *EMPHASIS_ACTIONS):
        location = f"{where}.{action}"
        if action in ("show", "move"):
            actions[action] = _map(beat.get(action, {}), location)
            for name, slot in actions[action].items():
                if _text(slot, f"{location}.{name}") not in slots:
                    raise ValueError(f"{location}.{name} refers to unknown slot {slot!r}")
        else:
            names = _strings(beat.get(action, []), location, minimum=0)
            if len(names) != len(set(names)):
                raise ValueError(f"{location} contains duplicate actors")
            actions[action] = names
        for name in actions[action]:
            if name not in symbols:
                raise ValueError(f"{location} refers to unknown actor {name!r}")
    return actions


def _animate(actors, actions, index, slots, where):
    # A replacement at the same position must stay legible even during the fade.
    # Compute both sets before changing any actors, including re-entry after a hide.
    clearing = {tuple(slots[actors[name].slot]) for name in actions["hide"]
                if name in actors and actors[name].slot is not None}
    replacing = clearing.intersection(tuple(slots[slot]) for slot in actions["show"].values())
    changed_actors = set()
    for name in dict.fromkeys(name for names in actions.values() for name in names):
        place = [action for action in PLACEMENT_ACTIONS if name in actions[action]]
        emphasis = [action for action in EMPHASIS_ACTIONS if name in actions[action]]
        if len(place) > 1 or len(emphasis) > 1 or (place == ["hide"] and emphasis):
            raise ValueError(f"{where} has conflicting actions for actor {name!r}")
        action = next(iter(place), None)
        accent = next(iter(emphasis), None)
        actor = actors.get(name)
        arriving = action == "show"
        if arriving:
            if actor and actor.slot is not None:
                raise ValueError(f"{where}: {name!r} is already shown; use move to change its slot")
            slot = actions["show"][name]
            x, y = slots[slot]
            opacity = DIMMED if accent == "dim" else 1
            if actor is None:
                layer = use(name, x, y, opacity=0 if index else opacity)
                actor = actors[name] = Actor(layer)
            actor.slot, actor.opacity = slot, opacity
            if index:
                start = index + 0.16 if (x, y) in replacing else index
                actor.key(start, x=x, y=y, opacity=0, scale=0.96, ease="hold")
                actor.key(index + 0.32, opacity=opacity, scale=1)
                changed_actors.add(name)
        elif actor is None or actor.slot is None:
            raise ValueError(f"{where}: show {name!r} before changing it")
        elif action == "hide":
            actor.key(index, opacity=actor.opacity)
            fade = 0.16 if tuple(slots[actor.slot]) in replacing else 0.32
            actor.key(index + fade, opacity=0)
            actor.slot = None
            changed_actors.add(name)
        elif action == "move":
            x, y = slots[actor.slot]
            slot = actions["move"][name]
            next_x, next_y = slots[slot]
            if (x, y) != (next_x, next_y):
                actor.key(index, x=x, y=y)
                actor.key(index + 0.58, x=next_x, y=next_y)
                changed_actors.add(name)
            actor.slot = slot

        if accent == "focus":
            if arriving and index:
                actor.key(index + 0.32, scale=1.10)
            else:
                actor.key(index, opacity=actor.opacity, scale=1)
                actor.key(index + 0.22, opacity=1, scale=1.10, ease="out")
            actor.key(index + 0.55, scale=1)
            actor.opacity = 1
            changed_actors.add(name)
        elif accent == "dim" and actor.opacity != DIMMED:
            actor.key(index, opacity=actor.opacity)
            actor.key(index + 0.32, opacity=DIMMED)
            actor.opacity = DIMMED
            changed_actors.add(name)
    return changed_actors


def _scene(value, slots, symbols, where):
    _required_fields(value, {"title", "background", "beats"}, where)
    title = _text(value["title"], f"{where}.title")
    beats = value["beats"]
    if not isinstance(beats, list) or not 1 <= len(beats) <= 12:
        raise ValueError(f"{where}.beats must contain 1–12 beats")
    actors = {}
    changed = set()
    spoken = []
    for index, beat in enumerate(beats):
        location = f"{where}.beats[{index + 1}]"
        _check_keys(beat, {"say", *PLACEMENT_ACTIONS, *EMPHASIS_ACTIONS}, location)
        spoken.append(_text(beat.get("say"), f"{location}.say"))
        actions = _actions(beat, slots, symbols, location)
        changed.update(_animate(actors, actions, index, slots, location))
    if not changed:
        raise ValueError(f"{where} needs a visible change beyond its opening composition")
    if _smells_like_doc_speak(" ".join(spoken)):
        raise ValueError(f"{where}: narration should start with the example or prediction")
    return scene(title, spoken, value["background"], [actor.freeze() for actor in actors.values()]), changed


def _artwork(symbols):
    """Identify actors with drawable content after the Stage validator checks references."""
    from functools import cache

    def draws(node):
        if node.get("opacity", 1) == 0 or node.get("scale", 1) == 0:
            return False
        kind = node["kind"]
        if kind == "use":
            return content(node["name"])
        if kind == "group":
            return any(map(draws, node["children"]))
        if kind == "text":
            return bool(node["text"].strip()) and node.get("fill", "#ffffff") != "none"
        filled = node.get("fill", "none" if kind == "path" else "#ffffff") != "none"
        stroked = node.get("stroke", "none") != "none" and node.get("sw", 1) > 0
        return filled or (stroked and node.get("draw", 1) > 0)

    @cache
    def content(name):
        return any(map(draws, symbols[name]))

    return content


def _artifacts(source):
    _required_fields(source, FILM_FIELDS, "film")
    for key in sorted(FILM_TEXT):
        _text(source[key], key)
    _strings(source["evidence"], "evidence")
    examples = _choice(source["examples"], "examples")
    views = _choice(source["views"], "views")
    symbols = _map(source["symbols"], "symbols")
    slots = _map(source["slots"], "slots")
    for name, point in slots.items():
        if not isinstance(point, list) or len(point) != 2 or not all(map(_number, point)):
            raise ValueError(f"slots.{name} must be an [x, y] pair of finite numbers")
    raw_scenes = source["scenes"]
    if not isinstance(raw_scenes, list) or not 1 <= len(raw_scenes) <= 8:
        raise ValueError("scenes must contain one to eight scenes")
    scenes, changes = zip(*(_scene(raw, slots, symbols, f"scenes[{i}]")
                            for i, raw in enumerate(raw_scenes, 1)))
    scenes = list(scenes)
    hook = scenes[0]["beats"][0]
    rule = source["rule"]
    if raw_scenes[-1]["beats"][-1]["say"] != rule:
        raise ValueError("the final spoken beat must match rule exactly")
    scenes[-1]["takeaway"] = rule
    names = dict.fromkeys(layer["name"] for item in scenes for layer in item["stage"]["layers"])
    example_parts = next(c["parts"] for c in examples["candidates"] if c["name"] == examples["choice"])
    diagnosis = dict(concept=source["concept"], core_bug=source["mechanism"],
                     why_user_is_confused=source["misconception"], fix=rule,
                     prompt=source["prompt"], evidence=source["evidence"],
                     moving_parts=list(dict.fromkeys([*example_parts, *names])),
                     critical_timeline=[beat for item in scenes for beat in item["beats"]])
    lesson = dict(lesson_title=source["title"], learning_goal=rule,
                  audience="The viewer asking the original question", hook=hook, takeaway=rule,
                  mental_model=dict(metaphor=views["choice"], mapping={name: name for name in names}),
                  lesson_arc=[item["title"] for item in scenes], examples=examples, views=views)
    plan = dict(title=lesson["lesson_title"], teacher_goal=lesson["learning_goal"],
                core_crux=diagnosis["core_bug"], metaphor=views["choice"], symbols=symbols, scenes=scenes)
    if len(diagnosis["core_bug"]) > 320:
        raise ValueError("mechanism must be at most 320 characters")
    issues = validate_stage_scenes(plan) + validate_alignment(diagnosis, lesson, plan)
    if len(scenes) >= 3:
        issues += validate_lesson(lesson)
    if len(scenes) >= 5:
        issues += validate_diagnosis(diagnosis)
    errors = [issue["msg"] for issue in issues if issue["level"] == "error"]
    if errors:
        raise ValueError("\n".join(errors))
    draws = _artwork(symbols)
    for index, actors in enumerate(changes, 1):
        if not any(map(draws, actors)):
            raise ValueError(f"scenes[{index}] changes actors without visible artwork")
    return {"diagnosis": diagnosis, "lesson": lesson, "visual-plan": plan}


def compile_film(source: dict, prefix: Path) -> None:
    """Validate the full source before writing any final artifact."""
    prefix = Path(prefix)
    try:
        data = {f"{prefix.name}.{kind}.json": json.dumps(artifact, ensure_ascii=False, indent=2,
                                                        allow_nan=False) + "\n"
                for kind, artifact in _artifacts(source).items()}
        prefix.parent.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=prefix.parent) as temp:
            for name, payload in data.items():
                if (prefix.parent / name).is_dir():
                    raise ValueError(f"output path is a directory: {prefix.parent / name}")
                (Path(temp) / name).write_text(payload, encoding="utf-8")
            for name in data:
                (Path(temp) / name).replace(prefix.parent / name)
    except (OSError, RecursionError) as error:
        raise ValueError(str(error)) from error


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key {key!r}")
        result[key] = value
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("film", type=Path)
    parser.add_argument("prefix", type=Path)
    args = parser.parse_args()
    try:
        source = json.loads(args.film.read_text(encoding="utf-8"), object_pairs_hook=_unique_object)
        compile_film(source, args.prefix)
    except (OSError, ValueError, RecursionError) as error:
        print(f"Film compilation failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
