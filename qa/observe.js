// Installed before navigation, including the lobby. No app hooks or RNG patches.
function observe() {
  const body =
    '.arm,.forearm,.wrist,.sleeve,.knuckle,.joint,.thumb,.palm,.finger,.avatar,.portrait,.person,.human,.character,.hand-model,[data-avatar],[data-person],[aria-label*="头像"],[alt*="人物"],[class*="avatar" i],[id*="avatar" i]';
  const stats = (window.motionStats = {
    events: {},
    timeline: [],
    humans: 0,
    examples: [],
    hiddenViolations: 0,
    maxTravel: { piece: 0, chip: 0 },
    peakEffects: 0,
  });
  const seen = new WeakSet(),
    origins = new WeakMap();
  function check(el) {
    if (!el.matches?.(body) || seen.has(el)) return;
    seen.add(el);
    stats.humans++;
    if (stats.examples.length < 4)
      stats.examples.push(el.tagName + " " + el.getAttribute("class"));
  }
  function scan() {
    const leak = document.querySelector(
      ".arena .hand[data-hidden] :is(.tile:not(.hidden-tile),.card:not(.back)),.arena [data-hidden]:is([title],[aria-label],[data-arg],[data-card],[data-rank]),.arena [data-hidden] :is([aria-label],[title],[alt])",
    );
    if (leak) stats.hiddenViolations++;
  }
  new MutationObserver((records) => {
    // P3 can publish several public steps in one task. Their mutation
    // records all point to the same element with the final live value.
    const next = new Map(), values = new Map();
    for (let i = records.length - 1; i >= 0; i--) {
      const r = records[i];
      if (r.attributeName !== "data-events") continue;
      values.set(r, next.get(r.target) ?? r.target.dataset.events);
      next.set(r.target, r.oldValue);
    }
    for (const r of records) {
      if (r.attributeName === "data-events")
        for (const k of (values.get(r) || "").split(" ").filter(Boolean)) {
          stats.events[k] = (stats.events[k] || 0) + 1;
          stats.timeline.push({ event: k, pageMs: performance.now() });
        }
      if (r.type === "attributes") check(r.target);
      for (const el of r.addedNodes)
        if (el.nodeType === 1) {
          check(el);
          el.querySelectorAll(body).forEach(check);
        }
    }
    scan();
  }).observe(document, {
    subtree: true,
    childList: true,
    attributeOldValue: true,
    attributeFilter: [
      "class",
      "id",
      "data-events",
      "data-hidden",
      "aria-label",
      "alt",
      "title",
      "data-arg",
      "data-card",
      "data-rank",
      "data-avatar",
      "data-person",
    ],
  });
  function frame(t) {
    stats.peakEffects = Math.max(
      stats.peakEffects,
      document.querySelectorAll(".arena .effect").length,
    );
    for (const el of document.querySelectorAll(
      ".arena .piece:is(.hand,.river,.board,.play,.base,.coin)",
    )) {
      const chip = el.matches(".coin");
      if (!el.querySelector(chip ? ".chips" : ".tile,.card")) continue;
      // P3 animates via requestAnimationFrame. A marker admits a candidate
      // only; the same visible element still has to move across 3+ samples.
      if (
        el.dataset.motion !== "p3" &&
        !el
          .getAnimations()
          .some(
            (a) =>
              a.playState === "running" &&
              a.effect.getComputedTiming().progress > 0 &&
              a.effect.getComputedTiming().progress < 1,
          )
      )
        continue;
      const css = getComputedStyle(el);
      if (+css.opacity < 0.1 || css.visibility !== "visible") continue;
      const r = el.getBoundingClientRect();
      if (
        !r.width ||
        !r.height ||
        r.right < 0 ||
        r.left > innerWidth ||
        r.bottom < 0 ||
        r.top > innerHeight
      )
        continue;
      const point = [r.x + r.width / 2, r.y + r.height / 2, t],
        kind = chip ? "chip" : "piece";
      if (!origins.has(el)) origins.set(el, { point, n: 0, max: 0 });
      const track = origins.get(el),
        [x, y] = track.point;
      const dist = Math.hypot(point[0] - x, point[1] - y);
      if (++track.n >= 3 && dist > track.max) {
        track.max = dist;
        if (dist > stats.maxTravel[kind]) {
          stats.maxTravel[kind] = dist;
          stats[kind] = {
            from: track.point,
            to: point,
            seat: el.dataset.seat,
            classes: el.className,
          };
        }
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
function verifyMotion(id, note) {
  const a = require("node:assert/strict");
  a.ok(note.events.deal, "no deal event");
  a.ok(note.maxTravel.piece > 24, "no physical card/tile travel");
  if (id === "poker") a.ok(note.maxTravel.chip > 12, "no chip travel");
  a.equal(note.hiddenViolations, 0);
  a.equal(note.humans, 0, note.examples.join(", "));
}
module.exports = { observe, verifyMotion };
