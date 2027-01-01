// The people of a career: the cast of rivals.json, and the juniors who come after them. Everybody here is invented.
//
// A person in the state is small: who it is, how good (`t`, percent of a lap, minus is faster, without the car), how old,
// where under contract until when. The traits that do not change are looked up here.

import { CAST, seeded, spread } from "./rival-pace.js";
import { FIELD_TEAMS, YOUNG_TEAMS } from "./liveries.js";

export const TEAMS = Object.freeze(FIELD_TEAMS.map((t) => t.id));
const YOUNG = new Set(YOUNG_TEAMS.map((t) => t.id));
export const teamName = (id) => FIELD_TEAMS.find((t) => t.id === id)?.shortName ?? id;
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const round2 = (v) => Math.round(v * 1000) / 1000;

/** One number from seeds and words, the same everywhere. */
export function mix(...parts) {
  let h = 0x811c9dc5;
  for (const ch of parts.join("|")) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) ^ (h >>> 13)) >>> 0;
}
/** The chance that belongs to this moment of this career. */
export const luck = (c, ...what) => seeded(mix(c.seed, ...what));

// Given name, family name, country. Checked by hand against well-known racing drivers.
const JUNIORS = `Tobias Akerblom Sweden;Nuno Falcato Portugal;Ines Vilarinho Portugal;Bram Oosterveen Netherlands;Sanne Wolterink Netherlands;Youssef Belkadi Morocco
Nadia Ouazzani Morocco;Tariq Haddabi Oman;Zeynep Karadere Turkey;Emre Tasdelen Turkey;Arjun Deshmane India;Kavya Sundaresh India
Ravindu Wickramage Sri_Lanka;Quoc Trinh Vietnam;Niran Suksawat Thailand;Haoran Qiu China;Meilin Gao China;Jisoo Namgung South_Korea
Taeyang Bahn South_Korea;Haruki Nishimori Japan;Sora Kitagaki Japan;Daichi Umezono Japan;Cooper Hargrave Australia;Tilly Warrender Australia
Angus Pettigrove New_Zealand;Wiremu Tamatea New_Zealand;Owen Cradlow Britain;Imogen Thackray Britain;Ewan Dalgarno Britain;Niamh Corrigan Ireland
Cathal Devenney Ireland;Theo Marchandeau France;Manon Villedieu France;Bastien Roquebert France;Jonas Hollerbach Germany;Mira Steinfurth Germany
Felix Grabenhorst Germany;Severin Amstalden Switzerland;Lena Hinterholzer Austria;Valentin Kaltenegger Austria;Davide Perinotti Italy;Chiara Montalbetti Italy
Nicolo Bressanin Italy;Iker Etxaburu Spain;Nerea Castrillon Spain;Pau Montsalvat Spain;Bruno Sarmanho Brazil;Leticia Mourao Brazil
Caio Vidigal Brazil;Joaquin Larrondo Argentina;Martina Scaglione Argentina;Sebastian Urdaneta Venezuela;Valeria Monterroza Mexico;Diego Arizmendi Mexico
Emilio Barrientos Chile;Renata Huaman Peru;Tyler Brockway USA;Maddox Ellery USA;Savannah Tilford USA;Caleb Whitcomb USA
Etienne Gagnier Canada;Hannah Kowalchuk Canada;Jakub Zawilski Poland;Zofia Morawiec Poland;Ondrej Vasatko Czechia;Katarina Belanova Slovakia
Bence Szalontai Hungary;Reka Vamosi Hungary;Andrei Munteanu Romania;Ioana Cristescu Romania;Stefan Radivojevic Serbia;Luka Grbavac Croatia
Maja Podlesnik Slovenia;Dimitris Karavelas Greece;Eleni Stathaki Greece;Rauno Tammsaar Estonia;Janis Ozolnieks Latvia;Ugne Petrauske Lithuania
Aino Lehtovaara Finland;Eetu Salmijarvi Finland;Ingrid Solbakken Norway;Magnus Haugland Norway;Kasper Ravnsborg Denmark;Astrid Kjeldgard Denmark
Birta Sigmars Iceland;Kwabena Asamani Ghana;Folake Adeboyin Nigeria;Tendai Mavhunga Zimbabwe;Sipho Mabizela South_Africa;Wanjiru Githinji Kenya
Amira Haddadin Jordan;Karim Boutrous Egypt;Aziz Tursunov Uzbekistan;Aigerim Sadykova Kazakhstan;Farhan Iskandar Malaysia;Putri Wulandaru Indonesia
Miguel Dalisay Philippines`.split(/[;\n]/).map((s) => { const [given, family, land] = s.split(" "); return { given, family, land: land.replace("_", " ") }; });
// 97 of them, a prime number: any step visits everybody once
const MID = 0.3;            // what a junior can become in the middle, so that the field as a whole neither gains nor loses over the years
const SKILLS = { clean: ["Tyre care", "Smoothness"], late_braker: ["Late braking", "Chicanes"], defensive: ["Defending", "Long stints"], opportunistic: ["Slipstream", "Reading a race"], charger: ["Starts", "Overtaking"] };
const NOTES = ["Won the junior series with a borrowed engine.", "Repairs the simulator at home without help.", "Keeps every old race glove in a drawer.", "Sends the longest notes of the whole junior field.",
  "Learned to drive on a frozen lake.", "Used to change tyres for an older cousin.", "Sleeps before qualifying, always.", "Studied engineering for a year and still reads the books.",
  "Came late to racing, from sailing.", "Draws every circuit from memory.", "Drove the team bus through two junior seasons.", "Says little on the radio and less in interviews."];

/** Junior number k of this career, always the same. */
export function junior(seed, k) {
  const n = JUNIORS.length, who = JUNIORS[(mix(seed, "from") % n + k * (1 + mix(seed, "step") % (n - 1))) % n], again = Math.floor(k / n);
  const r = seeded(mix(seed, "junior", k)), style = Object.keys(SKILLS)[Math.floor(r() * 5)], about = (mid, by) => round2(clamp(mid + by * spread(r), 0.2, 0.96));
  return {
    id: who.family.toLowerCase() + (again ? again + 1 : ""), name: `${who.given} ${who.family}${again ? " Jr" : ""}`, code: who.family.slice(0, 3).toUpperCase(), number: 2 + Math.floor(r() * 97), style,
    strengths: SKILLS[style], bio: [`From ${who.land}.`, NOTES[Math.floor(r() * NOTES.length)]], wet: round2(0.9 * spread(r)),
    consistency: about(0.84, 0.16), smoothness: about(0.8, 0.2), aggression: about(style === "charger" ? 0.62 : 0.48, 0.25), caution: about(0.84, 0.12), awareness: about(0.91, 0.06),
    optimism: about(0.82, 0.15), defensiveBias: about(style === "defensive" ? 0.68 : 0.48, 0.2), draftingAffinity: about(0.72, 0.2), pot: round2(MID + 0.9 * spread(r)), age: 19 + Math.floor(r() * 4),
  };
}

const KNOWN = new Map(CAST.map((d) => [d.id, d]));
/** Everything about a person that stays the same. */
export const lookUp = (c, p) => (p.j === undefined ? KNOWN.get(p.id) : junior(c.seed, p.j));
export const nameOf = (c, id) => { if (id === "player") return c.name; const p = c.people.find((q) => q.id === id); return p ? lookUp(c, p).name : id; };

// Ages at the start of a career: estimates that fit the biographies, they have no other source
const AGES = { brenner: 31, alvarez: 27, conti: 29, fraser: 34, sato: 33, lindqvist: 24, moreau: 32, bellandi: 36, halvard: 25, mokoena: 28, brassart: 30, weisshaupt: 30, duarte: 23, santoro: 26, pembury: 29,
  aaltola: 27, hayashida: 24, lefort: 22, tveit: 31, quintas: 25, zanelli: 33, idrissi: 21, vesterholm: 23, whitlock: 35, wilczur: 37, ramanathan: 20 };

/** The people of the first season. carOf(teamId): what the car is worth, so that driver and car together have the pace of rivals.json. */
export function firstPeople(c, carOf) {
  const r = luck(c, "contracts");
  return CAST.map((d) => {
    const t = round2(d.pace - carOf(d.teamId)), age = AGES[d.id] ?? 27;
    return { id: d.id, t, pot: round2(t - 0.05 * Math.max(0, 28 - age)), age, team: d.teamId, seat: d.reserve ? 0 : d.row === 3 ? 2 : 1, until: 1 + Math.floor(3 * r()), no: d.number, form: 0 };
  });
}

/** One winter: the young learn towards what they can become, from 33 on a little goes every year. */
export function grow(c, p) {
  const r = luck(c, "winter", c.season, p.id);
  p.age++;
  if (p.age < 28) p.t += 0.35 * (p.pot - p.t);
  if (p.age > 32) p.t += 0.035 * (p.age - 32);
  p.t = round2(clamp(p.t + 0.12 * spread(r), -1, 1.8));
  p.form = 0;
}
/** Chance that this winter is the last one. */
export const quits = (p) => (p.age < 34 ? 0 : clamp(0.1 * (p.age - 33) + 0.15 * (p.t - 0.2), 0, 1));

/** Codes and numbers are on the tower and on the car: nobody shares one. */
export function giveNumber(c, p) {
  const taken = new Set([c.number, ...c.people.filter((q) => q !== p).map((q) => q.no)]);
  let n = p.no;
  while (taken.has(n) || n < 2) n = n >= 99 ? 2 : n + 1;
  p.no = n;
}

/**
 * A person as the race wants it: an entry of rivals.json. What the career changes goes through the traits the race
 * already reads: pace (driver, car and form), aggression and caution (how this rival thinks of the player).
 */
export function asRival(c, p, { teamId, row, pace, number = p.no }, codes) {
  const { age: _age, pot: _pot, ...d } = lookUp(c, p), mood = c.mood[p.id] ?? 0;
  let code = d.code;
  for (let i = 0; codes.has(code) && i < 26; i++) code = d.code.slice(0, 2) + String.fromCharCode(65 + ((d.name.charCodeAt(d.name.length - 1) + i) % 26));
  codes.add(code);
  return { ...d, code, teamId, row, number, reserve: false, pace: round2(pace), aggression: round2(clamp(d.aggression + 0.08 * mood, 0.14, 0.9)), caution: round2(clamp(d.caution - 0.04 * mood, 0.6, 0.96)) };
}
export const rowOf = (teamId, seat) => (seat === 2 ? 3 : YOUNG.has(teamId) ? 2 : 1);
