/* ==========================================================================
   app.js - startup, sign-in gate, routing and the app chrome
   (side nav, bottom tab bar, install hint, offline/update banners).
   Which screen to show lives here; data lives in store.js.
   ========================================================================== */
(function (global) {
  "use strict";

  global.APP_VERSION = "1.0.0";

  var esc = global.Util.esc;
  var t = global.t;
  var S = global.Store;

  var state = { user: null, parts: ["dashboard"], query: {}, wired: false, ticker: null, unread: 0, roster: [], installPrompt: null, swReg: null };

  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function isIos() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  function isStandalone() { return (global.matchMedia && global.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true; }

  function describeError(e) {
    if (!e) { return t("err.read"); }
    if (e.name === "WrongPassword") { return t("auth.wrong"); }
    if (e.name === "ConfirmEmailOn") { return t("pwa.confirmEmailOn"); }
    if (e.name === "AccountExists") { return t("pwa.accountExists"); }
    if (!navigator.onLine || /fetch|network|load failed|timed? ?out/i.test(e.message || "")) { return t("pwa.cannotReach"); }
    return e.message || String(e);
  }

  /* ================================= GATE ================================= */

  function showGate(title, bodyHtml, footHtml) {
    $("#app").classList.add("hidden");
    $("#gate").classList.remove("hidden");
    $("#gate-title").textContent = t("app.name");
    $("#gate-sub").textContent = title || t("app.tagline");
    $("#gate-body").innerHTML = bodyHtml;
    $("#gate-foot").innerHTML = (footHtml || ("v" + esc(global.APP_VERSION))) + global.Credits.html("credits-gate");
    if (global.UI.scanPasswords) { global.UI.scanPasswords($("#gate-body")); }
  }
  function hideGate() { $("#gate").classList.add("hidden"); $("#app").classList.remove("hidden"); }
  function box(kind, text) {
    if (!text) { return ""; }
    var bg = kind === "err" ? "var(--danger-soft)" : "var(--accent-soft)";
    var fg = kind === "err" ? "var(--danger)" : "var(--accent)";
    return '<div style="background:' + bg + ";color:" + fg + ';padding:10px 12px;border-radius:10px;margin-bottom:14px;font-size:.87rem;white-space:pre-wrap">' + esc(text) + "</div>";
  }
  function gateMessage(text, retry) {
    showGate("", '<div class="gate-step">' + box("err", text) + (retry ? '<button class="btn primary" id="g-retry">' + esc(t("common.retry")) + "</button>" : "") + "</div>");
    if (retry) { $("#g-retry").addEventListener("click", function () { boot(); }); }
  }

  async function gatePickUser(errorText) {
    showGate(t("gate.who.title"), '<div class="gate-step"><p>' + esc(t("pwa.loading")) + "</p></div>");
    try { state.roster = await S.roster(); global.Prefs.set("roster", state.roster); }
    catch (e) {
      state.roster = global.Prefs.get("roster", []) || [];
      if (!state.roster.length) { gateMessage(describeError(e), true); return; }
    }
    if (!state.roster.length) { gateMessage(t("pwa.noRoster"), true); return; }
    var last = global.Prefs.get("lastStaff", "");
    showGate(t("gate.who.title"),
      '<div class="gate-step">' + box("err", errorText) + "<p>" + esc(t("pwa.whoDesc")) + "</p>" +
      '<div class="field"><select class="input" id="g-user"><option value="">—</option>' +
        state.roster.map(function (u) {
          return '<option value="' + esc(u.id) + '"' + (u.id === last ? " selected" : "") + ">" + esc(u.name) + (u.job_title ? " — " + esc(u.job_title) : "") + "</option>";
        }).join("") + "</select></div>" +
      '<button class="btn primary" id="g-ok" style="width:100%">' + esc(t("common.confirm")) + "</button></div>");
    function goOn() {
      var id = $("#g-user").value;
      var u = state.roster.filter(function (x) { return x.id === id; })[0];
      if (u) { global.Prefs.set("lastStaff", u.id); gatePassword(u); }
    }
    $("#g-ok").addEventListener("click", goOn);
    $("#g-user").addEventListener("change", function () { if ($("#g-user").value) { goOn(); } });
  }

  function gatePassword(u, errorText, forceMode) {
    var fresh = forceMode ? forceMode === "create" : !u.has_account;
    showGate(fresh ? t("auth.setTitle") : t("auth.enterTitle"),
      '<div class="gate-step">' + box("err", errorText) +
      "<p>" + esc(t(fresh ? "auth.setDesc" : "auth.enterDesc", { name: u.name })) + "</p>" +
      '<form id="g-form" autocomplete="on" onsubmit="return false">' +
      '<input type="text" name="username" autocomplete="username" value="' + esc(u.name) + '" class="hidden" readonly>' +
      '<div class="field"><label>' + esc(t(fresh ? "auth.newPassword" : "auth.password")) + "</label>" +
      '<input type="password" class="input" id="a-pw" autocomplete="' + (fresh ? "new-password" : "current-password") + '"></div>' +
      (fresh ? '<div class="field"><label>' + esc(t("auth.confirmPassword")) + "</label><input type=\"password\" class=\"input\" id=\"a-pw2\" autocomplete=\"new-password\"></div>" : "") +
      '<button type="submit" class="btn primary" id="a-go" style="width:100%">' + esc(t(fresh ? "auth.create" : "auth.signIn")) + "</button></form>" +
      '<button class="btn ghost" id="a-other" style="width:100%;margin-top:8px">' + esc(t("auth.notYou")) + "</button></div>");
    async function submit() {
      var pw = $("#a-pw").value;
      if (fresh) {
        if (pw.length < 6) { gatePassword(u, t("auth.short"), forceMode); return; }
        if (pw !== $("#a-pw2").value) { gatePassword(u, t("auth.mismatch"), forceMode); return; }
      } else if (!pw) { $("#a-pw").focus(); return; }
      $("#a-go").disabled = true; $("#a-go").textContent = t("pwa.signingIn");
      var wasFirst = fresh && !state.roster.some(function (x) { return x.has_account; });
      try {
        var me = fresh ? await S.createAccount(u.id, pw) : await S.signIn(u.id, pw);
        if (!me) { throw new Error(t("pwa.noRoster")); }
        await afterSignIn(wasFirst && me.isAdmin);
      } catch (e) {
        if (e && e.name === "AccountExists") { u.has_account = true; gatePassword(u, describeError(e), "signin"); return; }
        gatePassword(u, describeError(e), forceMode);
      }
    }
    $("#g-form").addEventListener("submit", submit);
    $("#a-other").addEventListener("click", function () { gatePickUser(""); });
    setTimeout(function () { var el = $("#a-pw"); if (el) { el.focus(); } }, 50);
  }

  async function afterSignIn(firstAdmin) {
    showGate("", '<div class="gate-step"><p>' + esc(t("pwa.loading")) + "</p></div>");
    try { await S.loadMaster(); }
    catch (e) { gateMessage(describeError(e), true); return; }
    state.user = S.me();
    if (!state.user) { await S.signOut(); gatePickUser(t("pwa.noRoster")); return; }
    paintAdmin();
    enterApp();
    if (firstAdmin) { setTimeout(function () { global.UI.toast(t("pwa.firstAdmin"), "ok"); }, 600); }
  }

  function paintAdmin() { $$(".admin-only").forEach(function (el) { el.classList.toggle("hidden", !S.isAdmin()); }); }

  /* ================================ APP ================================ */

  function enterApp() {
    hideGate();
    paintUserChip();
    refreshBadges();
    if (!state.ticker) { state.ticker = setInterval(refreshBadges, 60000); }
    var start = parsePath(global.location.hash);
    if (!global.location.hash || start.parts[0] === "dashboard") { navigate("dashboard", true); }
    else { state.parts = start.parts; state.query = start.query; render(); }
    setTimeout(maybeShowInstall, 1500);
    setTimeout(maybeAskPush, 4000);
  }
  function maybeAskPush() {
    if (!state.user || !global.Push) { return; }
    global.Push.sync();
    if (!isStandalone() && /iphone|ipad|android/i.test(navigator.userAgent)) { return; }
    global.Push.maybePrompt();
  }
  function paintCredits() { var nf = document.getElementById("nav-credits"); if (nf && !nf.innerHTML) { nf.innerHTML = global.Credits.html("credits-nav"); } }
  function paintUserChip() {
    paintCredits();
    var name = state.user ? state.user.name : "";
    $("#user-name-label").textContent = name;
    $("#user-avatar").textContent = state.user ? global.Views.initials(name) : "?";
  }
  function paintUnread(unread) {
    state.unread = unread;
    var txt = unread > 99 ? "99+" : global.Fmt.num(unread);
    ["#nav-unread", "#tab-unread"].forEach(function (sel) {
      var el = $(sel); if (el) { el.textContent = txt; el.classList.toggle("hidden", unread === 0); }
    });
    var dot = $("#bell-dot"); if (dot) { dot.classList.toggle("hidden", unread === 0); }
    try { if (navigator.setAppBadge) { if (unread) { navigator.setAppBadge(unread); } else { navigator.clearAppBadge(); } } } catch (e) {}
  }
  async function refreshBadges() {
    if (!S.connected() || !navigator.onLine || !state.user) { return; }
    try { var list = await S.listNotifications(100); paintUnread(list.filter(function (n) { return n.unread; }).length); }
    catch (e) {}
  }

  /* ================================= ROUTING ================================= */

  function parsePath(str) {
    var raw = String(str || "dashboard").replace(/^#\/?/, "").replace(/^\//, "");
    var query = {}, qPos = raw.indexOf("?");
    if (qPos >= 0) {
      raw.slice(qPos + 1).split("&").forEach(function (pair) {
        if (!pair) { return; } var kv = pair.split("="); query[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || "");
      });
      raw = raw.slice(0, qPos);
    }
    var parts = raw.split("/").filter(Boolean);
    return { parts: parts.length ? parts : ["dashboard"], query: query };
  }
  function isFormRoute(parts) {
    return (parts[0] === "handover" && (parts[1] === "new" || parts[2] === "edit" || parts[1] === "import")) ||
           (parts[0] === "register" && parts[2] === "import");
  }
  function navigate(str, replace) {
    var r = parsePath(str);
    var hash = "#/" + r.parts.join("/") +
      (Object.keys(r.query).length ? "?" + Object.keys(r.query).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(r.query[k]); }).join("&") : "");
    if (replace || isFormRoute(state.parts)) {
      try { global.history.replaceState(null, "", hash); } catch (e) {}
      state.parts = r.parts; state.query = r.query; render(); return;
    }
    if (global.location.hash === hash) { state.parts = r.parts; state.query = r.query; render(); return; }
    global.location.hash = hash;
  }
  function onHashChange() {
    if (!S.connected() || !state.user) { return; }
    var r = parsePath(global.location.hash);
    state.parts = r.parts; state.query = r.query; render();
  }

  var LAZY = {};
  function loadScript(src) {
    if (!LAZY[src]) {
      LAZY[src] = new Promise(function (resolve, reject) {
        var s = document.createElement("script"); s.src = src; s.onload = resolve;
        s.onerror = function () { delete LAZY[src]; reject(new Error("could not load " + src)); };
        document.head.appendChild(s);
      });
    }
    return LAZY[src];
  }
  function needXlsx() { return loadScript("js/vendor/xlsx.full.min.js"); }

  var drawing = null, drawAgain = false;
  async function render() {
    if (drawing) { drawAgain = true; return drawing; }
    drawing = draw();
    try { await drawing; } finally { drawing = null; }
    if (drawAgain) { drawAgain = false; return render(); }
  }
  async function draw() {
    if (!S.connected() || !state.user) { return; }
    var parts = state.parts, query = state.query, head = parts[0] || "dashboard";
    var tabKey = (head === "handover" && parts[1] === "new") ? "handover/new"
      : (head === "handover") ? "handovers"
      : (head === "register") ? "registers"
      : ["dashboard", "handovers", "registers", "notifications"].indexOf(head) >= 0 ? head : "more";
    $$(".nav-item").forEach(function (el) {
      var key = el.getAttribute("data-route");
      el.classList.toggle("active", key === head || (key === "handovers" && head === "handover") || (key === "registers" && head === "register"));
    });
    $$(".tab").forEach(function (el) { el.classList.toggle("active", el.getAttribute("data-tab") === tabKey); });
    global.scrollTo(0, 0);
    try {
      if ((head === "handover" && parts[1] === "import") || (head === "register" && parts[2] === "import")) {
        document.getElementById("view").innerHTML = '<div class="empty">' + esc(t("common.loading")) + "</div>";
        await needXlsx();
      }
      if (head === "dashboard") { await global.Views.dashboard(); }
      else if (head === "handovers") { await global.Views.handoverList(query); }
      else if (head === "handover") {
        if (parts[1] === "new") { global.Views.handoverForm("new"); }
        else if (parts[1] === "import") { await global.Views.handoverImport(); }
        else if (parts[2] === "edit") { global.Views.handoverForm(parts[1]); }
        else { await global.Views.handoverDetail(parts[1]); }
      }
      else if (head === "registers") { await global.Views.registerList(); }
      else if (head === "register") {
        if (parts[2] === "import") { await needXlsx(); await global.Views.registerImport(parts[1]); }
        else { await needXlsx(); await global.Views.registerView(parts[1], query); }
      }
      else if (head === "notifications") { await global.Views.notifications(); }
      else if (head === "profile") { await global.Views.profile(); }
      else if (head === "admin") { await needXlsx(); await global.Views.admin(); }
      else if (head === "more") { more(); }
      else { navigate("dashboard", true); }
    } catch (e) {
      S.log("render", head, e && e.message);
      document.getElementById("view").innerHTML =
        '<div class="empty"><p>' + esc(t("err.read")) + '</p><p class="small faint">' + esc(describeError(e)) + "</p>" +
        '<button class="btn" id="err-retry">' + esc(t("common.retry")) + "</button></div>";
      var retry = $("#err-retry"); if (retry) { retry.addEventListener("click", function () { render(); }); }
    }
  }

  function more() {
    var u = state.user;
    function item(route, label, sub, cls) {
      return '<button class="more-item' + (cls ? " " + cls : "") + '" data-more="' + route + '"><span>' + esc(label) +
        (sub ? '<span class="sub">' + esc(sub) + "</span>" : "") + "</span></button>";
    }
    document.getElementById("view").innerHTML =
      '<div class="page-head"><div><h1>' + esc(t("nav.more")) + "</h1></div></div>" +
      '<div class="card"><div class="more-user"><span class="avatar lg">' + esc(global.Views.initials(u.name)) + "</span>" +
        "<div><b>" + esc(u.name) + '</b><div class="small faint">' + esc(u.jobTitle || "") + (u.isAdmin ? " · " + esc(t("admin.adminBadge")) : "") + "</div></div></div>" +
      '<div class="more-list">' +
        item("registers", t("nav.registers"), "") +
        item("profile", t("nav.profile"), t("auth.change")) +
        (S.isAdmin() ? item("admin", t("nav.admin"), "") : "") +
        (isStandalone() ? "" : item("install", t("pwa.installTitle"), "")) +
        item("signout", t("profile.signOut"), "", "danger") +
      "</div></div>" +
      '<div class="card more-about"><div class="small faint">' + esc(t("app.name")) + " v" + esc(global.APP_VERSION) + " · " + esc(t("org.short")) + " " + esc(t("org.dept")) + "</div>" + global.Credits.html() + "</div>";
    $$("[data-more]").forEach(function (b) {
      b.addEventListener("click", function () {
        var r = b.getAttribute("data-more");
        if (r === "signout") { signOut(); return; }
        if (r === "install") { showInstallHelp(); return; }
        navigate(r);
      });
    });
  }

  /* ============================ INSTALL / UPDATE ============================ */

  function platform() {
    var ua = navigator.userAgent || "";
    if (isIos()) { return /crios|fxios|edgios/i.test(ua) ? "ios-other" : "ios-safari"; }
    if (/android/i.test(ua)) { return "android"; }
    return "desktop";
  }
  function installSteps() {
    var keys = {
      "android": ["Tap the menu (⋮) and choose \"Install app\" / \"Add to Home screen\"."],
      "ios-safari": ["Tap the Share button.", "Choose \"Add to Home Screen\".", "Open the app from your Home Screen."],
      "ios-other": ["Open this page in Safari.", "Then Share → Add to Home Screen."],
      "desktop": ["Click the install icon in the address bar, or the browser menu → Install."]
    }[platform()] || ["Use your browser menu to install this app."];
    return '<ol class="install-steps">' + keys.map(function (k) { return "<li>" + esc(k) + "</li>"; }).join("") + "</ol>";
  }
  function installHelp(el) {
    if (!el) { return; }
    if (isStandalone()) { el.innerHTML = "<p>Already installed.</p>"; return; }
    el.innerHTML =
      '<div class="install-hero"><img src="img/icon-192.png" alt="" width="64" height="64"><div><b>' + esc(t("app.name")) + '</b><div class="small faint">Faster, full-screen, and notifications.</div></div></div>' +
      (state.installPrompt ? '<button class="btn primary install-big" data-install-now>' + esc(t("pwa.installNow")) + "</button>" : "") +
      installSteps();
    var b = el.querySelector("[data-install-now]"); if (b) { b.addEventListener("click", promptInstall); }
  }
  var sheetOpen = null;
  function showInstallHelp() {
    global.Session.set("installAsked", true);
    var body = document.createElement("div"); body.className = "install-sheet"; installHelp(body); sheetOpen = body;
    $("#install-banner").classList.add("hidden");
    global.UI.modal({ title: t("pwa.installTitle"), body: body, buttons: [{ label: t("pwa.later"), value: null }] })
      .then(function () { sheetOpen = null; });
  }
  async function promptInstall() {
    var p = state.installPrompt;
    if (!p) { showInstallHelp(); return; }
    state.installPrompt = null; $("#install-banner").classList.add("hidden");
    try { p.prompt(); await p.userChoice; } catch (e) {}
  }
  function maybeShowInstall() {
    if (isStandalone() || !state.user) { return; }
    if (!global.Session.get("installAsked", false) && $("#modal-host").classList.contains("hidden")) { showInstallHelp(); return; }
    if ((state.parts[0] || "dashboard") !== "dashboard") { return; }
    if (Date.now() - Number(global.Prefs.get("installLater", 0)) < 864e5) { return; }
    $("#install-text").textContent = "Install this app for a faster, full-screen experience.";
    $("#install-banner").classList.remove("hidden");
  }

  function wireServiceWorker() {
    if (!("serviceWorker" in navigator) || !global.isSecureContext) { return; }
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!state.wantReload) { return; } state.wantReload = false; global.location.reload();
    });
    navigator.serviceWorker.register("sw.js").then(function (reg) {
      state.swReg = reg;
      function offer() { if (reg.waiting && navigator.serviceWorker.controller) { $("#update-banner").classList.remove("hidden"); } }
      offer();
      reg.addEventListener("updatefound", function () {
        var nw = reg.installing; if (nw) { nw.addEventListener("statechange", function () { if (nw.state === "installed") { offer(); } }); }
      });
    }).catch(function (e) { S.log("sw", e && e.message); });
  }
  function checkUpdate() {
    var reg = state.swReg; if (!reg) { return; }
    reg.update().then(function () { setTimeout(function () { if (reg.waiting) { $("#update-banner").classList.remove("hidden"); } }, 1500); }).catch(function () {});
  }
  function paintOnline() { $("#offline-banner").classList.toggle("hidden", navigator.onLine); }

  /* ============================== CHROME WIRING ============================== */

  function wireChrome() {
    if (state.wired) { return; } state.wired = true;
    $$(".nav-item").forEach(function (el) { el.addEventListener("click", function (e) { e.preventDefault(); navigate(el.getAttribute("data-route")); }); });
    $$(".tab").forEach(function (el) { el.addEventListener("click", function () { navigate(el.getAttribute("data-tab")); }); });
    $("#bell-btn").addEventListener("click", function () { navigate("notifications"); });
    $("#user-chip").addEventListener("click", function () { navigate("profile"); });
    $("#fab-new").addEventListener("click", function () { navigate("handover/new"); });
    var searchBox = $("#global-search");
    if (searchBox) {
      searchBox.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && searchBox.value.trim()) { searchBox.blur(); navigate("handovers?q=" + encodeURIComponent(searchBox.value.trim())); }
        if (e.key === "Escape") { document.body.classList.remove("search-open"); }
      });
    }
    var st = $("#search-toggle");
    if (st) { st.addEventListener("click", function () {
      document.body.classList.toggle("search-open");
      if (document.body.classList.contains("search-open")) { searchBox.focus(); }
    }); }
    global.addEventListener("hashchange", onHashChange);
    global.addEventListener("online", function () { paintOnline(); refreshBadges(); });
    global.addEventListener("offline", paintOnline);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", function (e) {
        var d = e.data || {};
        if (d.type === "push" && state.user) { refreshBadges(); }
        if (d.type === "open" && state.user && /^#\/[\w\/-]*$/.test(d.hash || "")) { global.location.hash = d.hash; }
      });
    }
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && state.user) { refreshBadges(); checkUpdate(); }
    });
    global.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault(); state.installPrompt = e;
      if (sheetOpen) { installHelp(sheetOpen); return; }
      if (state.user) { maybeShowInstall(); }
    });
    global.addEventListener("appinstalled", function () { $("#install-banner").classList.add("hidden"); });
    $("#install-go").addEventListener("click", promptInstall);
    $("#install-later").addEventListener("click", function () { global.Prefs.set("installLater", Date.now()); $("#install-banner").classList.add("hidden"); });
    $("#update-go").addEventListener("click", function () {
      var reg = state.swReg;
      if (reg && reg.waiting) { state.wantReload = true; reg.waiting.postMessage("skip-waiting"); }
      else { global.location.reload(); }
    });
    S.client.auth.onAuthStateChange(function (event) {
      if (event === "SIGNED_OUT" && state.user) { state.user = null; S.signOut().then(function () { gatePickUser(""); }); }
    });
  }

  /* ================================== BOOT ================================== */

  async function signOut() {
    state.user = null;
    paintUnread(0);
    if (global.Push) { try { await global.Push.forget(); } catch (e) {} }
    await S.signOut();
    try { global.history.replaceState(null, "", "#/"); } catch (e) {}
    global.UI.toast(t("pwa.signedOut"));
    gatePickUser("");
  }

  async function boot() {
    global.I18N.setLang("en");
    wireChrome();
    paintOnline();
    if (!S.connected()) { gateMessage(t("pwa.notConfigured"), false); return; }
    var session = null;
    try { session = await S.currentSession(); } catch (e) { session = null; }
    if (!session) { gatePickUser(""); return; }
    showGate("", '<div class="gate-step"><p>' + esc(t("pwa.loading")) + "</p></div>");
    try {
      var me = await S.loadMe();
      if (!me) { await S.signOut(); gatePickUser(""); return; }
      await afterSignIn(false);
    } catch (e) { gateMessage(describeError(e), true); }
  }

  global.App = {
    user: function () { return state.user; },
    refreshBadges: refreshBadges,
    navigate: navigate, route: render, reboot: boot, signOut: signOut, needXlsx: needXlsx
  };

  wireServiceWorker();
  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", boot); }
  else { boot(); }
})(window);
