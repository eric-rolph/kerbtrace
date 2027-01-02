// Keep the control, audio and referee imports free of meshes and WebGL.
// Regenerate after tools/gt_tables.py or any change to cockpit mounts.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { CLASS_CARS } from "../worker/public/js/class-cars.js";

const kernel = name => readFileSync(new URL("../physics/src/car_" + name + ".inc", import.meta.url), "utf8");
const gt = kernel("gt");
export function classRatings() {
  const records = {};
  for (const [id, car] of Object.entries(CLASS_CARS)) {
    const cup = id === "roadster";
    const data = cup ? kernel(id) : gt.split("[SIM_CAR_" + id.toUpperCase() + "]")[1]?.split("[SIM_CAR_")[0];
    if (!data) throw Error("Missing kernel for " + id);
    const field = name => Number(data.split("." + name + " = ")[1]?.split("f")[0]);
    const ratios = data.match(/\.gear_ratios\s*=\s*\{([^}]+)\}/)[1].split(",").slice(1,7).map(x => parseFloat(x));
    const kg = field("mass"), kw = Number(data.match(/(\d+(?:\.\d+)?) kW/)?.[1]);
    const front = field("brake_torque_front"), rear = field("brake_torque_rear");
    const bias = Math.round(1000 * front / (front + rear)) / 10;
    const eye = car.cockpit.eye.map(n => Number(n.toFixed(6)));
    const limit = Math.round(field("limiter_omega") * 30 / Math.PI);
    const team = car.look?.team;
    if (!cup && !team || !(kg > 0 && kw > 0 && limit > 5000 && bias > 0 && bias < 100) ||
        ratios.length !== 6 || !ratios.every(x => x > 1) || eye.length !== 3 || !eye.every(Number.isFinite))
      throw Error("Invalid class data for " + id);
    records[id] = { ...(cup ? {} : { make:team[0] + team.slice(1).toLowerCase() }), eye, kg, kw, ratios, bias, limit };
  }
  return records;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = Object.entries(classRatings()).map(([id, stats]) => "  " + id + ": " + JSON.stringify(stats) + ",");
  const src = "// Generated with node tools/class-ratings.mjs from the car models and kernel tables.\n" +
    "export const RATINGS = {\n" + rows.join("\n") + "\n};\n";
  writeFileSync(new URL("../worker/public/js/class-ratings.js", import.meta.url), src);
}
