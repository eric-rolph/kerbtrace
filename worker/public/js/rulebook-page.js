// The questions of the race page: what, how long, by which rules. The rows of single rules are made from rulebook.js, so a
// rule that is added there appears here by itself.

import { bookFrom, bookName, change, changeWords, cleanBook, lapsIn, MINUTES, RULES, rulesOf, STYLES, toSettings } from "./rulebook.js";

const $ = (id) => document.getElementById(id);
const press = (group, value) => {
  for (const b of group?.querySelectorAll("button[data-val]") ?? []) b.setAttribute("aria-pressed", String(b.dataset.val === String(value)));
};
function pill(value, text, title = "") {
  const b = document.createElement("button");
  b.type = "button"; b.dataset.val = value; b.textContent = text;
  if (title) b.title = title;
  return b;
}

// What a short word on a button does not say
const MORE = { "wear matched": "Faster wear in a short race, so that tyres matter as in a full Grand Prix", "pits gp": "Use two kinds of dry tyre", "caution virtual": "Everybody slows down, no car leads the field", "caution all": "Virtual and real safety car, and red flags" };

/** Stored settings of any age, with a rulebook in them. */
export function withBook(settings) {
  const s = { ...settings };
  if (!s.book) { s.event = s.raceFormat === "weekend" ? "weekend" : "race"; s.book = bookFrom(s); s.minutes ??= null; }
  s.book = cleanBook(s.book);
  s.event = s.event === "weekend" ? "weekend" : "race";
  s.minutes = MINUTES.includes(s.minutes) ? s.minutes : null;
  return s;
}
/** Writes what the book means into the plain settings. lapMs: a lap of the field here, lapM: its length. */
export function applyBook(settings, { lapMs = 0, lapM = 0 } = {}) {
  if (settings.minutes && lapMs > 0) settings.laps = lapsIn(settings.minutes, lapMs);
  return Object.assign(settings, toSettings(settings.book, { weekend: settings.event === "weekend", laps: settings.laps, lapM }));
}

/** Builds the rows once and listens. `changed()`: store the settings and show the page again; `career()`: the championship. */
export function wireRulebook(settings, { changed, career }) {
  const on = (group, take) => group?.addEventListener("click", (e) => {
    const value = e.target.closest("button[data-val]")?.dataset.val;
    if (value) { if (take(value) !== false) changed(); }
  });
  $("rcStyle").replaceChildren(...Object.entries(STYLES).map(([id, s]) => pill(id, s.name, s.words)));
  $("rcTime").replaceChildren(...MINUTES.map((m) => pill(m, m === 60 ? "1 hour" : `${m} min`)), pill("full", "Full", "A full Grand Prix, just over 305 km"));
  $("rcRules").replaceChildren(...Object.entries(RULES).map(([key, [name, values]]) => {
    const row = document.createElement("div"), label = document.createElement("span"), pills = document.createElement("div");
    row.className = "rcRow"; row.dataset.rule = key;
    label.className = "rcLbl"; label.textContent = name;
    pills.className = "rcPills"; pills.setAttribute("role", "group"); pills.setAttribute("aria-label", name);
    // An object puts numbers first; a number of stops belongs behind the words
    const list = Object.entries(values).sort((a, b) => Number(/^\d/.test(a[0])) - Number(/^\d/.test(b[0])));
    pills.replaceChildren(...list.map(([value, words]) => pill(value, words, MORE[`${key} ${value}`])));
    on(pills, (value) => { settings.book = change(settings.book, key, value); });
    row.append(label, pills);
    return row;
  }));
  for (const [key, id] of [["pits", "rcPitNote"], ["start", "rcStartNote"]]) $("rcRules").querySelector(`[data-rule=${key}]`).after($(id)); // what the chosen rule asks for
  on($("rcEvent"), (value) => {
    if (value === "career") { career(); return false; }
    settings.event = value;
  });
  on($("rcStyle"), (value) => {
    settings.book = cleanBook({ style: value });
    settings.event = value === "gp" ? "weekend" : "race"; // what the style stands for; the first question can change it
  });
  on($("rcTime"), (value) => {
    settings.minutes = Number(value) || null;
    if (!settings.minutes) settings.laps = value;
  });
  $("rcReset").onclick = () => { settings.book = cleanBook({ style: settings.book.style }); changed(); };
}

/** Shows the book. `laps`: of this race, for the rules a short one has no use for. */
export function syncRulebook(settings, { laps = 0, wet = false } = {}) {
  const { book } = settings, rules = rulesOf(book), name = bookName(book), changes = changeWords(book);
  press($("rcEvent"), settings.event);
  press($("rcStyle"), book.style);
  press($("rcTime"), settings.minutes ?? settings.laps);
  $("rcStyleNote").textContent = changes.length ? changes.join(". ") + "." : STYLES[book.style].words;
  $("rcMoreSummary").textContent = name;
  $("rcReset").hidden = !changes.length;
  for (const row of $("rcRules").querySelectorAll("[data-rule]")) {
    const key = row.dataset.rule, pills = row.lastElementChild;
    press(pills, rules[key]);
    row.classList.toggle("changed", Object.hasOwn(book.changes, key));
    row.hidden = (key === "quali" && settings.event === "weekend") || (key === "order" && (settings.event === "weekend" || rules.quali !== "none")) || (key === "pits" && laps < 5);
    if (key === "pits") for (const b of pills.children) b.hidden = Number(b.dataset.val) > Math.floor((laps - 1) / 3) || (wet && b.dataset.val === "gp");
  }
}
