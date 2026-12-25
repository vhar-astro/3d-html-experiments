# Visual review

The visual gate asks for a critic that sees only the renders, never the code or the reasoning behind them. Each round a
fresh reviewer (a separate agent, started with nothing but the path of one folder) got:

- six stills, one fixed camera pose per dimension, 2560x1440, lossless, plus 1:1 quadrant tiles;
- the scripted 60 s fly-through as a 60 fps recording, with contact sheets, overview frames, bursts of consecutive
  lossless frames with difference images, the frames around each of the six portal crossings and a frame-to-frame
  change scan;
- the instructions in [`instructions.md`](instructions.md) and the review of the previous round.

It returned prioritized defects on the scale BLOCKER / MAJOR / MODERATE / MINOR. Work continued until a round reported
nothing above MINOR. The isolation is by instruction and a separate folder, not by a sandbox.

| round | state reviewed | above MINOR | BLOCKER | MAJOR | MODERATE | MINOR | review |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | working tree just before `e123534` | 7 | 0 | 2 | 5 | 5 | [round1.md](round1.md) |
| 2 | `5e24f94` | 5 | 0 | 0 | 5 | 8 | [round2.md](round2.md) |
| 3 | `c77b03a` | 2 | 0 | 1 | 1 | 7 | [round3.md](round3.md) |
| 4 | `951cc94` | 3 | 0 | 0 | 3 | 7 | [round4.md](round4.md) |
| 5 | `c6006ef` | **0** | 0 | 0 | 0 | 7 | [round5.md](round5.md), the final review |

Rounds 3 and 4 found defects in time (one-frame pops, strobing near façades, a one-frame glow) that had been present
since round 1 and had gone unnoticed; the change scan in the review pack flags a frame only at three times the local
level and missed them. From round 5 on, every recording was first checked with the method the round-4 critic used,
`tools/pulsescan.py` (one-frame pulses per half-second of the tour).

## What the final review leaves open (all MINOR)

1. Portals: from a distance a rift still reads mostly as a tinted swirl; the destination becomes recognisable in about
   the last 1 to 1.5 s of the approach.
2. Cells: the waist of the dividing cell is faceted in the fixed still.
3. Crystals: thin rim highlights are beaded on shallow angles.
4. Bubbles: outer rims are slightly stepped when enlarged.
5. Bridges: arch curves show pixel steps, and near stone faces carry vertical streaks.
6. Bridges: the waterfalls are columns of separate dashes.
7. Crystals: the floor in the first 4.5 s is a nearly featureless dark plane.
