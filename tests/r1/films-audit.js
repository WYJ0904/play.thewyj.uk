"use strict";
const assert = require("node:assert/strict");

// Read only the public event rows of the finished hand from this test's
// fresh browser profile. Do not access active games, seeds or private views.
async function publicActions() {
  const result = (req) =>
    new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const db = await result(indexedDB.open("xianju.p4"));
  try {
    const tx = db.transaction("history", "readonly");
    const rows = await result(tx.objectStore("history").getAll());
    return rows
      .flatMap(({ value }) =>
        value.frames.flatMap(({ events }) =>
          events
            .filter((e) => e.visibility === "public")
            .map((e) => ({
              hand: e.handId,
              revision: e.revision,
              index: e.index,
              kind: e.kind,
              actor: e.actor,
              seat: e.seat,
              round: e.round,
              amount: e.amount,
              to: e.to,
              bets: e.bets,
              slot: e.slot,
              sb: e.sb,
              bb: e.bb,
              paidSmall: e.paidSmall,
              paidBig: e.paidBig,
              from: e.from,
              chankan: e.chankan,
              place: e.place,
              spring: e.spring,
              highBefore: e.highBefore,
              allIn: e.allIn,
              payouts: e.payouts,
              street: e.street,
              mode: e.mode,
              bid: e.bid,
              rob: e.rob,
              cause: e.cause,
              value: e.value,
              combo: e.combo?.type,
              rinshan: e.rinshan,
              tsumogiri: e.tsumogiri,
              reason: e.reason,
              meld:
                e.meld &&
                (e.meld.kan ? "kan" : e.meld.kind === "seq" ? "chi" : "pon"),
            })),
        ),
      )
      .sort((a, b) => a.revision - b.revision || a.index - b.index);
  } finally {
    db.close();
  }
}

// Independent mapping from referee actions to visible steps and sound.
// Check every heard call. The 480 ms landlord recording also requires
// exactly one call for every bid, pass and played combination.
function annotation(e) {
  switch (e.kind) {
    case "settle":
      return ["result"];
    case "meld":
      return ["meld", e.meld];
    case "ankan":
      return ["meld", "kan"];
    case "addedKan":
      return ["meld"];
    case "kakan":
      return ["declarekan", "kan"];
    case "exhaustive":
      return ["exhaustive", "draw"];
    case "riichi":
    case "ron":
    case "tsumo":
    case "fold":
    case "pass":
      return [e.kind, e.kind];
    case "blinds":
      return ["blind"];
    case "showdown":
      return ["show"];
    case "raise":
      return ["pay", e.allIn ? "allin" : e.highBefore ? "raise" : "bet"];
    case "call":
      return e.allIn
        ? ["pay", "allin"]
        : e.amount
          ? ["pay", "call"]
          : ["check", "check"];
    case "flop":
    case "turn":
    case "river":
    case "bottom":
      return ["flip"];
    case "bid":
      if (!e.bid) return ["decline", e.rob ? "noRob" : "decline"];
      return e.rob
        ? ["rob", "rob"]
        : ["bid", e.mode === "bid" ? "bid" + e.bid : "bid"];
    case "play":
      return ["bomb", "rocket"].includes(e.combo)
        ? ["play"]
        : ["play", e.combo];
    case "multiplier":
      return ["bomb", "rocket"].includes(e.cause) ? [e.cause, e.cause] : [];
    default:
      return [e.kind];
  }
}
function verifyActions(report, media) {
  const seats = { mah: [0, 1, 2, 3], dd: [7, 3, 2], poker: [7, 4, 0, 5, 6, 1] };
  const mainSteps = report.steps.filter(
    (s) =>
      !["sort", "insert", "button", "wall", "shuffle", "take"].includes(
        s.event,
      ),
  );
  const expected = [];
  for (const a of report.actions) {
    // A saved report may be audited again against another capture.
    delete a.phrase;
    delete a.audio;
    const [event, phrase] = annotation(a);
    if (!event) continue;
    expected.push(event);
    if (phrase) a.phrase = phrase;
    a.at = mainSteps[expected.length - 1]?.at;
  }
  assert.deepEqual(
    mainSteps.map((s) => s.event),
    expected,
    "Public action vs visible step sequence",
  );
  const voices = media.sources.filter((s) => /^(ja|zh0|zh4)\//.test(s.name));
  report.voiceChecks = [];
  for (const { at, name } of voices) {
    const candidates = report.actions.filter(
      (a) => a.phrase && !a.audio && Math.abs(a.at - at) < 0.15,
    );
    const current = candidates.sort(
      (a, b) => Math.abs(a.at - at) - Math.abs(b.at - at),
    )[0];
    assert.ok(current, "Speech without action: " + name + " at " + at);
    const expectedId =
      current.kind === "exhaustive" ? 0 : seats[report.id][current.actor];
    const pack = report.id === "mah" ? "ja" : expectedId < 4 ? "zh0" : "zh4";
    const expectedClip = pack + "/" + expectedId + "." + current.phrase;
    const check = {
      at,
      name,
      expectedClip,
      actor: current.actor,
      hand: current.hand,
      kind: current.kind,
      lagMs: Math.round((at - current.at) * 1000),
    };
    report.voiceChecks.push(check);
    assert.equal(name, expectedClip, JSON.stringify(check));
    current.audio = name;
  }
  if (report.id === "dd" && report.opponentDelay === 480) {
    let required = 0;
    for (const [i, action] of report.actions.entries()) {
      if (!["bid", "pass", "play"].includes(action.kind)) continue;
      required++;
      let call = action;
      if (action.kind === "play" && ["bomb", "rocket"].includes(action.combo)) {
        call = report.actions[i + 1];
        assert.equal(call?.kind, "multiplier");
        assert.equal(call.cause, action.combo);
        assert.equal(call.actor, action.actor);
        assert.equal(call.revision, action.revision);
      }
      assert.ok(call.audio, "Missing DD speech: " + JSON.stringify(call));
    }
    assert.ok(required > 0, "No DD actions to audit");
    assert.equal(report.voiceChecks.length, required, "DD calls per action");
  }
}
module.exports = { publicActions, verifyActions };
