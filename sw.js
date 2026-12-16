/* Subsea Control Handover - service worker.
   Keeps the app shell on the device so it opens instantly and works offline.
   Data (Supabase) never goes through this cache. Shows push notifications and
   opens the right page on tap. Bump VERSION whenever any app file changes. */
var VERSION = "sc-2026-12-16-2";
var SHELL = [
  "./", "index.html", "manifest.webmanifest",
  "css/app.css",
  "js/config.js", "js/i18n.js", "js/registers.js", "js/core.js",
  "js/vendor/supabase.js", "js/store.js", "js/views.js", "js/push.js", "js/app.js",
  "img/rashpetco.png", "img/shell.png", "img/icon-192.png", "img/icon-512.png",
  "img/icon-favicon.png", "img/apple-touch-icon.png", "img/badge-96.png"
];
var LATER = ["js/vendor/xlsx.full.min.js"];

self.addEventListener("install", function (event) {
  event.waitUntil(caches.open(VERSION).then(function (cache) {
    return cache.addAll(SHELL.map(function (u) { return new Request(u, { cache: "reload" }); }));
  }));
});
self.addEventListener("activate", function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("message", function (event) { if (event.data === "skip-waiting") { self.skipWaiting(); } });

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") { return; }
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) { return; }   // Supabase etc: straight to network
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(function () { return caches.match("index.html", { ignoreSearch: true }); }));
    return;
  }
  event.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) {
    if (hit) { return hit; }
    return fetch(req).then(function (res) {
      if (res && res.ok && SHELL.concat(LATER).some(function (u) { return url.pathname.endsWith("/" + u) || url.pathname.endsWith(u.replace("./", "")); })) {
        var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); });
      }
      return res;
    });
  }));
});

/* ------------------------------------------------------------ notifications */
self.addEventListener("push", function (event) {
  var m = {};
  try { m = event.data ? event.data.json() : {}; } catch (e) { m = { body: event.data ? event.data.text() : "" }; }
  event.waitUntil(Promise.all([
    self.registration.showNotification(m.title || "Subsea Control Handover", {
      body: m.body || "", icon: "img/icon-192.png", badge: "img/badge-96.png",
      tag: m.tag || "subsea-control", renotify: true, data: { url: m.url || "#/notifications" }
    }),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      list.forEach(function (c) { c.postMessage({ type: "push", id: m.id || "" }); });
    })
  ]));
});
self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var hash = (event.notification.data && event.notification.data.url) || "#/notifications";
  var target = new URL("./" + (hash.charAt(0) === "#" ? hash : "#" + hash), self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(self.registration.scope) === 0 && "focus" in c) { c.postMessage({ type: "open", hash: hash }); return c.focus(); }
    }
    return self.clients.openWindow(target);
  }));
});
