// One race promoter's colours, repeated at several scales. Keep all draws
// independent of the streams that place spectators, trees and solid objects.
const LIVERIES = {
  // Ink, body, highlight, unbleached fabric.
  eifel:  [[0x183431, 0x257159, 0xf0bc4c, 0xf0ebd7], [0x273641, 0x952f35, 0xecad68, 0xe8e1c9], [0x143a54, 0x267fa0, 0xe98d46, 0xf2edda]],
  alpine: [[0x173866, 0x237da4, 0xd82f36, 0xf9f6ea], [0x173f50, 0x158881, 0xf36637, 0xe1f1ee], [0x222f50, 0x983242, 0x6ac0cf, 0xf6f3eb]],
  moab:   [[0x263640, 0xb74527, 0xf9b437, 0xf4ddaf], [0x203d47, 0x097978, 0xe86134, 0xf8e7bf], [0x4b2c43, 0x9b3947, 0xff9a34, 0xf1dbbb]],
  street: [[0x172435, 0x2b51a2, 0xf53b77, 0xe8ecee], [0x211c37, 0x6b3ca4, 0x40dbc9, 0xefecf4], [0x132a36, 0x146f9c, 0xffb624, 0xedf5f3]],
  club:   [[0x18312f, 0x246451, 0xd69238, 0xffefd5], [0x283244, 0x983a29, 0xf8cb70, 0xf8f1de]],
};

function mix(seed) {
  let x = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

export function weekendOf(layout) {
  const region = layout.club ? "club" : layout.city || layout.ext?.character === "street" ? "street"
    : layout.ridge ? "moab" : layout.biome in LIVERIES ? layout.biome : "eifel";
  const seed = mix(layout.seed ^ 0x3b994d7d);
  const pick = (salt, n) => mix(seed ^ salt) % n;
  const swatches = LIVERIES[region], [ink, body, accent, linen] = swatches[pick(1, swatches.length)];
  const roofs = {
    eifel: ["bows", "folds", "stays"], alpine: ["folds", "folds", "bows"],
    moab: ["sails", "stays", "sails"], street: ["stays", "bows", "sails"], club: ["paddock"],
  };
  const options = roofs[region], roof = options[pick(2, options.length)];
  const draw = pick(9, 100);
  const ride = region === "club" ? null : draw < 18 ? "wheel" : draw < 28 ? "zipper" : null;
  return { seed, region, roof, ride, ink, body, accent, linen, section: pick(4, 5), span: 2 + pick(5, 3), phase: pick(7, 6) };
}

// Each allocation is keyed by site. Adding a terrace cannot recolour the others.
export function sectionOf(weekend, sd) {
  const id = mix(weekend.seed ^ Math.imul(sd.idx ?? sd.id, 0x905cbad1));
  const { ink, body, accent, linen, region } = weekend;
  const trim = sd.isMain || id % 4 === 0 ? body : [ink, linen, body, 0x889593, accent][id % 5];
  const dress = sd.isMain ? 3 : (id >>> 8) % 5;
  const shade = (id >>> 12) % 10;
  const canopy = region === "moab" ? shade < 7 : region === "alpine" ? shade < 2 : region === "street" ? shade < 4 : shade < 3;
  return { ...weekend, id, trim, dress, canopy };
}

// Preserve the aisle and wheelchair cut-outs. Use the same colour for
// an empty chair and the one uncovered when a spectator stands up.
export function seatPaint(s, row, col, cols) {
  const section = Math.floor((col + 11) / 18), cross = (section + s.phase) % 3;
  const step = Math.floor(Math.abs(col - (cols - 1) / 2) / 3);
  switch (s.section) {
    case 0: return cross === 0 ? s.body : row % 6 === 2 ? s.linen : s.ink;
    case 1: return (row + step) % 7 < 2 ? s.accent : cross === 0 ? s.ink : s.body;
    case 2: return [s.body, s.ink, s.linen][(cross + Math.floor(row / 4)) % 3];
    case 3: return (row + Math.floor(col / 5) + s.phase) % 9 < 2 ? s.linen : row % 3 ? s.body : s.ink;
    default: return row % 6 === 3 ? s.accent : cross === 1 ? s.ink : s.body;
  }
}

// Race fans travel together. Co-ordinate a few things within one pitch,
// leave the neighbours' vans and their personal colours alone.
export function pitchOf(weekend, camp, index) {
  const caravan = ["club", "tourers", "spotters", "family"];
  const seed = mix(weekend.seed ^ camp.seed);
  const group = caravan[(weekend.phase + index) % caravan.length];
  const shade = (seed >>> 9) % 10;
  const roof = shade < (weekend.region === "moab" ? 7 : weekend.region === "alpine" ? 2 : 4);
  const fly = group === "club" || (seed & 3) === 0;
  const tie = (seed >>> 16) % 3;
  const field = [weekend.body, weekend.ink, weekend.accent][tie];
  return { group, seed, roof, fly, tie, field, stripe: tie === 2 ? weekend.ink : weekend.linen };
}

export function deckParty(pitch, seat, row) {
  const together = pitch.group === "family" || pitch.group === "tourers";
  const middle = seat === 1, alone = pitch.group === "spotters";
  const spacing = ((pitch.seed >>> (row % 10)) & 3) * .045;
  const back = middle ? (together ? .52 : .25) + spacing : (seat ? spacing : 0);
  // The window is over the door, and all three places are inside the
  // rail. The rear place faces into the group. The others face the track.
  const turn = middle ? (row % 2 ? -.32 : .32) : (1 - seat) * (together ? .33 : -.08);
  let activity;
  if (alone) activity = middle ? "cross" : seat ? "phone" : "watch";
  else if (pitch.group === "club") activity = middle ? "flag" : seat ? "watch" : "cup";
  else if (pitch.group === "family") activity = middle ? "chat" : seat ? "watch" : "flag";
  else activity = middle ? "cup" : seat ? "cross" : "chat";
  return { activity, back, turn, scale: pitch.group === "family" && seat === 2 ? .82 : 1 };
}

// One small sheet for the grandstand textiles, fan gates, ticket booth
// and viewing sections. Lettering stays legible on the opposite straight.
const css = hex => "#" + hex.toString(16).padStart(6, "0");
export function printWeekend(g, width, height, style, venueName) {
  const { region, accent, ink, linen, body } = style;
  const tile = width / 3, band = height / 6;
  const place = String(venueName || "KERBTRACE").toUpperCase().replace(/\s+(CIRCUIT|RACEWAY|PARK|RING)$/, "");
  const neighbours = {
    moab: ["MESA", "CANYON"], alpine: ["SUMMIT", "RIDGE"], club: ["CLUB", "PADDOCK"],
    street: ["CENTRAL", "SKYLINE"], eifel: ["FOREST", "VALLEY"],
  }[region];
  const snack = { moab:"MESA GRILL", alpine:"HOT PRETZELS", eifel:"FOREST GRILL", street:"STREET FOOD", club:"SNACKS" }[region];
  const words = [place, "KERBTRACE", "RACE WEEKEND", "FAN VILLAGE", "TICKETS", "MIDWAY",
    neighbours[0], neighbours[1], "SUPPORTERS", "GO GO GO!", "FULL SEND", "KERBTRACE",
    snack, "FAN SHOP", "WATER REFILL", "WASTE", "RECYCLE", "RIDE ENTRY"];
  const polygon = (fill, points) => {
    g.fillStyle = css(fill); g.beginPath(); for (const [x, y] of points) g.lineTo(x, y); g.closePath(); g.fill();
  };
  function badge(x, y, s) {
    g.save(); g.translate(x, y); g.scale(s, s);
    g.fillStyle = css(accent); g.beginPath(); g.arc(0, 0, 42, 0, 7); g.fill();
    if (region === "moab") {
      for (let j = 0; j < 4; j++) { g.fillStyle = css(ink); g.fillRect(-46, -8 + j * 11, 92, 3 + j * 1.4); }
      polygon(ink, [[-49, 29], [-32, 11], [-19, 9], [-14, -8], [8, -8], [12, 7], [24, 9], [43, 29]]);
    } else if (region === "alpine") {
      polygon(ink, [[-49, 27], [-19, -16], [-8, -1], [10, -31], [45, 27]]);
      polygon(linen, [[-4, -9], [10, -31], [24, -9], [10, -15], [5, -8]]);
    } else if (region === "eifel") {
      for (const [v, r] of [[-24, .68], [23, .82], [0, 1.09]]) {
        for (let j = 0; j < 3; j++) {
          const y = 23 - j * 15 * r, d = (23 - j * 4) * r;
          polygon(ink, [[v - d, y], [v, y - 32 * r], [v + d, y]]);
        }
      }
    } else if (region === "street") {
      g.fillStyle = css(ink);
      for (let i = 0; i < 6; i++) { const h = [28, 37, 62, 43, 30, 50][i]; g.fillRect(i * 13 - 38, 28 - h, 10, h); }
    } else {
      g.rotate(-.22);
      for (let i = -2; i < 2; i++) for (let j = -2; j < 2; j++) {
        g.fillStyle = css((i + j) % 2 ? ink : linen); g.fillRect(i * 15, j * 15, 15, 15);
      }
    }
    g.restore();
  }
  words.forEach((word, i) => {
    g.save(); g.translate(i % 3 * tile, Math.floor(i / 3) * band); g.scale(tile / 512, band / 128);
    const pale = i === 1 || i === 5 || i === 7 || i === 9;
    const backing = pale ? linen : i % 3 === 0 || i === 4 ? ink : body;
    g.fillStyle = css(backing); g.fillRect(0, 0, 512, 128);
    for (const y of [8, 115]) {
      g.fillStyle = css(pale ? body : accent); g.fillRect(0, y, 512, 5);
    }
    badge(65, 64, .99);
    g.fillStyle = css(pale ? ink : linen);
    g.font = "italic 900 74px Arial, sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(word, 294, 70, 345);
    polygon(pale ? body : accent, [[461, 111], [484, 17], [504, 17], [481, 111]]);
    for (const x of [15, 497]) for (const y of [23, 106]) {
      g.fillStyle = "#818a86"; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill();
    }
    g.restore();
  });
}

// Read from the road (local -Z). The sewn upper edge stays on the
// railing, the lower edge floats forward. Use narrow strips for folds.
export function drape(vb, fr, cell, x, top, z, w, h, sag, reverse = false, kind = "rally") {
  const u = cell % 3, v = 5 - Math.floor(cell / 3), n = sag ? 12 : 1;
  const at = (t, a) => {
    const bow = Math.sin(Math.PI * t), fold = Math.sin(6 * Math.PI * t);
    return [x + (reverse ? 1 : -1) * (t - .5) * w, top - h * a - sag * bow * (.75 + .25 * a),
      z + (reverse ? 1 : -1) * sag * (.22 * fold + .65 * bow + a * .17)];
  };
  for (let i = 0; i < n; i++) {
    const a = i / n, b = (i + 1) / n;
    vb.quad(kind, fr, at(a, 1), at(b, 1), at(b, 0), at(a, 0), 0xffffff,
      { rect: [(u + .009 + .982 * a) / 3, (v + .037) / 6, (u + .009 + .982 * b) / 3, (v + .963) / 6], both: true });
  }
}
