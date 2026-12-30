const { decide } = require("./decision");
self.onmessage = ({ data: { ticket, view, options } }) =>
  self.postMessage({ ticket, ...decide(view, options) });
