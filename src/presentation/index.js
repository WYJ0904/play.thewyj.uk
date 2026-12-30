"use strict";
const { plan, speeds, piece, cursor, newer, profiles } = require("./plan");
const { sample, domStage } = require("./motion");
const browser = {
  now: () => performance.now(),
  frame: (fn) => requestAnimationFrame(fn),
  cancel: (id) => cancelAnimationFrame(id),
};

function presenter({
  game,
  viewer = null,
  stage,
  audio,
  clock = browser,
  speed = "normal",
  replay = false,
  onStep = () => {},
}) {
  if (
    !Object.hasOwn(profiles, game) ||
    !Object.hasOwn(speeds, speed) ||
    !(
      viewer === null ||
      (Number.isInteger(viewer) &&
        viewer >= 0 &&
        viewer < { mah: 4, poker: 6, dd: 3 }[game])
    )
  )
    throw new TypeError("Bad presentation options");
  let last,
    settled = [],
    run,
    closed = false;
  audio?.prepare?.(game);
  const project = (items) => items.map((p) => piece(p, viewer));
  function finish(reason) {
    const old = run;
    if (!old) return;
    run = null;
    clock.cancel(old.frame);
    if (reason !== "finished") audio?.stop();
    try {
      stage.sync(settled);
      old.resolve(reason);
    } catch (error) {
      old.reject(error);
    }
  }
  function restore(view, checkpoint) {
    if (closed) return;
    const id = checkpoint && cursor(checkpoint);
    if (last && (!id || newer(last, id))) return;
    const pieces = project(view);
    finish("restored");
    audio?.stop();
    last = id;
    settled = pieces;
    stage.sync(settled);
  }
  function tick(r) {
    try {
      advance(r);
    } catch (error) {
      if (run === r) {
        const old = run;
        run = null;
        audio?.stop();
        old.reject(error);
        stage.sync(settled);
      }
    }
  }
  function advance(r) {
    if (run !== r || r.paused) return;
    // An immediate start from the lobby can precede the first local MP3
    // decode. Keep the initial shuffle and its sound on the same frame.
    // Never wait for speech or block the table on a failed audio backend.
    if (r.opening) {
      const now = clock.now();
      if (audio.loadingEffects && now - r.origin < 160) {
        r.frame = clock.frame(() => tick(r));
        return;
      }
      r.opening = false;
      r.origin = now;
    }
    const elapsed = (clock.now() - r.origin) / speeds[speed];
    while (r.step < r.steps.length && r.steps[r.step].start <= elapsed) {
      const step = r.steps[r.step++];
      onStep({ ...step, id: step.id.slice() });
      if (run !== r || r.paused) return;
    }
    while (r.next < r.tracks.length && r.tracks[r.next].start <= elapsed)
      r.active.add(r.tracks[r.next++]);
    for (const track of r.active) {
      const done = elapsed >= track.start + track.duration;
      if (done) r.active.delete(track);
      if (done && track.remove) stage.remove(track.key);
      else stage.draw(sample(track, elapsed));
    }
    while (r.cue < r.cues.length && r.cues[r.cue].at <= elapsed) {
      const c = r.cues[r.cue++];
      if (replay) continue;
      // Even the shortest normal Pass is 160 ms. Reserve a frame before
      // it ends, and subtract all time already spent drawing this step.
      const handoff =
        c.channel === "voice" && speed === "normal" && game !== "mah";
      const age = handoff
        ? clock.now() - r.origin - c.at
        : (elapsed - c.at) * speeds[speed];
      if (age < 100) audio?.cue(c, speed, handoff ? 140 - age : 0);
    }
    if (elapsed >= r.end) finish("finished");
    else r.frame = clock.frame(() => tick(r));
  }
  function play(events, finalView) {
    if (closed) return Promise.resolve("closed");
    const batch = plan(game, viewer, events, last, audio?.voiceFor);
    if (batch.last === last) return Promise.resolve("duplicate");
    if (run) return Promise.resolve("busy");
    settled = project(finalView);
    last = batch.last;
    if (!speeds[speed] || !batch.end) {
      stage.sync(settled);
      return Promise.resolve("settled");
    }
    return new Promise((resolve, reject) => {
      run = {
        ...batch,
        resolve,
        reject,
        origin: clock.now(),
        opening:
          !replay &&
          audio?.loadingEffects &&
          ["Wall", "Shuffle"].includes(batch.steps[0]?.kind),
        active: new Set(),
        next: 0,
        cue: 0,
        step: 0,
      };
      tick(run);
    });
  }
  function pause() {
    if (run && !run.paused) {
      run.paused = true;
      run.at = clock.now();
      clock.cancel(run.frame);
    }
    audio?.pause();
  }
  function resume() {
    audio?.resume();
    if (run?.paused) {
      run.paused = false;
      run.origin += clock.now() - run.at;
      tick(run);
    }
  }
  function cancel() {
    finish("cancelled");
    audio?.stop();
  }
  function destroy() {
    closed = true;
    cancel();
    stage.sync([]);
    settled = [];
  }
  function setSpeed(value) {
    if (!Object.hasOwn(speeds, value)) throw new TypeError("Bad speed");
    if (speed !== value) {
      cancel();
      speed = value;
    }
  }
  return {
    play,
    restore,
    pause,
    resume,
    // A host resize can reproject the already committed final frame without
    // replaying cues or stopping background music.
    settle: () => finish("finished"),
    cancel,
    destroy,
    setSpeed,
    get busy() {
      return !!run;
    },
    get checkpoint() {
      if (!last) return null;
      const [handId, revision, index] = last;
      return { handId, revision, index };
    },
  };
}
module.exports = { presenter, domStage };
