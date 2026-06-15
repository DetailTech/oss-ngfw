// Routing & VPN. Static routes are editable (the firewall's own kernel
// routing table — rendered to `ip route replace` and applied via the
// Routes engine, staged through the candidate like everything else).
// BGP/OSPF and VPN remain read-only status this release.

import { h, icon, clear } from "../core.js";
import { session } from "../policy.js";
import { pageHead, emptyState, pill, card, toast, openDrawer, closeDrawer, confirmDialog } from "../ui.js";

export async function render() {
  await session.load();
  const root = h("div", {});
  paint(root);
  return root;
}

function paint(root) {
  clear(root);
  const p = session.running || {};
  root.appendChild(pageHead("Routing & VPN", "Static routes are editable; dynamic routing and VPN are read-only this release.",
    h("button", { class: "btn primary", onclick: () => editRoute(root, null) }, h("span", { html: icon("plus", 16) }), "Add route")));

  root.appendChild(staticRoutesCard(root));
  root.appendChild(h("div", { style: { height: "16px" } }));
  root.appendChild(h("div", { class: "grid cols-2" }, bgpCard(p.routing?.bgp), ospfCard(p.routing?.ospf)));
  root.appendChild(h("div", { style: { height: "16px" } }));
  root.appendChild(h("div", { class: "grid cols-2" }, ipsecCard(p.vpn?.ipsecTunnels), wireguardCard(p.vpn?.wireguardInterfaces)));
}

// ---------- Static routes (editable) ----------
function staticRoutesCard(root) {
  const routes = session.draft.staticRoutes || [];
  const head = h("div", { class: "card-head" }, h("h2", {}, "Static routes"),
    h("span", { class: "spacer" }), h("span", { class: "hint" }, "the firewall's own routing table"));
  if (!routes.length) {
    return h("div", { class: "card" }, head,
      emptyState("changes", "No static routes", "Add routes the firewall uses to reach networks beyond its directly-connected subnets (e.g. via a cloud subnet gateway).",
        h("button", { class: "btn primary", onclick: () => editRoute(root, null) }, h("span", { html: icon("plus", 16) }), "Add route")));
  }
  const rows = routes.map((r, i) => h("tr", {},
    h("td", { class: "mono" }, h("strong", {}, r.destination || "—")),
    h("td", { class: "mono" }, r.via || h("span", { class: "muted" }, "—")),
    h("td", { class: "mono" }, r.interface || h("span", { class: "muted" }, "—")),
    h("td", { class: "num" }, r.metric || h("span", { class: "muted" }, "—")),
    h("td", { style: { textAlign: "right" } }, h("div", { class: "flex", style: { justifyContent: "flex-end", gap: "2px" } },
      h("button", { class: "icon-btn", title: "Edit", onclick: () => editRoute(root, i), html: icon("edit", 16) }),
      h("button", { class: "icon-btn", title: "Delete", onclick: () => delRoute(root, i, r), html: icon("trash", 16) })))));
  return h("div", { class: "card", style: { padding: 0 } },
    h("div", { style: { padding: "14px 18px 0" } }, head),
    h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Destination"), h("th", {}, "Via (next hop)"), h("th", {}, "Interface"), h("th", { class: "num" }, "Metric"), h("th", { style: { width: "90px" } }, ""))),
      h("tbody", {}, rows)));
}

async function delRoute(root, idx, r) {
  if (!(await confirmDialog({ title: "Delete route?", message: `Remove route to ${r.destination}? Stages to the candidate; the kernel route is removed on commit.`, confirmLabel: "Delete", danger: true }))) return;
  try { await session.apply((d) => d.staticRoutes.splice(idx, 1)); paint(root); toast("Route deleted", "Staged to candidate.", "ok"); }
  catch (e) { toast("Failed", e.message, "bad"); }
}

function editRoute(root, idx) {
  const editing = idx != null;
  const r = editing ? structuredClone(session.draft.staticRoutes[idx]) : {};
  const dest = inp(r.destination, "10.0.0.192/26  or  0.0.0.0/0");
  const via = inp(r.via, "10.0.0.65  (next-hop IP; blank for on-link)");
  const iface = inp(r.interface, "enp1s0  (optional egress NIC)");
  const metric = h("input", { class: "input", type: "number", min: "0", value: r.metric || "", placeholder: "optional" });

  openDrawer({
    title: editing ? "Edit static route" : "Add static route",
    subtitle: "Rendered to `ip route replace` and applied on commit.",
    width: "520px",
    body: h("div", {},
      field("Destination prefix", dest, "CIDR; use 0.0.0.0/0 for a default route"),
      field("Via (next hop)", via, "gateway IP reachable on a connected subnet; leave blank for an on-link/interface route"),
      field("Egress interface", iface, "optional; pins the route to a NIC"),
      field("Metric", metric, "optional; lower wins")),
    footer: [h("button", { class: "btn ghost", onclick: closeDrawer }, "Cancel"),
      h("button", { class: "btn primary", onclick: save }, h("span", { html: icon("check", 16) }), "Save route")],
  });

  async function save() {
    const destV = dest.value.trim();
    if (!destV) { toast("Destination required", "Enter a destination CIDR.", "warn"); return; }
    const route = { destination: destV };
    if (via.value.trim()) route.via = via.value.trim();
    if (iface.value.trim()) route.interface = iface.value.trim();
    const m = parseInt(metric.value, 10);
    if (!isNaN(m) && m > 0) route.metric = m;
    try {
      await session.apply((d) => {
        d.staticRoutes ||= [];
        if (editing) d.staticRoutes[idx] = route; else d.staticRoutes.push(route);
      });
      closeDrawer(); paint(root); toast(editing ? "Route saved" : "Route added", "Staged to candidate.", "ok");
    } catch (e) { toast("Could not stage route", e.message, "bad"); }
  }
}

function field(label, control, help) {
  return h("label", { class: "field" }, h("span", {}, label, help ? h("span", { class: "help" }, " — " + help) : null), control);
}
function inp(v, ph) { return h("input", { class: "input", value: v || "", placeholder: ph }); }

// ---------- Read-only: BGP / OSPF / VPN ----------
function bgpCard(bgp) {
  if (!bgp?.enabled) return card(h("h2", {}, "BGP", h("span", { class: "spacer" }), pill("disabled", "neutral")), emptyState("globe", "BGP not enabled", "No BGP configuration in the running policy."));
  return card(h("h2", {}, "BGP", h("span", { class: "spacer" }), pill("enabled", "ok", true)),
    h("dl", { class: "kv", style: { marginBottom: "12px" } },
      h("dt", {}, "Local ASN"), h("dd", { class: "mono" }, bgp.asn || "—"),
      h("dt", {}, "Router ID"), h("dd", { class: "mono" }, bgp.routerId || "—")),
    h("div", { class: "note" }, "Neighbors"),
    (bgp.neighbors || []).length ? h("table", {}, h("tbody", {}, bgp.neighbors.map((n) =>
      h("tr", {}, h("td", { class: "mono" }, n.address), h("td", {}, "AS " + n.remoteAsn), h("td", { class: "muted" }, n.description || "")))))
      : h("div", { class: "note" }, "none"),
    bgp.announceNetworks?.length ? h("div", { style: { marginTop: "10px" } }, h("div", { class: "note" }, "Announced"), bgp.announceNetworks.map((x) => h("span", { class: "tag" }, x))) : null);
}

function ospfCard(ospf) {
  if (!ospf?.enabled) return card(h("h2", {}, "OSPF", h("span", { class: "spacer" }), pill("disabled", "neutral")), emptyState("globe", "OSPF not enabled", "No OSPF configuration in the running policy."));
  return card(h("h2", {}, "OSPF", h("span", { class: "spacer" }), pill("enabled", "ok", true)),
    h("dl", { class: "kv", style: { marginBottom: "12px" } }, h("dt", {}, "Router ID"), h("dd", { class: "mono" }, ospf.routerId || "—")),
    h("div", { class: "note" }, "Areas"),
    (ospf.areas || []).map((a) => h("div", { style: { marginTop: "6px" } }, h("span", { class: "tag" }, "area " + a.area), (a.networks || []).map((n) => h("span", { class: "tag" }, n)))));
}

function ipsecCard(tunnels) {
  tunnels = tunnels || [];
  return card(h("h2", {}, "IPsec tunnels", h("span", { class: "spacer" }), h("span", { class: "muted" }, tunnels.length + " configured")),
    tunnels.length ? h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Name"), h("th", {}, "Peer"), h("th", {}, "Subnets"), h("th", {}, "Mode"))),
      h("tbody", {}, tunnels.map((t) => h("tr", {},
        h("td", {}, h("strong", {}, t.name)),
        h("td", { class: "mono" }, (t.localAddress || "%any") + " ↔ " + (t.remoteAddress || "?")),
        h("td", {}, (t.remoteSubnets || []).map((s) => h("span", { class: "tag" }, s))),
        h("td", {}, t.initiate ? pill("initiator", "info") : pill("responder", "neutral"))))))
      : emptyState("vpn", "No IPsec tunnels", "No strongSwan tunnels in the running policy."));
}

function wireguardCard(ifaces) {
  ifaces = ifaces || [];
  return card(h("h2", {}, "WireGuard", h("span", { class: "spacer" }), h("span", { class: "muted" }, ifaces.length + " interface" + (ifaces.length === 1 ? "" : "s"))),
    ifaces.length ? ifaces.map((w) => h("div", { style: { marginBottom: "12px" } },
      h("div", { class: "flex" }, h("strong", {}, w.name), h("span", { class: "tag mono" }, w.address || ""), w.listenPort ? h("span", { class: "tag" }, "udp/" + w.listenPort) : null),
      h("div", { class: "note", style: { margin: "4px 0" } }, (w.peers || []).length + " peer(s)"),
      (w.peers || []).map((p) => h("div", { class: "flex", style: { gap: "6px" } }, h("span", { class: "mono muted" }, (p.name || "peer") + ":"), (p.allowedIps || []).map((a) => h("span", { class: "tag" }, a))))))
      : emptyState("vpn", "No WireGuard interfaces", "No WireGuard interfaces in the running policy."));
}
