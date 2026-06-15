// IDS/IPS configuration editor. Edits policy.ids and stages it to the
// candidate like every other change; committing starts/stops Suricata.
// Suricata produces both alerts (Threats) and flow records (Traffic),
// so enabling detect mode is what populates the telemetry views.

import { h, icon } from "../core.js";
import { session } from "../policy.js";
import { openDrawer, closeDrawer, toast, pill } from "../ui.js";

// Current IDS state as a pill, for headers/cards.
export function idsStatusPill(ids) {
  if (!ids || !ids.enabled) return pill("disabled", "neutral");
  if (ids.mode === "IDS_MODE_PREVENT") return pill("prevent (IPS)", "bad", true);
  return pill("detect (IDS)", "ok", true);
}

export async function openIdsEditor(onSaved) {
  await session.load();
  const ids = structuredClone(session.draft.ids || {});
  if (ids.mode == null || ids.mode === "IDS_MODE_UNSPECIFIED") ids.mode = "IDS_MODE_DETECT";

  const enable = checkbox(!!ids.enabled);
  const modeSeg = segment(["Detect (IDS)", "Prevent (IPS)"], ids.mode === "IDS_MODE_PREVENT" ? 1 : 0,
    (i) => (ids.mode = i === 1 ? "IDS_MODE_PREVENT" : "IDS_MODE_DETECT"));
  const ifaces = input((ids.monitorInterfaces || []).join(", "), "all zone interfaces");
  const home = input((ids.homeNetworks || []).join(", "), "RFC1918 private ranges");
  const rules = input((ids.ruleFiles || []).join(", "), "local.rules");
  const queue = input(ids.queueNum != null ? String(ids.queueNum) : "", "0");

  const body = h("div", {},
    h("div", { class: "alert-box" }, h("strong", {}, "Inspection engine: Suricata. "),
      "Detect sniffs traffic passively (AF_PACKET). Prevent inspects inline via NFQUEUE and can drop — it fails open if Suricata stops. Suricata must be installed on the node."),
    field("Enable IDS/IPS", enable, "Off leaves the inspection engine stopped."),
    field("Mode", modeSeg),
    field("Monitor interfaces", ifaces, "comma-separated NIC names; empty = every zone interface"),
    field("Home networks", home, "comma-separated CIDRs treated as internal; empty = RFC1918"),
    field("Rule files", rules, "comma-separated files in the managed rules dir; empty = local.rules"),
    field("NFQUEUE number (Prevent only)", queue, "default 0"));

  openDrawer({
    title: "IDS / IPS configuration",
    subtitle: "Stages to the candidate — commit to apply.",
    width: "560px",
    body,
    footer: [
      h("button", { class: "btn ghost", onclick: closeDrawer }, "Cancel"),
      h("button", { class: "btn primary", onclick: save }, h("span", { html: icon("check", 16) }), "Stage IDS settings"),
    ],
  });

  async function save() {
    try {
      await session.apply((d) => {
        d.ids ||= {};
        d.ids.enabled = enable.checked;
        d.ids.mode = ids.mode;
        d.ids.monitorInterfaces = csv(ifaces.value);
        d.ids.homeNetworks = csv(home.value);
        d.ids.ruleFiles = csv(rules.value);
        const q = parseInt(queue.value, 10);
        d.ids.queueNum = isNaN(q) ? 0 : q;
      });
      closeDrawer();
      toast("IDS/IPS staged", enable.checked ? "Commit to start inspection." : "Commit to stop inspection.", "ok");
      if (onSaved) onSaved();
    } catch (e) { toast("Could not stage IDS settings", e.message, "bad"); }
  }
}

// --- local helpers (kept self-contained) ---
function field(label, control, help) {
  return h("label", { class: "field" }, h("span", {}, label, help ? h("span", { class: "help" }, " — " + help) : null), control);
}
function input(value, ph) { return h("input", { class: "input", value: value || "", placeholder: ph }); }
function csv(s) { return (s || "").split(",").map((x) => x.trim()).filter(Boolean); }
function checkbox(on) {
  const i = h("input", { type: "checkbox" }); i.checked = on;
  const l = h("label", { class: "switch" }, i, h("span", { class: "slider" }));
  Object.defineProperty(l, "checked", { get: () => i.checked });
  return l;
}
function segment(labels, activeIdx, onChange) {
  const seg = h("div", { class: "seg" });
  labels.forEach((lbl, i) => {
    const b = h("button", { class: i === activeIdx ? "active" : "", onclick: () => { seg.querySelectorAll("button").forEach((x) => x.classList.remove("active")); b.classList.add("active"); onChange(i); } }, lbl);
    seg.appendChild(b);
  });
  return seg;
}
