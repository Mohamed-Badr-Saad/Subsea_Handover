/* ==========================================================================
   registers.js - the six status registers: their columns, labels and types.
   This single definition drives the tables, the filters (every column is
   filterable), the add/edit forms, and the Excel import/export mapping.
   Shared by store.js, views.js and the import/export code.
   Column types: "text" | "num" | "long" (multi-line) | "cond" (condition colour).
   ========================================================================== */
(function (global) {
  "use strict";

  var CONDITIONS = ["", "Good", "Incipient", "Degraded", "Critical"];
  var CONDITION_COLORS = { Good: "#2e9e4f", Incipient: "#e4c200", Degraded: "#e08600", Critical: "#d83a3a" };

  var REGISTERS = {
    scm_op: {
      title: "SCM Operational Status",
      short: "SCM Operational",
      desc: "Subsea Control Modules on wells, manifolds and HIPPS - comms status on A/B and remarks.",
      icon: "well",
      cols: [
        { key: "field", label: "Field", type: "text" },
        { key: "phase", label: "Phase", type: "text" },
        { key: "type", label: "Type", type: "text" },
        { key: "id", label: "ID", type: "text" },
        { key: "name", label: "Name", type: "text" },
        { key: "controls", label: "Controls", type: "text" },
        { key: "node_address", label: "Node Address", type: "text" },
        { key: "scm_pn", label: "SCM P/N", type: "text" },
        { key: "sem_version", label: "SEM Version", type: "text" },
        { key: "water_depth", label: "Water Depth", type: "text" },
        { key: "comms_a", label: "Comms Status on A", type: "text" },
        { key: "comms_b", label: "Comms Status on B", type: "text" },
        { key: "remarks", label: "Remarks", type: "long" }
      ]
    },
    scm_spare: {
      title: "SCM Spare Status",
      short: "SCM Spare",
      desc: "SCM inventory by vendor and part number, counted by condition.",
      icon: "box",
      cols: [
        { key: "vendor", label: "Vendor", type: "text" },
        { key: "part_no", label: "Part No", type: "text" },
        { key: "phase", label: "Phase", type: "text" },
        { key: "type_remark", label: "Type / Remark", type: "text" },
        { key: "total_installed", label: "Total Installed", type: "num" },
        { key: "inst_good", label: "Installed · Good", type: "num" },
        { key: "inst_incipient", label: "Installed · Incipient", type: "num" },
        { key: "inst_degraded", label: "Installed · Degraded", type: "num" },
        { key: "inst_critical", label: "Installed · Critical", type: "num" },
        { key: "aq_good", label: "AQ Spare · Good", type: "num" },
        { key: "aq_critical", label: "AQ Spare · Critical", type: "num" },
        { key: "export", label: "Export", type: "num" }
      ]
    },
    edu_op: {
      title: "EDU Operational Status",
      short: "EDU Operational",
      desc: "Electrical Distribution Units per SDA - A/B units, part numbers and condition.",
      icon: "power",
      cols: [
        { key: "phase", label: "Phase", type: "text" },
        { key: "sda_location", label: "SDA Location", type: "text" },
        { key: "controls", label: "Controls", type: "text" },
        { key: "edu", label: "EDU", type: "text" },
        { key: "part_no", label: "Part No", type: "text" },
        { key: "status", label: "Status", type: "cond" },
        { key: "comment", label: "Comment", type: "long" }
      ]
    },
    edu_spare: {
      title: "EDU Spare Status",
      short: "EDU Spare",
      desc: "EDU inventory by vendor and part number, counted by condition.",
      icon: "box",
      cols: [
        { key: "vendor", label: "Vendor", type: "text" },
        { key: "part_no", label: "Part No", type: "text" },
        { key: "type_remark", label: "Type / Remark", type: "text" },
        { key: "network_sda", label: "Network / SDA", type: "text" },
        { key: "total_installed", label: "Total Installed", type: "num" },
        { key: "inst_good", label: "Installed · Good", type: "num" },
        { key: "inst_critical", label: "Installed · Critical", type: "num" },
        { key: "aq_good", label: "AQ Spare · Good", type: "num" },
        { key: "aq_critical", label: "AQ Spare · Critical", type: "num" },
        { key: "export", label: "Export", type: "num" }
      ]
    },
    edu_sda: {
      title: "EDU SDA Connections",
      short: "SDA Connections",
      desc: "EFL / well connections from each SDA output port (E1-E11, EE), for A and B.",
      icon: "plug",
      cols: [
        { key: "side", label: "Side (A/B)", type: "text" },
        { key: "sda", label: "SDA", type: "text" },
        { key: "edu_part_no", label: "EDU Part No", type: "text" },
        { key: "output", label: "Output", type: "text" },
        { key: "connection", label: "EFL / Connection", type: "long" }
      ]
    }
  };

  var ORDER = ["scm_op", "scm_spare", "edu_op", "edu_spare", "edu_sda"];

  function labelFor(reg, key) {
    var r = REGISTERS[reg];
    if (!r) { return key; }
    for (var i = 0; i < r.cols.length; i++) { if (r.cols[i].key === key) { return r.cols[i].label; } }
    return key;
  }
  /* Match an imported header cell to a column key (by label, case/space-insensitive). */
  function keyForHeader(reg, header) {
    var r = REGISTERS[reg];
    if (!r) { return null; }
    var norm = String(header || "").toLowerCase().replace(/[\s·.\/]+/g, " ").trim();
    for (var i = 0; i < r.cols.length; i++) {
      var c = r.cols[i];
      if (c.label.toLowerCase().replace(/[\s·.\/]+/g, " ").trim() === norm || c.key === norm) { return c.key; }
    }
    return null;
  }

  global.Registers = {
    defs: REGISTERS, order: ORDER,
    CONDITIONS: CONDITIONS, CONDITION_COLORS: CONDITION_COLORS,
    labelFor: labelFor, keyForHeader: keyForHeader
  };
})(window);
