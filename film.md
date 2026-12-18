# Film source

Write one `film.json` from the question and its evidence. Name the mistaken prediction, identify the decisive change, and say what the viewer can predict next. The same source generates the diagnosis, lesson, and Stage plan.

```bash
python3 -B "$skill/scripts/make_movie.py" film.json --out rehearsal --check
```

## What to write

| Field | Contents |
|---|---|
| `prompt`, `title`, `concept` | The viewer's question, a short film title, and the subject. |
| `misconception`, `mechanism`, `rule` | What the viewer expects, the fact that changes that prediction, and the condition they can apply next. |
| `evidence` | An array of nonempty strings describing trace observations, source locations, or the assumptions and results of an illustrative experiment. |
| `examples`, `views` | Each names `required` observations and provides at least two `candidates`. Each candidate has a `name`, `parts` array, and `evidence` object mapping demonstrated observations to concrete support. The compiler picks the first candidate with the fewest distinct parts that demonstrates every required observation and records the choice. Use those winners to design the film. The compiler checks the evidence fields. The author verifies the claims and the drawing. |
| `symbols` | Named static components drawn as [Stage nodes](stage.md). A component can contain `use` of other named components. Use distinct actor names for separate copies of shared art. Center movable artwork around local zero. |
| `slots` | A map of named resting places to `[x, y]` on the 1920 × 1080 canvas. Keep artwork above `y=920` to leave room for captions. |
| `scenes` | One to eight scenes with a `title`, `background` color, and `beats`. Use five to eight for a full lesson. Each scene allows up to twelve beats. A beat has a single-line `say` of up to 100 characters plus any visible actions. The final beat says `rule` verbatim. |

Actors begin each scene hidden. Once shown, they keep their place and appearance until a beat changes them. Place background shells before foreground actors in `show` so the foreground paints on top. Keep the initial composition stable before revealing the decisive change.

| Action | Input | What the viewer sees |
|---|---|---|
| `show` | `{"actor":"slot"}` | Opening actors start in place. Later arrivals fade and scale into place, including actors brought back after a hide. |
| `move` | `{"actor":"slot"}` | A visible actor travels from its current slot to the new one and settles during the beat. |
| `hide` | `["actor"]` | A visible actor fades out. Pair it with `show` at the same position to replace a value. The old actor fades away before its replacement appears. |
| `dim` | `["actor"]` | A visible actor recedes while its position stays stable. |
| `focus` | `["actor"]` | A visible actor returns to full opacity and briefly grows to draw attention. Focus can repeat and can accompany a show or move. |

Actors must be shown before moving, hiding, or changing emphasis. One actor can receive one placement or visibility action and one emphasis action in a beat, with hiding taking the actor out of view. Every scene needs at least one visible change after its initial composition. Keep names stable across scenes and use the important action at the beat that explains it. The compiler generates timing and easing. Slots specify resting positions once for the whole film.

## Small example

```json
{
  "prompt": "How can a delay be twenty minutes before a train moves?",
  "title": "Where the twenty minutes went",
  "concept": "Departure delay",
  "misconception": "A delay measures time spent moving slowly.",
  "mechanism": "Departure delay compares when a train leaves with when it was scheduled to leave.",
  "rule": "For a departure delay, compare the two departure times.",
  "evidence": ["Illustrative schedule has an 8:00 departure. The train stays at the platform until 8:20."],
  "examples": {
    "required": ["wait before departure"],
    "candidates": [
      {"name": "Platform wait", "parts": ["train", "departure clock"], "evidence": {"wait before departure": "Train sits at the platform until 8:20."}},
      {"name": "Slow trip", "parts": ["train", "route"], "evidence": {}}
    ]
  },
  "views": {
    "required": ["scheduled and actual times"],
    "candidates": [
      {"name": "Two clocks", "parts": ["scheduled time", "actual time"], "evidence": {"scheduled and actual times": "Both times remain on screen to compare."}},
      {"name": "Speed gauge", "parts": ["speed"], "evidence": {}}
    ]
  },
  "symbols": {
    "scheduled time": [{"kind":"text","text":"Scheduled 8:00","size":68,"anchor":"middle","fill":"#f7fafc"}],
    "actual time": [{"kind":"text","text":"Leaves 8:20","size":68,"anchor":"middle","fill":"#fadc83"}],
    "track": [{"kind":"path","d":"M-720 82 H720","stroke":"#8eafb9","sw":8}],
    "train": [
      {"kind":"rect","x":-144,"y":-46,"w":288,"h":95,"radius":30,"fill":"#fadc83"},
      {"kind":"rect","x":72,"y":-27,"w":54,"h":43,"radius":8,"fill":"#152f3f"},
      {"kind":"circle","x":-86,"y":57,"r":22,"fill":"#b8ced4"},
      {"kind":"circle","x":86,"y":57,"r":22,"fill":"#b8ced4"}
    ]
  },
  "slots": {"left clock":[530,480],"right clock":[1390,480],"rail bed":[960,690],"platform":[530,690],"departure":[1390,690]},
  "scenes": [{
    "title":"At the platform",
    "background":"#152f3f",
    "beats":[
      {"say":"Can this train be twenty minutes late before it moves?","show":{"track":"rail bed","train":"platform","scheduled time":"left clock"}},
      {"say":"At eight, it is still at the platform.","focus":["scheduled time"]},
      {"say":"It finally leaves at eight twenty.","show":{"actual time":"right clock"},"move":{"train":"departure"}},
      {"say":"For a departure delay, compare the two departure times.","focus":["scheduled time","actual time"]}
    ]
  }]
}
```

To render, run the build command in [SKILL.md](SKILL.md) with the film source and an unused output folder. Inspect the frames at the decisive beat.
