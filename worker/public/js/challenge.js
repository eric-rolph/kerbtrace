// A lap as a link: whoever opens it can race that lap. Names come from strangers and are only ever text.
import { fmtMs } from "./lap.js";
import { availableCars, carOf } from "./car-classes.js";
import { offeredCar, sameLapCar } from "./lap-car.js";

const $ = (id) => document.getElementById(id);
const HEX16 = /^[0-9a-f]{16}$/;

/** A challenge without a car predates selection and means the single-seater. */
export function readChallenge(location) {
  const q = new URLSearchParams(location?.search ?? "");
  const track = (q.get("t") ?? "").toLowerCase(), vs = (q.get("vs") ?? "").toLowerCase();
  const ids = q.getAll("car");
  const carModel = ids.length ? availableCars.find(car => car.id === ids[0])?.model : 0;
  if (!HEX16.test(track) || ids.length > 1 || carModel === undefined) return null;
  return { track, vs: HEX16.test(vs) ? vs : null, ...(carModel ? { carModel } : {}) };
}
export function challengeLink(origin, track, key = null, carModel = 0) {
  if (!offeredCar(carModel)) throw new RangeError("Unknown car");
  const q = new URLSearchParams({ t: track });
  if (key) q.set("vs", String(key).slice(0, 16));
  if (carModel) q.set("car", carOf(carModel).id);
  return `${origin}/?${q}`;
}
/** What the card says: { text, go: label or null, entry, rank }. */
export function challengeCard(asked, { hash, entries = [], archived = false } = {}) {
  if (!asked) return null;
  if (asked.track !== hash) {
    return { text: archived ? "That circuit is over, but you can still drive it in Practice." : "That circuit is over. A new one is live, the same for everyone.", go: archived ? "Open it" : "Drive this one", old: true };
  }
  const i = asked.vs ? entries.findIndex((e) => String(e.pubkey ?? "").startsWith(asked.vs)) : -1;
  if (i < 0) return { text: asked.vs ? "That lap is no longer in the standings. Set your own." : "A friend sent you this circuit. How fast are you?", go: "Drive" };
  return { text: `${entries[i].name} drove ${fmtMs(entries[i].ms)}. Can you beat it?`, go: "Accept", entry: entries[i], rank: i + 1 };
}
export function challengeText({ ms, circuit }) { return `I drove ${fmtMs(ms)} on ${circuit}. Can you beat it?`; }

const MEDAL = { gold: "#ffd038", silver: "#cfd9e6", bronze: "#e29a68" };
/** The picture that goes with the link, 1200 x 630. */
export function drawCard(ctx, { ms, name, medal, circuit }) {
  const W = 1200, H = 630, fit = (text, font, size, room) => {
    do ctx.font = font.replace("#", size); while (ctx.measureText(text).width > room && (size -= 2) > 20);
  };
  const back = ctx.createLinearGradient(0, 0, W, H);
  back.addColorStop(0, "#0a1120"); back.addColorStop(1, "#1a2a44");
  ctx.fillStyle = back; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#f43b31"; ctx.fillRect(0, 0, 14, H);
  const { points, viewBox } = circuit.route, [, , w, h] = viewBox.split(" ").map(Number), k = Math.min(500 / w, 430 / h);
  ctx.save();
  ctx.translate(890 - w * k / 2, 300 - h * k / 2); ctx.scale(k, k);
  ctx.beginPath(); points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#060b14"; ctx.lineWidth = 24 / k; ctx.stroke();
  ctx.strokeStyle = "#f4f8ff"; ctx.lineWidth = 9 / k; ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "#f6f9fe"; ctx.textBaseline = "alphabetic";
  ctx.font = 'italic 800 54px Barlow, sans-serif'; ctx.fillText("KERBTRACE", 64, 96);
  ctx.fillStyle = "#b9c7da"; fit(circuit.name, '600 #px "Titillium Web", sans-serif', 40, 520); ctx.fillText(circuit.name, 64, 200);
  ctx.fillStyle = "#59e1d6"; ctx.font = '700 118px "JetBrains Mono", monospace'; ctx.letterSpacing = "-6px"; ctx.fillText(fmtMs(ms), 58, 340); ctx.letterSpacing = "0px";
  if (name) { ctx.fillStyle = "#fff"; fit(name, '700 #px "Titillium Web", sans-serif', 46, medal ? 380 : 520); ctx.fillText(name, 64, 412); }
  if (medal) {
    const x = name ? 64 + ctx.measureText(name).width + 34 : 82;
    ctx.fillStyle = MEDAL[medal]; ctx.beginPath(); ctx.arc(x, 398, 15, 0, 7); ctx.fill();
    ctx.font = '600 32px "Titillium Web", sans-serif'; ctx.fillText(medal[0].toUpperCase() + medal.slice(1), x + 26, 409);
  }
  ctx.fillStyle = "#fff"; ctx.font = '700 44px "Titillium Web", sans-serif'; ctx.fillText("Can you beat it?", 64, 548);
}

export const challenge = {
  asked: undefined, shown: false,
  read(location) { return readChallenge(location); },
  /** Standings are in: show the card once if the address asks for it. */
  arrive({ hash, entries, race, archive = null, find = null, carModel = 0 }) {
    if (this.asked === undefined) this.asked = readChallenge(globalThis.location);
    if (!this.asked || this.shown || !sameLapCar(this.asked.carModel, carModel) || document.body.classList.contains("racing")) return;
    const card = challengeCard(this.asked, { hash, entries, archived: Boolean(archive?.has?.(this.asked.track)) });
    const lookUp = find && this.asked.vs && !card.old && !card.entry;
    if (lookUp) {
      card.text = "A friend shared a lap. Race their ghost?";
      card.go = "Accept";
    }
    this.shown = true;
    $("challengeText").textContent = card.text;
    $("challengeGo").textContent = card.go;
    $("challengeCard").hidden = false;
    const close = () => {
      $("challengeCard").hidden = true;
      history.replaceState(null, "", location.pathname + (carModel ? "?car=" + carOf(carModel).id : ""));
    };
    $("challengeClose").onclick = close;
    $("challengeGo").onclick = () => {
      close();
      if (lookUp) return find(this.asked.vs);
      if (card.entry) return race(card.entry, card.rank);
      if (card.old && archive?.has?.(this.asked.track)) return archive.open(this.asked.track);
      $("trialTab").click(); $("drive").click();
    };
  },
  async share({ ms, name, medal = null, circuit, key = null, carModel = 0 }) {
    const dialog = $("shareDialog"), canvas = $("shareCanvas"), note = $("shareNote");
    if (!key) try { key = await (await import("./lap.js")).myPubkeyHex?.(); } catch { key = null; }
    await document.fonts?.ready;
    const link = challengeLink(location.origin, circuit.id, key, carModel);
    if (carModel) circuit = { ...circuit, name: circuit.name + " · " + carOf(carModel).name };
    drawCard(canvas.getContext("2d"), { ms, name: name || "", medal, circuit });
    const text = challengeText({ ms, circuit: circuit.name });
    $("shareText").textContent = text;
    $("shareLink").value = link;
    note.textContent = "";
    $("closeShare").onclick = () => dialog.close();
    dialog.onkeydown = (e) => { if (e.code !== "Escape") e.stopPropagation(); };
    $("shareLink").onfocus = (e) => e.target.select();
    $("copyLink").onclick = async () => {
      try { await navigator.clipboard.writeText(`${text} ${link}`); note.textContent = "Copied. Paste it into a message."; }
      catch { $("shareLink").focus(); note.textContent = "Press Ctrl+C to copy the link."; }
    };
    $("nativeShare").hidden = !navigator.share;
    $("nativeShare").onclick = () => navigator.share({ title: "KERBTRACE", text, url: link }).catch(() => {});
    $("savePicture").onclick = () => canvas.toBlob((blob) => { if (blob) save(blob, "apex-lap.png"); }, "image/png");
    if (!dialog.open) dialog.showModal();
    $("copyLink").focus({ preventScroll: true });
  },
};
export function save(blob, name) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
