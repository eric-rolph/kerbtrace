import type { CarSetup } from "./car-setup.js";

export function offeredCar(model: unknown): model is number;
export function sameLapCar(saved?: number, selected?: number): boolean;
export function carSuffix(model: number): string;
export function carInEvent(event: unknown): number | null;
export function writeLogCar(view: DataView, tail: number, model: number, setup: CarSetup | null): void;
export function carInLog(view: DataView): number;
export function validateLogCar(view: DataView): number;
export function selectLapCar(sim: { sim_set_car?(model: number): number; sim_car?(): number }, model: number): boolean;
