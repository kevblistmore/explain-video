# Drawing reference

For a new film use the static Layer vocabulary below inside film.json. The full scene example and frame syntax on this page describe compiled output and legacy visual plans.

A stage scene fills 1920 × 1080. Keep artwork above y=920. The player burns the current beat into a dark bottom strip. The scene title is metadata. Draw any visible heading yourself. Use a visual-plan object containing a title, core_crux and scenes. Optional symbols live at the top level.

```json
{
  "title": "The handoff",
  "core_crux": "The same item moves from the sender to the receiver.",
  "symbols": {
    "item": [
      {"kind":"circle","r":72,"fill":"#ffd36a"},
      {"kind":"text","text":"7","size":64,"anchor":"middle","y":21,"fill":"#101820"}
    ]
  },
  "scenes": [{
    "title": "Track item seven",
    "diagram": "stage",
    "duration_s": 7,
    "beats": ["Follow item seven.", "The receiver takes it from the sender."],
    "narration": "Follow item seven. The receiver takes it from the sender.",
    "stage": {
      "background":"#132e38",
      "layers":[
        {"kind":"text","x":440,"y":650,"anchor":"middle","text":"Sender","size":56},
        {"kind":"text","x":1480,"y":650,"anchor":"middle","text":"Receiver","size":56},
        {"kind":"path","d":"M440 440 H1480","stroke":"#84dec2","sw":6},
        {"kind":"use","name":"item","x":440,"y":440,"frames":[{"at":1,"x":440},{"at":1.58,"x":1480}]}
      ]
    },
    "takeaway":"Follow the same item through the handoff."
  }]
}
```

Use the example above as a standalone excerpt. For complete stage lessons, use the diagnosis mechanism verbatim as core_crux, the same lesson title, the hook as the first beat and the takeaway as both the last beat and the final scene takeaway. The trio validator checks these against each other.

| Layer | Local geometry and options |
|---|---|
| rect | Top left at origin. Positive w and h, optional radius. |
| circle | Center at origin. Positive r. |
| path | SVG path commands in d. Optional draw from 0 to 1 reveals a stroke. Use one continuous subpath for sequential drawing. |
| text | Single line in text. Baseline at y. Use size, weight, tracking, fill, font (sans, mono, serif) and anchor (start, middle, end). |
| group | children array with its own coordinate system. |
| use | name of a static symbol. Nesting is supported. Cycles are rejected. |

Layers paint back to front. Shapes accept fill and stroke in six-digit hex or none, plus sw for stroke width. Paths default to no fill. Each node has optional x, y, rotate in degrees, scale and opacity. Scale and rotation act around local zero before translation. Center the artwork around zero for pivoting. No external assets, raw markup, custom scripts or style strings are evaluated by stage.

Each scene has 1–12 beats, up to 100 characters per beat. Narration is the exact single-space join of beats. Timings come from decoded audio, or equal divisions of duration_s in silent mode. In frames, at=0 starts the first beat, at=1 starts the second and at=1.5 lands halfway into the second. The endpoint is exclusive. Settle before the end. Key times must increase. Each property interpolates independently from its starting value. Repeat a value at the point movement should begin. Otherwise the motion starts at time zero. The destination key may specify ease as smooth (default), out, linear or hold (jump). Animate instances of symbols. Static definitions cannot contain frames. Stay within 5,000 expanded nodes per scene.
