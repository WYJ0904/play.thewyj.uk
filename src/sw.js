const key = "xianju-BUILD_ID";
const assets = ASSET_HASHES;
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(key)
      .then((c) =>
        c.addAll(
          Object.entries(assets).map(
            ([url, integrity]) =>
              new Request(url, {
                integrity,
                cache: "reload",
                credentials: "omit",
              }),
          ),
        ),
      ),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const id of await caches.keys())
        if (id.startsWith("xianju-") && id !== key) await caches.delete(id);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Only install-time shell assets are cacheable. Room, account and XP
  // responses never enter Cache Storage, even on a same-origin GET.
  if (
    url.origin !== location.origin ||
    event.request.method !== "GET" ||
    url.pathname.startsWith("/api/") ||
    event.request.headers.has("Authorization")
  )
    return;
  const path =
    event.request.mode === "navigate" &&
    /^\/(mahjong|poker|landlord|help|settings|index\.html)?\/?$/.test(
      url.pathname,
    )
      ? "/"
      : url.pathname;
  if (Object.hasOwn(assets, path))
    event.respondWith(
      caches
        .open(key)
        .then(async (c) => (await c.match(path)) || fetch(event.request)),
    );
});
