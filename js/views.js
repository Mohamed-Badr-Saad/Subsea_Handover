/* ==========================================================================
   views.js - every screen. Reads/writes through Store; security is the
   database's job. Kept framework-free (plain DOM) like the Instruments app.
   ========================================================================== */
(function (global) {
  "use strict";

  var S = global.Store;
  var REG = global.Registers;
  var esc = global.Util.esc;
  var Fmt = global.Fmt;
  var UI = global.UI;
  var t = global.t;

  var lastListRows = [];   // handover ids in the order last shown (for Prev/Next)

  function view() { return document.getElementById("view"); }
  function set(html) { view().innerHTML = html; }
  function go(hash) { global.App.navigate(hash); }
  function initials(name) {
    var p = String(name || "").trim().split(/\s+/);
    return ((p[0] || "")[0] || "?").toUpperCase() + (p.length > 1 ? (p[p.length - 1][0] || "").toUpperCase() : "");
  }
  function canEdit(row) { return S.isAdmin() || (row.createdBy && S.me() && row.createdBy.id === S.me().id); }
  function pageHead(title, actionsHtml) {
    return '<div class="page-head"><div><h1>' + esc(title) + "</h1></div>" +
      (actionsHtml ? '<div class="page-head-actions">' + actionsHtml + "</div>" : "") + "</div>";
  }

  var ICONS = {
    well: '<path fill="currentColor" d="M12 2 4 7v10l8 5 8-5V7l-8-5zm0 2.3L17.5 8 12 11.3 6.5 8 12 4.3zM6 9.6l5 3v6.1l-5-3.1V9.6zm12 0v6l-5 3.1v-6.1l5-3z"/>',
    box: '<path fill="currentColor" d="M12 2 3 6.5V17L12 22l9-5V6.5L12 2zm0 2.2 6.1 3L12 10.2 5.9 7.2 12 4.2zM5 9l6 3v7l-6-3.3V9zm14 0v6.7L13 19v-7l6-3z"/>',
    power: '<path fill="currentColor" d="M13 2 3 14h7l-1 8 10-12h-7l1-8z"/>',
    plug: '<path fill="currentColor" d="M7 2h2v6H7V2zm8 0h2v6h-2V2zM6 9h12v3a6 6 0 0 1-5 5.9V22h-2v-4.1A6 6 0 0 1 6 12V9z"/>'
  };
  function regIcon(name) {
    return '<svg viewBox="0 0 24 24" width="22" height="22">' + (ICONS[name] || ICONS.box) + "</svg>";
  }

  /* ============================== DASHBOARD ============================== */

  async function dashboard() {
    set('<div class="empty">' + esc(t("common.loading")) + "</div>");
    var handovers = await S.listHandovers();
    var counts = {};
    await Promise.all(REG.order.map(async function (reg) {
      var rows = await S.listRegister(reg);
      counts[reg] = rows.filter(function (r) { return !r.isTotal; }).length;
    }));
    lastListRows = handovers.map(function (h) { return h.id; });
    var me = S.me();
    var latest = handovers.slice(0, 6);
    var cards = REG.order.map(function (reg) {
      var d = REG.defs[reg];
      return '<button class="reg-card" data-reg="' + reg + '">' +
        '<span class="reg-card-icon">' + regIcon(d.icon) + "</span>" +
        '<span class="reg-card-text"><b>' + esc(d.short) + "</b>" +
        '<span class="small faint">' + esc(t("reg.rows", { n: Fmt.num(counts[reg] || 0) })) + "</span></span></button>";
    }).join("");

    set(
      pageHead(t("dash.hello", { name: me ? me.name : "" })) +
      '<div class="stat-row">' +
        statTile(t("dash.handovers"), Fmt.num(handovers.length)) +
        statTile("SCM wells", Fmt.num(counts.scm_op || 0)) +
        statTile("SDA connections", Fmt.num(counts.edu_sda || 0)) +
      "</div>" +
      '<div class="card"><div class="card-head"><h2>' + esc(t("dash.registers")) + "</h2></div>" +
        '<div class="reg-grid">' + cards + "</div></div>" +
      '<div class="card"><div class="card-head"><h2>' + esc(t("dash.latest")) + "</h2>" +
        '<button class="btn sm" data-act="all">' + esc(t("dash.viewAll")) + "</button></div>" +
        (latest.length ? '<div class="list">' + latest.map(handoverRow).join("") + "</div>"
          : '<div class="empty small">' + esc(t("dash.noHandovers")) + "</div>") +
      "</div>"
    );
    view().querySelectorAll(".reg-card").forEach(function (b) {
      b.addEventListener("click", function () { go("register/" + b.getAttribute("data-reg")); });
    });
    view().querySelector('[data-act="all"]').addEventListener("click", function () { go("handovers"); });
    wireHandoverRows();
  }
  function statTile(label, value) {
    return '<div class="stat-tile"><div class="stat-value">' + esc(value) + "</div><div class=\"stat-label\">" + esc(label) + "</div></div>";
  }

  /* ============================== HANDOVERS ============================== */

  function handoverRow(h) {
    var acts = (h.activities || []).length, notes = (h.notes || []).length;
    return '<a class="list-item" data-ho="' + esc(h.id) + '">' +
      '<span class="li-main"><b>' + esc(h.title || ("Handover " + (h.date || ""))) + "</b>" +
        '<span class="small faint">' + (h.date ? esc(Fmt.date(h.date)) : "") +
        (h.preparedBy ? " · " + esc(t("ho.by", { name: h.preparedBy })) : "") + "</span></span>" +
      '<span class="li-meta small faint">' + acts + "d · " + notes + "n" +
        (h.importedFrom === "excel" ? ' <span class="chip xs">xlsx</span>' : "") + "</span></a>";
  }
  function wireHandoverRows() {
    view().querySelectorAll("[data-ho]").forEach(function (a) {
      a.addEventListener("click", function () { go("handover/" + a.getAttribute("data-ho")); });
    });
  }

  async function handoverList(query) {
    set('<div class="empty">' + esc(t("common.loading")) + "</div>");
    var all = await S.listHandovers();
    var q = (query && query.q ? query.q : "").toLowerCase().trim();
    var rows = all;
    if (q) {
      rows = all.filter(function (h) {
        var hay = [h.title, h.preparedBy, h.date].concat((h.activities || []).map(function (a) { return a.summary; }))
          .concat(h.notes || []).join(" ").toLowerCase();
        return hay.indexOf(q) >= 0;
      });
    }
    lastListRows = rows.map(function (h) { return h.id; });
    set(
      pageHead(t("ho.title"),
        '<button class="btn sm" data-act="import">' + esc(t("reg.import")) + "</button>" +
        '<button class="btn sm primary" data-act="new">' + esc(t("ho.new")) + "</button>") +
      '<div class="toolbar"><input type="search" class="input" id="ho-q" placeholder="' + esc(t("ho.search")) + '" value="' + esc(q) + '"></div>' +
      (rows.length ? '<div class="list card">' + rows.map(handoverRow).join("") + "</div>"
        : '<div class="empty">' + esc(q ? t("ho.none") : t("dash.noHandovers")) + "</div>")
    );
    wireHandoverRows();
    view().querySelector('[data-act="new"]').addEventListener("click", function () { go("handover/new"); });
    view().querySelector('[data-act="import"]').addEventListener("click", function () { go("handover/import"); });
    var qb = document.getElementById("ho-q");
    qb.addEventListener("input", global.Util.debounce(function () {
      go("handovers?q=" + encodeURIComponent(qb.value.trim()));
    }, 350));
  }

  async function handoverDetail(id) {
    set('<div class="empty">' + esc(t("common.loading")) + "</div>");
    var h = await S.getHandover(id);
    if (!h) { set('<div class="empty">' + esc(t("ho.none")) + "</div>"); return; }
    if (lastListRows.indexOf(id) < 0) { lastListRows = (await S.listHandovers()).map(function (x) { return x.id; }); }
    var idx = lastListRows.indexOf(id);
    var prev = idx > 0 ? lastListRows[idx - 1] : null;
    var next = idx >= 0 && idx < lastListRows.length - 1 ? lastListRows[idx + 1] : null;

    var acts = (h.activities || []).map(function (a) {
      return '<tr><td class="nowrap">' + esc(a.date ? Fmt.date(a.date) : "") + "</td><td>" + esc(a.summary || "").replace(/\n/g, "<br>") + "</td></tr>";
    }).join("");
    var notes = (h.notes || []).map(function (n, i) {
      return '<li><span class="note-no">' + (i + 1) + "</span><span>" + esc(n).replace(/\n/g, "<br>") + "</span></li>";
    }).join("");

    set(
      '<div class="detail-nav">' +
        '<button class="btn sm ghost" data-nav="back">← ' + esc(t("ho.title")) + "</button>" +
        '<span class="detail-pos">' + (idx >= 0 ? esc(t("ho.position", { i: idx + 1, n: lastListRows.length })) : "") + "</span>" +
        '<span class="detail-nav-r">' +
          '<button class="btn sm" data-nav="prev"' + (prev ? "" : " disabled") + ">← " + esc(t("ho.prev")) + "</button>" +
          '<button class="btn sm" data-nav="next"' + (next ? "" : " disabled") + ">" + esc(t("ho.next")) + " →</button>" +
        "</span></div>" +
      pageHead(h.title || ("Handover " + (h.date || "")),
        canEdit(h)
          ? '<button class="btn sm" data-act="edit">' + esc(t("common.edit")) + "</button>" +
            '<button class="btn sm danger" data-act="del">' + esc(t("common.delete")) + "</button>"
          : "") +
      '<div class="card meta-card"><div class="meta-grid">' +
        metaItem(t("ho.date"), h.date ? Fmt.date(h.date) : "—") +
        metaItem(t("ho.preparedBy"), h.preparedBy || "—") +
        metaItem("Added by", (h.createdBy && h.createdBy.name) || "—") +
        (h.importedFrom === "excel" ? metaItem("Source", "Excel import") : "") +
      "</div></div>" +
      '<div class="card"><div class="card-head"><h2>' + esc(t("ho.activities")) + "</h2></div>" +
        (acts ? '<table class="table"><thead><tr><th>' + esc(t("ho.activityDate")) + "</th><th>" + esc(t("ho.summary")) + "</th></tr></thead><tbody>" + acts + "</tbody></table>"
          : '<div class="empty small">—</div>') + "</div>" +
      '<div class="card"><div class="card-head"><h2>' + esc(t("ho.notes")) + "</h2></div>" +
        (notes ? '<ol class="notes-list">' + notes + "</ol>" : '<div class="empty small">—</div>') + "</div>" +
      (h.history && h.history.length ? historyCard("handover", h) : "")
    );
    view().querySelector('[data-nav="back"]').addEventListener("click", function () { go("handovers"); });
    var pb = view().querySelector('[data-nav="prev"]'); if (pb && prev) { pb.addEventListener("click", function () { go("handover/" + prev); }); }
    var nb = view().querySelector('[data-nav="next"]'); if (nb && next) { nb.addEventListener("click", function () { go("handover/" + next); }); }
    var eb = view().querySelector('[data-act="edit"]'); if (eb) { eb.addEventListener("click", function () { go("handover/" + id + "/edit"); }); }
    var db = view().querySelector('[data-act="del"]'); if (db) {
      db.addEventListener("click", async function () {
        if (!(await UI.confirm(t("ho.confirmDelete"), { danger: true, okLabel: t("common.delete") }))) { return; }
        UI.busy(true); try { await S.deleteHandover(id); UI.toast(t("ho.deleted")); go("handovers"); }
        catch (e) { UI.toast(e.message, "err"); } finally { UI.busy(false); }
      });
    }
    wireHistory("handover", h);
  }
  function metaItem(label, val) { return '<div class="meta-item"><span class="meta-label">' + esc(label) + "</span><span>" + esc(val) + "</span></div>"; }

  function handoverForm(id) {
    var editing = id && id !== "new";
    (editing ? S.getHandover(id) : Promise.resolve(null)).then(function (h) {
      h = h || { date: Fmt.isoDay(new Date()), preparedBy: (S.me() || {}).name || "", activities: [{ date: "", summary: "" }], notes: [""] };
      if (!h.activities || !h.activities.length) { h.activities = [{ date: "", summary: "" }]; }
      if (!h.notes || !h.notes.length) { h.notes = [""]; }
      set(
        pageHead(editing ? t("ho.edit") : t("ho.new")) +
        '<form id="ho-form" class="card form" onsubmit="return false">' +
          '<div class="form-grid2">' +
            field(t("ho.date"), '<input type="date" class="input" id="f-date" value="' + esc(h.date || "") + '">') +
            field(t("ho.preparedBy"), '<input type="text" class="input" id="f-prep" value="' + esc(h.preparedBy || "") + '">') +
          "</div>" +
          '<div class="form-section"><div class="form-section-head"><b>' + esc(t("ho.activities")) + "</b>" +
            '<button type="button" class="btn sm" id="add-act">' + esc(t("ho.addActivity")) + "</button></div>" +
            '<div id="acts"></div></div>' +
          '<div class="form-section"><div class="form-section-head"><b>' + esc(t("ho.notes")) + "</b>" +
            '<button type="button" class="btn sm" id="add-note">' + esc(t("ho.addNote")) + "</button></div>" +
            '<div id="notes"></div></div>' +
          '<div class="btn-row end"><button type="button" class="btn ghost" id="cancel">' + esc(t("common.cancel")) + "</button>" +
            '<button type="submit" class="btn primary" id="save">' + esc(t("common.save")) + "</button></div>" +
        "</form>"
      );
      var actsEl = document.getElementById("acts"), notesEl = document.getElementById("notes");
      function actRow(a) {
        var d = document.createElement("div"); d.className = "row-line";
        d.innerHTML = '<input type="date" class="input w-date" value="' + esc(a.date || "") + '">' +
          '<textarea class="input" rows="2" placeholder="' + esc(t("ho.summary")) + '">' + esc(a.summary || "") + "</textarea>" +
          '<button type="button" class="icon-btn del-line" aria-label="remove">✕</button>';
        d.querySelector(".del-line").addEventListener("click", function () { d.remove(); });
        return d;
      }
      function noteRow(n) {
        var d = document.createElement("div"); d.className = "row-line";
        d.innerHTML = '<span class="note-no">' + (notesEl.children.length + 1) + "</span>" +
          '<textarea class="input" rows="2">' + esc(n || "") + "</textarea>" +
          '<button type="button" class="icon-btn del-line" aria-label="remove">✕</button>';
        d.querySelector(".del-line").addEventListener("click", function () { d.remove(); renumber(); });
        return d;
      }
      function renumber() { Array.prototype.forEach.call(notesEl.children, function (c, i) { c.querySelector(".note-no").textContent = i + 1; }); }
      h.activities.forEach(function (a) { actsEl.appendChild(actRow(a)); });
      h.notes.forEach(function (n) { notesEl.appendChild(noteRow(n)); });
      document.getElementById("add-act").addEventListener("click", function () { actsEl.appendChild(actRow({ date: "", summary: "" })); });
      document.getElementById("add-note").addEventListener("click", function () { notesEl.appendChild(noteRow("")); });
      document.getElementById("cancel").addEventListener("click", function () { global.history.back(); });
      document.getElementById("ho-form").addEventListener("submit", async function () {
        var rec = {
          id: editing ? id : undefined,
          date: document.getElementById("f-date").value || null,
          preparedBy: document.getElementById("f-prep").value.trim(),
          history: h.history || [],
          activities: Array.prototype.map.call(actsEl.children, function (c) {
            return { date: c.querySelector('input[type="date"]').value, summary: c.querySelector("textarea").value.trim() };
          }).filter(function (a) { return a.date || a.summary; }),
          notes: Array.prototype.map.call(notesEl.children, function (c) { return c.querySelector("textarea").value.trim(); })
            .filter(function (n) { return n; })
        };
        rec.title = "Handover " + (rec.date ? rec.date.split("-").reverse().join("/") : "");
        var btn = document.getElementById("save"); btn.disabled = true;
        UI.busy(true);
        try { var newId = await S.saveHandover(rec); UI.toast(t("ho.saved")); go("handover/" + newId); }
        catch (e) { UI.toast(e.message, "err"); btn.disabled = false; }
        finally { UI.busy(false); }
      });
    });
  }
  function field(label, inner) { return '<div class="field"><label>' + esc(label) + "</label>" + inner + "</div>"; }

  /* ============================== REGISTERS ============================== */

  async function registerList() {
    set('<div class="empty">' + esc(t("common.loading")) + "</div>");
    var counts = {};
    await Promise.all(REG.order.map(async function (reg) {
      counts[reg] = (await S.listRegister(reg)).filter(function (r) { return !r.isTotal; }).length;
    }));
    set(
      pageHead(t("reg.title")) +
      '<div class="reg-grid big">' + REG.order.map(function (reg) {
        var d = REG.defs[reg];
        return '<button class="reg-card lg" data-reg="' + reg + '">' +
          '<span class="reg-card-icon">' + regIcon(d.icon) + "</span>" +
          '<span class="reg-card-text"><b>' + esc(d.title) + "</b>" +
          '<span class="small faint">' + esc(d.desc) + "</span>" +
          '<span class="reg-card-count">' + esc(t("reg.rows", { n: Fmt.num(counts[reg] || 0) })) + "</span></span></button>";
      }).join("") + "</div>"
    );
    view().querySelectorAll(".reg-card").forEach(function (b) {
      b.addEventListener("click", function () { go("register/" + b.getAttribute("data-reg")); });
    });
  }

  var regState = {};   // per-register filter state kept while on the page

  async function registerView(reg, query) {
    var d = REG.defs[reg];
    if (!d) { go("registers"); return; }
    set('<div class="empty">' + esc(t("common.loading")) + "</div>");
    var rows = await S.listRegister(reg);
    regState[reg] = regState[reg] || { q: "", filters: {}, mine: false, totals: false };
    var st = regState[reg];

    function distinct(key) {
      var seen = {}, out = [];
      rows.forEach(function (r) {
        if (r.isTotal) { return; }
        var v = (r.data[key] || "").toString().trim();
        if (v && !seen[v]) { seen[v] = 1; out.push(v); }
      });
      return out.sort();
    }

    function apply() {
      var meId = (S.me() || {}).id;
      return rows.filter(function (r) {
        if (!st.totals && r.isTotal) { return false; }
        if (st.mine && !(r.createdBy && r.createdBy.id === meId)) { return false; }
        var ok = true;
        d.cols.forEach(function (c) {
          var fv = st.filters[c.key];
          if (!fv) { return; }
          var cell = (r.data[c.key] || "").toString().toLowerCase();
          if (c.key in selectCols) { if (cell !== fv.toLowerCase()) { ok = false; } }
          else if (cell.indexOf(fv.toLowerCase()) < 0) { ok = false; }
        });
        if (ok && st.q) {
          var hay = d.cols.map(function (c) { return r.data[c.key] || ""; }).join(" ").toLowerCase();
          if (hay.indexOf(st.q.toLowerCase()) < 0) { ok = false; }
        }
        return ok;
      });
    }

    // decide which columns get a dropdown filter (low-cardinality, not long text)
    var selectCols = {};
    d.cols.forEach(function (c) {
      if (c.type === "long") { return; }
      var dv = distinct(c.key);
      if (dv.length && dv.length <= 25) { selectCols[c.key] = dv; }
    });

    function filterControls() {
      return d.cols.map(function (c) {
        if (c.key in selectCols) {
          var opts = ['<option value="">' + esc(c.label) + ": " + esc(t("common.all")) + "</option>"]
            .concat(selectCols[c.key].map(function (v) {
              return '<option value="' + esc(v) + '"' + (st.filters[c.key] === v ? " selected" : "") + ">" + esc(v) + "</option>";
            }));
          return '<select class="input filter-ctl" data-fkey="' + esc(c.key) + '">' + opts.join("") + "</select>";
        }
        return '<input class="input filter-ctl" data-fkey="' + esc(c.key) + '" placeholder="' + esc(c.label) + '" value="' + esc(st.filters[c.key] || "") + '">';
      }).join("");
    }

    function draw() {
      var list = apply();
      var head = d.cols.map(function (c) { return "<th" + (c.type === "num" ? ' class="num"' : "") + ">" + esc(c.label) + "</th>"; }).join("");
      var body = list.map(function (r) {
        var tds = d.cols.map(function (c) {
          var v = r.data[c.key] || "";
          if (c.type === "cond" && v) {
            return '<td><span class="cond" style="background:' + (REG.CONDITION_COLORS[v] || "#999") + '">' + esc(v) + "</span></td>";
          }
          if (c.type === "num") { return '<td class="num">' + esc(v) + "</td>"; }
          if (c.type === "long") { return '<td class="long" title="' + esc(v) + '">' + esc(v) + "</td>"; }
          return "<td>" + esc(v) + "</td>";
        }).join("");
        return '<tr data-item="' + esc(r.id) + '"' + (r.isTotal ? ' class="total-row"' : "") + ">" + tds + "</tr>";
      }).join("");
      var tbl = document.getElementById("reg-table-wrap");
      tbl.innerHTML = list.length
        ? '<table class="table reg-table"><thead><tr>' + head + "</tr></thead><tbody>" + body + "</tbody></table>"
        : '<div class="empty">' + esc(t("reg.none")) + "</div>";
      document.getElementById("reg-count").textContent = t("reg.rows", { n: Fmt.num(list.length) });
      tbl.querySelectorAll("tr[data-item]").forEach(function (tr) {
        tr.addEventListener("click", function () { itemDetail(reg, tr.getAttribute("data-item")); });
      });
    }

    set(
      pageHead(d.title,
        '<button class="btn sm" data-act="export">' + esc(t("reg.export")) + "</button>" +
        '<button class="btn sm" data-act="import">' + esc(t("reg.import")) + "</button>" +
        '<button class="btn sm primary" data-act="add">' + esc(t("reg.add")) + "</button>") +
      '<p class="small faint reg-desc">' + esc(d.desc) + "</p>" +
      '<div class="toolbar wrap">' +
        '<input type="search" class="input grow" id="reg-q" placeholder="' + esc(t("reg.search")) + '" value="' + esc(st.q) + '">' +
        '<label class="chk"><input type="checkbox" id="reg-mine"' + (st.mine ? " checked" : "") + "> " + esc(t("reg.mineOnly")) + "</label>" +
        (rows.some(function (r) { return r.isTotal; }) ? '<label class="chk"><input type="checkbox" id="reg-totals"' + (st.totals ? " checked" : "") + "> " + esc(t("reg.showTotals")) + "</label>" : "") +
        '<span class="grow-end small faint" id="reg-count"></span>' +
      "</div>" +
      '<div class="filter-bar">' + filterControls() +
        '<button class="btn sm ghost" id="reg-clear">' + esc(t("reg.clearFilters")) + "</button></div>" +
      '<div class="card table-card" id="reg-table-wrap"></div>'
    );
    draw();
    view().querySelector('[data-act="add"]').addEventListener("click", function () { itemForm(reg, "new"); });
    view().querySelector('[data-act="export"]').addEventListener("click", function () { exportRegister(reg); });
    view().querySelector('[data-act="import"]').addEventListener("click", function () { go("register/" + reg + "/import"); });
    var qb = document.getElementById("reg-q");
    qb.addEventListener("input", global.Util.debounce(function () { st.q = qb.value.trim(); draw(); }, 200));
    var mine = document.getElementById("reg-mine"); if (mine) { mine.addEventListener("change", function () { st.mine = mine.checked; draw(); }); }
    var tot = document.getElementById("reg-totals"); if (tot) { tot.addEventListener("change", function () { st.totals = tot.checked; draw(); }); }
    view().querySelectorAll(".filter-ctl").forEach(function (c) {
      var ev = c.tagName === "SELECT" ? "change" : "input";
      c.addEventListener(ev, global.Util.debounce(function () { st.filters[c.getAttribute("data-fkey")] = c.value; draw(); }, 200));
    });
    document.getElementById("reg-clear").addEventListener("click", function () { st.filters = {}; st.q = ""; registerView(reg, query); });
  }

  function itemFieldInput(c, val) {
    val = val || "";
    if (c.type === "cond") {
      return '<select class="input" data-key="' + c.key + '">' + REG.CONDITIONS.map(function (o) {
        return '<option value="' + esc(o) + '"' + (val === o ? " selected" : "") + ">" + (o ? esc(o) : "—") + "</option>";
      }).join("") + "</select>";
    }
    if (c.type === "long") { return '<textarea class="input" data-key="' + c.key + '" rows="3">' + esc(val) + "</textarea>"; }
    if (c.type === "num") { return '<input class="input" data-key="' + c.key + '" inputmode="numeric" value="' + esc(val) + '">'; }
    return '<input class="input" data-key="' + c.key + '" value="' + esc(val) + '">';
  }

  function itemForm(reg, id, existing) {
    var d = REG.defs[reg];
    var editing = id && id !== "new";
    (editing && !existing ? S.getItem(id) : Promise.resolve(existing)).then(function (item) {
      var data = (item && item.data) || {};
      var body = document.createElement("div");
      body.className = "form";
      body.innerHTML = d.cols.map(function (c) { return field(c.label, itemFieldInput(c, data[c.key])); }).join("");
      UI.modal({
        title: editing ? t("reg.edit") : (d.short + " · " + t("reg.new")), wide: true, body: body,
        buttons: [
          { label: t("common.cancel"), value: false },
          { label: t("common.save"), primary: true, before: async function (bodyEl) {
            var out = {};
            bodyEl.querySelectorAll("[data-key]").forEach(function (el) { out[el.getAttribute("data-key")] = el.value.trim(); });
            var rec = { id: editing ? id : undefined, register: reg, data: out, isTotal: item ? item.isTotal : false, history: (item && item.history) || [] };
            UI.busy(true);
            try { await S.saveItem(rec); UI.toast(editing ? t("reg.saved") : t("reg.added")); return true; }
            catch (e) { UI.toast(e.message, "err"); return false; }
            finally { UI.busy(false); }
          } }
        ]
      }).then(function (saved) { if (saved) { registerView(reg, {}); } });
    });
  }

  async function itemDetail(reg, id) {
    var d = REG.defs[reg];
    var item = await S.getItem(id);
    if (!item) { return; }
    var editable = canEdit(item);
    var rowsHtml = d.cols.map(function (c) {
      var v = item.data[c.key] || "";
      if (c.type === "cond" && v) { v = '<span class="cond" style="background:' + (REG.CONDITION_COLORS[v] || "#999") + '">' + esc(v) + "</span>"; }
      else { v = esc(v).replace(/\n/g, "<br>"); }
      return '<div class="kv"><span class="kv-k">' + esc(c.label) + "</span><span class=\"kv-v\">" + (v || "—") + "</span></div>";
    }).join("");
    var owner = item.createdBy && item.createdBy.name ? item.createdBy.name : "—";
    var body = document.createElement("div");
    body.innerHTML =
      '<div class="kv-list">' + rowsHtml + "</div>" +
      '<p class="small faint">' + esc(item.importedFrom === "excel" ? "Imported from Excel" : ("Added by " + owner)) + "</p>" +
      (item.history && item.history.length ? historyCard("register", item) : "") +
      (!editable ? '<p class="small faint">' + esc(t("reg.ownedByOther", { name: owner })) + "</p>" : "");
    var btns = [{ label: t("common.close"), value: false }];
    if (editable) {
      btns = [
        { label: t("common.delete"), kind: "danger", before: async function () {
          if (!(await UI.confirm(t("reg.confirmDelete"), { danger: true, okLabel: t("common.delete") }))) { return false; }
          UI.busy(true);
          try { await S.deleteItem(id); UI.toast(t("reg.deleted")); return "deleted"; }
          catch (e) { UI.toast(e.message, "err"); return false; } finally { UI.busy(false); }
        } },
        { label: t("common.edit"), primary: true, value: "edit" },
        { label: t("common.close"), value: false }
      ];
    }
    UI.modal({ title: REG.defs[reg].short, wide: true, body: body, buttons: btns,
      render: function () { wireHistory("register", item); } })
      .then(function (r) {
        if (r === "edit") { itemForm(reg, id, item); }
        else if (r === "deleted") { registerView(reg, {}); }
      });
  }

  /* --------------------------------------------- history (view + admin edit) */

  function historyCard(entity, row) {
    var items = (row.history || []).slice().reverse().map(function (hx) {
      var who = (hx.by && hx.by.name) || t("common.someone");
      var what = hx.action === "create" ? "created" : (hx.action === "edit" ? "edited" : hx.action);
      var ch = (hx.changes || []).map(function (c) { return esc(c.label); }).join(", ");
      return '<li><span class="small faint">' + esc(Fmt.dateTime(hx.at)) + "</span> — <b>" + esc(who) + "</b> " + esc(what) +
        (ch ? ' <span class="small faint">(' + ch + ")</span>" : "") + "</li>";
    }).join("");
    return '<div class="card history-card"><div class="card-head"><h2>' + esc(t("reg.history")) + "</h2>" +
      (S.isAdmin() ? '<button class="btn sm ghost" data-hist="edit">' + esc(t("admin.editHistory")) + "</button>" : "") +
      "</div><ol class=\"history-list\">" + (items || '<li class="small faint">' + esc(t("reg.noHistory")) + "</li>") + "</ol></div>";
  }
  function wireHistory(entity, row) {
    var btn = (entity === "register" ? document : view()).querySelector('[data-hist="edit"]');
    // for register the card is inside a modal; query the whole document
    var b = document.querySelector('[data-hist="edit"]');
    if (!b) { return; }
    b.addEventListener("click", function () {
      var body = document.createElement("div");
      body.className = "form";
      body.innerHTML = field("History (JSON)", '<textarea class="input mono" id="hist-json" rows="12">' + esc(JSON.stringify(row.history || [], null, 2)) + "</textarea>") +
        '<p class="small faint">Administrators only. Edit carefully - this is the raw change log.</p>';
      UI.modal({ title: t("admin.editHistory"), wide: true, body: body, buttons: [
        { label: t("common.cancel"), value: false },
        { label: t("common.save"), primary: true, before: async function () {
          var txt = document.getElementById("hist-json").value;
          var parsed; try { parsed = JSON.parse(txt); } catch (e) { UI.toast("Invalid JSON", "err"); return false; }
          UI.busy(true);
          try { await S.setHistory(entity, row.id, parsed); UI.toast(t("common.saved")); return true; }
          catch (e) { UI.toast(e.message, "err"); return false; } finally { UI.busy(false); }
        } }
      ] });
    });
  }

  /* ============================== IMPORT / EXPORT ============================== */

  function exportRegister(reg) {
    S.listRegister(reg).then(function (rows) {
      var d = REG.defs[reg];
      var aoa = [d.cols.map(function (c) { return c.label; })];
      rows.forEach(function (r) { aoa.push(d.cols.map(function (c) { return r.data[c.key] || ""; })); });
      var ws = global.XLSX.utils.aoa_to_sheet(aoa);
      var wb = global.XLSX.utils.book_new();
      global.XLSX.utils.book_append_sheet(wb, ws, d.short.slice(0, 31));
      global.XLSX.writeFile(wb, "Subsea_" + reg + "_" + Fmt.isoDay(new Date()) + ".xlsx");
    });
  }

  function readWorkbook(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        try { resolve(global.XLSX.read(new Uint8Array(fr.result), { type: "array", cellDates: true })); }
        catch (e) { reject(e); }
      };
      fr.onerror = function () { reject(new Error("read failed")); };
      fr.readAsArrayBuffer(file);
    });
  }
  function cell(v) {
    if (v == null) { return ""; }
    if (v instanceof Date) { return Fmt.isoDay(v); }
    return String(v).trim();
  }

  function parseHandoverSheet(ws, name) {
    var aoa = global.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    var title = null, prep = "", dateIso = null;
    for (var r = 0; r < Math.min(6, aoa.length); r++) {
      (aoa[r] || []).forEach(function (v) {
        if (typeof v === "string") {
          if (/^handover/i.test(v.trim())) { title = v.trim(); }
          if (/prepared by/i.test(v)) { prep = v.split(":")[1] ? v.split(":")[1].trim() : ""; }
        }
      });
    }
    function dateFromText(s2) { var m = /(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/.exec(s2 || ""); return m ? m[3] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2) : null; }
    dateIso = dateFromText(title) || dateFromText(name);
    var acts = [], notes = [], notesZone = false;
    for (var i = 0; i < aoa.length; i++) {
      var row = aoa[i] || [];
      var b = row[1], dcol = row[3], g = row[6], ccol = row[2];
      var rowtxt = [dcol, g, row[4]].map(function (x) { return x == null ? "" : String(x); }).join(" ");
      if (/notes on main/i.test(rowtxt)) { notesZone = true; continue; }
      if (!notesZone && b instanceof Date) { acts.push({ date: Fmt.isoDay(b), summary: cell(dcol) }); }
      else if (notesZone && (typeof b === "number") && cell(ccol)) { notes.push(cell(ccol)); }
    }
    if (!acts.length && !notes.length && !title) { return null; }
    return { legacyId: name.trim(), date: dateIso, preparedBy: prep, title: title || ("Handover " + (dateIso || name.trim())), activities: acts, notes: notes };
  }

  async function handoverImport() {
    set(
      pageHead(t("imp.title"),
        '<button class="btn sm ghost" data-act="back">← ' + esc(t("ho.title")) + "</button>") +
      '<div class="card"><p class="small faint">' + esc(t("imp.handoverHint")) + "</p>" +
      '<input type="file" id="imp-file" accept=".xlsx,.xls" class="input">' +
      '<div id="imp-preview" class="imp-preview"></div></div>'
    );
    view().querySelector('[data-act="back"]').addEventListener("click", function () { go("handovers"); });
    document.getElementById("imp-file").addEventListener("change", async function (e) {
      var file = e.target.files[0]; if (!file) { return; }
      var prev = document.getElementById("imp-preview");
      prev.innerHTML = esc(t("common.loading"));
      try {
        var wb = await readWorkbook(file);
        var recs = [];
        wb.SheetNames.forEach(function (nm) { var h = parseHandoverSheet(wb.Sheets[nm], nm); if (h) { recs.push(h); } });
        if (!recs.length) { prev.innerHTML = '<p class="small">' + esc(t("imp.nothing")) + "</p>"; return; }
        prev.innerHTML = '<p>' + esc(t("imp.found", { n: recs.length })) + "</p>" +
          '<ul class="small faint imp-list">' + recs.slice(0, 50).map(function (r) {
            return "<li>" + esc(r.title) + " — " + (r.activities.length) + "d, " + r.notes.length + "n</li>";
          }).join("") + "</ul>" +
          '<button class="btn primary" id="imp-go">' + esc(t("imp.doImport", { n: recs.length })) + "</button>";
        document.getElementById("imp-go").addEventListener("click", async function () {
          this.disabled = true; UI.busy(true);
          try { var n = await S.importHandovers(recs); UI.toast(t("imp.done", { n: n })); go("handovers"); }
          catch (err) { UI.toast(err.message, "err"); this.disabled = false; } finally { UI.busy(false); }
        });
      } catch (err) { prev.innerHTML = '<p class="small">' + esc(t("imp.badSheet")) + "</p>"; S.log("import", err.message); }
    });
  }

  function parseRegisterSheet(ws, reg) {
    var aoa = global.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
    if (!aoa.length) { return []; }
    // find header row: the first row that maps at least 2 columns
    var headerRow = -1, mapping = null;
    for (var r = 0; r < Math.min(5, aoa.length); r++) {
      var m = {}, hits = 0;
      (aoa[r] || []).forEach(function (h, ci) { var k = REG.keyForHeader(reg, h); if (k) { m[ci] = k; hits++; } });
      if (hits >= 2) { headerRow = r; mapping = m; break; }
    }
    if (headerRow < 0) { return []; }
    var out = [];
    for (var i = headerRow + 1; i < aoa.length; i++) {
      var row = aoa[i] || [], data = {}, any = false;
      Object.keys(mapping).forEach(function (ci) { var v = cell(row[ci]); data[mapping[ci]] = v; if (v) { any = true; } });
      if (!any) { continue; }
      var isTotal = Object.keys(data).some(function (k) { return /^total$/i.test(data[k]); });
      out.push({ data: data, isTotal: isTotal, sort: i });
    }
    return out;
  }

  async function registerImport(reg) {
    var d = REG.defs[reg];
    set(
      pageHead(t("imp.title") + " · " + d.short,
        '<button class="btn sm ghost" data-act="back">← ' + esc(d.short) + "</button>") +
      '<div class="card"><p class="small faint">' + esc(t("imp.registerHint")) + "</p>" +
      '<input type="file" id="imp-file" accept=".xlsx,.xls" class="input">' +
      '<label class="chk" style="margin-top:10px"><input type="checkbox" id="imp-replace" checked> ' + esc(t("imp.replace")) + "</label>" +
      '<div id="imp-preview" class="imp-preview"></div></div>'
    );
    view().querySelector('[data-act="back"]').addEventListener("click", function () { go("register/" + reg); });
    document.getElementById("imp-file").addEventListener("change", async function (e) {
      var file = e.target.files[0]; if (!file) { return; }
      var prev = document.getElementById("imp-preview");
      prev.innerHTML = esc(t("common.loading"));
      try {
        var wb = await readWorkbook(file);
        // choose the sheet whose headers best match this register
        var best = [], bestName = wb.SheetNames[0];
        wb.SheetNames.forEach(function (nm) { var rows = parseRegisterSheet(wb.Sheets[nm], reg); if (rows.length > best.length) { best = rows; bestName = nm; } });
        if (!best.length) { prev.innerHTML = '<p class="small">' + esc(t("imp.nothing")) + "</p>"; return; }
        prev.innerHTML = '<p>' + esc(t("imp.found", { n: best.length })) + ' <span class="small faint">(sheet "' + esc(bestName) + '")</span></p>' +
          '<button class="btn primary" id="imp-go">' + esc(t("imp.doImport", { n: best.length })) + "</button>";
        document.getElementById("imp-go").addEventListener("click", async function () {
          this.disabled = true; UI.busy(true);
          var replace = document.getElementById("imp-replace").checked;
          try { var n = await S.importRegister(reg, best, replace); UI.toast(t("imp.done", { n: n })); go("register/" + reg); }
          catch (err) { UI.toast(err.message, "err"); this.disabled = false; } finally { UI.busy(false); }
        });
      } catch (err) { prev.innerHTML = '<p class="small">' + esc(t("imp.badSheet")) + "</p>"; S.log("import", err.message); }
    });
  }

  /* ============================== NOTIFICATIONS ============================== */

  async function notifications() {
    set('<div class="empty">' + esc(t("common.loading")) + "</div>");
    var list = await S.listNotifications(100);
    set(
      pageHead(t("notif.title"),
        '<button class="btn sm" data-act="read">' + esc(t("notif.markAll")) + "</button>") +
      '<div id="push-strip"></div>' +
      (list.length ? '<div class="list card">' + list.map(function (n) {
        var icon = n.type === "import" ? "⇪" : (n.entity === "handover" ? "📄" : "⚙");
        return '<a class="list-item notif' + (n.unread ? " unread" : "") + '" data-n="' + esc(n.id) + '" data-entity="' + esc(n.entity || "") + '" data-eid="' + esc(n.entityId || "") + '">' +
          '<span class="notif-ico">' + icon + "</span>" +
          '<span class="li-main"><b>' + esc(notifLine(n)) + "</b>" +
          (n.title ? '<span class="small faint">' + esc(n.title) + "</span>" : "") + "</span>" +
          '<span class="li-meta small faint">' + esc(Fmt.ago(n.at)) + "</span></a>";
      }).join("") + "</div>" : '<div class="empty">' + esc(t("notif.none")) + "</div>")
    );
    view().querySelector('[data-act="read"]').addEventListener("click", async function () {
      await S.markAllRead(); global.App.refreshBadges(); notifications();
    });
    view().querySelectorAll("[data-n]").forEach(function (a) {
      a.addEventListener("click", function () {
        var ent = a.getAttribute("data-entity"), eid = a.getAttribute("data-eid");
        if (ent === "handover" && eid) { go("handover/" + eid); }
        else if (ent === "register" && eid) { go("register/" + eid); }
        else { go("notifications"); }
      });
    });
    if (global.Push) { global.Push.strip(document.getElementById("push-strip")); }
  }
  function notifLine(n) {
    var who = (n.actor && n.actor.name) || t("common.someone");
    switch (n.type) {
      case "handover": return who + " added a handover";
      case "handover_edit": return who + " updated a handover";
      case "register_add": return who + " added a " + (n.text || "register") + " item";
      case "register_edit": return who + " updated a " + (n.text || "register") + " item";
      case "import": return who + " imported " + Fmt.num(n.count || 0) + " " + (n.title || "records");
      default: return who + " made a change";
    }
  }

  /* ============================== PROFILE ============================== */

  async function profile() {
    var me = S.me();
    set(
      pageHead(t("profile.title")) +
      '<div class="card"><div class="more-user"><span class="avatar lg">' + esc(initials(me.name)) + "</span>" +
        "<div><b>" + esc(me.name) + '</b><div class="small faint">' + esc(me.jobTitle || "") +
        (me.isAdmin ? " · " + esc(t("admin.adminBadge")) : "") + "</div></div></div></div>" +
      '<div class="card"><div class="card-head"><h2>' + esc(t("auth.change")) + "</h2></div>" +
        '<form id="pw-form" class="form" onsubmit="return false">' +
          field(t("auth.password"), '<input type="password" class="input" id="pw-old" autocomplete="current-password">') +
          field(t("auth.newPassword"), '<input type="password" class="input" id="pw-new" autocomplete="new-password">') +
          '<button type="submit" class="btn primary">' + esc(t("common.save")) + "</button></form></div>" +
      '<div class="card"><div class="card-head"><h2>' + esc(t("profile.pushTitle")) + '</h2></div><div id="push-card"></div></div>' +
      '<div class="card"><button class="btn danger" id="signout">' + esc(t("profile.signOut")) + "</button></div>"
    );
    if (global.UI.scanPasswords) { global.UI.scanPasswords(view()); }
    document.getElementById("pw-form").addEventListener("submit", async function () {
      var o = document.getElementById("pw-old").value, n = document.getElementById("pw-new").value;
      if (n.length < 6) { UI.toast(t("auth.short"), "err"); return; }
      UI.busy(true);
      try { await S.changePassword(o, n); UI.toast(t("common.saved")); document.getElementById("pw-form").reset(); }
      catch (e) { UI.toast(e.name === "WrongPassword" ? t("auth.wrong") : e.message, "err"); }
      finally { UI.busy(false); }
    });
    document.getElementById("signout").addEventListener("click", function () { global.App.signOut(); });
    if (global.Push) { global.Push.card(document.getElementById("push-card")); }
  }

  /* ============================== ADMIN ============================== */

  async function admin() {
    if (!S.isAdmin()) { go("dashboard"); return; }
    set('<div class="empty">' + esc(t("common.loading")) + "</div>");
    await S.loadMaster();
    var staff = S.staff();
    set(
      pageHead(t("admin.title")) +
      '<div class="card"><div class="card-head"><h2>' + esc(t("admin.seedTitle")) + "</h2></div>" +
        '<p class="small faint">' + esc(t("admin.seedText")) + "</p>" +
        '<div class="field"><label>' + esc(t("admin.impRegisters")) + ' (SCM_EDU_STATUS_cleaned.xlsx)</label>' +
          '<input type="file" class="input" id="seed-reg" accept=".xlsx,.xls"></div>' +
        '<div class="field"><label>' + esc(t("admin.impHandovers")) + ' (Handover 2026.xlsx)</label>' +
          '<input type="file" class="input" id="seed-ho" accept=".xlsx,.xls"></div>' +
        '<div id="seed-msg" class="small faint"></div></div>' +
      '<div class="card"><div class="card-head"><h2>' + esc(t("admin.staff")) + "</h2>" +
        '<button class="btn sm primary" id="add-staff">' + esc(t("admin.addStaff")) + "</button></div>" +
        '<div class="list">' + staff.map(function (s) {
          return '<div class="list-item staff-row" data-staff="' + esc(s.id) + '">' +
            '<span class="avatar">' + esc(initials(s.name)) + "</span>" +
            '<span class="li-main"><b>' + esc(s.name) + (s.hidden ? ' <span class="chip xs">hidden</span>' : "") + "</b>" +
            '<span class="small faint">' + esc(s.jobTitle || s.role) + (s.isAdmin ? " · " + esc(t("admin.adminBadge")) : "") +
            (s.hasAccount ? "" : " · no account yet") + "</span></span>" +
            '<span class="li-meta">' + (s.active ? "" : '<span class="chip xs">inactive</span>') + "</span></div>";
        }).join("") + "</div></div>"
    );
    var seedMsg = document.getElementById("seed-msg");
    document.getElementById("seed-reg").addEventListener("change", async function (e) {
      var file = e.target.files[0]; if (!file) { return; }
      UI.busy(true, t("admin.seedBusy")); seedMsg.textContent = "";
      try {
        var wb = await readWorkbook(file);
        var total = 0, done = [];
        for (var i = 0; i < REG.order.length; i++) {
          var reg = REG.order[i], best = [];
          wb.SheetNames.forEach(function (nm) { var rows = parseRegisterSheet(wb.Sheets[nm], reg); if (rows.length > best.length) { best = rows; } });
          if (best.length) { var n = await S.importRegister(reg, best, true); total += n; done.push(REG.defs[reg].short + ": " + n); }
        }
        seedMsg.innerHTML = esc(done.join(" · "));
        UI.toast(t("admin.seedDone", { n: total }));
      } catch (err) { UI.toast(err.message, "err"); } finally { UI.busy(false); }
    });
    document.getElementById("seed-ho").addEventListener("change", async function (e) {
      var file = e.target.files[0]; if (!file) { return; }
      UI.busy(true, t("admin.seedBusy"));
      try {
        var wb = await readWorkbook(file), recs = [];
        wb.SheetNames.forEach(function (nm) { var h = parseHandoverSheet(wb.Sheets[nm], nm); if (h) { recs.push(h); } });
        if (!recs.length) { UI.toast(t("imp.nothing"), "err"); return; }
        var n = await S.importHandovers(recs);
        UI.toast(t("admin.seedDone", { n: n }));
      } catch (err) { UI.toast(err.message, "err"); } finally { UI.busy(false); }
    });
    document.getElementById("add-staff").addEventListener("click", function () { staffForm(null); });
    view().querySelectorAll("[data-staff]").forEach(function (el) {
      el.addEventListener("click", function () {
        var s = S.staffById(el.getAttribute("data-staff")); if (s) { staffForm(s); }
      });
    });
  }

  function staffForm(s) {
    var editing = !!s;
    s = s || { name: "", jobTitle: "", role: "engineer", active: true, isAdmin: false, hidden: false };
    var roles = ["engineer", "supervisor", "manager", "technician", "administrator"];
    var body = document.createElement("div");
    body.className = "form";
    body.innerHTML =
      field(t("admin.name"), '<input class="input" id="s-name" value="' + esc(s.name) + '">') +
      field(t("admin.jobTitle"), '<input class="input" id="s-job" value="' + esc(s.jobTitle || "") + '">') +
      field(t("admin.role"), '<select class="input" id="s-role">' + roles.map(function (r) {
        return '<option value="' + r + '"' + (s.role === r ? " selected" : "") + ">" + r + "</option>";
      }).join("") + "</select>") +
      '<label class="chk"><input type="checkbox" id="s-admin"' + (s.isAdmin ? " checked" : "") + "> " + esc(t("admin.isAdmin")) + "</label>" +
      '<label class="chk"><input type="checkbox" id="s-active"' + (s.active ? " checked" : "") + "> " + esc(t("admin.active")) + "</label>" +
      '<label class="chk"><input type="checkbox" id="s-hidden"' + (s.hidden ? " checked" : "") + "> " + esc(t("admin.hidden")) + "</label>" +
      (editing && s.hasAccount ? '<button type="button" class="btn sm ghost" id="s-reset" style="margin-top:8px">' + esc(t("admin.resetLogin")) + "</button>" : "");
    UI.modal({
      title: editing ? t("admin.editStaff") : t("admin.addStaff"), body: body,
      render: function () {
        var rb = document.getElementById("s-reset");
        if (rb) { rb.addEventListener("click", async function () {
          if (!(await UI.confirm(t("admin.resetLoginConfirm"), { danger: true }))) { return; }
          UI.busy(true); try { await S.resetLogin(s.id); UI.toast(t("common.saved")); } catch (e) { UI.toast(e.message, "err"); } finally { UI.busy(false); }
        }); }
      },
      buttons: [
        { label: t("common.cancel"), value: false },
        { label: t("common.save"), primary: true, before: async function () {
          var rec = {
            id: editing ? s.id : undefined, name: document.getElementById("s-name").value.trim(),
            jobTitle: document.getElementById("s-job").value.trim(), role: document.getElementById("s-role").value,
            isAdmin: document.getElementById("s-admin").checked, active: document.getElementById("s-active").checked,
            hidden: document.getElementById("s-hidden").checked
          };
          if (!rec.name) { UI.toast(t("admin.name"), "err"); return false; }
          UI.busy(true);
          try { await S.saveStaff(rec); UI.toast(t("admin.staffSaved")); return true; }
          catch (e) { UI.toast(e.message, "err"); return false; } finally { UI.busy(false); }
        } }
      ]
    }).then(function (saved) { if (saved) { admin(); } });
  }

  global.Views = {
    initials: initials,
    dashboard: dashboard,
    handoverList: handoverList, handoverDetail: handoverDetail, handoverForm: handoverForm, handoverImport: handoverImport,
    registerList: registerList, registerView: registerView, registerImport: registerImport,
    notifications: notifications, profile: profile, admin: admin
  };
})(window);
