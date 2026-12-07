# fm1-emu (vendored)

Files from [joakimeriksson/fm1-emu](https://github.com/joakimeriksson/fm1-emu), MIT licence (see LICENSE),
taken from its GitHub Pages build `badaa01` (master, 2026-12-07):

- `fm1_web.wasm` — the emulator (JieLi AC791N, two pi32v2 cores) built from `crates/fm1-web`.
- `worklet.js` — unchanged: runs the machine in the AudioWorklet.
- `fwsc.js` — one change: `MAX_PACKAGE` defined here instead of imported from `persistence.js`.

To update: download the three files again from https://joakimeriksson.github.io/fm1-emu/ (same build of all three).
