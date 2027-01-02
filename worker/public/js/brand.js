// The name of the game on boards, cloths and car parts. It is longer than the places it stands in were made for, so it is
// drawn a little smaller and a little narrower, centred on the height the letters would have had.
export const BRAND = "KERBTRACE";
const ROOM = 1.5, NARROW = 0.84; // of the width of four capitals in the same type; width against height

/** ctx.fillText(BRAND, x, y) in the type, alignment and colour that are set. `max`: the most it may take. */
export function brandText(ctx, x, y, max = Infinity) {
  const wide = ctx.measureText?.(BRAND)?.width, room = wide > 0 ? Math.min(max, ROOM * ctx.measureText("APEX").width) : 0;
  const k = Math.min(1, room / (wide * NARROW)), size = Number(/([\d.]+)px/.exec(ctx.font)?.[1]) || 0;
  if (!(k > 0)) { ctx.fillText(BRAND, x, y, max); return; } // a canvas without type
  ctx.save();
  ctx.translate(x, y - (ctx.textBaseline === "middle" ? 0 : (1 - k) * 0.35 * size));
  ctx.scale(k * NARROW, k);
  ctx.fillText(BRAND, 0, 0);
  ctx.restore();
}
