// Firmware list: fm1-emu's checked list (firmwares that already ran in the emulator, with the
// clock each needs) joined with The Firmware Hub's catalog (popularity: installs this week, all
// time, stars). The Hub asks to be read at most once a day: both lists are kept in localStorage
// with the time they were read, and read again only after 24 h (or when the user asks).
//
// Firmware list: The Firmware Hub – https://thefirmwarehub.com (CC-BY-4.0)

const EMU_LIST = "https://joakimeriksson.github.io/fm1-emu/firmwares.json";
const HUB = "https://thefirmwarehub.com/";
const HUB_LIST = HUB + "catalog.json";
const DAY = 24 * 3600 * 1000;
const KEY = "fm1a.catalog";

export const ORIGINAL_ID = "mvave-v15";   // M-VAVE's stock firmware, Apache-2.0, served by the Hub
export const BYO_ID = "mvave";             // M-VAVE's current V16: the user's own copy of FM-1.fwsc

function httpsUrl(u, base) {
  try {
    const url = new URL(u, base);
    return url.protocol === "https:" ? url.href : null;
  } catch { return null; }
}

// What is kept of the Hub's 1.1 MB catalog: per firmware only what the list shows.
function slimHub(hub) {
  const out = {};
  for (const h of Array.isArray(hub?.firmwares) ? hub.firmwares : []) {
    if (!h || typeof h.id !== "string") continue;
    out[h.id] = {
      name: h.name, author: h.author || "", what: h.what || "",
      kind: Array.isArray(h.kind) ? h.kind.join(", ") : (h.kind || ""),
      installs: h.installs || 0, installs7: h.installs7 || 0, stars: h.stars || 0,
      beta: !!h.beta, repo: h.repo ? `https://github.com/${h.repo}` : null,
      pkg: h.pkg ? httpsUrl(h.pkg, HUB) : null, version: h.version == null ? "" : String(h.version),
      lic: h.lic || "",
    };
  }
  return { updated: hub?.updated || "", firmwares: out };
}

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
}

// The joined list, from the copy kept when it is less than a day old (unless `force`).
// Returns { firmwares, read, updated, stale }: stale when the network failed and an old copy is used.
export async function getCatalog({ force = false } = {}) {
  let kept = load();
  const fresh = kept && Date.now() - kept.read < DAY;
  if (!fresh || force) {
    try {
      const [emu, hub] = await Promise.all([
        fetch(EMU_LIST, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(`fm1-emu: ${r.status}`); return r.json(); }),
        fetch(HUB_LIST, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(`Hub: ${r.status}`); return r.json(); }),
      ]);
      kept = { read: Date.now(), emu, hub: slimHub(hub) };
      try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* full: use it this time only */ }
    } catch (e) {
      if (!kept) throw e;
      return { ...join(kept), stale: true, error: String(e.message || e) };
    }
  }
  return { ...join(kept), stale: false };
}

function join({ read, emu, hub }) {
  const list = [];
  const known = new Set();
  const skipped = emu.skipped || {};
  for (const f of emu.firmwares || []) {
    const h = hub.firmwares[f.hub || f.id] || null;
    known.add(f.id);
    if (f.hub) known.add(f.hub);
    list.push({
      ...f,
      kind: h?.kind || "",
      installs: h?.installs || 0,
      installs7: h?.installs7 || 0,
      stars: h?.stars || 0,
      beta: h?.beta || false,
      tested: true,
    });
  }
  // the Hub's firmwares fm1-emu has not run yet: playable, marked as not checked
  for (const [id, h] of Object.entries(hub.firmwares)) {
    if (known.has(id) || skipped[id] || !h.pkg) continue;
    list.push({
      id, name: h.name, author: h.author, about: h.what, version: h.version, license: h.lic,
      repo: h.repo || `${HUB}#fw-${id}`, package: h.pkg, hub: id, kind: h.kind,
      installs: h.installs, installs7: h.installs7, stars: h.stars, beta: h.beta, tested: false,
    });
  }
  return { firmwares: list, read, updated: hub.updated };
}

export const hubCard = (f) => `${HUB}#fw-${f.hub || f.id}`;
export const HUB_URL = HUB;
