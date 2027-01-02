// A local drive on the real grid. The guide supplies pedals and steering.
// Record exactly the inputs stepped by the simulator, including the wheel.
import { CONTROL, controlFlag, STOCK } from "../public/js/car-setup.js";
import { CARS } from "../public/js/car-classes.js";
import { guideLap } from "../public/js/guide-lap.js";
import { buildLapLog, LapInputs } from "../public/js/lap.js";
import { LapChannels } from "../public/js/motec.js";
import { ReplayTape } from "../public/js/replay.js";
import { Sim } from "../public/js/sim.js";
import { parseTrack } from "../public/js/track.js";

const { BRAKE_BALANCE, ABS, TC } = CONTROL;
const commands = new Map([
  [21, controlFlag(BRAKE_BALANCE)], [22, controlFlag(BRAKE_BALANCE)], // held
  [45, controlFlag(ABS, true)], [81, controlFlag(TC)],
  [141, controlFlag(BRAKE_BALANCE, true)], [142, controlFlag(ABS)], [143, controlFlag(TC, true)],
  [181, controlFlag(BRAKE_BALANCE, true)], [190, controlFlag(ABS)], [201, controlFlag(TC, true)],
]);

export function wheel(car) {
  return [BRAKE_BALANCE, ABS, TC].map(id => car.control(id));
}

export async function gtLap(module, bytes, carModel, collectAids = false) {
  const sim = await Sim.instantiate(module), step = sim.step.bind(sim);
  const inputs = new LapInputs(72000);
  const aids = collectAids ? new Float32Array(5 * 72000) : null;
  sim.step = (steer, throttle, brake, buttons) => {
    const flags = buttons | (commands.get(inputs.length + 1) ?? 0);
    if (!inputs.push({ steer, throttle, brake, flags })) throw new Error("Beyond the ranked time limit");
    const status = step(steer, throttle, brake, flags);
    if (aids) for (let c = 0; c < 5; c++) aids[5 * (inputs.length - 1) + c] = sim.e.sim_aid(c);
    return status;
  };
  const road = parseTrack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  await guideLap(sim, road, { background: true, carModel });
  const raw = buildLapLog(bytes, inputs, sim.stateHash(), sim.lapTimeTicks(), STOCK, carModel);
  return { raw, controls: wheel(sim), finalHash: sim.stateHash(), lapTicks: sim.lapTimeTicks(), aids };
}

// The guide brakes gently. Use a full stop to exercise short ABS pulses too.
export async function fullStop(module, straight, model) {
  const count = 2803, sim = await Sim.instantiate(module), car = CARS[model];
  const inputs = new LapInputs(count), tape = new ReplayTape(count, inputs.view, null, null, model);
  const channels = new LapChannels(count, 2000, model), factors = new Float32Array(count * 5);
  sim.loadTrack(straight, false, model);
  tape.capture(sim, 0, 0);
  let wait = 0;
  for (let tick = 1; tick <= count; ++tick) {
    const brake = tick > 1800 ? 1 : 0, throttle = 1 - brake;
    let flags = 0;
    if (--wait <= 0 && throttle && sim.rpm() > car.limit * .96 && sim.gear() < car.gears) {
      flags = 2;
      wait = 70;
    }
    if (tick === 1799) flags |= controlFlag(ABS);
    inputs.push({ steer: 0, throttle: throttle * 65535, brake: brake * 65535, flags });
    const status = sim.step(0, throttle * 65535, brake * 65535, flags);
    channels.take(sim, sim.state(), { steer: 0, throttle, brake }, tick);
    tape.capture(sim, tick, status);
    for (let ch = 0; ch < 5; ++ch) factors[(tick - 1) * 5 + ch] = sim.e.sim_aid(ch);
  }
  const again = new ReplayTape(count, inputs.view, tape.data.slice(0), tape.world.saved, model);
  const fields = ["FR", "FL", "RR", "RL"].map(w => "ABS Torque Fraction " + w);
  const exported = [...fields, "TC Torque Fraction"].map(name => channels.list.find(c => c.name === name).data);
  const cuts = [0, 0, 0, 0, 0];
  for (let tick = count; tick > 0; --tick) {
    again.seek(tick);
    for (let ch = 0; ch < 5; ++ch) {
      const direct = factors[(tick - 1) * 5 + ch];
      if (direct < 1) ++cuts[ch];
      if (again.aid(ch) !== direct || exported[ch][tick - 1] !== direct) {
        throw new Error(`Stopped car ${model} torque mismatch at tick ${tick}, channel ${ch}`);
      }
    }
  }
  return cuts;
}
