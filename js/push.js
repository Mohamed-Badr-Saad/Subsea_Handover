/* ==========================================================================
   push.js - phone notifications (Web Push).
   The VAPID public key comes from js/config.js (SUBSEA_CONFIG.vapidPublicKey);
   the messages themselves are sent server-side (Supabase edge function "push").
   If no key is configured, push quietly reports "unsupported".
   ========================================================================== */
(function (global) {
  "use strict";

  var t = global.t;
  var esc = global.Util.esc;
  var ASK_AGAIN_MS = 3 * 864e5;

  function S() { return global.Store; }
  function cfgKey() { return (global.SUBSEA_CONFIG || {}).vapidPublicKey || ""; }
  function isIos() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  function isStandalone() { return (global.matchMedia && global.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true; }
  function apiSupported() { return "serviceWorker" in navigator && "PushManager" in global && "Notification" in global && global.isSecureContext && cfgKey(); }

  async function state() {
    if (!cfgKey()) { return "unsupported"; }
    if (isIos() && !isStandalone()) { return "ios-install"; }
    if (!apiSupported()) { return "unsupported"; }
    if (Notification.permission === "denied") { return "denied"; }
    if (Notification.permission !== "granted") { return "off"; }
    var sub = await currentSub();
    return sub && global.Prefs.get("pushOn", false) ? "on" : "off";
  }
  async function registration() {
    return Promise.race([
      navigator.serviceWorker.ready,
      new Promise(function (_, no) { setTimeout(function () { no(new Error("no service worker")); }, 8000); })
    ]);
  }
  async function currentSub() { try { return await (await registration()).pushManager.getSubscription(); } catch (e) { return null; } }

  function b64uToBytes(s) {
    s = String(s).replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) { s += "="; }
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) { out[i] = bin.charCodeAt(i); }
    return out;
  }
  function sameKey(sub, keyBytes) {
    var k = sub && sub.options && sub.options.applicationServerKey;
    if (!k) { return true; }
    var a = new Uint8Array(k);
    if (a.length !== keyBytes.length) { return false; }
    for (var i = 0; i < a.length; i++) { if (a[i] !== keyBytes[i]) { return false; } }
    return true;
  }

  async function register() {
    var key = b64uToBytes(cfgKey());
    var reg = await registration();
    var sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub, key)) { try { await sub.unsubscribe(); } catch (e) {} sub = null; }
    if (!sub) { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); }
    var j = sub.toJSON();
    await S().pushSubscribe(j.endpoint, j.keys && j.keys.p256dh, j.keys && j.keys.auth, navigator.userAgent);
    global.Prefs.set("pushOn", true); global.Session.set("pushSynced", true);
    return sub;
  }
  async function enable() {
    var st = await state();
    if (st === "ios-install" || st === "unsupported") { return st; }
    var perm = Notification.permission;
    if (perm === "default") { perm = await Notification.requestPermission(); }
    if (perm !== "granted") { global.Prefs.set("pushOn", false); return perm === "denied" ? "denied" : "off"; }
    await register();
    return "on";
  }
  async function disable() {
    global.Prefs.set("pushOn", false);
    var sub = await currentSub();
    if (!sub) { return "off"; }
    try { await S().pushUnsubscribe(sub.endpoint); } catch (e) {}
    try { await sub.unsubscribe(); } catch (e) {}
    return "off";
  }
  async function sync() {
    try {
      if (global.Session.get("pushSynced", false) || !global.Prefs.get("pushOn", false)) { return; }
      if ((await state()) === "unsupported" || Notification.permission !== "granted" || !navigator.onLine) { return; }
      await register();
    } catch (e) {}
  }
  async function forget() { global.Session.remove("pushSynced"); try { await disable(); } catch (e) {} }
  async function test() { return S().pushTest(); }

  var prompting = false;
  async function maybePrompt(opts) {
    opts = opts || {};
    if (prompting) { return; }
    if ((await state()) !== "off" || Notification.permission !== "default") { return; }
    if (!opts.force && Date.now() - Number(global.Prefs.get("pushAskedAt", 0)) < ASK_AGAIN_MS) { return; }
    var host = document.getElementById("modal-host");
    if (host && !host.classList.contains("hidden")) { return; }
    prompting = true; global.Prefs.set("pushAskedAt", Date.now());
    var body = document.createElement("div");
    body.innerHTML =
      '<div class="install-hero"><img src="img/icon-192.png" alt="" width="64" height="64"><div><b>' + esc(t("push.askTitle")) + '</b><div class="small faint">' + esc(t("push.askText")) + "</div></div></div>" +
      '<p class="small faint" style="margin:0">' + esc(t("push.askNote")) + "</p>";
    var go = await global.UI.modal({ title: t("push.cardTitle"), body: body, buttons: [
      { label: t("push.notNow"), value: null }, { label: t("push.turnOn"), primary: true, value: true }
    ] });
    prompting = false;
    if (go) { await turnOnWithFeedback(); }
  }
  async function turnOnWithFeedback() {
    try {
      var r = await enable();
      if (r === "on") { global.UI.toast(t("push.onToast"), "ok"); }
      else if (r === "denied") { global.UI.toast(t("push.deniedToast"), "err"); }
      return r;
    } catch (e) { global.UI.toast(t("push.failed"), "err"); return "error"; }
  }
  function deniedHelp() {
    if (isIos()) { return t("push.deniedIos"); }
    if (isStandalone()) { return t("push.deniedAndroidApp"); }
    return t("push.deniedBrowser");
  }

  async function card(el) {
    if (!el) { return; }
    var st = await state(), html = "";
    if (st === "on") {
      html = '<p class="small" style="margin:0 0 10px"><b>' + esc(t("push.isOn")) + "</b> " + esc(t("push.isOnText")) + "</p>" +
        '<div class="btn-row"><button class="btn sm" data-push="test">' + esc(t("push.test")) + "</button>" +
        '<button class="btn sm ghost" data-push="off">' + esc(t("push.turnOff")) + "</button></div>";
    } else if (st === "off") {
      html = '<p class="small faint" style="margin:0 0 10px">' + esc(t("push.askText")) + "</p><button class=\"btn primary\" data-push=\"on\">" + esc(t("push.turnOn")) + "</button>";
    } else if (st === "denied") {
      html = '<p class="small" style="margin:0 0 6px"><b>' + esc(t("push.blocked")) + "</b></p><p class=\"small faint\" style=\"margin:0 0 10px\">" + esc(deniedHelp()) + "</p>" +
        '<button class="btn sm" data-push="recheck">' + esc(t("push.recheck")) + "</button>";
    } else if (st === "ios-install") { html = '<p class="small faint" style="margin:0">' + esc(t("push.iosInstall")) + "</p>"; }
    else { html = '<p class="small faint" style="margin:0">' + esc(t("push.unsupported")) + "</p>"; }
    el.innerHTML = html;
    var on = el.querySelector('[data-push="on"]'), off = el.querySelector('[data-push="off"]'),
        recheck = el.querySelector('[data-push="recheck"]'), tst = el.querySelector('[data-push="test"]');
    if (on) { on.addEventListener("click", async function () { on.disabled = true; await turnOnWithFeedback(); card(el); }); }
    if (off) { off.addEventListener("click", async function () { off.disabled = true; await disable(); global.UI.toast(t("push.offToast")); card(el); }); }
    if (recheck) { recheck.addEventListener("click", function () { card(el); }); }
    if (tst) { tst.addEventListener("click", async function () {
      tst.disabled = true;
      try { await register(); var n = await test(); global.UI.toast(n ? t("push.testSent") : t("push.testNone"), n ? "ok" : "err"); }
      catch (e) { global.UI.toast(t("push.failed"), "err"); }
      tst.disabled = false;
    }); }
  }
  async function strip(el) {
    if (!el) { return; }
    if ((await state()) !== "off" || Notification.permission === "denied") { el.innerHTML = ""; return; }
    el.innerHTML = '<div class="push-strip"><span>' + esc(t("push.stripText")) + "</span><button class=\"btn sm primary\" data-push=\"on\">" + esc(t("push.turnOn")) + "</button></div>";
    el.querySelector('[data-push="on"]').addEventListener("click", async function () { await turnOnWithFeedback(); strip(el); });
  }

  global.Push = { state: state, enable: enable, disable: disable, sync: sync, forget: forget, test: test, maybePrompt: maybePrompt, card: card, strip: strip };
})(window);
