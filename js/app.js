// FM-1 Pocket Lab: a launcher for the M-VAVE FM-1's community firmwares and a touch front panel
// for fm1-emu (the emulator runs in an AudioWorklet: vendor/fm1-emu/worklet.js).
// The panel keeps the FM-1's layout (fm1-emu's panel coordinates, 1280 x 820); the knobs are
// horizontal wheel pickers in their places.

import { getCatalog, ORIGINAL_ID, BYO_ID, hubCard } from "./catalog.js";
import { fetchPackage } from "../vendor/fm1-emu/fwsc.js";
import { Wheel } from "./wheel.js";
import { Midi } from "./midi.js";

const $ = (s, el = document) => el.querySelector(s);
const ls = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ------------------------------------------------------------------ panel geometry (fm1-live/src/panel.rs)
// wheels: label, matrix encoder (null: the MASTER pot), centre x, y, radius of the knob it replaces
const WHEELS = [
  { label: "SELECT", enc: 0, x: 250, y: 135, r: 44 },
  { label: "PRESETS", enc: 6, x: 110, y: 295, r: 44 },
  { label: "ALGORITHM", enc: 1, x: 250, y: 295, r: 44 },
  { label: "KNOB1", enc: 2, x: 935, y: 120, r: 36 },
  { label: "KNOB2", enc: 3, x: 1027, y: 120, r: 36 },
  { label: "KNOB3", enc: 4, x: 1119, y: 120, r: 36 },
  { label: "KNOB4", enc: 5, x: 1211, y: 120, r: 36 },
  { label: "MASTER", enc: null, x: 110, y: 135, r: 44 },
];
const DEFAULT_MODES = ["endless", "endless", "stop", "stop", "stop", "stop", "stop", "stop"];
const BUTTONS = [["OCT-", 0, 62, 398, 112, 44], ["OCT+", 1, 186, 398, 112, 44]];
[[["FX", 2], ["SCL", 3], ["ENV", 4], ["LFO", 5], ["EDIT", 6], ["GLO", 7]],
 [["HOME", 8], ["SAVE", 9], ["ARP", 10], ["SEQ", 11], ["PLAY", 12], ["REC", 13]]].forEach((row, r) =>
  row.forEach(([n, id], i) => BUTTONS.push([n, id, 906 + i * 58, 232 + r * 76, 50, 64])));
const KEYS = (() => {
  const v = [], kw = 62, gap = 11, x0 = 61;
  [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 21, 23, 24, 26].forEach((n, i) => v.push({ id: 14 + n, x: x0 + i * (kw + gap), y: 680, w: kw, h: 106, black: false }));
  [[1, 0], [3, 1], [5, 2], [8, 4], [10, 5], [13, 7], [15, 8], [17, 9], [20, 11], [22, 12], [25, 14]].forEach(([n, after]) => {
    const cx = x0 + (after + 1) * (kw + gap) - gap / 2;
    v.push({ id: 14 + n, x: cx - kw / 2, y: 574, w: kw, h: 94, black: true });
  });
  return v;
})();
const CLOCKS = [60, 80, 100, 120, 160, 200, 240];
const POT_REST = 900;

// ------------------------------------------------------------------ state
const state = {
  tab: ls.get("fm1a.tab", "popular"),
  favs: new Set(ls.get("fm1a.favs", [])),
  catalog: null,
  fw: null,                    // firmware running
  mhz: ls.get("fm1a.mhz", 100),
  step: ls.get("fm1a.step", 14),
  pot: ls.get("fm1a.pot", POT_REST),
  // audio buffer: a phone's audio thread needs room (a larger buffer delays the keys a little)
  latency: ls.get("fm1a.latency", /Android|Mobile/i.test(navigator.userAgent) ? "balanced" : "interactive"),
  cal: new Array(8).fill(false),
  learnPick: false,
};

// ------------------------------------------------------------------ small UI helpers
let toastTimer = 0;
function toast(text, ms = 2200) {
  const t = $("#toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}
function overlay(html) {
  const o = $("#overlay");
  if (!html) { o.hidden = true; return; }
  $(".msg", o).innerHTML = html;
  o.hidden = false;
}

// ================================================================== launcher
async function loadCatalog(force = false) {
  const st = $("#catStatus");
  st.textContent = "Leyendo la lista de firmwares…";
  try {
    state.catalog = await getCatalog({ force });
    const c = state.catalog;
    const when = new Date(c.read).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" });
    st.textContent = `${c.firmwares.length} firmwares · lista leída ${when}` +
      (c.updated ? ` · Hub actualizado ${c.updated}` : "") + (c.stale ? ` · sin conexión, copia guardada (${c.error})` : "");
  } catch (e) {
    st.textContent = `No se pudo leer la lista (${e.message}). Hace falta internet la primera vez.`;
    state.catalog = { firmwares: [] };
  }
  renderCards();
}

function byId(id) { return state.catalog?.firmwares.find((f) => f.id === id); }

function renderCards() {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t.dataset.tab === state.tab));
  const q = $("#search").value.trim().toLowerCase();
  let list = (state.catalog?.firmwares || []).filter((f) => f.id !== BYO_ID);
  if (q) list = list.filter((f) => `${f.name} ${f.author} ${f.kind} ${f.about}`.toLowerCase().includes(q));
  const box = $("#cards");
  box.innerHTML = "";
  if (state.tab === "original") {
    const v15 = byId(ORIGINAL_ID);
    const byo = byId(BYO_ID);
    if (v15) box.appendChild(card(v15, { big: true, note: "Firmware de fábrica (V15). Con «↩ Original» vuelves a él desde cualquier firmware." }));
    box.appendChild(card(byo || { id: BYO_ID, name: "M-VAVE V16 (tu copia)", author: "M-VAVE" }, {
      big: true,
      note: "La V16 no se puede descargar desde esta app (el servidor de M-VAVE no lo permite). Bájala de <a href='https://www.m-vave.com/download' target='_blank' rel='noopener'>m-vave.com/download</a> (FM-1.fwsc) y ábrela aquí una vez: queda guardada.",
    }));
    return;
  }
  if (state.tab === "favs") {
    list = list.filter((f) => state.favs.has(f.id));
    if (!list.length) box.innerHTML = `<p class="hint">Aún no hay favoritos. Toca ☆ en una tarjeta.</p>`;
  } else if (state.tab === "popular") {
    list = list.filter((f) => f.installs7 || f.installs).sort((a, b) => b.installs7 - a.installs7 || b.installs - a.installs).slice(0, q ? 999 : 48);
  } else {
    list.sort((a, b) => a.name.localeCompare(b.name, "es"));
  }
  for (const f of list) box.appendChild(card(f));
}

function card(f, { big = false, note = "" } = {}) {
  const el = document.createElement("div");
  el.className = "card" + (big ? " big" : "") + (state.fw?.id === f.id ? " cur" : "");
  el.setAttribute("role", "button");
  el.tabIndex = 0;
  const fav = state.favs.has(f.id);
  const link = f.hub ? hubCard(f) : f.repo;
  el.innerHTML = `
    <button class="fav ${fav ? "on" : ""}" title="Favorito">${fav ? "★" : "☆"}</button>
    <h3>${esc(f.name)} <small class="by">${esc(f.version || "")}</small></h3>
    <div class="by">${esc(f.author || "")}${f.kind ? " · " + esc(f.kind) : ""}</div>
    <div class="about">${note || esc(f.about || "")}</div>
    <div class="meta">
      ${f.installs7 ? `<span class="tag hot">🔥 ${f.installs7}/sem</span>` : ""}
      ${f.installs ? `<span class="tag">⬇ ${f.installs}</span>` : ""}
      ${f.stars ? `<span class="tag">⭐ ${f.stars}</span>` : ""}
      ${f.tested === false ? `<span class="tag untested" title="Aún no probado en el emulador">sin probar</span>` : ""}
      ${f.beta ? `<span class="tag beta">beta</span>` : ""}
      ${f.minMhz ? `<span class="tag">${f.minMhz} MHz</span>` : ""}
      ${link ? `<a class="info" href="${esc(link)}" target="_blank" rel="noopener">info ↗</a>` : ""}
    </div>`;
  $(".fav", el).onclick = (e) => { e.stopPropagation(); toggleFav(f.id); renderCards(); };
  el.querySelectorAll("a").forEach((a) => a.addEventListener("click", (e) => e.stopPropagation()));
  el.onclick = () => play(f);
  el.onkeydown = (e) => { if (e.key === "Enter") play(f); };
  return el;
}

function toggleFav(id) {
  state.favs.has(id) ? state.favs.delete(id) : state.favs.add(id);
  ls.set("fm1a.favs", [...state.favs]);
}

// ================================================================== the emulator
let ac = null, node = null, wasm = null, seq = 0;
const waiters = new Map();

async function ensureAudio() {
  if (ac) { await ac.resume(); return; }
  if (!window.AudioWorkletNode) throw new Error("este navegador no tiene AudioWorklet (hace falta HTTPS y Chrome)");
  wasm ||= await (await fetch("vendor/fm1-emu/fm1_web.wasm")).arrayBuffer();
  ac = new AudioContext({ sampleRate: 44100, latencyHint: state.latency });
  await ac.audioWorklet.addModule("vendor/fm1-emu/worklet.js");
  node = new AudioWorkletNode(ac, "fm1", { numberOfInputs: 0, outputChannelCount: [2] });
  node.connect(ac.destination);
  node.port.onmessage = onWorklet;
  await ac.resume();
}
const send = (m) => node?.port.postMessage(m);

async function packageOf(f) {
  if (f.id === BYO_ID || f.byo) {
    const bytes = await idb.get("byo:" + f.id);
    if (bytes) return { bytes: new Uint8Array(bytes) };
    const file = await pickFile();
    if (!file) return null;
    const b = new Uint8Array(await file.arrayBuffer());
    await idb.set("byo:" + f.id, b.buffer);
    return { bytes: b };
  }
  return fetchPackage(f);
}

async function play(f) {
  const my = ++seq;              // a newer play, or going back, makes this one stale
  showPlayer(f);
  overlay(`Cargando <b>${esc(f.name)}</b>…`);
  goFullscreen();                // (while the tap still counts as a user gesture)
  try {
    await ensureAudio();
    const got = await packageOf(f);
    if (my !== seq) return;
    if (!got) { overlay(null); if (state.fw && state.fw !== f) showPlayer(state.fw); else backToLauncher(); return; }
    const clock = Math.max(state.mhz, f.minMhz || 0);
    const ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiters.delete(my); reject(new Error("el arranque tardó demasiado")); }, 30000);
      waiters.set(my, { resolve, reject, timer });
    });
    send({ type: "boot", seq: my, wasm: wasm.slice(0), package: got.bytes.slice().buffer, sectors: null, syx: null, script: null, mhz: clock, jit: true });
    await ready;
    state.fw = f;
    ls.set("fm1a.last", f.id);
    keysUp();
    send({ type: "pot", value: state.pot });
    state.cal.fill(false);
    renderCal();
    perf.reset();
    $("#perfWarn").hidden = true;
    setClockSelect(clock, f.minMhz || 0);
    renderModes();
    overlay(null);
    wakeLock();
  } catch (e) {
    if (my !== seq || e.cancelled) return;   // gone back to the list meanwhile
    overlay(`No arrancó <b>${esc(f.name)}</b>: ${esc(e.message || e)}<br><button class="primary" id="ovBack">Volver</button>`);
    $("#ovBack").onclick = () => { overlay(null); backToLauncher(); };
  }
}

function onWorklet(e) {
  const m = e.data;
  if (m.type === "booted") {
    const w = waiters.get(m.seq);
    if (w) { clearTimeout(w.timer); waiters.delete(m.seq); w.resolve(m); }
  } else if (m.type === "error") {
    const w = waiters.get(m.seq);
    if (w) { clearTimeout(w.timer); waiters.delete(m.seq); w.reject(new Error(m.message)); }
    else if (m.fatal) overlay(`El emulador se detuvo: ${esc(m.message)}<br><button class="primary" id="ovRe">Reiniciar</button>`), $("#ovRe").onclick = () => play(state.fw);
  } else if (m.type === "frame" && m.seq === seq) {
    if (m.lcd) drawLcd(m.lcd);
    if (m.leds) drawLeds(m.leds);
    perf.frame(m);
  }
}

// RGB565 -> RGBA, one table
const lcdCtx = $("#lcd").getContext("2d");
const lcdImg = lcdCtx.createImageData(240, 240);
const lcd32 = new Uint32Array(lcdImg.data.buffer);
const rgb = new Uint32Array(65536);
for (let p = 0; p < 65536; p++) {
  const r = Math.round((p >> 11) * 255 / 31), g = Math.round(((p >> 5) & 63) * 255 / 63), b = Math.round((p & 31) * 255 / 31);
  rgb[p] = 0xff000000 | (b << 16) | (g << 8) | r;
}
function drawLcd(px) {
  for (let i = 0; i < 57600; i++) lcd32[i] = rgb[px[i]];
  lcdCtx.putImageData(lcdImg, 0, 0);
}

const ledEls = new Map();   // matrix id -> element
const ledShown = new Map();
function drawLeds(leds) {
  // (only what changed: every restyle repaints gradients, costly on a phone)
  for (const [id, el] of ledEls) {
    const b = Math.round(Math.min(1, Math.sqrt((leds[id] || 0) * 11)) * 10) / 10;
    if (ledShown.get(id) === b) continue;
    ledShown.set(id, b);
    el.style.setProperty("--led", b);
  }
}

// The emulator's load: of the audio time an interval covered, how much the audio thread spent
// emulating (over 100%: this device cannot keep up, the sound breaks up and input lags), and the
// speed: emulated time against real time. Judged each second; 3 bad seconds in a row -> a warning
// with what may help (a larger audio buffer, a lower clock).
const perf = {
  reset() { Object.assign(this, { busy: 0, audioMs: 0, emuMs: 0, short: null, shortNew: 0, t0: performance.now(), bad: 0, warned: false, secs: 0, load: 0, speed: 1, jit: null, starved: 0 }); },
  frame(m) {
    const audioMs = (m.quanta || 0) * (m.frames || 128) / 44.1;
    this.busy += m.busy || 0;
    this.audioMs += audioMs;
    this.emuMs += m.emulated || 0;
    this.starved += m.starved || 0;
    if (this.short != null && m.short > this.short) this.shortNew += m.short - this.short;
    this.short = m.short;
    this.jit = m.jit;
    const now = performance.now();
    if (now - this.t0 < 1000) return;
    const real = now - this.t0;
    this.load = this.audioMs ? this.busy / this.audioMs : 0;
    this.speed = this.emuMs / real;
    this.secs++;
    const dropping = m.playing && this.shortNew > 2;
    const over = this.load > 0.95 || this.speed < 0.9;
    this.bad = this.secs > 3 && (over || dropping) ? this.bad + 1 : 0;
    showLoad(m, over || dropping);
    if (this.bad >= 3 && !this.warned) { this.warned = true; perfWarning(over); }
    Object.assign(this, { busy: 0, audioMs: 0, emuMs: 0, shortNew: 0, starved: 0, t0: now });
  },
};
perf.reset();
function showLoad(m, trouble) {
  const el = $("#load");
  el.textContent = m.halted ? "parado" : `${Math.round(perf.load * 100)}%`;
  el.classList.toggle("warn", trouble || !!m.halted);
  el.classList.toggle("ok", !trouble && !m.halted);
  el.title = `Carga del emulador · velocidad ${Math.round(perf.speed * 100)}% del tiempo real`;
  const j = perf.jit;
  $("#perfInfo").textContent = `carga ${Math.round(perf.load * 100)}% · velocidad ${Math.round(perf.speed * 100)}% · ` +
    `${state.mhz} MHz · búfer ${state.latency} · JIT ${j ? `${j.regions} bloques, ${j.failed} fallos${j.error ? " (" + j.error + ")" : ""}` : "–"}` +
    (ac ? ` · latencia salida ${Math.round(1000 * (ac.outputLatency || ac.baseLatency || 0))} ms` : "");
}
function perfWarning(over) {
  if (!state.fw) return;
  const clock = Math.max(state.mhz, state.fw.minMhz || 0);
  const lower = CLOCKS.filter((c) => c < clock && c >= (state.fw.minMhz || 0));
  const down = lower.length ? lower[Math.max(0, lower.length - 2)] : null;   // two steps down when it can
  const bigger = state.latency !== "playback";
  const box = $("#perfWarn");
  $("#perfText").textContent = over
    ? `Este aparato no llega a emular ${state.fw.name} en tiempo real a ${clock} MHz (carga ${Math.round(perf.load * 100)}%): por eso el sonido se corta y las teclas y ruedas responden tarde.`
    : `El sonido se corta aunque el emulador va a tiempo (carga ${Math.round(perf.load * 100)}%): el búfer de audio es pequeño para este aparato.`;
  const bDown = $("#perfDown"), bBig = $("#perfBig");
  bDown.hidden = !(over && down);
  if (down) { bDown.textContent = `Bajar a ${down} MHz`; bDown.onclick = () => { box.hidden = true; setClock(down); }; }
  bBig.hidden = !bigger;
  bBig.onclick = () => { box.hidden = true; setLatency("playback"); };
  box.hidden = false;
}
function setClock(c) {
  state.mhz = c;
  ls.set("fm1a.mhz", c);
  if (state.fw) play(state.fw);
}
async function setLatency(l) {
  state.latency = l;
  ls.set("fm1a.latency", l);
  // a new audio graph with that buffer, and the firmware booted in it
  const f = state.fw;
  try { await ac?.close(); } catch {}
  ac = null; node = null;
  if (f) play(f);
}

// ================================================================== front panel
const wheels = [];
function buildPanel() {
  const ctl = $("#controls");
  // trays as on the panel: OCT, buttons, keyboard
  ctl.insertAdjacentHTML("beforeend", `
    <div class="tray" style="left:44px;top:384px;width:272px;height:72px"></div>
    <div class="tray" style="left:892px;top:218px;width:362px;height:164px"></div>
    <div class="tray" style="left:40px;top:560px;width:1200px;height:240px"></div>`);
  WHEELS.forEach((w, i) => {
    const width = w.r === 44 ? 132 : 84;
    const el = document.createElement("div");
    el.className = "wheel";
    Object.assign(el.style, { left: `${w.x - width / 2}px`, top: `${w.y - 30}px`, width: `${width}px` });
    ctl.appendChild(el);
    const lab = document.createElement("div");
    lab.className = "wlabel";
    Object.assign(lab.style, { left: `${w.x - 80}px`, top: `${w.y + 38}px`, width: "160px" });
    lab.innerHTML = `<span class="cal"></span><span>${w.label}</span><span class="mode"></span>`;
    lab.onclick = () => { if (w.enc != null) { setMode(i, modeOf(i) === "stop" ? "endless" : "stop"); } };
    ctl.appendChild(lab);
    if (w.enc == null) {
      const v = document.createElement("div");
      v.className = "potval";
      Object.assign(v.style, { left: `${w.x - 40}px`, top: `${w.y - 52}px`, width: "80px" });
      ctl.appendChild(v);
      w.valEl = v;
    }
    w.el = el; w.lab = lab;
    w.wheel = new Wheel(el, {
      step: state.step,
      onTouch: () => { if (state.cal[i]) { state.cal[i] = false; renderCal(); } },
      onClicks: (c) => wheelClicks(i, c, false),
    });
    el.addEventListener("pointerdown", (e) => learnTap(e, { type: "wheel", i }), { capture: true });
    wheels.push(w);
  });
  showPot();

  for (const [name, id, x, y, w, h] of BUTTONS) {
    const b = document.createElement("div");
    b.className = "btn" + (id === 12 ? " play outline" : id === 13 ? " outline" : "");
    Object.assign(b.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    b.textContent = name;
    b.dataset.id = id;
    const held = new Set();
    b.addEventListener("pointerdown", (e) => {
      if (learnTap(e, { type: "button", id })) return;
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch {}
      if (!held.size) { pressButton(id, true); b.classList.add("down"); }
      held.add(e.pointerId);
    });
    const up = (e) => {
      if (!held.delete(e.pointerId)) return;
      if (!held.size) { pressButton(id, false); b.classList.remove("down"); }
    };
    b.addEventListener("pointerup", up);
    b.addEventListener("pointercancel", up);
    ctl.appendChild(b);
    ledEls.set(id, b);
  }

  const kb = $("#keys");
  // black keys last: on top of the white row's gaps
  for (const k of [...KEYS.filter((k) => !k.black), ...KEYS.filter((k) => k.black)]) {
    const el = document.createElement("div");
    el.className = "key" + (k.black ? " black" : "");
    Object.assign(el.style, { left: `${k.x}px`, top: `${k.y}px`, width: `${k.w}px`, height: `${k.h}px` });
    el.dataset.id = k.id;
    kb.appendChild(el);
    ledEls.set(k.id, el);
  }
  setupKeyboard();
}

function pressButton(id, down) {
  send({ type: "key", id, down });
  if (down && state.cal.some(Boolean)) { state.cal.fill(false); renderCal(); }  // a page may change
}

// wheel i turned by `clicks` (on screen or from a hardware knob)
function wheelClicks(i, clicks, fromHw) {
  const w = WHEELS[i];
  if (w.enc == null) {
    setPot(state.pot + clicks * 16);
  } else {
    send({ type: "enc", enc: w.enc, clicks });
  }
  if (fromHw) w.wheel.spin(Math.max(-12, Math.min(12, clicks)));
}
function setPot(v) {
  state.pot = Math.max(0, Math.min(1023, Math.round(v)));
  send({ type: "pot", value: state.pot });
  showPot();
  clearTimeout(setPot.t);
  setPot.t = setTimeout(() => ls.set("fm1a.pot", state.pot), 400);
}
function showPot() { const w = WHEELS[7]; if (w.valEl) w.valEl.textContent = `${Math.round(state.pot / 10.23)}%`; }

// ---- the MIDI keyboard's channel into the firmware, per firmware. SLOOP and the firmwares built on
// it: a keyboard on channel 1-3 always plays track 1-3, on 4-16 the selected track: 4 by default.
const isSloop = (f) => /sloop/i.test(`${f?.id} ${f?.name} ${f?.about}`);
function channelOf(f) {
  if (!f) return 0;
  const v = ls.get("fm1a.ch." + f.id, null);
  return v == null ? (isSloop(f) ? 4 : 0) : v;
}
function renderChannel() {
  const s = $("#chSel");
  if (!s.options.length) {
    s.add(new Option("El suyo (sin cambiar)", 0));
    for (let c = 1; c <= 16; c++) s.add(new Option(`Canal ${c}`, c));
  }
  s.value = channelOf(state.fw);
  s.disabled = !state.fw;
  $("#chHint").textContent = isSloop(state.fw)
    ? "SLOOP: canal 1–3 toca siempre la pista 1–3; canal 4 o más toca la pista seleccionada (ALGORITHM)."
    : "Canal por el que llegan al firmware las notas del teclado MIDI.";
}

// ---- wheel modes, per firmware
function modes() { return ls.get("fm1a.modes." + (state.fw?.id || "_"), null) || DEFAULT_MODES.slice(); }
function modeOf(i) { return WHEELS[i].enc == null ? "stop" : modes()[i] || DEFAULT_MODES[i]; }
function setMode(i, m) {
  const all = modes();
  all[i] = m;
  ls.set("fm1a.modes." + (state.fw?.id || "_"), all);
  renderModes();
  toast(`${WHEELS[i].label}: ${m === "stop" ? "con tope (calibra en extremos)" : "sin fin"}`);
}
function renderModes() {
  WHEELS.forEach((w, i) => { if (w.lab) $(".mode", w.lab).textContent = w.enc == null ? "" : modeOf(i) === "stop" ? "⇤⇥" : "∞"; });
  const box = $("#wheelModes");
  box.className = "wm";
  box.innerHTML = "";
  WHEELS.forEach((w, i) => {
    if (w.enc == null) return;
    const l = document.createElement("label");
    l.innerHTML = `<span>${w.label}</span><select><option value="stop">Con tope</option><option value="endless">Sin fin</option></select>`;
    const s = $("select", l);
    s.value = modeOf(i);
    s.onchange = () => setMode(i, s.value);
    box.appendChild(l);
  });
}
function renderCal() { WHEELS.forEach((w, i) => w.lab && $(".cal", w.lab).classList.toggle("on", !!state.cal[i])); }

// ---- multitouch keyboard: every finger its own note; sliding a finger moves to the next key
const fingers = new Map();       // pointerId -> key id
const keyCount = new Map();      // key id -> fingers on it
function keyAt(x, y) {
  const el = document.elementFromPoint(x, y);
  return el?.classList?.contains("key") ? Number(el.dataset.id) : null;
}
function keyDown(id) {
  const n = (keyCount.get(id) || 0) + 1;
  keyCount.set(id, n);
  if (n === 1) { send({ type: "key", id, down: true }); ledEls.get(id)?.classList.add("down"); }
}
function keyUp(id) {
  const n = (keyCount.get(id) || 0) - 1;
  if (n > 0) { keyCount.set(id, n); return; }
  keyCount.delete(id);
  send({ type: "key", id, down: false });
  ledEls.get(id)?.classList.remove("down");
}
function keysUp() { for (const id of [...keyCount.keys()]) { keyCount.set(id, 1); keyUp(id); } fingers.clear(); }
function setupKeyboard() {
  const kb = $("#keys");
  kb.addEventListener("pointerdown", (e) => {
    const id = keyAt(e.clientX, e.clientY);
    if (id == null) return;
    e.preventDefault();
    // (no setPointerCapture: on a touch screen the key already holds the finger's implicit capture,
    // its moves and its release still bubble up here, and the key under the finger is found by
    // position. Moving the capture fired lostpointercapture, which ended the note at once.)
    fingers.set(e.pointerId, id);
    keyDown(id);
  });
  kb.addEventListener("pointermove", (e) => {
    if (!fingers.has(e.pointerId)) return;
    const was = fingers.get(e.pointerId), id = keyAt(e.clientX, e.clientY);
    if (id === was) return;
    if (was != null) keyUp(was);
    fingers.set(e.pointerId, id);
    if (id != null) keyDown(id);
  });
  const end = (e) => {
    if (!fingers.has(e.pointerId)) return;
    const was = fingers.get(e.pointerId);
    fingers.delete(e.pointerId);
    if (was != null) keyUp(was);
  };
  kb.addEventListener("pointerup", end);
  kb.addEventListener("pointercancel", end);
  // (no long-press menu or text selection on the panel)
  $("#stage").addEventListener("contextmenu", (e) => e.preventDefault());
}

// PC keyboard (for trying it on a computer): two rows as a piano, from F3
const PC_KEYS = "awsedftgyhujkolp;'";
const PC_BUTTONS = { z: 0, x: 1, " ": 12, r: 13, h: 8 };
const pcHeld = new Set();
window.addEventListener("keydown", (e) => {
  if ($("#player").hidden || e.repeat || e.target.closest?.("input,select,dialog")) return;
  const k = e.key.toLowerCase();
  const n = PC_KEYS.indexOf(k);
  if (n >= 0 && !pcHeld.has(k)) { pcHeld.add(k); keyDown(14 + n); e.preventDefault(); }
  else if (k in PC_BUTTONS && !pcHeld.has(k)) { pcHeld.add(k); pressButton(PC_BUTTONS[k], true); e.preventDefault(); }
});
window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (!pcHeld.delete(k)) return;
  const n = PC_KEYS.indexOf(k);
  if (n >= 0) keyUp(14 + n);
  else if (k in PC_BUTTONS) pressButton(PC_BUTTONS[k], false);
});

// ---- fit the panel to the screen
function fit() {
  const wrap = $("#stageWrap"), stage = $("#stage");
  const W = 1280, H = 820, pad = 8;
  const s = Math.min((wrap.clientWidth - pad * 2) / W, (wrap.clientHeight - pad * 2) / H);
  stage.style.transform = `scale(${s})`;
  stage.style.left = `${(wrap.clientWidth - W * s) / 2}px`;
  stage.style.top = `${(wrap.clientHeight - H * s) / 2}px`;
}
addEventListener("resize", fit);

// ================================================================== MIDI
const midi = new Midi({
  wheelClicks: (i, c, hw) => wheelClicks(i, c, hw),
  wheelMode: (i) => modeOf(i),
  pot: (v) => setPot(v),
  padAction: (a, down) => {
    if (a.button == null) return;
    pressButton(a.button, down);
    ledEls.get(a.button)?.classList.toggle("down", down);
  },
  forward: (bytes) => send({ type: "midi", bytes }),
  channel: () => channelOf(state.fw),
  status: (text, ok, title = "") => { const el = $("#midiStatus"); el.textContent = text; el.classList.toggle("ok", ok); el.title = title; renderDevs(); },
  activity: (text) => {
    $("#midiMon").textContent = text;
    const el = $("#midiStatus");
    el.classList.add("act");
    clearTimeout(midi.actT);
    midi.actT = setTimeout(() => el.classList.remove("act"), 120);
  },
  calibrated: (i, on) => { state.cal[i] = on; renderCal(); },
  learnt: (what) => { endLearn(); toast(what === "pad" ? "✅ Pad enlazado" : "✅ Knob enlazado"); },
});

// learn: 🎓, then touch a wheel or a button on screen, then move the knob / hit the pad
function startLearn() {
  state.learnPick = true;
  learnBar("🎓 Toca la rueda o el botón que quieres controlar");
}
function learnTap(e, target) {
  if (!state.learnPick) return false;
  e.preventDefault();
  e.stopPropagation();
  state.learnPick = false;
  midi.startLearn(target);
  document.querySelectorAll(".learn").forEach((x) => x.classList.remove("learn"));
  (target.type === "wheel" ? WHEELS[target.i].el : ledEls.get(target.id))?.classList.add("learn");
  learnBar(target.type === "wheel" ? `🎛️ Mueve el knob para ${WHEELS[target.i].label}` : `🟦 Toca el pad para ${BUTTONS.find((b) => b[1] === target.id)[0]}`);
  return true;
}
function learnBar(text) {
  const bar = $("#learnBar");
  bar.hidden = false;
  bar.innerHTML = `<span>${text}</span><button class="ghost">Cancelar</button>`;
  $("button", bar).onclick = endLearn;
}
function endLearn() {
  state.learnPick = false;
  midi.cancelLearn();
  $("#learnBar").hidden = true;
  document.querySelectorAll(".learn").forEach((x) => x.classList.remove("learn"));
}

function renderDevs() {
  const box = $("#devs");
  const inputs = midi.inputs();
  if (!inputs.length) { box.innerHTML = `<p class="hint">Ningún aparato. Conéctalo por USB (con hub alimentado si son varios).</p>`; return; }
  box.innerHTML = "";
  for (const inp of inputs) {
    const d = document.createElement("div");
    d.className = "dev";
    d.innerHTML = `<span class="name">${esc(inp.name)}</span>
      <select><option value="auto">Automático</option><option value="keys">Teclas</option><option value="pads">Pads</option><option value="off">Ignorar</option></select>`;
    const s = $("select", d);
    s.value = midi.cfg.roles[inp.name] || "auto";
    s.onchange = () => { midi.cfg.roles[inp.name] = s.value; midi.save(); };
    box.appendChild(d);
  }
}

// ================================================================== views, settings
function showPlayer(f) {
  $("#launcher").hidden = true;
  $("#player").hidden = false;
  $("#fwName").textContent = f.name;
  const fav = () => {
    const on = state.favs.has(f.id);
    $("#favBtn").textContent = on ? "★" : "☆";
    $("#favBtn").classList.toggle("on", on);
  };
  $("#favBtn").onclick = () => { toggleFav(f.id); fav(); };
  fav();
  requestAnimationFrame(fit);
}
// Stop the firmware: the worklet drops its machine (nothing runs, nothing sounds) and the audio
// device is suspended until the next firmware starts. A boot under way is cancelled too.
function stopEmulator() {
  keysUp();
  endLearn();
  const stale = seq++;
  for (const [s, w] of waiters) {
    clearTimeout(w.timer);
    waiters.delete(s);
    w.reject(Object.assign(new Error("cancelado"), { cancelled: true }));
  }
  send({ type: "cancel-boot", seq: stale });
  ac?.suspend().catch(() => {});
  state.fw = null;
  lcdCtx.clearRect(0, 0, 240, 240);
  ledEls.forEach((el) => el.style.setProperty("--led", 0));
  ledShown.clear();
  perf.reset();
  $("#load").textContent = "–";
  $("#load").classList.remove("ok", "warn");
  lock?.release?.().catch(() => {});
  lock = null;
}

function backToLauncher() {
  stopEmulator();
  overlay(null);
  $("#player").hidden = true;
  $("#launcher").hidden = false;
  renderCards();
}

function setClockSelect(clock, floor) {
  const s = $("#mhz");
  s.innerHTML = "";
  for (const c of CLOCKS) {
    const o = new Option(`${c} MHz`, c);
    o.disabled = c < floor;
    s.add(o);
  }
  s.value = clock;
}

function goFullscreen() {
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen({ navigationUI: "hide" }).then(() => screen.orientation?.lock?.("landscape").catch(() => {})).catch(() => {});
  }
}
let lock = null;
async function wakeLock() {
  try { if (!lock || lock.released) lock = await navigator.wakeLock?.request("screen"); } catch {}
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("#player").hidden) wakeLock(); });

function pickFile() {
  return new Promise((resolve) => {
    const inp = $("#file");
    inp.value = "";
    inp.onchange = () => resolve(inp.files[0] || null);
    addEventListener("focus", () => setTimeout(() => resolve(inp.files[0] || null), 800), { once: true });
    inp.click();
  });
}

// IndexedDB: the user's own packages (M-VAVE's V16, any .fwsc opened)
const idb = (() => {
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open("fm1a", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction("kv", mode);
      const q = fn(t.objectStore("kv"));
      t.oncomplete = () => res(q?.result);
      t.onerror = () => rej(t.error);
    });
  };
  return { get: (k) => tx("readonly", (s) => s.get(k)), set: (k, v) => tx("readwrite", (s) => s.put(v, k)) };
})();

function wire() {
  document.querySelectorAll(".tab").forEach((t) => (t.onclick = () => { state.tab = t.dataset.tab; ls.set("fm1a.tab", state.tab); renderCards(); }));
  $("#search").oninput = () => renderCards();
  $("#refresh").onclick = () => loadCatalog(true);
  $("#back").onclick = backToLauncher;
  $("#origBtn").onclick = () => { const f = byId(ORIGINAL_ID); if (f) play(f); else toast("Lista no cargada todavía"); };
  $("#fsBtn").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : goFullscreen());
  $("#learnBtn").onclick = () => (state.learnPick || midi.learn ? endLearn() : startLearn());
  $("#settingsBtn").onclick = () => { renderDevs(); renderModes(); renderChannel(); $("#settings").showModal(); };
  $("#chSel").onchange = () => {
    if (!state.fw) return;
    send({ type: "midi", bytes: [0xb0 | ((channelOf(state.fw) || 1) - 1), 123, 0] });   // all notes off on the old channel
    ls.set("fm1a.ch." + state.fw.id, Number($("#chSel").value));
  };
  $("#mhz").onchange = () => setClock(Number($("#mhz").value));
  $("#latSel").value = state.latency;
  $("#latSel").onchange = () => setLatency($("#latSel").value);
  $("#perfClose").onclick = () => ($("#perfWarn").hidden = true);
  const stepIn = $("#stepIn");
  stepIn.value = state.step;
  $("#stepOut").textContent = state.step;
  stepIn.oninput = () => {
    state.step = Number(stepIn.value);
    $("#stepOut").textContent = state.step;
    ls.set("fm1a.step", state.step);
    wheels.forEach((w) => (w.wheel.step = state.step));
  };
  $("#forgetMidi").onclick = () => { midi.forget(); toast("Olvidado"); };
  $("#byoBtn").onclick = async () => {
    const file = await pickFile();
    if (!file) return;
    const b = new Uint8Array(await file.arrayBuffer());
    const id = "file:" + file.name;
    await idb.set("byo:" + id, b.buffer);
    $("#settings").close();
    play({ id, name: file.name.replace(/\.fwsc$/i, ""), byo: true });
  };
  setClockSelect(state.mhz, 0);
}

// ================================================================== start
window.fm1lab = { state, midi, send: (m) => send(m), audio: () => ac?.state, seq: () => seq, perfWarning: (o) => perfWarning(o), latency: () => ac && [state.latency, ac.baseLatency] };   // (for debugging from the console)
buildPanel();
wire();
renderModes();
loadCatalog();
midi.start();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
