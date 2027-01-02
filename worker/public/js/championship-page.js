// The championship on the start page: a career begins here, the next race is chosen here, and between two races this is
// where the season is read, answered and decided. What happens in it is worked out in campaign.js; this file only shows
// it, keeps it, and carries the next race to its circuit and the result back.

import { affairs, calendar, decide, event, finishRound, inbox, newCampaign, nextSeason, readCampaign, results, seasonReview, skipRound, standings, startingOffers, duel, writeCampaign } from "./campaign.js";
import { caption, frontPage } from "./campaign-paper.js";
import { nameOf } from "./campaign-people.js";
import { resolveTeamLivery } from "./liveries.js";
import { PhotoShelf } from "./race-photos.js";
import { bookName, cleanBook, SEASONS, STYLES, toSettings } from "./rulebook.js";

const KEY = "kerbtrace-championship-v1", COPY = `${KEY}-copy`;
const LENGTHS = [["short", "Short", 0.1], ["quarter", "Quarter", 0.25], ["half", "Half", 0.5], ["full", "Full", 1]];
const GRAND_PRIX_M = 305_000;
const WEATHER = { dry: "Dry", wet: "Rain", changing: "Changeable" }, TIMES = { day: "Afternoon", evening: "Evening", night: "Night" };
const LIGHTS = { evening: ["golden-evening", "golden-broken", "sunset"], night: ["floodlit-night", "cloudy-night"] }; // weather-state.js, SITUATIONS

const hex = (n) => `#${(n >>> 0).toString(16).padStart(6, "0")}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const nth = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** make("p.note", "text", child, ...): an element with classes and children. Text is always text, never markup. */
function make(what, ...children) {
  const [tag, ...classes] = what.split("."), el = document.createElement(tag || "div");
  if (classes.length) el.className = classes.join(" ");
  el.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
function button(text, onclick, { kind = "", note = "" } = {}) {
  const b = make(kind ? `button.${kind}` : "button", text, note && make("small", note));
  b.type = "button"; b.onclick = onclick;
  return b;
}
/** A circuit from above, out of the points of the index. */
function plan(outline) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  svg.setAttribute("viewBox", "-6 -6 112 112"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("class", "csPlan");
  path.setAttribute("d", outline?.length ? `M${outline.map((p) => p.join(" ")).join("L")}Z` : "");
  svg.append(path);
  return svg;
}
function team(id) {
  const t = resolveTeamLivery(id), mark = make("i.teamDot");
  mark.style.background = hex(t.primaryHex);
  return [mark, t.name];
}

export class Championship {
  /** circuits: promise of archive.championship(); here: the circuit of this page; asked: its address as URLSearchParams; go(address) leaves the page. */
  constructor({ storage = null, circuits, here = "", asked = new URLSearchParams(), go = (to) => location.assign(to), photos = new PhotoShelf() }) {
    Object.assign(this, { photos, paper: null, storage, here, asked, go, circuits: [], view: "drivers", fault: "" });
    this.career = this._read();
    this.ready = Promise.resolve(circuits).then((list) => { this.circuits = list ?? []; return this; });
  }

  _read() {
    for (const key of [KEY, COPY]) {
      try {
        const text = this.storage?.getItem(key), career = text ? readCampaign(text) : null;
        if (career) return career;
      } catch { /* without storage it lasts as long as the page */ }
    }
    return null;
  }
  _keep(next) {
    this.career = next;
    try {
      const text = next ? writeCampaign(next) : null, old = this.storage?.getItem(KEY);
      if (!text) { this.storage?.removeItem(KEY); this.storage?.removeItem(COPY); return; }
      if (old) this.storage?.setItem(COPY, old); // the state before this step
      this.storage?.setItem(KEY, text);
      this.fault = "";
    } catch { this.fault = "The browser could not store your championship. It lasts until this page is closed."; }
  }

  /** The race of the championship that is driven on this page, or null. Fixed when the page opens: a result changes the career, not the race. */
  get race() {
    if (this._race !== undefined) return this._race;
    const c = this.career, e = c && this.asked.get("championship") === "1" && !seasonReview(c) ? event(c) : null;
    return this._race = e && e.circuitId === this.here && !e.player?.out ? { ...e, key: `${c.seed}-${c.season}-${e.round}` } : null;
  }
  /** The rules of this season. They are settled when the career begins. */
  get book() { return cleanBook(this.career?.book); }
  get teamId() { return this.career?.me?.team ?? null; }
  /** The light of the race, by its hour; "day" leaves it to the circuit. */
  get light() {
    const list = this.race && LIGHTS[calendar(this.career)[this.race.round - 1]?.time];
    return list ? list[this.race.seed % list.length] : "day";
  }
  /** What the race page uses in place of the player's own choices. */
  get settings() {
    const e = this.race;
    if (!e) return null;
    const plain = toSettings(this.book, { weekend: SEASONS[this.book.style].weekend, laps: e.settings.laps });
    return { ...plain, sessionMode: "ai_race", minutes: null, gridSize: e.rivals.length + 1, laps: e.settings.laps, entrants: e.rivals, breaks: e.breaks.filter((b) => b.id !== "player") };
  }

  /** When the player's own car gives up in this race: { share of the distance, why }, or null. */
  get failure() { return this.settings?.failures ? this.race.breaks.find((b) => b.id === "player") ?? null : null; }

  /** The flag has fallen. rows: the classification; events: what happened to the player on the way. Counts once. */
  finish({ rows, events = [], grid = null }) {
    const e = this.race;
    if (!e || this.done) return false;
    this.done = true;
    const key = this._photoKey(this.career.round), me = [...rows].filter((x) => x.state === "classified").sort((a, b) => a.pos - b.pos).findIndex((x) => x.id === "player") + 1;
    this.finished = { key, place: me };
    this._keep(finishRound(this.career, { rows, events, grid }));
    return true;
  }

  _photoKey(n) { return `${this.career.seed}-${this.career.season}-${n}`; }
  /** The pictures of the race that has just counted. */
  keepPhotos(shots) { if (shots?.length && this.finished) return this.photos.put(this.finished.key, shots); }

  _start() {
    const e = event(this.career), query = new URLSearchParams({ archive: e.circuitId, page: "race", championship: "1" });
    if (e.settings.wet) query.set("surface", "wet"); else if (e.settings.weather === "changing") query.set("surface", "changing");
    if (this.race && !this.done && this.race.round === e.round) { this.dialog.close(); this.onready?.(); return; }
    this.go(`?${query}`);
  }

  // ---- what it looks like -----------------------------------------------------------------------------------

  attach(dialog, { name = () => "", onready = null } = {}) {
    Object.assign(this, { dialog, nameOf: name, onready });
    this.body = dialog.querySelector("[data-body]");
    dialog.querySelector("[data-close]").onclick = () => dialog.close();
  }
  async open({ paper = false } = {}) {
    await this.ready;
    this.paper = paper && this.career?.round ? this.career.round - 1 : null;
    this.draw();
    if (!this.dialog.open) this.dialog.showModal();
    this.dialog.scrollTop = 0;
  }
  draw() {
    const c = this.career, title = this.dialog.querySelector("h2");
    title.textContent = c ? `Season ${c.season}` : "Championship";
    const parts = !this.circuits.length && !c ? [make("p.csNote", "The circuits of the championship could not be loaded. Try again when you are online.")]
      : !c ? this._begin() : this.paper !== null && frontPage(c, this.paper) ? this._page(this.paper) : seasonReview(c) ? this._review() : this._hub();
    if (this.fault) parts.unshift(make("p.csNote.bad", this.fault));
    this.body.replaceChildren(...parts);
  }

  _begin() {
    const seed = (this.seed ??= Math.floor(Math.random() * 2 ** 32)), offers = startingOffers(seed, this.pick?.rounds ?? 12);
    const pick = (this.pick ??= { teamId: offers[0].teamId, style: "sport", rounds: 12, length: "short" });
    const cards = offers.map((o) => {
      const t = resolveTeamLivery(o.teamId), card = button("", () => { pick.teamId = o.teamId; this.draw(); }, { kind: "csOffer" });
      card.style.setProperty("--team", hex(t.primaryHex)); card.style.setProperty("--accent2", hex(t.accentHex));
      card.setAttribute("aria-pressed", String(pick.teamId === o.teamId));
      card.append(make("b", t.name), make("span", `Goal: ${o.goal.text}`), make("small", plural(o.seasons, "season")));
      return card;
    });
    const choice = (label, key, list, after) => {
      const row = make("div.rcPills", ...list.map(([value, text]) => {
        const b = button(text, () => { pick[key] = value; after?.(value); this.draw(); });
        b.setAttribute("aria-pressed", String(pick[key] === value));
        return b;
      }));
      row.setAttribute("role", "group"); row.setAttribute("aria-label", label);
      return make("div.csChoice", make("span.rcLbl", label), row);
    };
    const km = Math.round(LENGTHS.find(([k]) => k === pick.length)[2] * GRAND_PRIX_M / 1000);
    return [
      make("p.csLead", "Twenty-two drivers, eleven teams, twelve circuits. Four teams have a seat for a newcomer."),
      make("h3", "Choose your team"),
      make("div.csOffers", ...cards),
      make("div.csTerms", make("div", make("h3", "Your season"),
      choice("Rules", "style", Object.entries(STYLES).map(([id, s]) => [id, s.name]), (id) => { pick.rounds = SEASONS[id].rounds; pick.length = SEASONS[id].length; }),
      make("p.csNote.csUnder", SEASONS[pick.style].words),
      choice("Races", "rounds", [[6, "6"], [12, "12"], [24, "24"]]),
      choice("Length", "length", LENGTHS.map(([k, text]) => [k, text])),
      make("p.csNote.csUnder", `About ${km} km a race. The rivals drive at the level you chose on the race page.`),
      make("div.csActions", button("Sign the contract", () => {
        const offer = offers.find((o) => o.teamId === pick.teamId), share = LENGTHS.find(([k]) => k === pick.length)[2];
        const circuits = this.circuits.map(({ id, name, venue, lengthM, turns, rainShare }) => ({ id, name, venue, lengthM, turns, rainShare }));
        this._keep(newCampaign({ seed, name: this.nameOf() || "You", number: resolveTeamLivery(pick.teamId).number, teamId: offer.teamId, circuits, rounds: pick.rounds, raceKm: Math.round(share * GRAND_PRIX_M / 1000), care: { ...SEASONS[pick.style].care }, book: cleanBook({ style: pick.style }) }));
        this.draw();
      }, { kind: "primary" }))),
      make("div.csTour", make("h3", "Where you will race"), make("ol", ...this.circuits.map((x) => make("li", plan(x.outline), make("b", x.name), make("small", `${(x.lengthM / 1000).toFixed(2)} km`))))),
      ),
    ];
  }

  _hub() {
    const c = this.career, rounds = calendar(c), e = event(c), now = rounds[e.round - 1], out = e.player?.out, circuit = this._circuit(now.circuitId), here = this.race && !this.done;
    const mine = e.penalties?.player ?? 0, facts = [`${now.laps} laps`, WEATHER[now.weather], TIMES[now.time]].filter(Boolean);
    const next = make("section.csNext",
      make("div.csNextHead", make("small", `Round ${e.round} of ${rounds.length}`), make("h3", now.name), make("p", facts.join(" · ")),
        circuit && make("p.csNote", `${(circuit.lengthM / 1000).toFixed(2)} km, ${circuit.turns} turns`)),
      plan(circuit?.outline),
      mine ? make("p.csNote.bad", `A penalty sends you back ${plural(mine, "place")} on the grid.`) : null,
      e.withdrawn?.length ? make("p.csNote", `Not racing: ${e.withdrawn.filter((w) => w.id !== "player").map((w) => `${nameOf(c, w.id)} (${w.why}${w.sub ? `, ${nameOf(c, w.sub)} drives` : ""})`).join(", ") || "nobody"}.`) : null,
      out ? make("p.csNote.bad", e.player.why === "banned" ? "You are banned from this race." : "You are not fit to drive this race.") : null,
      make("div.csActions", out ? button("See how it went", () => { this._keep(skipRound(this.career)); this._open(this.career.round - 1); }, { kind: "primary" }) : button(here ? "To the grid" : "Go to the circuit", () => this._start(), { kind: "primary" }),
        !out && button("Leave this race out", () => this._sure("Leave it out? The round is worked out without you driving.", () => { this._keep(skipRound(this.career)); this.done = true; this._open(this.career.round - 1); }))));
    return [make("div.csHub", make("div.csMain", next, c.round ? this._newest(c.round - 1) : null, this._inbox()), make("div.csSide", this._duel(), this._affairs(), this._tables())), this._calendar(rounds, e.round - 1), this._foot()];
  }
  _open(n) { this.paper = n; this.draw(); this.dialog.scrollTop = 0; }

  /** The front page after a round: the headline, the pictures of the race, what happened, and who said what. */
  _page(n) {
    const c = this.career, p = frontPage(c, n), day = calendar(c)[n], circuit = this._circuit(p.circuitId), last = n === c.round - 1;
    const row = (place, r, right) => { const li = make(r.you ? "li.you" : "li", make("span", String(place)), make("b", team(r.teamId)[0], r.name), make("small", right)); return li; };
    const lead = make("figure.lead", plan(circuit?.outline), make("figcaption", `${p.place}, ${(circuit?.lengthM / 1000 || 0).toFixed(2)} km.`)), more = make("div.more");
    const sheet = make("article.paper", make("header", make("strong", "The Kerb"), make("span", `Season ${p.season}, round ${n + 1} of ${c.rounds}`), make("span", [WEATHER[day.weather], TIMES[day.time]].filter(Boolean).join(", "))),
      make("h3", p.headline), make("p.deck", p.deck), lead,
      make("div.report", ...p.text.map((t) => make("p", t))),
      make("div.voices", ...p.voices.map((v) => make("blockquote", make("p", v.text), make("cite", v.who ? `${v.who}, ${v.role}` : v.role)))), more,
      make("aside", make("section", make("h4", "The result"), make("ol", ...p.order.map((r) => row(r.place, r, "")))), make("section", make("h4", "The championship"), make("ol", ...p.table.map((r) => row(r.pos, r, String(r.points)))))));
    void this.photos.get(this._photoKey(n)).then((shots) => {
      const [first, ...rest] = shots.map((s) => {
        const img = new Image(), src = URL.createObjectURL(s.blob), line = caption(c, s);
        img.src = src; img.alt = line; img.onload = () => URL.revokeObjectURL(src);
        return [img, make("figcaption", line)];
      });
      if (first) lead.replaceChildren(...first);
      more.append(...rest.map((f) => make("figure", ...f)));
    });
    return [sheet, make("div.csActions.paperActions", button(last ? (seasonReview(c) ? "See how the season ended" : "On to the next race") : "Put it back", () => this._open(null), { kind: "primary" }),
      n > 0 && button("The one before", () => this._open(n - 1)), !last && button("The one after", () => this._open(n + 1)))];
  }

  /** You against the rival of the season. */
  _duel() {
    const d = duel(this.career);
    if (!d) return null;
    const side = (who, n, s) => make("div", make("b", who), make("strong", String(n)), make("small", `${nth(s.pos)}, ${plural(s.points, "point")}`)), total = Math.max(1, d.won + d.lost);
    const bar = make("i.csBar"); bar.style.setProperty("--you", `${(100 * (d.won + (d.won + d.lost ? 0 : 0.5))) / total}%`); bar.style.setProperty("--them", hex(resolveTeamLivery(d.teamId).primaryHex));
    return make("section.csDuel", make("h3", "Your rival"), make("div.csSides", side("You", d.won, d.you), side(d.name, d.lost, d.them)), bar,
      make("p.csNote", d.feeling === "angry" ? "There is bad blood between you. Expect elbows." : d.feeling === "friendly" ? "The two of you get on. Expect a hard race and a handshake." : d.won + d.lost ? "Counted in races ahead of each other." : "The count begins with the next race."));
  }
  _circuit(id) { return this.circuits.find((x) => x.id === id) ?? null; }

  _inbox() {
    const list = inbox(this.career), box = make("section.csInbox", make("h3", "Messages"));
    if (!list.length) box.append(make("p.csNote", "Nothing new. The next race is what counts."));
    for (const m of [...list].reverse().slice(0, 12)) {
      const item = make("article.csMessage", make("div.csFrom", make("b", m.title), make("small", m.from)), make("p", m.text));
      if (m.chosen) item.append(make("p.csNote", `You: ${m.chosen.label}`));
      if (m.choices?.length) {
        item.classList.add("open");
        item.append(make("div.csActions", ...m.choices.map((ch) => button(ch.label, () => { this._keep(decide(this.career, m.id, ch.id)); this.draw(); }))));
      }
      box.append(item);
    }
    return box;
  }

  _tables() {
    const { drivers, teams } = standings(this.career), people = this.view === "drivers", tabs = make("div.rcPills");
    for (const [key, text] of [["drivers", "Drivers"], ["teams", "Teams"]]) {
      const b = button(text, () => { this.view = key; this.draw(); });
      b.setAttribute("aria-pressed", String(this.view === key));
      tabs.append(b);
    }
    const table = make("table.raceResultsTable"), body = table.createTBody();
    for (const r of people ? drivers : teams) {
      const tr = body.insertRow(), you = people ? r.id === "player" : r.teamId === this.teamId;
      if (you) tr.className = "you";
      tr.insertCell().append(String(r.pos));
      tr.insertCell().append(...(people ? [team(r.teamId)[0], you ? "You" : r.name] : team(r.teamId)));
      tr.insertCell().append(String(r.points));
    }
    return make("section.csTables", tabs, table);
  }

  /** The last page lies on the table. */
  _newest(n) {
    const p = frontPage(this.career, n), b = button("", () => this._open(n), { kind: "csPaper" });
    b.append(make("strong", "The Kerb"), make("b", p.headline), make("small", "Read the page"));
    return b;
  }

  /** What the contract asks for and how the car is doing. */
  _affairs() {
    const a = affairs(this.career), line = (label, value, bad = false) => make(bad ? "li.bad" : "li", make("span", label), make("b", value));
    const part = (p) => `${Math.round(100 * p.wear)} % worn, ${p.used} of ${p.allowed}`;
    return make("section.csAffairs", make("h3", ...team(a.teamId)), make("ul",
      line("Goal", a.goal.text), line("Reached", `${a.goal.done ?? 0} of ${a.goal.times}`),
      line("Contract", a.until > a.season ? `until season ${a.until}` : "ends this season"),
      line("Rules", bookName(this.book)),
      a.care.parts ? line("Engine", part(a.engine), a.engine.wear > 0.85) : null, a.care.parts ? line("Gearbox", part(a.gearbox), a.gearbox.wear > 0.85) : null,
      a.care.bans && a.penaltyPoints ? line("Penalty points", `${a.penaltyPoints}, ban at ${a.banAt}`, a.penaltyPoints >= a.banAt - 3) : null));
  }

  _calendar(rounds, now) {
    const past = results(this.career).map((r) => r.rows.find((x) => x.id === "player"));
    return make("ol.csCalendar", ...rounds.map((r, i) => {
      const li = make("li", r.done && Object.assign(button("", () => this._open(i), { kind: "csOpen" }), { ariaLabel: `Read about ${r.name}` }), plan(this._circuit(r.circuitId)?.outline), make("b", r.name), make("small", r.done ? past[i]?.place ? `P${past[i].place}` : past[i] ? "Out" : "Missed" : WEATHER[r.weather]));
      if (r.done) li.className = "done"; else if (i === now) { li.className = "now"; li.setAttribute("aria-current", "step"); }
      return li;
    }));
  }

  _review() {
    const c = this.career, r = seasonReview(c);
    return [
      make("section.csNext.csReview", make("h3", r.you.pos === 1 ? "Champion" : `You finished ${nth(r.you.pos)}`),
        make("p", r.you.pos === 1 ? `${plural(r.you.wins, "win")} and ${plural(r.you.points, "point")}. The title is yours.` : `${r.champion.name} is champion with ${plural(r.champion.points, "point")}. You have ${r.you.points}.`),
        make("p", r.you.best ? `Your best race was ${nth(r.you.best)}. ${r.goal.met ? "You reached your goal" : "You missed your goal"}: ${r.goal.text}.` : "You never saw the flag this season."),
        r.mate && make("p", `Against ${r.mate.name} it stands ${r.mate.ahead} to ${r.mate.behind}.`)),
      make("div.csHub", make("div.csMain", this._newest(c.round - 1), this._inbox()), make("div.csSide", this._tables())),
      this._calendar(calendar(c), -1),
      make("div.csActions", button("Next season", () => { this._keep(nextSeason(this.career)); this.draw(); }, { kind: "primary" })), this._foot(),
    ];
  }
  _foot() {
    return make("div.csFoot", button("End this career", () => this._sure("End it for good? It cannot be brought back.", () => { this._keep(null); this.seed = this.pick = undefined; this.draw(); })));
  }
  /** A question in place of the button's row, never a browser dialog. */
  _sure(question, yes) {
    const ask = make("div.csSure", make("p", question), make("div.csActions", button("Yes", yes, { kind: "primary" }), button("No", () => this.draw())));
    this.body.prepend(ask);
    ask.scrollIntoView({ block: "nearest" });
    ask.querySelector("button:last-child").focus();
  }
}
