// Read only modules in this checkout. A missing integration never selects another branch.
const exists = require("node:fs").existsSync(
  require("node:path").resolve(__dirname, "../src/p4/decision.js"),
);
module.exports = exists
  ? {
      ...require("../src/p4/decision"),
      ...require("../src/p4/game"),
      ...require("../src/p4/view"),
      ...require("../src/p4/runner"),
    }
  : null;
