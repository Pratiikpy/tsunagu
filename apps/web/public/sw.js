/* Tsunagu's service worker: shows push notifications and opens the right page when one is tapped. */
self.addEventListener("push", (event) => {
  let msg = { title: "Tsunagu", body: "", url: "/home", tag: "tsunagu" };
  try { msg = { ...msg, ...event.data.json() }; } catch { /* a push without a body still shows */ }
  event.waitUntil(self.registration.showNotification(msg.title, {
    body: msg.body, tag: msg.tag, icon: "/icon.svg", badge: "/icon.svg", data: { url: msg.url },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = typeof event.notification.data?.url === "string" && event.notification.data.url.startsWith("/") ? event.notification.data.url : "/home";
  const target = new URL(path, self.location.origin).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of open) if (c.url === target && "focus" in c) return c.focus();
    return self.clients.openWindow(target);
  })());
});
