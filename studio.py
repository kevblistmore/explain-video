"""Small, optional authoring helpers. Only the resulting JSON crosses into the renderer.

Compose your own components as functions of a trace, reuse static drawings via
symbols, and animate their instances against the spoken beats. No topic registry.
"""
import json
from pathlib import Path


def key(at, **pose):
    return dict(at=at, **pose)


def group(children, x=0, y=0, **pose):
    return dict(kind="group", children=list(children), x=x, y=y, **pose)


def use(name, x=0, y=0, **pose):
    return dict(kind="use", name=name, x=x, y=y, **pose)


def text(value, x, y, size, fill, **options):
    return dict(kind="text", text=str(value), x=x, y=y, size=size, fill=fill, **options)


def rect(x, y, w, h, fill, radius=0, **options):
    return dict(kind="rect", x=x, y=y, w=w, h=h, fill=fill, radius=radius, **options)


def circle(x, y, r, fill, **options):
    return dict(kind="circle", x=x, y=y, r=r, fill=fill, **options)


def path(d, fill="none", **options):
    return dict(kind="path", d=d, fill=fill, **options)


def reveal(node, at, span=0.18, rise=18):
    """Entrance relative to the node's own position. Preserve any inner motion."""
    return group([node], opacity=0, y=rise, frames=[
        key(at, opacity=0, y=rise), key(at+span, opacity=1, y=0, ease="out")
    ])


def scene(title, beats, background, layers, **details):
    """One utterance per cue. The voice plan replaces the silent time estimate."""
    beats = [line.strip() for line in beats]
    narration = " ".join(beats)
    return dict(title=title, beats=beats, narration=narration,
                duration_s=round(max(3, len(narration.split()) / 2.6 + .4 * len(beats)), 1),
                diagram="stage", stage=dict(background=background, layers=list(layers)), **details)


def select_example(required, candidates):
    """Choose among grounded examples by coverage, then fewest moving parts.

    Candidates describe observed facts, not keyword hits. An author must supply
    evidence for every required distinction. Preserve the rationale in the lesson.
    """
    required = set(required)
    if not required or not candidates:
        raise ValueError("Name the distinctions to teach and candidate examples")
    comparisons = []
    for c in candidates:
        evidence = c["evidence"]
        missing = sorted(k for k in required if not str(evidence.get(k) or "").strip())
        comparisons.append(dict(**c, missing=missing))
    viable = [c for c in comparisons if not c["missing"] and c["parts"]]
    if not viable:
        raise ValueError(f"No example demonstrates all required facts: {comparisons}")
    winner = min(viable, key=lambda c: len(set(c["parts"])))
    return {"choice": winner["name"], "required": sorted(required), "candidates": comparisons}


def publish(prefix, diagnosis, lesson, scenes, symbols=None):
    """Write the skill's trio from shared sources so teaching metadata agrees."""
    prefix = Path(prefix)
    prefix.parent.mkdir(parents=True, exist_ok=True)
    plan = dict(title=lesson["lesson_title"], teacher_goal=lesson["learning_goal"],
                core_crux=diagnosis["core_bug"], metaphor=lesson["mental_model"]["metaphor"],
                symbols=symbols or {}, scenes=scenes)
    if not scenes or scenes[0]["beats"][0] != lesson["hook"]:
        raise ValueError("Use the learner's hook as the first spoken beat")
    if scenes[-1]["beats"][-1] != lesson["takeaway"]:
        raise ValueError("Say the transfer rule in the final beat")
    scenes[-1]["takeaway"] = lesson["takeaway"]
    lesson = {**lesson, "lesson_arc": [s["title"] for s in scenes]}
    for kind, data in [("diagnosis", diagnosis), ("lesson", lesson), ("visual-plan", plan)]:
        Path(f"{prefix}.{kind}.json").write_text(
            json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
