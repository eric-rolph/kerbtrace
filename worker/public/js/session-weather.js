// The track, tyre simulation and event key are all created at boot. Change
// weather by reloading the same circuit, never by changing its lighting alone.
export function weatherPage(params) {
  const page = params.get("page");
  if (page === "race" || page === "trial" || page === "practice") return page;
  return ["wet", "changing"].includes(params.get("surface")) ? "practice" : null; // original wet practice links
}

export function weatherLink(href, page, rain) {
  const url = new URL(href);
  // rain: true, false, or "changing" for weather that turns during the session
  if (rain) url.searchParams.set("surface", rain === "changing" ? rain : "wet");
  else url.searchParams.delete("surface");
  url.searchParams.set("page", page);
  return url;
}

/** The one after this: dry, then changing where the circuit can have it, then wet, then dry again. */
export const nextWeather = ({ wet, changing = false, canChange = false }) => wet ? false : changing || !canChange ? true : "changing";

export function weatherChoice({ wet, changing = false, canChange = false, race, rankSelected, board }) {
  const reason = board ? "Choose Time trial or Race to change the weather."
    : !race && rankSelected ? "Ranked laps are dry. Turn Ranked off to choose rain." : "";
  const action = wet ? "Switch to dry for Ranked, season points and Online."
    : canChange && !changing ? "Switch to changing weather: a shower comes or goes, with rain tyres in the pits. Unranked, no season points."
      : "Switch to rain with less grip. Wet runs are unranked and earn no season points.";
  return { reason, label: wet ? "Wet" : changing ? "Changing" : reason && !board ? "Dry only" : "Dry",
    title: reason || action + " Reloads the circuit and disarms force feedback." };
}
