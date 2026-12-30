"use strict";
const { layout } = require("./surface");
const { boardStage } = require("./stage");
const { presenter } = require("./presentation");
const { plan } = require("./timeline");

const names = {
  Deal: "deal",
  HoleDeal: "deal",
  Settle: "result",
  Flop: "flip",
  Turn: "flip",
  River: "flip",
  Chi: "meld",
  Pon: "meld",
  OpenKan: "meld",
  AddedKan: "meld",
  ClosedKan: "meld",
  RevealBottom: "flip",
  TakeBottom: "take",
  Showdown: "show",
  Call: "pay",
  BetTo: "pay",
  Raise: "pay",
  AllIn: "pay",
};
const announcements = {
  Chi: "吃",
  Pon: "碰",
  OpenKan: "明杠",
  ClosedKan: "暗杠",
  DeclareKan: "加杠",
  Riichi: "立直",
  Showdown: "摊牌",
  AllIn: "全下",
  Bomb: "炸弹",
  Rocket: "王炸",
};

function mount(area, id, audio, speed) {
  const stage = boardStage(area);
  let matchId,
    previous = null,
    closed = false;
  const banner = document.createElement("div");
  banner.className = "announcement";
  banner.hidden = true;
  area.append(banner);
  function onStep({ kind }) {
    area.dataset.events = names[kind] || kind.toLowerCase();
    banner.textContent = announcements[kind] || "";
    banner.hidden = !banner.textContent;
  }
  const player = presenter({
    game: id,
    viewer: 0,
    stage,
    audio,
    speed,
    onStep,
  });
  async function present(g, sel, facts = []) {
    if (closed) return "closed";
    if (facts.length) {
      const first = facts[0],
        last = player.checkpoint;
      // A stale result must not interrupt the current step, replace geometry
      // or install a different match's skins, even if the host retries it.
      if (matchId != null && first.matchId !== matchId) return "stale";
      if (last && first.revision <= last.revision) return "duplicate";
      if (
        facts.some(
          (f) =>
            f.matchId !== first.matchId ||
            f.handId !== first.handId ||
            f.revision !== first.revision,
        )
      )
        throw new TypeError("Mixed table presentation batch");
      matchId = first.matchId;
    }
    // Reflow during playback settles the accepted revision first. It cannot
    // enqueue a command or advance the table.
    if (player.busy) player.settle();
    banner.hidden = true;
    const fresh =
      facts.some((f) => f.kind === "deal") &&
      !facts.some((f) => f.kind === "redeal");
    const before = fresh ? null : previous;
    const surface = layout(
      id,
      g,
      sel,
      area.clientWidth,
      area.clientHeight,
      before,
    );
    area.parentElement.style.setProperty("--plane", surface.W + "px");
    area.parentElement.style.setProperty("--aspect", surface.aspect);
    const items = stage.prepare(before, surface, g.view.legal);
    previous = surface;
    if (!facts.length) {
      // Selection, resize and checkpoint restoration are silent projections.
      // presenter.restore() also stops the mixer, so use the same P3 projection
      // without resetting music or consuming a timeline cursor.
      stage.staticView(items);
      return "settled";
    }
    try {
      const steps = plan(before, surface, facts);
      if (!steps.length) {
        stage.staticView(items);
        return "settled";
      }
      if (fresh) {
        // Only furniture precedes a deal. Bets, dealer, totals and revealed
        // cards appear with their tracks or at final synchronization.
        stage.staticView(
          items.filter(
            (p) =>
              p.type === "label" &&
              p.key !== "mah-indicators" &&
              !surface.done &&
              (id !== "poker" || surface.parts.get(p.key).kind === "slot"),
          ),
        );
      }
      for (const b of area.querySelectorAll("button")) b.disabled = true;
      return await player.play(steps, items);
    } catch (error) {
      if (!closed) stage.staticView(items);
      throw error;
    } finally {
      if (surface === previous) banner.hidden = true;
    }
  }
  return {
    present,
    pause: player.pause,
    resume: player.resume,
    setSpeed: player.setSpeed,
    cancel: player.cancel,
    destroy() {
      closed = true;
      player.destroy();
      banner.remove();
      previous = null;
    },
  };
}
module.exports = { mount };
