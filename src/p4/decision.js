"use strict";
const { fallback, errorFor } = require("./view");
const { holdem } = require("./holdem");
const { landlord } = require("./landlord");
const { riichi } = require("./riichi");
const levels = ["easy", "normal", "hard"],
  styles = ["safe", "balanced", "attack"];
const limits = {
  poker: [16, 48, 128],
  dd: [400, 600, 1600],
  mah: [16, 480, 600],
};
function decide(
  view,
  {
    difficulty = "normal",
    style = "balanced",
    nodes,
    ms = Infinity,
    signal,
  } = {},
) {
  const level = levels.indexOf(difficulty),
    bias = styles.indexOf(style) - 1;
  const max = nodes ?? limits[view.game][level];
  if (
    level < 0 ||
    bias < -1 ||
    !Number.isInteger(max) ||
    max < 0 ||
    max > 100000 ||
    !(ms >= 0)
  )
    throw RangeError("策略参数");
  const start = performance.now();
  let used = 0,
    stop = null;
  const more = () => {
    if (signal?.aborted) stop = "cancel";
    else if (used >= max) stop = "nodes";
    else if (performance.now() - start >= ms) stop = "time";
    return !stop;
  };
  const step = () => more() && ++used;
  const result =
    more() &&
    { mah: riichi, poker: holdem, dd: landlord }[view.game](view, {
      level,
      style: bias,
      step,
      more,
    });
  const valid = result && !errorFor(view, result.action);
  return {
    ...(valid
      ? result
      : { action: fallback(view), reason: "采用合法保底动作" }),
    used,
    stop,
  };
}
module.exports = { decide, levels, styles };
