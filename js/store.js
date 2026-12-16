/* ==========================================================================
   store.js - all data goes through here, to and from Supabase.
   Security is enforced by the database (Row Level Security); this file never
   decides who may see or change what - it only shapes rows and makes the calls.
   ========================================================================== */
(function (global) {
  "use strict";

  var CFG = global.SUBSEA_CONFIG || {};
  var REG = global.Registers;

  function quickFetch(input, init) {
    if (global.navigator.onLine === false) { return Promise.reject(new TypeError("Failed to fetch (offline)")); }
    return global.fetch(input, init);
  }
  var sb = global.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "sc-auth" },
    global: { fetch: quickFetch }
  });

  var me = null;
  var staffList = [];
  var logLines = [];

  function log() {
    var line = new Date().toISOString().slice(11, 19) + " " + Array.prototype.join.call(arguments, " ");
    logLines.push(line); if (logLines.length > 300) { logLines.shift(); }
    try { console.log("[store]", line); } catch (e) {}
  }

  function must(res, what) {
    if (res && res.error) {
      var e = new Error((what ? what + ": " : "") + (res.error.message || "request failed"));
      e.name = res.error.code === "42501" || /row-level security|not allowed|administrators only/i.test(res.error.message || "")
        ? "PermissionError" : (res.error.name || "RequestError");
      e.code = res.error.code;
      log("error", e.message);
      throw e;
    }
    return res ? res.data : null;
  }

  function uuid() { return global.Util.uuid(); }
  function nowISO() { return new Date().toISOString(); }

  /* ---------------------------------------------------------------- shapes */

  function staffOut(r) {
    return {
      id: r.id, employeeId: r.employee_id || "", name: r.name, jobTitle: r.job_title || "",
      department: r.department || "", role: r.role || "engineer", active: r.active !== false,
      isAdmin: !!r.is_admin, hidden: !!r.hidden, hasAccount: !!r.auth_user_id,
      passwordSetAt: r.password_set_at || null, readAllAt: r.read_all_at || null
    };
  }
  function staffById(id) { for (var i = 0; i < staffList.length; i++) { if (staffList[i].id === id) { return staffList[i]; } } return null; }
  function meRef() { return me ? { id: me.id, name: me.name } : { id: null, name: "" }; }

  function handoverOut(r) {
    return {
      id: r.id, legacyId: r.legacy_id || null, date: r.hdate || null, preparedBy: r.prepared_by || "",
      title: r.title || "", activities: r.activities || [], notes: r.notes || [],
      createdBy: { id: r.created_by || null, name: r.created_by_name || "" },
      createdAt: r.created_at || null, updatedAt: r.updated_at || null, version: r.version || 1,
      history: r.history || [],
      importedFrom: r.imported_from || null, importedAt: r.imported_at || null,
      importedBy: r.imported_by ? { id: r.imported_by, name: (staffById(r.imported_by) || {}).name || "" } : null
    };
  }
  function handoverIn(h) {
    return {
      hdate: h.date ? String(h.date).slice(0, 10) : null,
      prepared_by: h.preparedBy || "",
      title: h.title || ("Handover " + (h.date || "")),
      activities: (h.activities || []).map(function (a) { return { date: a.date || "", summary: a.summary || "" }; }),
      notes: (h.notes || []).filter(function (n) { return String(n).trim() !== ""; })
    };
  }

  function itemOut(r) {
    return {
      id: r.id, register: r.register, data: r.data || {}, isTotal: !!r.is_total, sort: r.sort || 0,
      createdBy: { id: r.created_by || null, name: r.created_by_name || "" },
      createdAt: r.created_at || null, updatedAt: r.updated_at || null, version: r.version || 1,
      history: r.history || [],
      importedFrom: r.imported_from || null,
      importedBy: r.imported_by ? { id: r.imported_by, name: (staffById(r.imported_by) || {}).name || "" } : null
    };
  }

  /* ---------------------------------------------------------------- sign-in */

  function loginEmail(staffId) { return "staff-" + String(staffId).toLowerCase() + "@" + CFG.loginDomain; }

  async function roster() { return must(await sb.rpc("sign_in_roster"), "roster") || []; }

  async function signIn(staffId, password) {
    var res = await sb.auth.signInWithPassword({ email: loginEmail(staffId), password: password });
    if (res.error) {
      var e = new Error(res.error.message || "sign-in failed");
      e.name = /invalid login|invalid credentials/i.test(res.error.message || "") ? "WrongPassword" : "AuthError";
      throw e;
    }
    return loadMe();
  }

  async function createAccount(staffId, password) {
    var res = await sb.auth.signUp({ email: loginEmail(staffId), password: password });
    if (res.error) {
      var e = new Error(res.error.message || "could not create the account");
      e.name = /already registered|already exists/i.test(res.error.message || "") ? "AccountExists" : "AuthError";
      throw e;
    }
    if (!res.data || !res.data.session) {
      var c = new Error("Supabase asks to confirm the e-mail address. Switch off \"Confirm email\" in Authentication settings.");
      c.name = "ConfirmEmailOn"; throw c;
    }
    must(await sb.rpc("claim_account", { p_staff: staffId }), "claim");
    return loadMe();
  }

  async function loadMe() {
    var row = must(await sb.rpc("me"), "me");
    if (Array.isArray(row)) { row = row[0]; }
    me = row && row.id ? staffOut(row) : null;
    return me;
  }
  async function currentSession() {
    var res = await sb.auth.getSession();
    return res && res.data ? res.data.session : null;
  }
  async function signOut() {
    me = null; staffList = [];
    try { await sb.auth.signOut(); } catch (e) {}
  }
  async function changePassword(oldPw, newPw) {
    if (!me) { throw new Error("not signed in"); }
    var check = await sb.auth.signInWithPassword({ email: loginEmail(me.id), password: oldPw });
    if (check.error) { var e = new Error("wrong password"); e.name = "WrongPassword"; throw e; }
    must(await sb.auth.updateUser({ password: newPw }), "password");
  }

  /* ---------------------------------------------------------------- master */

  async function fetchAll(table, cols, orderCol, filter) {
    var out = [], from = 0, page = 1000;
    for (;;) {
      var q = sb.from(table).select(cols || "*").order(orderCol, { ascending: true }).order("id", { ascending: true });
      q = q.range(from, from + page - 1);
      if (filter) { q = filter(q); }
      var rows = must(await q, table) || [];
      out = out.concat(rows);
      if (rows.length < page) { break; }
      from += page;
    }
    return out;
  }

  async function loadMaster() {
    var rows = await fetchAll("staff", "*", "name");
    staffList = rows.map(staffOut);
    if (me) { me = staffById(me.id) || me; }
  }

  /* ---------------------------------------------------------------- handovers */

  async function listHandovers() {
    var rows = must(await sb.from("handovers").select("*").is("deleted_at", null)
      .order("hdate", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }), "handovers") || [];
    return rows.map(handoverOut);
  }
  async function getHandover(id) {
    var row = must(await sb.from("handovers").select("*").eq("id", id).maybeSingle(), "handover");
    return row ? handoverOut(row) : null;
  }

  async function saveHandover(h) {
    var row = handoverIn(h);
    var hist = Array.isArray(h.history) ? h.history.slice() : [];
    if (h.id) {
      var before = await getHandover(h.id);
      var changes = [];
      [["date", "Date"], ["preparedBy", "Prepared by"], ["activities", "Activities"], ["notes", "Notes"]].forEach(function (p) {
        if (JSON.stringify(before ? before[p[0]] : undefined) !== JSON.stringify(h[p[0]])) {
          changes.push({ field: p[0], label: p[1] });
        }
      });
      hist.push({ at: nowISO(), by: meRef(), action: "edit", changes: changes });
      row.updated_at = nowISO();
      row.history = hist;
      row.version = (before ? before.version : 1) + 1;
      must(await sb.from("handovers").update(row).eq("id", h.id), "save handover");
      await addNotification({ type: "handover_edit", entity: "handover", entityId: h.id, title: row.title });
      return h.id;
    }
    hist.push({ at: nowISO(), by: meRef(), action: "create" });
    row.id = uuid();
    row.created_by = me ? me.id : null;
    row.created_by_name = me ? me.name : "";
    row.created_at = row.hdate ? row.hdate + "T00:00:00Z" : nowISO();
    row.updated_at = nowISO();
    row.history = hist;
    must(await sb.from("handovers").insert(row), "add handover");
    await addNotification({ type: "handover", entity: "handover", entityId: row.id, title: row.title });
    return row.id;
  }

  async function deleteHandover(id) {
    must(await sb.from("handovers").update({ deleted_at: nowISO(), deleted_by: me ? me.id : null, deleted_by_name: me ? me.name : "" }).eq("id", id), "delete handover");
  }

  async function importHandovers(records) {
    var n = must(await sb.rpc("import_handovers", { p_records: records }), "import handovers");
    await addNotification({ type: "import", title: "handovers", count: n });
    return n;
  }

  /* ---------------------------------------------------------------- registers */

  async function listRegister(reg) {
    var rows = must(await sb.from("register_items").select("*").eq("register", reg)
      .order("sort", { ascending: true }).order("created_at", { ascending: true }), "register") || [];
    return rows.map(itemOut);
  }
  async function getItem(id) {
    var row = must(await sb.from("register_items").select("*").eq("id", id).maybeSingle(), "item");
    return row ? itemOut(row) : null;
  }

  async function saveItem(item) {
    var reg = item.register;
    var cols = REG.defs[reg].cols;
    var payload = { register: reg, data: item.data || {}, is_total: !!item.isTotal };
    var hist = Array.isArray(item.history) ? item.history.slice() : [];
    if (item.id) {
      var before = await getItem(item.id);
      var changes = [];
      cols.forEach(function (c) {
        var a = (before && before.data) ? (before.data[c.key] || "") : "";
        var b = (item.data || {})[c.key] || "";
        if (String(a) !== String(b)) { changes.push({ field: c.key, label: c.label, from: a, to: b }); }
      });
      hist.push({ at: nowISO(), by: meRef(), action: "edit", changes: changes });
      payload.updated_at = nowISO();
      payload.history = hist;
      payload.version = (before ? before.version : 1) + 1;
      must(await sb.from("register_items").update(payload).eq("id", item.id), "save item");
      await addNotification({ type: "register_edit", entity: "register", entityId: reg, register: reg, title: itemTitle(reg, item.data), text: REG.defs[reg].short });
      return item.id;
    }
    hist.push({ at: nowISO(), by: meRef(), action: "create" });
    payload.id = uuid();
    payload.sort = item.sort || 9999;
    payload.created_by = me ? me.id : null;
    payload.created_by_name = me ? me.name : "";
    payload.history = hist;
    must(await sb.from("register_items").insert(payload), "add item");
    await addNotification({ type: "register_add", entity: "register", entityId: reg, register: reg, title: itemTitle(reg, item.data), text: REG.defs[reg].short });
    return payload.id;
  }
  function itemTitle(reg, data) {
    data = data || {};
    if (reg === "scm_op") { return [data.id, data.name, data.field].filter(Boolean).join(" · "); }
    if (reg === "edu_op") { return [data.sda_location, "EDU " + (data.edu || "")].filter(Boolean).join(" · "); }
    if (reg === "edu_sda") { return [data.side, data.sda, data.output].filter(Boolean).join(" · "); }
    return [data.vendor, data.part_no, data.type_remark].filter(Boolean).join(" · ");
  }

  async function deleteItem(id) { must(await sb.from("register_items").delete().eq("id", id), "delete item"); }

  async function importRegister(reg, items, replace) {
    var n = must(await sb.rpc("import_register", { p_register: reg, p_items: items, p_replace: replace !== false }), "import register");
    await addNotification({ type: "import", title: REG.defs[reg].short, count: n });
    return n;
  }

  async function setHistory(entity, id, history) {
    must(await sb.rpc("admin_set_history", { p_entity: entity, p_id: id, p_history: history }), "set history");
  }

  /* ---------------------------------------------------------------- staff admin */

  async function saveStaff(s) {
    var row = {
      name: s.name, job_title: s.jobTitle || "", department: s.department || "Subsea Control",
      role: s.role || "engineer", active: s.active !== false, is_admin: !!s.isAdmin, hidden: !!s.hidden
    };
    if (s.employeeId) { row.employee_id = s.employeeId; }
    if (s.id) { must(await sb.from("staff").update(row).eq("id", s.id), "save staff"); return s.id; }
    row.id = uuid();
    must(await sb.from("staff").insert(row), "add staff");
    return row.id;
  }
  async function resetLogin(staffId) { must(await sb.rpc("admin_reset_login", { p_staff: staffId }), "reset login"); }

  /* ---------------------------------------------------------------- notifications */

  async function addNotification(n) {
    try {
      must(await sb.from("notifications").insert({
        type: n.type, actor_id: me ? me.id : null, actor_name: me ? me.name : "",
        entity: n.entity || null, entity_id: n.entityId || null, register: n.register || null,
        title: n.title || "", text: n.text || null, count: n.count != null ? n.count : null, at: nowISO()
      }), "notify");
    } catch (e) { log("notify failed", e && e.message); }  // never block the main action
  }
  async function listNotifications(limit) {
    var rows = must(await sb.from("notifications").select("*").order("at", { ascending: false }).limit(limit || 100), "notifications") || [];
    var reads = must(await sb.from("notification_reads").select("notification_id"), "reads") || [];
    var readSet = {}; reads.forEach(function (r) { readSet[r.notification_id] = true; });
    var readAll = me && me.readAllAt ? new Date(me.readAllAt).getTime() : 0;
    return rows.map(function (r) {
      return {
        id: r.id, type: r.type, actor: { id: r.actor_id, name: r.actor_name }, entity: r.entity,
        entityId: r.entity_id, register: r.register, title: r.title, text: r.text, count: r.count, at: r.at,
        unread: !readSet[r.id] && new Date(r.at).getTime() > readAll && r.actor_id !== (me && me.id)
      };
    });
  }
  async function markAllRead() { must(await sb.rpc("mark_all_read"), "mark read"); }

  /* ---------------------------------------------------------------- push */

  async function pushSubscribe(endpoint, p256dh, auth, ua) {
    must(await sb.rpc("push_subscribe", { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_ua: ua || "" }), "push subscribe");
  }
  async function pushUnsubscribe(endpoint) { must(await sb.rpc("push_unsubscribe", { p_endpoint: endpoint }), "push unsubscribe"); }
  async function pushTest() { return must(await sb.rpc("push_test"), "push test"); }

  /* ---------------------------------------------------------------- api */

  global.Store = {
    client: sb, log: log,
    connected: function () { return !!(CFG.supabaseUrl && CFG.supabaseKey && CFG.supabaseUrl.indexOf("PROJECT_REF") < 0); },
    me: function () { return me; }, isAdmin: function () { return !!(me && me.isAdmin); },
    staff: function () { return staffList.slice(); }, staffById: staffById,
    roster: roster, signIn: signIn, createAccount: createAccount, loadMe: loadMe,
    currentSession: currentSession, signOut: signOut, changePassword: changePassword, loadMaster: loadMaster,
    listHandovers: listHandovers, getHandover: getHandover, saveHandover: saveHandover,
    deleteHandover: deleteHandover, importHandovers: importHandovers,
    listRegister: listRegister, getItem: getItem, saveItem: saveItem, deleteItem: deleteItem,
    importRegister: importRegister, setHistory: setHistory,
    saveStaff: saveStaff, resetLogin: resetLogin,
    addNotification: addNotification, listNotifications: listNotifications, markAllRead: markAllRead,
    pushSubscribe: pushSubscribe, pushUnsubscribe: pushUnsubscribe, pushTest: pushTest
  };
})(window);
