// The player sends one detent for one physics tick. Leave the next one
// clear so two taps of the same switch cannot merge at low frame rates.
import { CONTROL, controlFlag } from "./car-setup.js";

const switches = [
  [CONTROL.BRAKE_BALANCE, "Front brake", "Digit0", "0", -4, 4],
  [CONTROL.ABS, "ABS", "Minus", "−", -7, 5],
  [CONTROL.TC, "Traction", "Equal", "=", -7, 5],
];

export function gtSwitches(car) {
  if (car?.class !== "gt") return null;
  const commands = new Uint16Array(24);
  let first = 0, count = 0, sent = false;
  return {
    push(which, down = false) {
      if (count >= commands.length || !switches.some(row => row[0] === which)) return false;
      commands[(first + count++) % commands.length] = controlFlag(which, down);
      return true;
    },
    tick() {
      if (sent || !count) { sent = false; return 0; }
      sent = true;
      const value = commands[first];
      first = (first + 1) % commands.length;
      --count;
      return value;
    },
    clear() { first = count = 0; sent = false; },
    label(which, raw) {
      if (which === CONTROL.BRAKE_BALANCE) return (car.bias + raw) + "%";
      return raw === -7 ? "Off" : (7 + raw) + "/12";
    },
  };
}

export function wheelPanel(car, { get, read, allowed, click, confirm, hideStrategy }) {
  const changes = gtSwitches(car);
  if (!changes) return null;
  const panel = get("gtControls"), button = get("gtSwitches");
  button.hidden = false;
  get("gtKeys").hidden = false;
  const rows = switches.map(([id, label, code, key, min, max]) => {
    const pair = get("gtCtrl" + id), value = pair.querySelector("output");
    const [less, more] = pair.querySelectorAll("button");
    const step = down => { if (allowed() && changes.push(id, down)) click(id, down); };
    less.onclick = () => step(true);
    more.onclick = () => step(false);
    less.setAttribute("aria-label", "Decrease " + label);
    more.setAttribute("aria-label", "Increase " + label);
    pair.title = key + " to increase, Shift + " + key + " to decrease";
    return { id, label, code, min, max, less, more, value, step };
  });
  function refresh(command = 0) {
    for (const r of rows) {
      const raw = read(r.id), text = changes.label(r.id, raw);
      if (r.value.textContent !== text) r.value.textContent = text;
      r.less.disabled = raw <= r.min;
      r.more.disabled = raw >= r.max;
      if ((command >> 8 & 15) === r.id) confirm(r.label, text);
    }
  }
  function show(open) {
    if (open && !allowed()) return;
    button.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
    if (open) { hideStrategy(); refresh(); }
  }
  button.onclick = () => show(panel.hidden);
  get("gtClose").onclick = () => { show(false); button.focus({ preventScroll: true }); };
  return {
    tick: changes.tick, refresh,
    close() { show(false); },
    reset() { show(false); changes.clear(); },
    key(e) {
      if (e.code === "Escape" && !panel.hidden) { show(false); return true; }
      if (!allowed()) return false;
      if (e.code === "F4") { show(panel.hidden); return true; }
      const row = rows.find(r => r.code === e.code);
      if (row) row.step(e.shiftKey);
      return !!row;
    },
  };
}

// Compare against the actual per-corner pressure and crank torque ratios.
// A cut can start and end between screen refreshes. Retain its peak and
// count new valve strokes on physics time, including after a replay seek.
export class GTInterventions {
  constructor() { this.reset(); }
  reset() {
    this.tick = -1;
    this.lastStroke = -100;
    this.absCut = this.tcCut = this.axle = this.previous = this.stroke = 0;
    this.falling = false;
  }
  observe(sim, tick) {
    if (!sim?.aid || !Number.isFinite(tick)) return;
    if (tick < this.tick || tick > this.tick + 80) this.reset();
    if (tick === this.tick) return;
    const elapsed = this.tick < 0 ? 1 : tick - this.tick;
    this.tick = tick;
    const front = 1 - Math.min(sim.aid(0), sim.aid(1)), rear = 1 - Math.min(sim.aid(2), sim.aid(3));
    const cut = Math.max(front, rear);
    const falling = cut > .035 && cut - this.previous > .004;
    if (falling && !this.falling && tick - this.lastStroke >= 11) {
      this.lastStroke = tick;
      this.stroke = (this.stroke + 1) & 65535;
    }
    this.falling = falling;
    this.previous = cut;
    // Decay in ticks. A sustained cut must stay proportional to the bite.
    const fade = Math.max(0, 1 - elapsed / 16);
    this.absCut = Math.max(cut, this.absCut * fade);
    this.tcCut = Math.max(1 - sim.aid(4), this.tcCut * fade);
    if (cut >= this.absCut && cut > .01) this.axle = rear > front ? 2 : 1;
    if (this.absCut < .01) this.absCut = this.axle = 0;
    if (this.tcCut < .01) this.tcCut = 0;
  }
}
