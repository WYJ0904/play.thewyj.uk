"use strict";

// Only static labels and explanations from the settings and lobby views.
// Keep this outside the command router so opening it never pauses a hand.
function assistInfo(
  id = "assist-info",
  label = "什么是向听与振听？",
  text = "向听数表示离听牌还差几步。振听时不能荣和，仍可自摸。",
) {
  return `<button type="button" class="info-mark" aria-label="${label}" aria-describedby="${id}" aria-expanded="false">
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10" cy="10" r="8"/><path d="M10 8.5V15M10 5v2"/></svg>
  </button><span role="tooltip" id="${id}" hidden>${text}</span>`;
}
function listen(doc) {
  let trigger, bubble, pointer;
  const find = (e) => e.target.closest?.(".info-mark");
  function close() {
    if (!bubble) return;
    bubble.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    trigger = bubble = null;
  }
  function open(b) {
    close();
    trigger = b;
    bubble = doc.getElementById(b.getAttribute("aria-describedby"));
    trigger.setAttribute("aria-expanded", "true");
    bubble.hidden = false;
    const r = b.querySelector("svg").getBoundingClientRect();
    // Keep the buttons in the right column accessible even on a narrow phone.
    const column =
      b.closest("dialog").querySelector(".segment").getBoundingClientRect()
        .left - 6;
    // In landscape the seat controls can be to the right of that column.
    const end = r.left > column ? innerWidth - 8 : column;
    bubble.style.maxWidth = Math.max(120, end - 8) + "px";
    const w = bubble.offsetWidth,
      h = bubble.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - w - 8, end - w, r.x - 16));
    const top = r.top - h - 6;
    bubble.style.left = left + "px";
    bubble.style.top =
      Math.max(
        8,
        top >= 8 ? top : Math.min(innerHeight - h - 8, r.bottom + 6),
      ) + "px";
  }
  doc.addEventListener("pointerover", (e) => {
    const b = find(e);
    if (b && e.pointerType === "mouse" && !b.contains(e.relatedTarget)) open(b);
  });
  doc.addEventListener("pointerout", (e) => {
    if (
      trigger &&
      find(e) === trigger &&
      e.pointerType === "mouse" &&
      !trigger.contains(e.relatedTarget)
    )
      close();
  });
  doc.addEventListener(
    "pointerdown",
    (e) => {
      pointer = find(e);
      if (!pointer) close();
    },
    true,
  );
  doc.addEventListener("focusin", (e) => {
    const b = find(e);
    if (b && pointer !== b) open(b);
  });
  doc.addEventListener("focusout", (e) => {
    if (find(e)) close();
  });
  doc.addEventListener(
    "click",
    (e) => {
      const b = find(e);
      pointer = null;
      if (!b) return close();
      e.stopPropagation();
      if (trigger === b) close();
      else open(b);
    },
    true,
  );
  doc.addEventListener(
    "keydown",
    (e) => {
      pointer = null;
      if (e.key === "Escape" && trigger?.isConnected && !bubble.hidden) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    },
    true,
  );
  doc.addEventListener("close", close, true);
  doc.addEventListener("scroll", close, true);
  window.addEventListener("resize", close);
}
if (typeof document !== "undefined") listen(document);
module.exports = { assistInfo };
