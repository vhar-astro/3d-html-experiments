Bridges layout generator: `layout.json` holds the hand-placed hero bridges (`_heroes`) and keep-out capsules (`_keep`); `gen.py` solves the stair link and emits the WGSL tables.
Run `python3 tools/bridges-layout/regen.py` from anywhere; it rewrites only the block between `// <gen>` and `// </gen>` in src/dims/bridges.wgsl.
Edit layout.json (or FAMS at the top of gen.py for the five infinite families), re-run, then render with tools/shot.mjs.
