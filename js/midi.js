// MIDI controllers (Web MIDI): every input at once. Taken from daw-infantil's MIDI code (Akai
// LPK25 / MPK mini / LPD8): devices told apart by name (LPD/MPD/pad or channel 10 = pads), role
// overridable per device, knobs learnt per device and CC, the pots' jitter ignored.
//
// New here: a hardware knob drives an FM-1 encoder (relative). Its CC is absolute 0..127, so
// each change is sent as clicks (the difference). Reaching an end of its travel (0 or 127):
//  - "stop" wheels (parameters with limits): a burst of clicks pushes the FM-1's value to its own
//    limit, so knob and parameter line up from then on ("calibrated");
//  - "endless" wheels (menus, preset lists that wrap): while held at the end it keeps turning
//    slowly, like a joystick, and stops when moved away.

const KEY = "fm1a.midi";
const EDGE_LO = 0, EDGE_HI = 127, EDGE_LEAVE = 3, BURST = 160, REPEAT_MS = 110, JITTER = 2;

// default CCs (hardware knob order): MPK mini 70..77, LPD8 1..8 -> these wheels
export const KNOB_ORDER = [3, 4, 5, 6, 0, 1, 2, 7]; // KNOB1-4, SELECT, PRESETS, ALGORITHM, MASTER (indices of WHEELS)

export class Midi {
  constructor(h) {
    // h: { wheelClicks(i, clicks, fromHw), wheelMode(i), pot(v), padAction(action, down), forward(bytes), channel() (1..16: send the keyboard on it; 0: as it comes), status(text, ok), activity(text), calibrated(i, on) }
    this.h = h;
    this.cfg = Object.assign({ roles: {}, cc: {}, pads: {} }, JSON.parse(localStorage.getItem(KEY) || "{}"));
    this.knobs = new Map();   // "name|cc" -> { last, edge, timer }
    this.learn = null;        // { target: {type:'wheel',i} | {type:'button',id} }
    this.padHeld = new Set();
    this.access = null;
  }

  save() { localStorage.setItem(KEY, JSON.stringify(this.cfg)); }

  async start() {
    if (!navigator.requestMIDIAccess) { this.h.status("Sin Web MIDI (usa Chrome)", false); return; }
    try {
      this.access = await navigator.requestMIDIAccess();
    } catch {
      this.h.status("MIDI no permitido", false);
      return;
    }
    const hook = () => {
      for (const inp of this.access.inputs.values()) inp.onmidimessage = (e) => this.message(e);
      const names = this.inputs().map((i) => i.name);
      this.h.status(names.length ? `🎹 ${names.length}` : "🔌 sin MIDI", names.length > 0, names.join("\n"));
    };
    this.access.onstatechange = hook;
    hook();
  }

  inputs() {
    return this.access ? [...this.access.inputs.values()].filter((i) => i.state === "connected") : [];
  }

  role(name, ch) {
    const r = this.cfg.roles[name] || "auto";
    if (r !== "auto") return r;
    return /LPD|MPD|pad/i.test(name) || ch === 9 ? "pads" : "keys";
  }

  // learn: the next control touched on screen is the target, then the next hardware knob/pad is bound to it
  startLearn(target) { this.learn = { target }; }
  cancelLearn() { this.learn = null; }

  message(e) {
    const [st, d1, d2 = 0] = e.data;
    if (st >= 0xf0) return;                           // clock, sysex
    const cmd = st & 0xf0, ch = st & 0x0f, name = e.target.name || "?";
    this.h.activity(`${name} · ${cmd.toString(16)} ${d1} ${d2} · canal ${ch + 1}`);
    const role = this.role(name, ch);
    if (role === "off") return;

    if (cmd === 0xb0) return this.cc(name, d1, d2, ch);

    const isOn = cmd === 0x90 && d2 > 0, isOff = cmd === 0x80 || (cmd === 0x90 && d2 === 0);
    if (isOn || isOff || cmd === 0xc0) {
      const key = cmd === 0xc0 ? `${name}|pc${d1}` : `${name}|${d1}`;
      if (this.learn && this.learn.target?.type === "button" && (isOn || cmd === 0xc0)) {
        this.cfg.pads[key] = { button: this.learn.target.id };
        this.save();
        this.learn = null;
        this.h.learnt?.("pad");
        return;
      }
      const bound = this.cfg.pads[key];
      if (bound || role === "pads") {
        const action = bound ? bound : defaultPad(cmd === 0xc0 ? d1 : d1 - 36);
        if (action && action.button != null) {
          if (cmd === 0xc0) { this.h.padAction(action, true); setTimeout(() => this.h.padAction(action, false), 120); }
          else if (isOn) { this.padHeld.add(key); this.h.padAction(action, true); }
          else if (this.padHeld.delete(key)) this.h.padAction(action, false);
          return;
        }
        if (action?.midi === false) return;
      }
    }
    // notes, bend, aftertouch, program changes: to the FM-1's MIDI IN as they are
    this.out(cmd === 0xc0 || cmd === 0xd0 ? [st, d1] : [st, d1, d2], role === "keys");  // (pads keep theirs: drums on 10)
  }

  cc(name, cc, v, ch = 0) {
    const key = `${name}|${cc}`;
    if (this.learn) {
      if (this.learn.target?.type === "wheel") {
        // forget any other CC bound to this wheel on this device
        for (const k of Object.keys(this.cfg.cc)) if (k.startsWith(name + "|") && this.cfg.cc[k] === this.learn.target.i) delete this.cfg.cc[k];
        this.cfg.cc[key] = this.learn.target.i;
        this.save();
        this.knobs.delete(key);
        this.learn = null;
        this.h.learnt?.("knob");
      }
      return;
    }
    let i = this.cfg.cc[key];
    if (i == null) {
      if (cc >= 70 && cc <= 77) i = KNOB_ORDER[cc - 70];
      else if (cc >= 1 && cc <= 8 && /LPD/i.test(name)) i = KNOB_ORDER[cc - 1];
    }
    if (i == null) { this.out([0xb0 | ch, cc, v]); return; }   // not a knob of ours: to the firmware
    if (i === 7) { this.h.pot(Math.round(v / 127 * 1023)); return; }  // MASTER: absolute

    let k = this.knobs.get(key);
    if (!k) { k = { last: v, edge: 0, timer: 0, moved: false }; this.knobs.set(key, k); return; } // first value: where it is
    const d = v - k.last;
    if (!k.moved && Math.abs(d) < JITTER && v !== EDGE_LO && v !== EDGE_HI) return;  // pot jitter
    k.moved = true;
    k.last = v;
    if (d) this.h.wheelClicks(i, d, true);

    const edge = v <= EDGE_LO ? -1 : v >= EDGE_HI ? 1 : 0;
    if (edge) {
      const endless = this.h.wheelMode(i) === "endless";
      if (endless && !k.timer) {
        k.timer = setInterval(() => this.h.wheelClicks(i, edge, true), REPEAT_MS);
      }
      if (edge !== k.edge) {
        k.edge = edge;     // (a burst once per arrival: the jitter at the end does not repeat it)
        if (!endless) {
          this.h.wheelClicks(i, edge * BURST, true);   // the FM-1 clamps: now at its limit, as the knob
          this.h.calibrated(i, true);
        }
      }
    } else {
      if (k.timer) { clearInterval(k.timer); k.timer = 0; }   // off the end: stop auto-turning
      if (k.edge && (k.edge < 0 ? v - EDGE_LO : EDGE_HI - v) >= EDGE_LEAVE) k.edge = 0;
    }
  }

  // to the firmware's MIDI IN, on the channel the firmware wants for the keyboard (SLOOP: a
  // keyboard on channel 1-3 always plays track 1-3; on 4-16 it plays the selected track)
  out(bytes, rechannel = true) {
    const ch = rechannel ? this.h.channel?.() || 0 : 0;
    if (ch >= 1 && ch <= 16) bytes[0] = (bytes[0] & 0xf0) | (ch - 1);
    this.h.forward(bytes);
  }

  forget() { this.cfg = { roles: this.cfg.roles, cc: {}, pads: {} }; this.knobs.clear(); this.save(); }
}

// LPD8 / MPD pads 1..8 (notes 36..43; Prog Chng 0..7) -> FM-1 buttons
// bottom row 1-4: PLAY REC ARP SEQ · top row 5-8: OCT- OCT+ HOME EDIT
const PAD_BUTTONS = [12, 13, 10, 11, 0, 1, 8, 6];
function defaultPad(n) {
  return n >= 0 && n < 8 ? { button: PAD_BUTTONS[n] } : null;
}
