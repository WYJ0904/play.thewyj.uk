const { file, games, launch } = require("./web");
const { observe, verifyMotion } = require("./observe");
const { a } = require("./common");
launch("motion", async (run) => {
  for (const [id, mode] of Object.entries(games))
    await run(id, async (p, tap, row) => {
      await p.addInitScript(observe);
      await p.goto(file);
      await tap("enter", id);
      await tap("start", mode);
      await p.locator(".bottom[aria-busy=true]").waitFor();
      await p.locator(".bottom[aria-busy=false]").waitFor();
      row.motion = await p.evaluate(() => window.motionStats);
      console.log(id, row.motion);
      a.equal(await p.locator(".arena .effect").count(), 0);
      verifyMotion(id, row.motion);
    });
});
