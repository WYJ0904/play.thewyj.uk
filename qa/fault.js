const { file, launch } = require("./web");
const { a } = require("./common");
launch("fault", async (run) => {
  for (const mode of ["cancel", "timeout", "invalid"])
    await run(mode, async (p, tap, row) => {
      await p.addInitScript(() => {
        window.jobs = [];
        window.Worker = class {
          postMessage(data) {
            window.jobs.push({ worker: this, data: structuredClone(data) });
          }
          terminate() {
            this.closed = true;
          }
        };
      });
      await p.goto(file);
      await tap("settings");
      await tap("motion", "off");
      await tap("close");
      await tap("level", "hard");
      await tap("enter", "mah");
      await tap("start", 4);
      const hand = p.locator("button.hand:enabled");
      await hand.first().waitFor();
      const ids = await hand.evaluateAll((nodes) =>
        nodes.map((b) => +b.dataset.arg),
      );
      a.equal(ids.length, 14);
      await tap("hint");
      await p.waitForFunction(() => jobs.length === 1);
      const request = await p.evaluate(() => jobs[0].data);
      const { view, options, ticket } = request;
      a.equal(view.game, "mah");
      a.equal(view.seat, 0);
      a.equal(options.difficulty, "hard");
      a.ok(Number.isInteger(ticket));
      a.ok(view.legal.discard.length > 0);
      a.doesNotMatch(
        JSON.stringify(request),
        /"(wall|deck|dead|rng|seed|ura|winners)"\s*:/,
      );
      for (const player of view.players.slice(1)) {
        a.equal(player.hand, undefined);
        a.equal(player.shown, undefined);
      }
      const respond = (value) =>
        p.evaluate((value) => {
          const { worker, data } = jobs[0];
          worker.onmessage({
            data: {
              ticket: data.ticket,
              action: { type: "discard", arg: value },
            },
          });
        }, value);
      if (mode === "cancel") {
        await tap("home");
        a.ok(await p.evaluate(() => jobs[0].worker.closed));
        await tap("enter", "mah");
        await hand.first().waitFor();
        await respond(ids[0]);
        await p.waitForTimeout(200);
        a.equal(await p.locator("button.hand.raised").count(), 0);
        a.deepEqual(
          await hand.evaluateAll((nodes) => nodes.map((b) => +b.dataset.arg)),
          ids,
        );
      } else {
        if (mode === "invalid") {
          row.injected = -1;
          await respond(-1);
        } else await p.waitForTimeout(2750);
        await p.locator("button.hand.raised").first().waitFor();
        const selected = await p
          .locator("button.hand.raised")
          .evaluateAll((bs) => bs.map((b) => +b.dataset.arg));
        row.selected = selected;
        a.equal(selected.length, 1);
        a.ok(ids.includes(selected[0]));
        a.ok(view.legal.discard.includes(selected[0]));
        row.legal = view.legal.discard;
        if (mode === "timeout") {
          await respond(ids.find((id) => id !== selected[0]));
          await p.waitForTimeout(150);
          a.deepEqual(
            await p
              .locator("button.hand.raised")
              .evaluateAll((bs) => bs.map((b) => +b.dataset.arg)),
            selected,
          );
        }
        a.ok(await p.locator("[data-cmd=discard]").isEnabled());
      }
    });
});
