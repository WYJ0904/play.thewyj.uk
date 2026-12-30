"use strict";
const { fallback, errorFor, botPolicy } = require("./view");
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
const hintLimits = {
  poker: [12, 32, 96],
  dd: [300, 450, 1200],
  mah: [14, 300, 480],
};
function decide(
  view,
  {
    difficulty = "normal",
    style = "balanced",
    hint = false,
    allowPreflopFold = false,
    nodes,
    ms = Infinity,
    signal,
  } = {},
) {
  const level = levels.indexOf(difficulty),
    bias = styles.indexOf(style) - 1;
  const requested = nodes ?? limits[view.game][level];
  if (
    level < 0 ||
    bias < -1 ||
    typeof hint !== "boolean" ||
    typeof allowPreflopFold !== "boolean" ||
    !Number.isInteger(requested) ||
    requested < 0 ||
    requested > 100000 ||
    !(ms >= 0)
  )
    throw RangeError("策略参数");
  const max = hint
    ? Math.min(requested, hintLimits[view.game][level])
    : requested;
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
      hint,
      style: bias,
      step,
      more,
    });
  const valid = result && !errorFor(view, result.action);
  const policy = { hint, allowPreflopFold };
  return {
    ...(valid
      ? { ...result, action: botPolicy(view, result.action, policy) }
      : { action: fallback(view, policy), reason: "采用合法保底动作" }),
    used,
    stop,
  };
}
module.exports = { decide, levels, styles };
