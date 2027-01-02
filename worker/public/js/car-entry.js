import { availableCars, carOf } from "./car-classes.js";

// The address, never the previous visitor's settings, decides the car.
export function entryFor(search) {
  const ids = search.getAll("car");
  if (!ids.length) return carOf(0);
  return ids.length === 1 ? availableCars.find(c => c.id === ids[0]) ?? null : null;
}

export function entryLink(href, entry, base) {
  const url = new URL(href, base);
  if (entry.model) url.searchParams.set("car", entry.id);
  else url.searchParams.delete("car");
  return url;
}

export function switchCar(href, entry, page) {
  const current = new URL(href);
  // Keep this circuit and its conditions. An invitation, a lap challenge or
  // a particular championship round belongs to the original car.
  const next = new URL(current.pathname, current.origin);
  for (const key of ["archive", "own", "layout", "surface", "rivals", "way"]) {
    if (current.searchParams.has(key)) next.searchParams.set(key, current.searchParams.get(key));
  }
  next.searchParams.set("page", page);
  return entryLink(next, entry);
}

// Separate seasons, careers and weekends, including their backups. In
// particular a new cup season never displaces an existing single-seater save.
export function entryStorage(storage, entry) {
  if (!entry.model || !storage) return storage;
  const name = key => `${key}-c${entry.model}`;
  return {
    getItem: key => storage.getItem(name(key)),
    setItem: (key, value) => storage.setItem(name(key), value),
    removeItem: key => storage.removeItem(name(key)),
  };
}
