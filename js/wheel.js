// Horizontal wheel picker: a ridged cylinder seen from the front. Dragging it sideways turns it;
// every `step` px is one click of the FM-1 encoder it stands for. A fling keeps it turning and
// slows down. Each wheel follows its own finger (pointer capture), so several turn at once.

const VIBRATE = typeof navigator.vibrate === "function";

export class Wheel {
  /**
   * @param {HTMLElement} el     the wheel's element (gets a .drum child)
   * @param {object} o
   * @param {(clicks:number)=>void} o.onClicks   relative clicks (+ = clockwise / right)
   * @param {number} [o.step=14]                 px per click
   * @param {()=>void} [o.onTouch]               a finger landed on it
   */
  constructor(el, { onClicks, step = 14, onTouch }) {
    this.el = el;
    this.onClicks = onClicks;
    this.step = step;
    this.onTouch = onTouch;
    this.offset = 0;        // px turned, drives the ridges' position
    this.acc = 0;           // px not yet sent as a click
    this.vel = 0;           // px/ms, for the fling
    this.pointer = null;
    this.drum = document.createElement("div");
    this.drum.className = "drum";
    el.appendChild(this.drum);
    el.addEventListener("pointerdown", (e) => this.down(e));
    el.addEventListener("pointermove", (e) => this.move(e));
    el.addEventListener("pointerup", (e) => this.up(e));
    el.addEventListener("pointercancel", (e) => this.up(e));
    el.addEventListener("wheel", (e) => {     // mouse wheel / trackpad on a PC
      e.preventDefault();
      this.turn(-Math.sign(e.deltaY || e.deltaX) * this.step);
    }, { passive: false });
  }

  down(e) {
    if (this.pointer !== null) return;      // one finger per wheel
    e.preventDefault();
    try { this.el.setPointerCapture(e.pointerId); } catch {}
    this.pointer = e.pointerId;
    this.lastX = e.clientX;
    this.lastT = e.timeStamp;
    this.vel = 0;
    cancelAnimationFrame(this.raf);
    this.el.classList.add("held");
    this.onTouch?.();
  }

  move(e) {
    if (e.pointerId !== this.pointer) return;
    // the stage is scaled: turn by what the finger moved on the wheel as drawn
    const scale = this.el.getBoundingClientRect().width / this.el.offsetWidth || 1;
    const dx = (e.clientX - this.lastX) / scale;
    const dt = Math.max(1, e.timeStamp - this.lastT);
    this.vel = 0.7 * this.vel + 0.3 * (dx / dt);
    this.lastX = e.clientX;
    this.lastT = e.timeStamp;
    this.turn(dx);
  }

  up(e) {
    if (e.pointerId !== this.pointer) return;
    this.pointer = null;
    this.el.classList.remove("held");
    if (e.type === "pointerup" && Math.abs(this.vel) > 0.25) this.fling();
  }

  fling() {
    let last = performance.now();
    const tick = (t) => {
      const dt = Math.min(40, t - last);
      last = t;
      this.vel *= Math.pow(0.994, dt);      // friction
      if (Math.abs(this.vel) < 0.05 || this.pointer !== null) return;
      this.turn(this.vel * dt);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  // turn by px; sends whole clicks
  turn(px) {
    this.offset += px;
    this.acc += px;
    const clicks = Math.trunc(this.acc / this.step);
    if (clicks) {
      this.acc -= clicks * this.step;
      this.onClicks(clicks);
      if (VIBRATE) navigator.vibrate(4);
    }
    this.draw();
  }

  // shown turning without sending (a hardware knob turned it)
  spin(clicks) {
    this.offset += clicks * this.step;
    this.draw();
  }

  draw() {
    // the shading stays, the ridges move
    this.drum.style.backgroundPosition = `0 0, ${this.offset.toFixed(1)}px 0`;
  }
}
