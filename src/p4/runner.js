"use strict";
const { errorFor, fallback, botPolicy } = require("./view");
// One outstanding decision per active table. Cancellation never means submit.
function runner(createWorker) {
  let worker,
    pending,
    id = 0;
  function cancel() {
    pending?.();
    worker?.terminate();
    worker = null;
  }
  function request(view, options = {}, timeout = 1500) {
    if (pending) cancel();
    const { difficulty, style, hint, nodes, ms, signal } = options;
    if (!view.legal || signal?.aborted) return Promise.resolve(null);
    const ticket = ++id;
    return new Promise((resolve) => {
      const safe = () => ({
        action: fallback(view, { hint }),
        reason: "计算中断，采用合法保底动作",
        stop: "fallback",
      });
      const finish = (value, kill = false) => {
        if (pending !== abort) return;
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        pending = null;
        if (kill) {
          worker?.terminate();
          worker = null;
        }
        resolve(value);
      };
      const abort = () => finish(null, true);
      pending = abort;
      const fail = () => finish(safe(), true);
      const deadline = performance.now() + timeout;
      const timer = setTimeout(fail, timeout);
      signal?.addEventListener("abort", abort, { once: true });
      try {
        worker ??= createWorker();
        worker.onerror = (event) => {
          event?.preventDefault?.();
          fail();
        };
        worker.onmessageerror = fail;
        worker.onmessage = ({ data }) => {
          if (pending !== abort || ticket !== data?.ticket) return;
          // A busy UI thread may deliver an expired result before its timer.
          if (performance.now() >= deadline || errorFor(view, data.action))
            return fail();
          const { action, reason, info, used, stop } = data;
          finish({
            ticket,
            action: botPolicy(view, action, { hint }),
            reason: typeof reason === "string" ? reason : "",
            info,
            used,
            stop,
          });
        };
        worker.postMessage({
          ticket,
          view,
          options: { difficulty, style, hint, nodes, ms },
        });
      } catch {
        fail();
      }
    });
  }
  return { cancel, request };
}
module.exports = { runner };
