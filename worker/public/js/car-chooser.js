import { availableCars } from "./car-classes.js";

const layouts = {
  i4: "2.0 L inline four", flat6: "4.2 L flat six", v6turbo: "3.0 L V6 twin turbo", v10: "5.2 L V10",
  v8cross: "5.4 L cross-plane V8", v8flat: "5.5 L flat-plane V8", v8turbo: "4.0 L V8 twin turbo",
  i6turbo: "3.0 L inline six twin turbo",
};
const position = { mid: "Mid-engine", rear: "Rear-engine", front: "Front-engine" };
const titles = { formula: "Single-seater", roadster: "Roadster Cup", gt: "GT3" };
const racing = {
  formula: "Use the wings and electric boost on the straights. Choose this car for online rooms.",
  roadster: "One specification for the whole grid. Six speeds, no ABS or traction control.",
  gt: "Race all seven makes on the same grid. Six speeds, ABS and traction control.",
};

export function carFacts(c) {
  return {
    title: titles[c.class],
    engine: layouts[c.engine] ?? "Hybrid",
    position: position[c.position],
    field: racing[c.class],
    numbers: c.model ? `${c.kg.toLocaleString("en-US")} kg  ·  ${c.kw} kW  ·  ${c.limit.toLocaleString("en-US")} rpm` : "Open cockpit  ·  8 gears",
  };
}

// A browser preview can finish after the player has chosen another make,
// or pressed Escape. Only the current request may swap the visible model.
export function carChooser({ dialog, button, current, load, show, commit, angle }) {
  const get = id => dialog.querySelector("#" + id);
  const groups = new Map(), models = new Map();
  let pick = current, gt = availableCars.find(c => c.class === "gt"), serial = 0;
  const use = get("chooseEntry"), makes = get("entryMakes"), status = get("entryStatus");
  function makeButton(parent, title, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = title;
    b.onclick = onClick;
    parent.append(b);
    return b;
  }
  async function preview(c) {
    if (!dialog.open) return;
    const request = ++serial;
    pick = c;
    if (c.class === "gt") gt = c;
    for (const [name, b] of groups) b.setAttribute("aria-pressed", String(name === c.class));
    for (const [id, b] of models) b.setAttribute("aria-pressed", String(id === c.id));
    makes.hidden = c.class !== "gt";
    const facts = carFacts(c);
    get("entryName").textContent = c.name;
    get("entryLayout").textContent = `${facts.position}  ·  ${facts.engine}`;
    get("entrySpec").textContent = facts.numbers;
    get("entryField").textContent = facts.field;
    get("entryTrait").textContent = c.character;
    use.textContent = c === current ? "Keep this car" : "Choose " + c.name;
    use.disabled = true;
    status.textContent = "";
    const late = setTimeout(() => {
      if (serial === request && dialog.open) status.textContent = "Preparing the car…";
    }, 250);
    try {
      await load(c.model);
      if (serial !== request || !dialog.open) return;
      show(c.model);
      use.disabled = false;
      status.textContent = "";
    } catch {
      if (serial !== request || !dialog.open) return;
      show(current.model);
      status.textContent = "This car did not load. Select it again to retry.";
    } finally {
      clearTimeout(late);
    }
  }
  for (const c of availableCars) {
    if (!groups.has(c.class)) groups.set(c.class,
      makeButton(get("entryClasses"), titles[c.class], () => preview(c.class === "gt" ? gt : c)));
    if (c.class === "gt") {
      const b = makeButton(makes, c.name, () => preview(c));
      const small = document.createElement("span");
      small.textContent = layouts[c.engine];
      b.append(small);
      models.set(c.id, b);
    }
  }
  button.querySelector("span").textContent = current.name;
  button.setAttribute("aria-label", "Change car, " + current.name);
  button.onclick = () => {
    document.body.classList.add("choosingCar");
    dialog.showModal();
    void preview(current);
    groups.get(current.class).focus({ preventScroll: true });
  };
  get("entryClose").onclick = () => dialog.close();
  get("entryPrev").onclick = () => angle(-1);
  get("entryNext").onclick = () => angle(1);
  dialog.addEventListener("close", () => {
    serial++;
    document.body.classList.remove("choosingCar");
    show(current.model);
    button.focus({ preventScroll: true });
  });
  use.onclick = () => {
    if (use.disabled || !dialog.open) return;
    if (pick === current) { dialog.close(); return; }
    use.disabled = true;
    commit(pick);
  };
}
