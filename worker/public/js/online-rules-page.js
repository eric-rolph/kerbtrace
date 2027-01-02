// The rules of a room in the online dialog. The host gets the same questions as before a local race (rulebook-page.js),
// everybody else reads the answers. Rows are made from online-rules.js, so a rule added there appears here by itself.

import { STYLES } from "./rulebook.js";
import { changedKeys, decodeRules, encodeRules, LEFT_OUT, lengthsFor, ROOM_RULES, roomLines, roomName, roomNotes, roomRules, ruleApplies, valueApplies } from "./online-rules.js";

const KEY = "apex.online.rules";
const el = (id) => document.getElementById("online" + id);

function pills(into, label, list) {
  into.setAttribute("role", "group");
  into.setAttribute("aria-label", label);
  into.replaceChildren(...list.map(([value, words, title]) => {
    const b = document.createElement("button");
    b.type = "button"; b.dataset.val = value; b.textContent = words;
    if (title) b.title = title;
    return b;
  }));
}
const press = (into, value) => { for (const b of into.children) b.setAttribute("aria-pressed", String(b.dataset.val === String(value))); };

/** `here()`: what this circuit has, { lapMs, life, pits }. `choose(rules)`: the host wants these. */
export function roomRulesPage({ here, choose }) {
  let rules = null, lengths = [];
  const on = (into, take) => into.addEventListener("click", (e) => {
    const value = e.target.closest("button[data-val]")?.dataset.val;
    if (!value || !rules) return;
    const next = take(value);
    if (encodeRules(next) === encodeRules(rules)) return;
    try { localStorage.setItem(KEY, encodeRules(next)); } catch { /* storage blocked */ }
    choose(next);
  });
  pills(el("Style"), "Rules", Object.entries(STYLES).map(([id, s]) => [id, s.name, s.words]));
  on(el("Style"), (style) => roomRules({ style, laps: rules.laps }));
  on(el("Length"), (laps) => ({ ...rules, laps: Number(laps) }));
  el("RuleRows").replaceChildren(...Object.entries(ROOM_RULES).map(([key, [name, values]]) => {
    const row = document.createElement("div"), label = document.createElement("span"), group = document.createElement("div");
    row.className = "rcRow"; row.dataset.rule = key;
    label.className = "rcLbl"; label.textContent = name;
    group.className = "rcPills";
    pills(group, name, Object.entries(values));
    on(group, (value) => ({ ...rules, [key]: value }));
    row.append(label, group);
    return row;
  }));
  el("RuleReset").onclick = () => { if (rules) choose(roomRules({ style: rules.style, laps: rules.laps })); };

  return {
    /** What a new room starts with: the host's last choice, no longer than this circuit allows. */
    first() {
      let saved = null;
      try { saved = decodeRules(localStorage.getItem(KEY)); } catch { /* storage blocked */ }
      const start = roomRules(saved ?? {}), fits = lengthsFor(here().lapMs).map(([laps]) => laps);
      return { ...start, laps: fits.findLast((laps) => laps <= start.laps) ?? fits[0] };
    },
    /** Shows `now` to the host (`edit`) or to a guest; null hides both. `early`: before the lobby, from the link. */
    show(now, { edit = false, early = false } = {}) {
      rules = now;
      el("RuleBox").hidden = !rules || !edit;
      el("RuleShow").hidden = !rules || edit;
      if (!rules) return;
      const place = here(), notes = roomNotes(rules, place);
      if (edit) {
        const list = lengthsFor(place.lapMs);
        // A new host may have another idea of a lap here: the length of the room stays to be seen
        if (!list.some(([laps]) => laps === rules.laps)) list.push([rules.laps, `${rules.laps} laps`]);
        list.sort((a, b) => a[0] - b[0]);
        if (list.join() !== lengths.join()) pills(el("Length"), "Length", lengths = list);
        press(el("Style"), rules.style);
        press(el("Length"), rules.laps);
        const changed = changedKeys(rules);
        for (const row of el("RuleRows").children) {
          const key = row.dataset.rule;
          row.hidden = !ruleApplies(key, rules, place);
          row.classList.toggle("changed", changed.includes(key));
          press(row.lastElementChild, rules[key]);
          for (const b of row.lastElementChild.children) b.hidden = !valueApplies(key, b.dataset.val, rules);
        }
        el("RuleName").textContent = roomName(rules);
        el("RuleReset").hidden = !changed.length;
        el("RuleNote").textContent = [notes || STYLES[rules.style].words, LEFT_OUT].join(" ");
        return;
      }
      el("RuleTitle").textContent = roomName(rules);
      el("RuleList").replaceChildren(...roomLines(rules, place).map(([, name, words, differs]) => {
        const item = document.createElement("li"), b = document.createElement("b");
        b.textContent = words;
        item.append(name + " ", b);
        item.classList.toggle("changed", differs);
        return item;
      }));
      el("RuleHint").textContent = [notes, early ? "The host can still change them." : "", LEFT_OUT].filter(Boolean).join(" ");
    },
  };
}
