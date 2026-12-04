(() => {
  "use strict";

  const TYPE_COLORS = {
    host: "#38bdf8",
    singleton: "#a855f7",
    app: "#06b6d4",
    shared_lib: "#d946ef",
    docker_container: "#6366f1",
    floor: "#64748b",
    room: "#10b981",
    device: "#f59e0b",
    device_group: "#eab308",
    bim_asset: "#14b8a6",
    media_provider: "#ec4899",
    media_target: "#f472b6",
    mqtt_topic: "#94a3b8",
    integration: "#2dd4bf",
    automation: "#fb923c",
    tool: "#475569",
  };

  const CORE_TYPES = new Set([
    "host",
    "singleton",
    "app",
    "shared_lib",
    "docker_container",
    "media_provider",
    "media_target",
    "mqtt_topic",
  ]);
  const HOME_TYPES = new Set(["floor", "room", "device", "device_group", "bim_asset", "integration", "automation"]);
  const VERSIONS_TYPES = new Set(["shared_lib", "app", "host", "singleton", "docker_container"]);

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const state = {
    nodes: [],
    nodesById: new Map(),
    edges: [],
    actions: [],
    audit: null,
    summary: null,
    versionControl: null,
    history: null,
    nodeTypes: [],
    edgeTypes: [],
    selectedId: null,
    impactedIds: new Set(),
    impactRootId: null,
    viewMode: window.innerWidth <= 960 ? "cards" : "canvas",
    navCategory: "apps",
    navHistory: [],
    preset: "core",
    hopDepth: 1,
    activeTypes: new Set(CORE_TYPES),
    positions: new Map(),
    cam: { x: 0, y: 0, scale: 1 },
    drag: { mode: null, nodeId: null, startX: 0, startY: 0, camX: 0, camY: 0, moved: false },
    hoverId: null,
  };

  const el = {
    statVersion: document.getElementById("statVersion"),
    statNodes: document.getElementById("statNodes"),
    statEdges: document.getElementById("statEdges"),
    statVerified: document.getElementById("statVerified"),
    statActions: document.getElementById("statActions"),
    auditBadge: document.getElementById("auditBadge"),
    versionsDriftBadge: document.getElementById("versionsDriftBadge"),
    mobAuditBadge: document.getElementById("mobAuditBadge"),
    mobDriftBadge: document.getElementById("mobDriftBadge"),
    btnModeCards: document.getElementById("btnModeCards"),
    btnModeCanvas: document.getElementById("btnModeCanvas"),
    mobileNavigator: document.getElementById("mobileNavigator"),
    navHubPills: document.getElementById("navHubPills"),
    navBreadcrumbs: document.getElementById("navBreadcrumbs"),
    navFocusCard: document.getElementById("navFocusCard"),
    navBody: document.getElementById("navBody"),
    canvasStage: document.getElementById("canvasStage"),
    versionsSummaryGrid: document.getElementById("versionsSummaryGrid"),
    sharedLibsWrap: document.getElementById("sharedLibsWrap"),
    appVersionsWrap: document.getElementById("appVersionsWrap"),
    growthChartWrap: document.getElementById("growthChartWrap"),
    growthListWrap: document.getElementById("growthListWrap"),
    mobKgSub: document.getElementById("mobKgSub"),
    mobQuickPicks: document.getElementById("mobQuickPicks"),
    mobSelActive: document.getElementById("mobSelActive"),
    mobSelType: document.getElementById("mobSelType"),
    mobSelLabel: document.getElementById("mobSelLabel"),
    btnMobOpenInspector: document.getElementById("btnMobOpenInspector"),
    btnMobSearch: document.getElementById("btnMobSearch"),
    searchWrap: document.getElementById("searchWrap"),
    inspectorPane: document.getElementById("inspectorPane"),
    inspectorBackdrop: document.getElementById("inspectorBackdrop"),
    btnCloseInspectorMobile: document.getElementById("btnCloseInspectorMobile"),
    moreSheet: document.getElementById("moreSheet"),
    globalSearch: document.getElementById("globalSearch"),
    searchResults: document.getElementById("searchResults"),
    btnSync: document.getElementById("btnSync"),
    presetSelect: document.getElementById("presetSelect"),
    hopDepthSelect: document.getElementById("hopDepthSelect"),
    typeChips: document.getElementById("typeChips"),
    canvas: document.getElementById("graphCanvas"),
    tooltip: document.getElementById("canvasTooltip"),
    impactBanner: document.getElementById("impactBanner"),
    impactBannerText: document.getElementById("impactBannerText"),
    btnClearImpact: document.getElementById("btnClearImpact"),
    inspectorEmpty: document.getElementById("inspectorEmpty"),
    inspectorContent: document.getElementById("inspectorContent"),
    inspTypeBadge: document.getElementById("inspTypeBadge"),
    inspTitle: document.getElementById("inspTitle"),
    inspId: document.getElementById("inspId"),
    btnToggleVerify: document.getElementById("btnToggleVerify"),
    inspCriticalAlert: document.getElementById("inspCriticalAlert"),
    btnFocusNeighborhood: document.getElementById("btnFocusNeighborhood"),
    btnTraceImpact: document.getElementById("btnTraceImpact"),
    inspImpactBox: document.getElementById("inspImpactBox"),
    inspImpactCount: document.getElementById("inspImpactCount"),
    inspImpactPaths: document.getElementById("inspImpactPaths"),
    btnCloseImpactBox: document.getElementById("btnCloseImpactBox"),
    nodeEditForm: document.getElementById("nodeEditForm"),
    editLabel: document.getElementById("editLabel"),
    editRoom: document.getElementById("editRoom"),
    editAliases: document.getElementById("editAliases"),
    editNotes: document.getElementById("editNotes"),
    editCritical: document.getElementById("editCritical"),
    saveFeedback: document.getElementById("saveFeedback"),
    relCount: document.getElementById("relCount"),
    relList: document.getElementById("relList"),
    addEdgeForm: document.getElementById("addEdgeForm"),
    newEdgeType: document.getElementById("newEdgeType"),
    newEdgeTarget: document.getElementById("newEdgeTarget"),
    allNodesDatalist: document.getElementById("allNodesDatalist"),
    inspAttrsJson: document.getElementById("inspAttrsJson"),
    auditSummaryGrid: document.getElementById("auditSummaryGrid"),
    auditProposalsList: document.getElementById("auditProposalsList"),
    auditContradictionsList: document.getElementById("auditContradictionsList"),
    auditUnverifiedList: document.getElementById("auditUnverifiedList"),
    auditMissingRoomList: document.getElementById("auditMissingRoomList"),
    auditCriticalList: document.getElementById("auditCriticalList"),
    auditOrphanList: document.getElementById("auditOrphanList"),
    intentInput: document.getElementById("intentInput"),
    btnResolveIntent: document.getElementById("btnResolveIntent"),
    intentOutput: document.getElementById("intentOutput"),
    actionsListCount: document.getElementById("actionsListCount"),
    actionsTableWrap: document.getElementById("actionsTableWrap"),
    btnToggleNewAction: document.getElementById("btnToggleNewAction"),
    newActionForm: document.getElementById("newActionForm"),
    dirTypeFilter: document.getElementById("dirTypeFilter"),
    dirVerifyFilter: document.getElementById("dirVerifyFilter"),
    dirSearch: document.getElementById("dirSearch"),
    dirTableBody: document.getElementById("dirTableBody"),
    addNodeDialog: document.getElementById("addNodeDialog"),
    addNodeForm: document.getElementById("addNodeForm"),
    toast: document.getElementById("toast"),
  };

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.toast.classList.add("hidden"), 2600);
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      headers: opts.body ? { "Content-Type": "application/json" } : {},
      method: opts.method || "GET",
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function applyPresetFilter(preset) {
    state.preset = preset;
    el.presetSelect.value = preset;
    el.hopDepthSelect.classList.toggle("hidden", preset !== "neighborhood");
    if (preset === "core") {
      state.activeTypes = new Set(CORE_TYPES);
    } else if (preset === "home") {
      state.activeTypes = new Set(HOME_TYPES);
    } else if (preset === "versions") {
      state.activeTypes = new Set(VERSIONS_TYPES);
    } else if (preset === "full") {
      state.activeTypes = new Set(state.nodeTypes.filter((t) => t !== "tool"));
    } else if (preset === "neighborhood") {
      state.activeTypes = new Set(state.nodeTypes);
    }
    renderTypeChips();
    layoutVisibleNodes();
    fitCamera();
    draw();
  }

  function getVisibleSubgraph() {
    let nodes;
    if (state.preset === "neighborhood" && state.selectedId && state.nodesById.has(state.selectedId)) {
      const included = new Set([state.selectedId]);
      let frontier = [state.selectedId];
      for (let d = 0; d < state.hopDepth; d++) {
        const next = [];
        for (const cur of frontier) {
          for (const e of state.edges) {
            if (e.from === cur && !included.has(e.to)) {
              included.add(e.to);
              next.push(e.to);
            } else if (e.to === cur && !included.has(e.from)) {
              included.add(e.from);
              next.push(e.from);
            }
          }
        }
        frontier = next;
      }
      nodes = state.nodes.filter((n) => included.has(n.id) && state.activeTypes.has(n.type));
    } else {
      nodes = state.nodes.filter((n) => {
        if (state.preset === "core" && n.tags && n.tags.includes("critical_plug")) return true;
        return state.activeTypes.has(n.type);
      });
    }
    const visSet = new Set(nodes.map((n) => n.id));
    const edges = state.edges.filter((e) => visSet.has(e.from) && visSet.has(e.to));
    return { nodes, edges };
  }

  function layoutVisibleNodes() {
    const { nodes, edges } = getVisibleSubgraph();
    if (!nodes.length) return;

    // Radial ego layout for Selected Node Neighborhood preset
    if (state.preset === "neighborhood" && state.selectedId && state.nodesById.has(state.selectedId)) {
      const centerId = state.selectedId;
      state.positions.set(centerId, { x: 0, y: 0 });
      const hop1 = new Set();
      for (const e of edges) {
        if (e.from === centerId && e.to !== centerId) hop1.add(e.to);
        else if (e.to === centerId && e.from !== centerId) hop1.add(e.from);
      }
      const hop1List = Array.from(hop1);
      const r1 = Math.max(190, hop1List.length * 20);
      hop1List.forEach((id, i) => {
        const ang = (i / Math.max(1, hop1List.length)) * Math.PI * 2 - Math.PI / 2;
        state.positions.set(id, { x: Math.cos(ang) * r1, y: Math.sin(ang) * r1 });
      });
      const hop2List = nodes.map((n) => n.id).filter((id) => id !== centerId && !hop1.has(id));
      const r2 = r1 + Math.max(170, hop2List.length * 14);
      hop2List.forEach((id, i) => {
        const ang = (i / Math.max(1, hop2List.length)) * Math.PI * 2 - Math.PI / 2;
        state.positions.set(id, { x: Math.cos(ang) * r2, y: Math.sin(ang) * r2 });
      });
      return;
    }

    const cols = new Map();
    const order = [
      "device",
      "device_group",
      "host",
      "singleton",
      "shared_lib",
      "app",
      "docker_container",
      "media_provider",
      "media_target",
      "mqtt_topic",
      "floor",
      "room",
      "integration",
      "automation",
      "tool",
    ];
    for (const n of nodes) {
      if (!cols.has(n.type)) cols.set(n.type, []);
      cols.get(n.type).push(n);
    }

    const activeCols = order.filter((t) => cols.has(t));
    const colSpacing = 220;
    const rowSpacing = 64;
    activeCols.forEach((t, ci) => {
      const list = cols.get(t);
      const x = (ci - (activeCols.length - 1) / 2) * colSpacing;
      list.forEach((n, ri) => {
        const y = (ri - (list.length - 1) / 2) * rowSpacing;
        if (!state.positions.has(n.id)) {
          state.positions.set(n.id, { x, y });
        } else {
          state.positions.set(n.id, { x, y });
        }
      });
    });

    // Simple gentle force-nudge so connected nodes pull slightly closer horizontally
    const adj = new Map();
    for (const e of edges) {
      if (!adj.has(e.from)) adj.set(e.from, []);
      if (!adj.has(e.to)) adj.set(e.to, []);
      adj.get(e.from).push(e.to);
      adj.get(e.to).push(e.from);
    }
    for (let iter = 0; iter < 14; iter++) {
      for (const n of nodes) {
        const p = state.positions.get(n.id);
        const nb = adj.get(n.id);
        if (!nb || !nb.length) continue;
        let avgY = 0;
        let count = 0;
        for (const oid of nb) {
          const op = state.positions.get(oid);
          if (op) {
            avgY += op.y;
            count++;
          }
        }
        if (count) p.y = p.y * 0.85 + (avgY / count) * 0.15;
      }
    }
  }

  function fitCamera() {
    const { nodes } = getVisibleSubgraph();
    const w = el.canvas.clientWidth || 800;
    const h = el.canvas.clientHeight || 520;
    if (!nodes.length) {
      state.cam = { x: w / 2, y: h / 2, scale: 1 };
      return;
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of nodes) {
      const p = state.positions.get(n.id);
      if (!p) continue;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const spanX = Math.max(260, maxX - minX + 180);
    const spanY = Math.max(200, maxY - minY + 140);
    const scale = Math.max(0.25, Math.min(1.3, Math.min(w / spanX, h / spanY) * 0.9));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    state.cam = {
      scale,
      x: w / 2 - cx * scale,
      y: h / 2 - cy * scale,
    };
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - state.cam.x) / state.cam.scale,
      y: (sy - state.cam.y) / state.cam.scale,
    };
  }

  function draw() {
    const canvas = el.canvas;
    const w = canvas.clientWidth || 800;
    const h = canvas.clientHeight || 500;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.translate(state.cam.x, state.cam.y);
    ctx.scale(state.cam.scale, state.cam.scale);

    const { nodes, edges } = getVisibleSubgraph();
    const sel = state.selectedId;

    // Edges
    for (const e of edges) {
      const a = state.positions.get(e.from);
      const b = state.positions.get(e.to);
      if (!a || !b) continue;
      const isFocused = sel && (e.from === sel || e.to === sel);
      const isImpacted = state.impactRootId && (e.from === state.impactRootId || state.impactedIds.has(e.from)) && state.impactedIds.has(e.to);
      const isInferred = Boolean(e.attrs && e.attrs.inferred && !e.attrs.custom);
      ctx.beginPath();
      if (isInferred && !isFocused && !isImpacted) {
        ctx.setLineDash([5, 4]);
      } else {
        ctx.setLineDash([]);
      }
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineWidth = isFocused || isImpacted ? 2.2 : 1;
      ctx.strokeStyle = isImpacted
        ? "#f59e0b"
        : isFocused
          ? "#38bdf8"
          : e.attrs && e.attrs.custom
            ? "rgba(6,182,212,0.55)"
            : isInferred
              ? "rgba(167,139,250,0.34)"
              : "rgba(148,163,184,0.28)";
      ctx.stroke();
      ctx.setLineDash([]);

      // Arrowhead near target node
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const tipX = b.x - Math.cos(ang) * 18;
      const tipY = b.y - Math.sin(ang) * 18;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - Math.cos(ang - 0.35) * 7, tipY - Math.sin(ang - 0.35) * 7);
      ctx.lineTo(tipX - Math.cos(ang + 0.35) * 7, tipY - Math.sin(ang + 0.35) * 7);
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();

      if (isFocused && state.cam.scale > 0.55) {
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        ctx.fillStyle = "#94a3b8";
        ctx.font = "10px sans-serif";
        ctx.fillText(e.type, mx + 4, my - 4);
      }
    }

    // Nodes
    for (const n of nodes) {
      const p = state.positions.get(n.id);
      if (!p) continue;
      const r = n.type === "host" || n.type === "singleton" ? 16 : 13;
      const isSelected = n.id === sel;
      const isHovered = n.id === state.hoverId;
      const isImpacted = state.impactedIds.has(n.id);
      const isCrit = (n.tags || []).includes("critical_plug") || Boolean(n.attrs && n.attrs.criticalWarning);
      const isDrift = n.type === "app" && n.attrs && n.attrs.versionStatus === "drift";

      if (isCrit || isImpacted || isSelected || isDrift) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
        ctx.strokeStyle = isSelected ? "#ffffff" : isImpacted || isDrift ? "#f59e0b" : "#ef4444";
        ctx.lineWidth = isSelected ? 2.5 : 2;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = TYPE_COLORS[n.type] || "#64748b";
      if (n.type === "host" && n.attrs && n.attrs.online === false) {
        ctx.globalAlpha = 0.45;
      }
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = isHovered ? 2 : 1.2;
      ctx.strokeStyle = n.curated ? "#22d3ee" : "#0f172a";
      ctx.stroke();

      if (n.verified) {
        ctx.beginPath();
        ctx.arc(p.x + r * 0.72, p.y - r * 0.72, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = "#10b981";
        ctx.fill();
        ctx.fillStyle = "#052e16";
        ctx.font = "bold 8px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("✓", p.x + r * 0.72, p.y - r * 0.72 + 3);
      }

      if (state.cam.scale > 0.42 || isSelected || isHovered || isImpacted) {
        ctx.fillStyle = isSelected ? "#ffffff" : "#e2e8f0";
        ctx.font = isSelected ? "bold 11.5px sans-serif" : "11px sans-serif";
        ctx.textAlign = "center";
        const shortLabel = n.label.length > 26 ? n.label.slice(0, 24) + "…" : n.label;
        ctx.fillText(shortLabel, p.x, p.y + r + 13);
        if (n.type === "app" && n.attrs && n.attrs.version && state.cam.scale > 0.55) {
          ctx.fillStyle = n.attrs.versionStatus === "drift" ? "#fcd34d" : "#67e8f9";
          ctx.font = "9.5px monospace";
          ctx.fillText(`v${n.attrs.version}`, p.x, p.y + r + 24);
        }
      }
    }

    ctx.restore();
  }

  function findNodeAtScreen(sx, sy) {
    const wPos = screenToWorld(sx, sy);
    const { nodes } = getVisibleSubgraph();
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      const p = state.positions.get(n.id);
      if (!p) continue;
      const dx = wPos.x - p.x;
      const dy = wPos.y - p.y;
      if (dx * dx + dy * dy <= 20 * 20) return n;
    }
    return null;
  }

  function updateHeaderStats() {
    const s = state.summary || {};
    const a = state.audit || {};
    const nCnt = s.nodeCount ?? state.nodes.length;
    const eCnt = s.edgeCount ?? state.edges.length;
    const vPct = a.verificationPct ?? 0;
    const aCnt = s.actionCount ?? state.actions.length;
    if (el.statVersion && state.version) el.statVersion.textContent = `v${state.version}`;
    el.statNodes.textContent = nCnt;
    el.statEdges.textContent = eCnt;
    el.statVerified.textContent = `${vPct}%`;
    el.statActions.textContent = aCnt;
    const todoCount =
      ((a.unverifiedCore || []).length) +
      ((a.hostsMissingRoom || []).length) +
      ((a.proposals || []).length) +
      ((a.contradictions || []).filter((c) => c.severity !== "info").length);
    el.auditBadge.textContent = todoCount;
    const driftCnt = (state.versionControl && state.versionControl.driftCount) || s.versionDriftCount || 0;
    if (el.versionsDriftBadge) {
      el.versionsDriftBadge.textContent = driftCnt;
      el.versionsDriftBadge.classList.toggle("hidden", driftCnt === 0);
    }
    if (el.mobDriftBadge) {
      el.mobDriftBadge.textContent = driftCnt;
      el.mobDriftBadge.classList.toggle("hidden", driftCnt === 0);
    }
    if (el.mobAuditBadge) {
      el.mobAuditBadge.textContent = todoCount;
      el.mobAuditBadge.style.display = todoCount > 0 ? "inline-flex" : "none";
    }
    if (el.mobKgSub) el.mobKgSub.textContent = `${nCnt} nodes • ${eCnt} edges • ${vPct}% verified`;
    const sne = document.getElementById("sheetNodesEdges");
    if (sne) sne.textContent = `${nCnt} / ${eCnt}`;
    const sva = document.getElementById("sheetVerifiedActions");
    if (sva) sva.textContent = `${vPct}% / ${aCnt}`;
    const svm = document.getElementById("sheetVersionMeta");
    if (svm && state.version) svm.textContent = `v${state.version}`;
  }

  function renderTypeChips() {
    const counts = {};
    for (const n of state.nodes) counts[n.type] = (counts[n.type] || 0) + 1;
    el.typeChips.innerHTML = state.nodeTypes
      .filter((t) => counts[t])
      .map((t) => {
        const active = state.activeTypes.has(t);
        const col = TYPE_COLORS[t] || "#64748b";
        return `<button class="type-chip ${active ? "active" : ""}" data-type="${t}">
          <span class="type-swatch" style="background:${col}"></span>
          ${t} (${counts[t]})
        </button>`;
      })
      .join("");
    el.typeChips.querySelectorAll(".type-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = btn.dataset.type;
        if (state.activeTypes.has(t)) state.activeTypes.delete(t);
        else state.activeTypes.add(t);
        renderTypeChips();
        layoutVisibleNodes();
        draw();
      });
    });
  }

  function populateSelectOptions() {
    const rooms = state.nodes.filter((n) => n.type === "room").sort((a, b) => a.label.localeCompare(b.label));
    const roomOpts = `<option value="">— Unassigned —</option>` + rooms.map((r) => `<option value="${r.attrs.roomId || r.id.replace(/^room:/, "")}">${r.label}</option>`).join("");
    el.editRoom.innerHTML = roomOpts;
    document.getElementById("newNodeRoom").innerHTML = roomOpts;

    el.newEdgeType.innerHTML = state.edgeTypes.map((et) => `<option value="${et}">${et}</option>`).join("");
    document.getElementById("newNodeType").innerHTML = state.nodeTypes.map((nt) => `<option value="${nt}">${nt}</option>`).join("");
    el.dirTypeFilter.innerHTML = `<option value="">All Types</option>` + state.nodeTypes.map((nt) => `<option value="${nt}">${nt}</option>`).join("");
    el.allNodesDatalist.innerHTML = state.nodes.map((n) => `<option value="${n.id}">${n.label} (${n.type})</option>`).join("");
  }

  function openInspectorSheet() {
    if (window.innerWidth <= 960 && el.inspectorPane) {
      el.inspectorPane.classList.add("sheet-open");
      if (el.inspectorBackdrop) el.inspectorBackdrop.classList.add("open");
    }
  }

  function closeInspectorSheet() {
    if (el.inspectorPane) el.inspectorPane.classList.remove("sheet-open");
    if (el.inspectorBackdrop) el.inspectorBackdrop.classList.remove("open");
  }

  function selectNode(nodeId, { centerCamera = false, openSheet = false } = {}) {
    const node = state.nodesById.get(nodeId);
    if (!node) return;
    state.selectedId = nodeId;

    if (el.mobQuickPicks && el.mobSelActive) {
      el.mobQuickPicks.classList.add("hidden");
      el.mobSelActive.classList.remove("hidden");
      if (el.mobSelType) el.mobSelType.textContent = node.type;
      if (el.mobSelLabel) el.mobSelLabel.textContent = node.label;
    }

    // Ensure node's type is visible so user sees what they clicked/searched
    if (!state.activeTypes.has(node.type) && state.preset !== "neighborhood") {
      state.activeTypes.add(node.type);
      renderTypeChips();
      layoutVisibleNodes();
    }

    if (centerCamera) {
      const p = state.positions.get(nodeId);
      if (p) {
        const w = el.canvas.clientWidth || 800;
        const h = el.canvas.clientHeight || 500;
        state.cam.x = w / 2 - p.x * state.cam.scale;
        state.cam.y = h / 2 - p.y * state.cam.scale;
      }
    }

    el.inspectorEmpty.classList.add("hidden");
    el.inspectorContent.classList.remove("hidden");
    el.inspTypeBadge.textContent = node.type;
    el.inspTypeBadge.style.borderColor = TYPE_COLORS[node.type] || "#475569";
    el.inspTitle.textContent = node.label;
    el.inspId.textContent = node.id;

    el.btnToggleVerify.textContent = node.verified ? "Verified ✓" : "Mark Verified ✓";
    el.btnToggleVerify.classList.toggle("is-verified", Boolean(node.verified));

    const crit = node.attrs && node.attrs.criticalWarning;
    el.inspCriticalAlert.textContent = crit ? `CRITICAL GUARDRAIL: ${crit}` : "";
    el.inspCriticalAlert.classList.toggle("hidden", !crit);

    el.editLabel.value = node.label || "";
    const roomEdge = state.edges.find((e) => e.from === nodeId && e.type === "LOCATED_IN" && e.to.startsWith("room:"));
    const roomVal = (node.attrs && node.attrs.roomId) || (roomEdge ? roomEdge.to.replace(/^room:/, "") : "");
    el.editRoom.value = roomVal || "";
    el.editAliases.value = (node.aliases || []).join(", ");
    el.editNotes.value = node.notes || "";
    el.editCritical.value = (node.attrs && node.attrs.criticalWarning) || "";
    el.saveFeedback.textContent = "";

    // Relationships
    const rels = state.edges.filter((e) => e.from === nodeId || e.to === nodeId);
    el.relCount.textContent = rels.length;
    el.relList.innerHTML = rels
      .slice(0, 80)
      .map((e) => {
        const isOut = e.from === nodeId;
        const otherId = isOut ? e.to : e.from;
        const other = state.nodesById.get(otherId);
        const arrow = isOut ? `→ ${e.type} →` : `← ${e.type} ←`;
        const isInf = Boolean(e.attrs && e.attrs.inferred && !e.attrs.custom);
        const confPct = e.attrs && typeof e.attrs.confidence === "number" ? Math.round(e.attrs.confidence * 100) : null;
        const evText = e.attrs && Array.isArray(e.attrs.evidence) ? e.attrs.evidence.join("; ") : (e.attrs && e.attrs.evidence) || "";
        const infBadge = isInf
          ? ` <span class="inferred-pill" title="${escHtml(evText)}">inferred${confPct ? ` ${confPct}%` : ""}</span>`
          : "";
        const confirmBtn = isInf
          ? `<button class="btn-icon btn-sm rel-confirm" data-from="${escHtml(e.from)}" data-to="${escHtml(e.to)}" data-type="${escHtml(e.type)}" title="Confirm &amp; lock relationship">✓</button>`
          : "";
        return `<div class="rel-item">
          <button class="rel-link" data-jump="${escHtml(otherId)}">
            <span class="rel-edge-type">${arrow}</span>${infBadge}<br>
            <strong>${escHtml(other ? other.label : otherId)}</strong>
          </button>
          <div style="display:flex;gap:0.25rem;align-items:center;">
            ${confirmBtn}
            <button class="btn-icon btn-sm rel-del" data-edge="${escHtml(e.id)}" title="Suppress/remove edge">×</button>
          </div>
        </div>`;
      })
      .join("") + (rels.length > 80 ? `<div class="muted" style="padding:0.25rem">+ ${rels.length - 80} more relationships</div>` : "");

    el.relList.querySelectorAll(".rel-link").forEach((b) => {
      b.addEventListener("click", () => selectNode(b.dataset.jump, { centerCamera: true }));
    });
    el.relList.querySelectorAll(".rel-confirm").forEach((b) => {
      b.addEventListener("click", async () => {
        try {
          await api("api/edge", {
            method: "POST",
            body: { from: b.dataset.from, to: b.dataset.to, type: b.dataset.type },
          });
          showToast("Relationship confirmed & locked");
          await loadGraph({ preserveSelection: true });
        } catch (err) {
          showToast(`Error: ${err.message}`);
        }
      });
    });
    el.relList.querySelectorAll(".rel-del").forEach((b) => {
      b.addEventListener("click", async () => {
        try {
          await api(`api/edge?id=${encodeURIComponent(b.dataset.edge)}`, { method: "DELETE" });
          showToast("Relationship removed");
          await loadGraph({ preserveSelection: true });
        } catch (err) {
          showToast(`Error: ${err.message}`);
        }
      });
    });

    el.inspAttrsJson.textContent = JSON.stringify({ attrs: node.attrs, tags: node.tags, curated: node.curated }, null, 2);
    renderCardNavigator();
    draw();
    if (openSheet && state.viewMode === "canvas") openInspectorSheet();
  }

  async function traceImpact(nodeId) {
    try {
      const data = await api(`api/node/${encodeURIComponent(nodeId)}`);
      const imp = data.impact;
      state.impactRootId = nodeId;
      state.impactedIds = new Set((imp.impactedNodes || []).map((n) => n.id));
      el.inspImpactBox.classList.remove("hidden");
      el.inspImpactCount.textContent = imp.impactedCount || 0;
      const allPaths = imp.paths || [];
      const shownPaths = allPaths.slice(0, 40);
      el.inspImpactPaths.innerHTML = shownPaths.length
        ? shownPaths.map((p) => `<div>• ${escHtml(p[p.length - 1])}</div>`).join("") +
          (allPaths.length > 40 ? `<div class="muted">+ ${allPaths.length - 40} more impacted paths</div>` : "")
        : "<div>No downstream dependencies found.</div>";
      el.impactBannerText.textContent = `Blast Radius from ${nodeId}: ${imp.impactedCount} downstream node(s)${imp.criticalWarnings && imp.criticalWarnings.length ? " — " + imp.criticalWarnings[0] : ""}`;
      el.impactBanner.classList.remove("hidden");
      draw();
    } catch (err) {
      showToast(`Impact error: ${err.message}`);
    }
  }

  function clearImpact() {
    state.impactRootId = null;
    state.impactedIds.clear();
    el.impactBanner.classList.add("hidden");
    el.inspImpactBox.classList.add("hidden");
    draw();
  }

  function setExplorerMode(mode) {
    state.viewMode = mode === "cards" ? "cards" : "canvas";
    const isCards = state.viewMode === "cards";
    if (el.btnModeCards) el.btnModeCards.classList.toggle("active", isCards);
    if (el.btnModeCanvas) el.btnModeCanvas.classList.toggle("active", !isCards);
    if (el.mobileNavigator) el.mobileNavigator.classList.toggle("hidden", !isCards);
    if (el.canvasStage) el.canvasStage.classList.toggle("hidden", isCards);
    document.querySelectorAll(".canvas-only-ctrl").forEach((c) => c.classList.toggle("hidden", isCards));
    if (isCards) {
      renderCardNavigator();
    } else {
      requestAnimationFrame(() => {
        fitCamera();
        draw();
      });
    }
  }

  function renderCardNavigator() {
    if (!el.mobileNavigator || state.viewMode !== "cards") return;
    const hubs = [
      { id: "apps", label: "Apps & Versions" },
      { id: "shared_libs", label: "Shared Libs" },
      { id: "rooms", label: "Rooms" },
      { id: "hosts", label: "Hosts" },
      { id: "singletons", label: "Singletons" },
      { id: "critical", label: "Critical Plugs" },
      { id: "media", label: "Media" },
      { id: "automations", label: "Automations" },
    ];
    el.navHubPills.innerHTML = hubs
      .map(
        (h) => `<button type="button" class="nav-pill ${state.navCategory === h.id && !state.selectedId ? "active" : ""}" data-hub="${h.id}">${h.label}</button>`
      )
      .join("");
    el.navHubPills.querySelectorAll("[data-hub]").forEach((b) => {
      b.addEventListener("click", () => {
        state.navCategory = b.dataset.hub;
        state.selectedId = null;
        state.navHistory = [];
        renderCardNavigator();
      });
    });

    const selNode = state.selectedId ? state.nodesById.get(state.selectedId) : null;
    if (!selNode) {
      el.navBreadcrumbs.classList.add("hidden");
      el.navFocusCard.classList.add("hidden");
      const filtered = state.nodes.filter((n) => {
        if (state.navCategory === "apps") return n.type === "app";
        if (state.navCategory === "shared_libs") return n.type === "shared_lib";
        if (state.navCategory === "rooms") return n.type === "room";
        if (state.navCategory === "hosts") return n.type === "host";
        if (state.navCategory === "singletons") return n.type === "singleton";
        if (state.navCategory === "critical") return (n.tags || []).includes("critical_plug") || Boolean(n.attrs && n.attrs.criticalWarning);
        if (state.navCategory === "media") return n.type === "media_provider" || n.type === "media_target";
        if (state.navCategory === "automations") return n.type === "automation" || n.type === "integration";
        return true;
      });
      const degCount = (id) => state.edges.filter((e) => e.from === id || e.to === id).length;
      el.navBody.innerHTML = filtered.length
        ? `<div class="nav-hub-grid">${filtered
            .map((n) => {
              const a = n.attrs || {};
              const meta =
                n.type === "app"
                  ? `v${a.version || "?"} • ${a.versionStatus || "in_sync"}`
                  : n.type === "host"
                    ? `${a.online === false ? "OFFLINE" : "ONLINE"} • ${a.roomName || a.roomId || "unassigned"}`
                    : n.type === "room"
                      ? `${a.floorId || ""} • ${a.deviceCount ?? degCount(n.id)} linked`
                      : a.roomName || a.roomId || a.hostId || a.activeHost || `${degCount(n.id)} links`;
              const verBadge = n.verified ? `<span style="color:var(--ok)">✓</span>` : "";
              return `<button type="button" class="nav-card" data-nav-pick="${escHtml(n.id)}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <span class="type-pill" style="border-color:${TYPE_COLORS[n.type] || "#475569"}">${escHtml(n.type)}</span>
                  ${verBadge}
                </div>
                <strong>${escHtml(n.label)}</strong>
                <span class="muted" style="font-size:0.75rem;">${escHtml(meta)}</span>
              </button>`;
            })
            .join("")}</div>`
        : `<p class="muted">No nodes in this category.</p>`;
      el.navBody.querySelectorAll("[data-nav-pick]").forEach((b) => {
        b.addEventListener("click", () => {
          state.navHistory = [];
          selectNode(b.dataset.navPick, { centerCamera: true, openSheet: false });
        });
      });
      return;
    }

    // Focused Node Hero + Grouped Relationships Walker
    el.navBreadcrumbs.classList.remove("hidden");
    const crumbs = [...state.navHistory.slice(-3), selNode.id];
    el.navBreadcrumbs.innerHTML =
      `<button type="button" class="btn btn-ghost btn-sm" id="navBackBtn">← ${state.navHistory.length ? "Back" : "Hub"}</button>` +
      crumbs
        .map((id, i) => {
          const cn = state.nodesById.get(id);
          const lbl = cn ? cn.label : id;
          return i === crumbs.length - 1
            ? `<span>/ <strong>${escHtml(lbl)}</strong></span>`
            : `<span>/ <button type="button" class="chip-btn" data-crumb="${escHtml(id)}">${escHtml(lbl)}</button></span>`;
        })
        .join("");
    document.getElementById("navBackBtn")?.addEventListener("click", () => {
      if (state.navHistory.length > 0) {
        const prevId = state.navHistory.pop();
        selectNode(prevId, { centerCamera: true, openSheet: false });
      } else {
        state.selectedId = null;
        renderCardNavigator();
      }
    });
    el.navBreadcrumbs.querySelectorAll("[data-crumb]").forEach((b) => {
      b.addEventListener("click", () => {
        const idx = state.navHistory.indexOf(b.dataset.crumb);
        if (idx >= 0) state.navHistory = state.navHistory.slice(0, idx);
        selectNode(b.dataset.crumb, { centerCamera: true, openSheet: false });
      });
    });

    const sa = selNode.attrs || {};
    const statusLine = [
      selNode.type === "app" && sa.version ? `v${sa.version} (${sa.versionStatus || "in_sync"})` : null,
      sa.online !== undefined ? (sa.online ? "ONLINE" : "OFFLINE") : null,
      sa.lanIp || null,
      sa.roomName || sa.roomId || null,
      sa.activeHost ? `host: ${sa.activeHost}` : null,
    ]
      .filter(Boolean)
      .join(" • ");
    el.navFocusCard.classList.remove("hidden");
    el.navFocusCard.innerHTML = `<div class="nav-hero-card">
      <div class="nav-hero-head">
        <div>
          <span class="type-pill" style="border-color:${TYPE_COLORS[selNode.type] || "#475569"}">${escHtml(selNode.type)}</span>
          <h3 style="margin:0.25rem 0 0.1rem;">${escHtml(selNode.label)}</h3>
          <code class="muted-code">${escHtml(selNode.id)}</code>
        </div>
        <button type="button" id="navVerifyBtn" class="btn btn-verify btn-sm ${selNode.verified ? "is-verified" : ""}">${selNode.verified ? "Verified ✓" : "Verify ✓"}</button>
      </div>
      ${statusLine ? `<div class="muted">${escHtml(statusLine)}</div>` : ""}
      ${selNode.notes ? `<div style="font-size:0.8rem;color:#cbd5e1;">${escHtml(selNode.notes)}</div>` : ""}
      ${sa.criticalWarning ? `<div class="alert-danger" style="margin:0;">${escHtml(sa.criticalWarning)}</div>` : ""}
      <div class="nav-hero-actions">
        <button type="button" id="navEditBtn" class="btn btn-primary btn-sm">Edit / Curate</button>
        <button type="button" id="navImpactBtn" class="btn btn-warn btn-sm">Blast Radius</button>
        <button type="button" id="navCanvasBtn" class="btn btn-ghost btn-sm">View on Canvas</button>
      </div>
    </div>`;
    document.getElementById("navVerifyBtn")?.addEventListener("click", () => el.btnToggleVerify.click());
    document.getElementById("navEditBtn")?.addEventListener("click", openInspectorSheet);
    document.getElementById("navImpactBtn")?.addEventListener("click", async () => {
      await traceImpact(selNode.id);
      setExplorerMode("canvas");
      applyPresetFilter("neighborhood");
    });
    document.getElementById("navCanvasBtn")?.addEventListener("click", () => {
      setExplorerMode("canvas");
      applyPresetFilter("neighborhood");
    });

    const outEdges = state.edges.filter((e) => e.from === selNode.id);
    const inEdges = state.edges.filter((e) => e.to === selNode.id);
    function renderGroup(title, list, isOut) {
      if (!list.length) return "";
      const cards = list
        .slice(0, 60)
        .map((e) => {
          const oid = isOut ? e.to : e.from;
          const onode = state.nodesById.get(oid);
          const isInf = Boolean(e.attrs && e.attrs.inferred && !e.attrs.custom);
          return `<button type="button" class="nav-rel-card" data-walk="${escHtml(oid)}">
            <div style="min-width:0;">
              <div class="rel-edge-type">${isOut ? `→ ${escHtml(e.type)} →` : `← ${escHtml(e.type)} ←`}${isInf ? ` <span class="inferred-pill">inferred</span>` : ""}</div>
              <strong>${escHtml(onode ? onode.label : oid)}</strong>
              <span class="muted" style="margin-left:6px;font-size:0.74rem;">${escHtml(onode ? onode.type : "")}</span>
            </div>
            <span class="muted">&rsaquo;</span>
          </button>`;
        })
        .join("");
      return `<div class="nav-rel-group"><h4>${escHtml(title)} (${list.length})</h4>${cards}</div>`;
    }
    el.navBody.innerHTML =
      renderGroup("Outgoing Links", outEdges, true) +
      renderGroup("Incoming Links", inEdges, false) ||
      `<p class="muted">No relationships on this node yet.</p>`;

    el.navBody.querySelectorAll("[data-walk]").forEach((b) => {
      b.addEventListener("click", () => {
        state.navHistory.push(selNode.id);
        selectNode(b.dataset.walk, { centerCamera: true, openSheet: false });
      });
    });
  }

  function renderVersionsView() {
    if (!el.versionsSummaryGrid) return;
    const vc = state.versionControl || {};
    const hist = state.history || {};
    const apps = Object.entries(vc.apps || {});
    const libs = Object.entries(vc.sharedLibs || {});
    const core = vc.core || {};
    const agentVer = (core["pocket-cloud-agent"] && core["pocket-cloud-agent"].currentVersion) || "-";
    const bridgeVer = (core["cluster-bridge"] && core["cluster-bridge"].currentVersion) || "-";

    el.versionsSummaryGrid.innerHTML = `
      <div class="metric-card"><div class="val">${apps.length}</div><div class="lbl">Catalog Apps</div></div>
      <div class="metric-card"><div class="val" style="color:${vc.driftCount ? "var(--warn)" : "var(--ok)"}">${vc.driftCount || 0}</div><div class="lbl">Drift / Unreleased</div></div>
      <div class="metric-card"><div class="val">${vc.totalReleases || 0}</div><div class="lbl">Tracked Releases</div></div>
      <div class="metric-card"><div class="val">${hist.count || 0}</div><div class="lbl">Growth Snapshots</div></div>
      <div class="metric-card"><div class="val" style="font-size:1.1rem;">${escHtml(vc.gitBranch || "-")} ${vc.gitHead ? `@ ${escHtml(vc.gitHead)}` : ""}</div><div class="lbl">Repo Git HEAD</div></div>
      <div class="metric-card"><div class="val" style="font-size:1.05rem;">${escHtml(agentVer)} / ${escHtml(bridgeVer)}</div><div class="lbl">Agent / Bridge Core</div></div>
    `;

    el.sharedLibsWrap.innerHTML = libs.length
      ? libs
          .map(([libName, info]) => {
            const dirty = info.dirtyFilesCount || 0;
            const deps = info.dependentApps || [];
            return `<div class="version-card ${dirty ? "is-drift" : ""}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <strong>shared/${escHtml(libName)}</strong>
                <span class="status-badge ${dirty ? "unreleased" : "in_sync"}">${dirty ? `${dirty} dirty` : "clean"}</span>
              </div>
              <div class="muted" style="font-size:0.78rem;">Bundled by ${deps.length} app(s): ${deps.length ? escHtml(deps.join(", ")) : "none"}</div>
              <div style="display:flex;gap:0.4rem;flex-wrap:wrap;margin-top:0.2rem;">
                <button type="button" class="btn btn-warn btn-sm ver-impact" data-id="${escHtml(info.id)}">Trace Impact</button>
                <button type="button" class="btn btn-ghost btn-sm ver-inspect" data-id="${escHtml(info.id)}">Inspect</button>
              </div>
            </div>`;
          })
          .join("")
      : `<p class="muted">No shared libraries indexed yet.</p>`;

    el.appVersionsWrap.innerHTML = apps.length
      ? apps
          .map(([name, info]) => {
            const st = info.status || "in_sync";
            const deployedEntries = Object.entries(info.deployedVersions || {});
            const deployedPreview = deployedEntries.length
              ? Array.from(new Set(deployedEntries.map(([, v]) => v))).join(", ")
              : "-";
            const lastRel = info.lastRelease
              ? `${info.lastRelease.date || ""} (${info.lastRelease.commit || ""}): ${info.lastRelease.summary || ""}`
              : "No release log yet";
            return `<div class="version-card ${st === "drift" ? "is-drift" : ""}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <strong>${escHtml(info.displayName || name)}</strong>
                <span class="status-badge ${escHtml(st)}">${escHtml(st.replace("_", " "))}</span>
              </div>
              <div class="muted" style="font-size:0.78rem;">
                Catalog: <code>${escHtml(info.catalogVersion || "-")}</code> •
                Pkg: <code>${escHtml(info.packageVersion || "-")}</code> •
                Fleet: <code>${escHtml(deployedPreview)}</code>
              </div>
              <div class="muted" style="font-size:0.76rem;">
                Releases: ${info.releaseCount || 0} • Libs: ${escHtml((info.sharedLibs || []).join(", ") || "none")}
                ${info.dirtyFilesCount ? ` • <strong style="color:#67e8f9">${info.dirtyFilesCount} dirty</strong>` : ""}
              </div>
              <div class="muted" style="font-size:0.74rem;">${escHtml(lastRel)}</div>
              ${(info.issues || []).length ? `<div style="font-size:0.75rem;color:#fcd34d;">${escHtml(info.issues.map((i) => i.detail).join(" | "))}</div>` : ""}
              <div>
                <button type="button" class="btn btn-ghost btn-sm ver-inspect" data-id="${escHtml(info.id)}">Inspect Node</button>
              </div>
            </div>`;
          })
          .join("")
      : `<p class="muted">No applications indexed yet.</p>`;

    const snaps = hist.snapshots || [];
    if (snaps.length >= 2) {
      const w = 520;
      const h = 90;
      const vals = snaps.map((s) => s.edgeCount || 0);
      const minV = Math.min(...vals);
      const maxV = Math.max(...vals, minV + 1);
      const pts = snaps
        .map((s, idx) => {
          const x = (idx / Math.max(1, snaps.length - 1)) * (w - 20) + 10;
          const y = h - 14 - (((s.edgeCount || 0) - minV) / (maxV - minV)) * (h - 28);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ");
      el.growthChartWrap.innerHTML = `<svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:640px;height:90px;display:block;">
        <polyline fill="none" stroke="#06b6d4" stroke-width="2.5" points="${pts}" />
      </svg>
      <div class="muted" style="font-size:0.75rem;">Edges trend across ${snaps.length} snapshots (min ${minV} → max ${maxV})</div>`;
    } else {
      el.growthChartWrap.innerHTML = `<div class="muted">${snaps.length} snapshot recorded — run Sync Live over time to plot growth trend.</div>`;
    }

    el.growthListWrap.innerHTML = snaps
      .slice()
      .reverse()
      .slice(0, 15)
      .map(
        (s) => `<div class="audit-row">
          <div>
            <strong>${escHtml((s.ts || "").replace("T", " ").slice(0, 19))} UTC</strong>
            <div class="muted">${s.nodeCount} nodes • ${s.edgeCount} edges (${s.inferredEdgeCount} inferred) • ${s.verifiedNodeCount} verified • drift=${s.driftCount}</div>
          </div>
          <code>${escHtml(s.fingerprint || "")}</code>
        </div>`
      )
      .join("");

    document.querySelectorAll("#tab-versions .ver-inspect").forEach((b) => {
      b.addEventListener("click", () => {
        switchTab("explorer");
        selectNode(b.dataset.id, { centerCamera: true, openSheet: true });
      });
    });
    document.querySelectorAll("#tab-versions .ver-impact").forEach((b) => {
      b.addEventListener("click", async () => {
        switchTab("explorer");
        setExplorerMode("canvas");
        selectNode(b.dataset.id, { centerCamera: true, openSheet: false });
        applyPresetFilter("neighborhood");
        await traceImpact(b.dataset.id);
      });
    });
  }

  function renderAuditView() {
    const a = state.audit;
    if (!a) return;
    const proposals = a.proposals || [];
    const contradictions = a.contradictions || [];
    el.auditSummaryGrid.innerHTML = `
      <div class="metric-card"><div class="val" style="color:var(--ok)">${a.verificationPct}%</div><div class="lbl">${a.verifiedCount}/${a.totalNodes} Verified</div></div>
      <div class="metric-card"><div class="val">${a.connectedComponents ?? "-"}</div><div class="lbl">Connected Components</div></div>
      <div class="metric-card"><div class="val" style="color:#c4b5fd">${a.inferredEdgeCount ?? 0}</div><div class="lbl">Inferred Links</div></div>
      <div class="metric-card"><div class="val" style="color:var(--warn)">${proposals.length}</div><div class="lbl">Open Questions</div></div>
      <div class="metric-card"><div class="val">${contradictions.length}</div><div class="lbl">Contradictions / Gaps</div></div>
      <div class="metric-card"><div class="val">${a.unverifiedCore.length}</div><div class="lbl">Core Unverified</div></div>
      <div class="metric-card"><div class="val">${a.hostsMissingRoom.length}</div><div class="lbl">Hosts Missing Room</div></div>
      <div class="metric-card"><div class="val">${a.overrideCounts.nodePatches + a.overrideCounts.addedEdges + a.overrideCounts.addedNodes}</div><div class="lbl">Human Curations</div></div>
    `;

    if (el.auditProposalsList) {
      el.auditProposalsList.innerHTML = proposals.length
        ? proposals
            .map(
              (p) => `<div class="proposal-card">
                <div class="proposal-head">
                  <div>
                    <span class="type-pill">${escHtml(p.priority || "medium")}</span>
                    <strong>${escHtml(p.title)}</strong>
                  </div>
                  <button class="btn btn-ghost btn-sm dismiss-proposal-btn" data-pid="${escHtml(p.id)}">Dismiss</button>
                </div>
                <div class="proposal-question">${escHtml(p.question)}</div>
                ${(p.evidence || []).length ? `<div class="muted" style="font-size:0.75rem;margin-bottom:0.4rem;">Evidence: ${escHtml(p.evidence.join(" • "))}</div>` : ""}
                <div class="proposal-options">
                  ${(p.options || [])
                    .map(
                      (opt, idx) => `<button class="btn btn-primary btn-sm accept-proposal-btn" data-pid="${escHtml(p.id)}" data-idx="${idx}" title="${escHtml(opt.description || "")}">${escHtml(opt.label)}</button>`
                    )
                    .join("")}
                </div>
              </div>`
            )
            .join("")
        : `<p class="muted">No open verification questions right now.</p>`;

      el.auditProposalsList.querySelectorAll(".accept-proposal-btn").forEach((b) => {
        b.addEventListener("click", async () => {
          try {
            await api(`api/proposals/${encodeURIComponent(b.dataset.pid)}/accept`, {
              method: "POST",
              body: { optionIndex: parseInt(b.dataset.idx, 10) || 0 },
            });
            showToast("Answer applied & graph updated");
            await loadGraph({ preserveSelection: true });
          } catch (err) {
            showToast(`Proposal error: ${err.message}`);
          }
        });
      });
      el.auditProposalsList.querySelectorAll(".dismiss-proposal-btn").forEach((b) => {
        b.addEventListener("click", async () => {
          try {
            await api(`api/proposals/${encodeURIComponent(b.dataset.pid)}/dismiss`, {
              method: "POST",
              body: {},
            });
            showToast("Question dismissed");
            await loadGraph({ preserveSelection: true });
          } catch (err) {
            showToast(`Dismiss error: ${err.message}`);
          }
        });
      });
    }

    if (el.auditContradictionsList) {
      el.auditContradictionsList.innerHTML = contradictions.length
        ? contradictions
            .map(
              (c) => `<div class="audit-row contradiction-row">
                <div>
                  <div><span class="type-pill">${escHtml(c.severity || "info")}</span> <strong>${escHtml(c.title)}</strong></div>
                  <div class="muted">${escHtml(c.detail)}</div>
                  ${c.resolutionHint ? `<div class="muted" style="color:#93c5fd;font-size:0.75rem;">${escHtml(c.resolutionHint)}</div>` : ""}
                </div>
                ${c.nodeId ? `<button class="btn btn-ghost btn-sm jump-btn" data-id="${escHtml(c.nodeId)}">Inspect</button>` : ""}
              </div>`
            )
            .join("")
        : `<p class="muted">No cross-source contradictions detected.</p>`;
    }

    el.auditUnverifiedList.innerHTML = a.unverifiedCore.length
      ? a.unverifiedCore
          .slice(0, 60)
          .map(
            (n) => `<div class="audit-row">
              <div><span class="type-pill">${n.type}</span> <strong>${n.label}</strong></div>
              <div style="display:flex;gap:0.35rem;">
                <button class="btn btn-ghost btn-sm jump-btn" data-id="${n.id}">Inspect</button>
                <button class="btn btn-verify btn-sm quick-verify" data-id="${n.id}">Verify ✓</button>
              </div>
            </div>`
          )
          .join("")
      : `<p class="muted">All core nodes are verified.</p>`;

    const roomOpts = state.nodes
      .filter((n) => n.type === "room")
      .sort((x, y) => x.label.localeCompare(y.label))
      .map((r) => `<option value="${r.attrs.roomId || r.id.replace(/^room:/, "")}">${r.label}</option>`)
      .join("");

    el.auditMissingRoomList.innerHTML = a.hostsMissingRoom.length
      ? a.hostsMissingRoom
          .map(
            (h) => `<div class="audit-row">
              <div><strong>${h.label}</strong> <span class="muted">(${h.platform || "?"})</span></div>
              <div style="display:flex;gap:0.35rem;align-items:center;">
                <select class="assign-room-sel" data-id="${h.id}"><option value="">Room...</option>${roomOpts}</select>
                <button class="btn btn-primary btn-sm assign-room-btn" data-id="${h.id}">Set</button>
              </div>
            </div>`
          )
          .join("")
      : `<p class="muted">Every host has a physical room assigned.</p>`;

    el.auditCriticalList.innerHTML = a.criticalPlugs
      .map(
        (c) => `<div class="audit-row">
          <div><strong style="color:#fca5a5">${c.label}</strong><div class="muted">${c.criticalWarning || ""}</div></div>
          <button class="btn btn-ghost btn-sm jump-btn" data-id="${c.id}">Inspect</button>
        </div>`
      )
      .join("");

    el.auditOrphanList.innerHTML = a.orphanNodes.length
      ? a.orphanNodes
          .slice(0, 30)
          .map(
            (o) => `<div class="audit-row">
              <div><span class="type-pill">${o.type}</span> ${o.label}</div>
              <button class="btn btn-ghost btn-sm jump-btn" data-id="${o.id}">Link</button>
            </div>`
          )
          .join("")
      : `<p class="muted">No orphan infrastructure/smart-home nodes.</p>`;

    document.querySelectorAll("#tab-audit .jump-btn").forEach((b) => {
      b.addEventListener("click", () => {
        switchTab("explorer");
        selectNode(b.dataset.id, { centerCamera: true, openSheet: true });
      });
    });
    document.querySelectorAll("#tab-audit .quick-verify").forEach((b) => {
      b.addEventListener("click", async () => {
        await api(`api/node/${encodeURIComponent(b.dataset.id)}`, { method: "PATCH", body: { verified: true } });
        showToast("Node marked verified");
        await loadGraph({ preserveSelection: true });
      });
    });
    document.querySelectorAll("#tab-audit .assign-room-btn").forEach((b) => {
      b.addEventListener("click", async () => {
        const sel = document.querySelector(`select.assign-room-sel[data-id="${CSS.escape(b.dataset.id)}"]`);
        if (!sel || !sel.value) return showToast("Pick a room first");
        await api(`api/node/${encodeURIComponent(b.dataset.id)}`, { method: "PATCH", body: { roomId: sel.value } });
        showToast(`Assigned room ${sel.value}`);
        await loadGraph({ preserveSelection: true });
      });
    });
  }

  function renderActionsView() {
    el.actionsListCount.textContent = state.actions.length;
    el.actionsTableWrap.innerHTML = `<div class="table-scroll"><table class="data-table">
      <thead><tr><th>ID</th><th>Title</th><th>Category</th><th>Safety</th><th>Freshness</th><th>Runs</th></tr></thead>
      <tbody>
        ${state.actions
          .map(
            (a) => `<tr>
              <td data-label="ID"><code>${a.id}</code></td>
              <td data-label="Title">${a.title}</td>
              <td data-label="Category">${a.category}</td>
              <td data-label="Safety"><span class="type-pill">${a.safetyLevel}</span></td>
              <td data-label="Freshness">${a.freshness}</td>
              <td data-label="Runs">${(a.stats && a.stats.successCount) || 0} ok / ${(a.stats && a.stats.failureCount) || 0} err</td>
            </tr>`
          )
          .join("")}
      </tbody>
    </table></div>`;
  }

  function renderDirectoryView() {
    const tf = el.dirTypeFilter.value;
    const vf = el.dirVerifyFilter.value;
    const q = (el.dirSearch.value || "").trim().toLowerCase();
    const rows = state.nodes.filter((n) => {
      if (tf && n.type !== tf) return false;
      if (vf === "verified" && !n.verified) return false;
      if (vf === "unverified" && n.verified) return false;
      if (q && !`${n.id} ${n.label} ${(n.aliases || []).join(" ")}`.toLowerCase().includes(q)) return false;
      return true;
    });
    el.dirTableBody.innerHTML = rows
      .slice(0, 300)
      .map((n) => {
        const roomOrHost = (n.attrs && (n.attrs.roomName || n.attrs.roomId || n.attrs.hostId || n.attrs.activeHost)) || "-";
        const status = n.attrs && n.attrs.online !== undefined ? (n.attrs.online ? "ONLINE" : "OFFLINE") : n.attrs && n.attrs.lanIp ? n.attrs.lanIp : "-";
        return `<tr>
          <td data-label="Type"><span class="type-pill">${n.type}</span></td>
          <td data-label="Label"><strong>${n.label}</strong></td>
          <td data-label="ID"><code>${n.id}</code></td>
          <td data-label="Room / Host">${roomOrHost}</td>
          <td data-label="Status">${status}</td>
          <td data-label="Verified">${n.verified ? "✓ Verified" : "Unverified"}</td>
          <td data-label="Actions">
            <button class="btn btn-ghost btn-sm dir-jump" data-id="${n.id}">Inspect</button>
          </td>
        </tr>`;
      })
      .join("");
    el.dirTableBody.querySelectorAll(".dir-jump").forEach((b) => {
      b.addEventListener("click", () => {
        switchTab("explorer");
        selectNode(b.dataset.id, { centerCamera: true, openSheet: true });
      });
    });
  }

  function switchTab(tabName) {
    document.querySelectorAll("#mainTabs .tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tabName));
    document.querySelectorAll("#mobileBottomNav [data-mob-tab]").forEach((b) => b.classList.toggle("active", b.dataset.mobTab === tabName));
    document.querySelectorAll(".workspace .view").forEach((v) => v.classList.toggle("active", v.id === `tab-${tabName}`));
    document.querySelectorAll(".workspace .view").forEach((v) => v.classList.toggle("hidden", v.id !== `tab-${tabName}`));
    if (el.moreSheet) el.moreSheet.classList.remove("open");
    closeInspectorSheet();
    if (tabName === "explorer") {
      if (state.viewMode === "cards") {
        renderCardNavigator();
      } else {
        requestAnimationFrame(() => {
          fitCamera();
          draw();
        });
      }
    } else if (tabName === "versions") {
      renderVersionsView();
    }
  }

  async function loadGraph({ preserveSelection = true, refit = false } = {}) {
    const data = await api("api/graph");
    state.version = data.version || state.version || "1.0.0";
    state.nodes = data.nodes || [];
    state.nodesById = new Map(state.nodes.map((n) => [n.id, n]));
    state.edges = data.edges || [];
    state.actions = data.actions || [];
    state.audit = data.audit || null;
    state.summary = data.summary || null;
    state.versionControl = data.versionControl || null;
    state.history = data.history || null;
    state.nodeTypes = data.nodeTypes || [];
    state.edgeTypes = data.edgeTypes || [];

    updateHeaderStats();
    populateSelectOptions();
    renderTypeChips();
    layoutVisibleNodes();
    if (refit || state.positions.size === 0) fitCamera();
    draw();
    setExplorerMode(state.viewMode);
    renderVersionsView();
    renderAuditView();
    renderActionsView();
    renderDirectoryView();
    if (preserveSelection && state.selectedId && state.nodesById.has(state.selectedId)) {
      selectNode(state.selectedId);
    }
  }

  // Event bindings
  document.querySelectorAll("#mainTabs .tab").forEach((t) => {
    t.addEventListener("click", () => switchTab(t.dataset.tab));
  });
  document.querySelectorAll("#mobileBottomNav [data-mob-tab]").forEach((b) => {
    b.addEventListener("click", () => switchTab(b.dataset.mobTab));
  });
  document.getElementById("mobTabMore")?.addEventListener("click", () => {
    if (el.moreSheet) el.moreSheet.classList.add("open");
  });
  document.getElementById("btnCloseMoreSheet")?.addEventListener("click", () => {
    if (el.moreSheet) el.moreSheet.classList.remove("open");
  });
  el.moreSheet?.addEventListener("click", (ev) => {
    if (ev.target === el.moreSheet) el.moreSheet.classList.remove("open");
  });
  document.getElementById("sheetSyncBtn")?.addEventListener("click", () => {
    if (el.moreSheet) el.moreSheet.classList.remove("open");
    el.btnSync.click();
  });
  document.getElementById("sheetAddNodeBtn")?.addEventListener("click", () => {
    if (el.moreSheet) el.moreSheet.classList.remove("open");
    el.addNodeDialog.showModal();
  });
  document.getElementById("sheetDirectoryBtn")?.addEventListener("click", () => {
    switchTab("directory");
  });
  el.btnModeCards?.addEventListener("click", () => setExplorerMode("cards"));
  el.btnModeCanvas?.addEventListener("click", () => setExplorerMode("canvas"));
  el.btnMobSearch?.addEventListener("click", () => {
    if (!el.searchWrap) return;
    const open = el.searchWrap.classList.toggle("mob-search-open");
    if (open) setTimeout(() => el.globalSearch.focus(), 40);
  });
  el.btnMobOpenInspector?.addEventListener("click", openInspectorSheet);
  el.btnCloseInspectorMobile?.addEventListener("click", closeInspectorSheet);
  el.inspectorBackdrop?.addEventListener("click", closeInspectorSheet);

  document.querySelectorAll("[data-jump]").forEach((b) => {
    b.addEventListener("click", () => selectNode(b.dataset.jump, { centerCamera: true, openSheet: true }));
  });

  el.presetSelect.addEventListener("change", () => applyPresetFilter(el.presetSelect.value));
  el.hopDepthSelect.addEventListener("change", () => {
    state.hopDepth = parseInt(el.hopDepthSelect.value, 10) || 1;
    layoutVisibleNodes();
    fitCamera();
    draw();
  });

  document.getElementById("btnZoomIn").addEventListener("click", () => { state.cam.scale = Math.min(3, state.cam.scale * 1.2); draw(); });
  document.getElementById("btnZoomOut").addEventListener("click", () => { state.cam.scale = Math.max(0.2, state.cam.scale / 1.2); draw(); });
  document.getElementById("btnFit").addEventListener("click", () => { fitCamera(); draw(); });
  document.getElementById("btnRelayout").addEventListener("click", () => { state.positions.clear(); layoutVisibleNodes(); fitCamera(); draw(); });
  el.btnClearImpact.addEventListener("click", clearImpact);
  el.btnCloseImpactBox.addEventListener("click", clearImpact);

  el.btnSync.addEventListener("click", async () => {
    el.btnSync.disabled = true;
    el.btnSync.textContent = "Syncing...";
    try {
      await api("api/sync", { method: "POST", body: { live: true } });
      await loadGraph({ preserveSelection: true });
      showToast("Live Knowledge Graph synced");
    } catch (err) {
      showToast(`Sync failed: ${err.message}`);
    } finally {
      el.btnSync.disabled = false;
      el.btnSync.textContent = "Sync Live";
    }
  });

  // Search
  el.globalSearch.addEventListener("input", () => {
    const q = el.globalSearch.value.trim().toLowerCase();
    if (!q) {
      el.searchResults.classList.add("hidden");
      return;
    }
    const matches = state.nodes
      .filter((n) => `${n.label} ${n.id} ${(n.aliases || []).join(" ")}`.toLowerCase().includes(q))
      .slice(0, 15);
    el.searchResults.innerHTML = matches.length
      ? matches
          .map(
            (n) => `<div class="search-item" data-id="${n.id}">
              <span><strong>${n.label}</strong> <small class="muted">(${n.id})</small></span>
              <span class="type-pill">${n.type}</span>
            </div>`
          )
          .join("")
      : `<div class="search-item muted">No matching nodes</div>`;
    el.searchResults.classList.remove("hidden");
    el.searchResults.querySelectorAll("[data-id]").forEach((row) => {
      row.addEventListener("click", () => {
        el.searchResults.classList.add("hidden");
        if (el.searchWrap) el.searchWrap.classList.remove("mob-search-open");
        switchTab("explorer");
        selectNode(row.dataset.id, { centerCamera: true, openSheet: true });
      });
    });
  });

  // Canvas interactions (Pointer Events + 2-finger Pinch-to-Zoom)
  const activePointers = new Map();
  let pinchState = null;

  function findNodeAtScreenWithRadius(sx, sy, radiusPx = 20) {
    const wPos = screenToWorld(sx, sy);
    const { nodes } = getVisibleSubgraph();
    const hitR = radiusPx / Math.max(0.35, state.cam.scale);
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      const p = state.positions.get(n.id);
      if (!p) continue;
      const dx = wPos.x - p.x;
      const dy = wPos.y - p.y;
      if (dx * dx + dy * dy <= hitR * hitR) return n;
    }
    return null;
  }

  el.canvas.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    el.canvas.setPointerCapture?.(ev.pointerId);
    const rect = el.canvas.getBoundingClientRect();
    const sx = ev.clientX - rect.left;
    const sy = ev.clientY - rect.top;
    activePointers.set(ev.pointerId, { x: sx, y: sy, type: ev.pointerType });

    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      pinchState = {
        dist,
        scale: state.cam.scale,
        worldMid: screenToWorld(midX, midY),
      };
      state.drag.mode = "pinch";
      state.drag.moved = true;
      return;
    }

    const hitRadius = ev.pointerType === "touch" ? 30 : 20;
    const hit = findNodeAtScreenWithRadius(sx, sy, hitRadius);
    state.drag = {
      mode: hit ? "node" : "pan",
      nodeId: hit ? hit.id : null,
      startX: sx,
      startY: sy,
      camX: state.cam.x,
      camY: state.cam.y,
      moved: false,
    };
  });

  el.canvas.addEventListener("pointermove", (ev) => {
    const rect = el.canvas.getBoundingClientRect();
    const sx = ev.clientX - rect.left;
    const sy = ev.clientY - rect.top;
    if (activePointers.has(ev.pointerId)) {
      activePointers.set(ev.pointerId, { x: sx, y: sy, type: ev.pointerType });
    }

    if (activePointers.size === 2 && pinchState) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const nextScale = Math.max(0.2, Math.min(3.5, pinchState.scale * (dist / pinchState.dist)));
      state.cam.scale = nextScale;
      state.cam.x = midX - pinchState.worldMid.x * nextScale;
      state.cam.y = midY - pinchState.worldMid.y * nextScale;
      draw();
      return;
    }

    if (state.drag.mode === "pan") {
      if (Math.abs(sx - state.drag.startX) > 4 || Math.abs(sy - state.drag.startY) > 4) state.drag.moved = true;
      state.cam.x = state.drag.camX + (sx - state.drag.startX);
      state.cam.y = state.drag.camY + (sy - state.drag.startY);
      draw();
      return;
    }
    if (state.drag.mode === "node" && state.drag.nodeId) {
      if (Math.abs(sx - state.drag.startX) > 5 || Math.abs(sy - state.drag.startY) > 5) state.drag.moved = true;
      const wp = screenToWorld(sx, sy);
      state.positions.set(state.drag.nodeId, { x: wp.x, y: wp.y });
      draw();
      return;
    }
    if (ev.pointerType === "mouse") {
      const hit = findNodeAtScreen(sx, sy);
      state.hoverId = hit ? hit.id : null;
      if (hit) {
        el.tooltip.innerHTML = `<strong>${escHtml(hit.label)}</strong><br><span class="muted">${escHtml(hit.type)} • ${escHtml(hit.id)}</span>`;
        el.tooltip.style.left = `${Math.min(sx + 14, el.canvas.clientWidth - 220)}px`;
        el.tooltip.style.top = `${Math.max(8, sy - 10)}px`;
        el.tooltip.classList.remove("hidden");
      } else {
        el.tooltip.classList.add("hidden");
      }
      draw();
    }
  });

  function handlePointerEnd(ev) {
    activePointers.delete(ev.pointerId);
    if (activePointers.size < 2) pinchState = null;
    if (state.drag.mode === "node" && !state.drag.moved && state.drag.nodeId) {
      selectNode(state.drag.nodeId, { openSheet: ev.pointerType !== "mouse" });
    }
    if (activePointers.size === 0) state.drag.mode = null;
  }

  el.canvas.addEventListener("pointerup", handlePointerEnd);
  el.canvas.addEventListener("pointercancel", handlePointerEnd);

  el.canvas.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      const rect = el.canvas.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      const before = screenToWorld(sx, sy);
      const factor = ev.deltaY < 0 ? 1.12 : 0.89;
      state.cam.scale = Math.max(0.2, Math.min(3.5, state.cam.scale * factor));
      state.cam.x = sx - before.x * state.cam.scale;
      state.cam.y = sy - before.y * state.cam.scale;
      draw();
    },
    { passive: false }
  );

  // Inspector actions
  el.btnToggleVerify.addEventListener("click", async () => {
    if (!state.selectedId) return;
    const node = state.nodesById.get(state.selectedId);
    await api(`api/node/${encodeURIComponent(state.selectedId)}`, {
      method: "PATCH",
      body: { verified: !(node && node.verified) },
    });
    showToast(node && node.verified ? "Verification cleared" : "Node verified");
    await loadGraph({ preserveSelection: true });
  });

  el.btnFocusNeighborhood.addEventListener("click", () => {
    if (!state.selectedId) return;
    closeInspectorSheet();
    applyPresetFilter("neighborhood");
  });

  el.btnTraceImpact.addEventListener("click", () => {
    if (state.selectedId) traceImpact(state.selectedId);
  });

  el.nodeEditForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!state.selectedId) return;
    try {
      await api(`api/node/${encodeURIComponent(state.selectedId)}`, {
        method: "PATCH",
        body: {
          label: el.editLabel.value,
          roomId: el.editRoom.value || null,
          aliases: el.editAliases.value,
          notes: el.editNotes.value,
          criticalWarning: el.editCritical.value || null,
        },
      });
      el.saveFeedback.textContent = "Saved ✓";
      await loadGraph({ preserveSelection: true });
    } catch (err) {
      showToast(`Save error: ${err.message}`);
    }
  });

  el.addEdgeForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!state.selectedId || !el.newEdgeTarget.value.trim()) return;
    try {
      await api("api/edge", {
        method: "POST",
        body: {
          from: state.selectedId,
          to: el.newEdgeTarget.value.trim(),
          type: el.newEdgeType.value,
        },
      });
      el.newEdgeTarget.value = "";
      showToast("Relationship linked");
      await loadGraph({ preserveSelection: true });
    } catch (err) {
      showToast(`Link error: ${err.message}`);
    }
  });

  // Add custom node modal
  document.getElementById("btnAddNodeOpen").addEventListener("click", () => el.addNodeDialog.showModal());
  document.getElementById("btnCancelAddNode").addEventListener("click", () => el.addNodeDialog.close());
  el.addNodeForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      const created = await api("api/node", {
        method: "POST",
        body: {
          id: document.getElementById("newNodeId").value.trim(),
          type: document.getElementById("newNodeType").value,
          label: document.getElementById("newNodeLabel").value.trim(),
          roomId: document.getElementById("newNodeRoom").value || null,
          notes: document.getElementById("newNodeNotes").value,
          verified: true,
        },
      });
      el.addNodeDialog.close();
      await loadGraph({ preserveSelection: false });
      selectNode(created.node.id, { centerCamera: true });
      showToast("Custom node created");
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  });

  // Intent tester & learned action recorder
  async function testIntent(intentText) {
    if (!intentText) return;
    const out = await api("api/resolve", { method: "POST", body: { intent: intentText } });
    el.intentOutput.textContent = JSON.stringify(out.resolution, null, 2);
    el.intentOutput.classList.remove("hidden");
  }

  el.btnResolveIntent.addEventListener("click", () => testIntent(el.intentInput.value.trim()));
  document.querySelectorAll(".intent-sample").forEach((b) => {
    b.addEventListener("click", () => {
      el.intentInput.value = b.textContent;
      testIntent(b.textContent);
    });
  });

  el.btnToggleNewAction.addEventListener("click", () => el.newActionForm.classList.toggle("hidden"));
  el.newActionForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      const toolArgs = JSON.parse(document.getElementById("actArgs").value || "{}");
      await api("api/action", {
        method: "POST",
        body: {
          id: document.getElementById("actId").value.trim(),
          title: document.getElementById("actTitle").value.trim(),
          aliases: document.getElementById("actAliases").value.split(",").map((x) => x.trim()).filter(Boolean),
          keywords: document.getElementById("actAliases").value.split(/[\s,]+/).filter(Boolean),
          steps: [{ kind: "mcp_tool", tool: document.getElementById("actTool").value.trim(), args: toolArgs }],
        },
      });
      el.newActionForm.classList.add("hidden");
      showToast("Learned action saved");
      await loadGraph({ preserveSelection: true });
    } catch (err) {
      showToast(`Action error: ${err.message}`);
    }
  });

  el.dirTypeFilter.addEventListener("change", renderDirectoryView);
  el.dirVerifyFilter.addEventListener("change", renderDirectoryView);
  el.dirSearch.addEventListener("input", renderDirectoryView);

  window.addEventListener("resize", draw);

  loadGraph({ refit: true }).catch((err) => showToast(`Load error: ${err.message}`));
})();
