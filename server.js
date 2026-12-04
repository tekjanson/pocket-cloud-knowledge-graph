"use strict";

const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { loadShared } = require("./lib/shared-loader");

const kg = loadShared("knowledge-graph");
const eventBus = loadShared("event-bus");
const appKit = loadShared("app-kit");

const PUBLIC_DIR = path.join(__dirname, "public");
const PKG_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8")).version || "1.0.0";
  } catch {
    return "1.0.0";
  }
})();

const normalizeBasePath = appKit.normalizeBasePath;
const stripBasePath = appKit.stripBasePath;
const sendJson = (res, statusCode, payload) => appKit.sendJson(res, statusCode, payload);

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error("Body too large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      if (!raw.length) return resolve({});
      try {
        resolve(JSON.parse(raw.toString("utf8")));
      } catch {
        reject(Object.assign(new Error("Invalid JSON body"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function timingSafeMatch(a, b) {
  const ha = crypto.createHash("sha256").update(String(a || "")).digest();
  const hb = crypto.createHash("sha256").update(String(b || "")).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function fetchJsonNode(urlStr, { method = "GET", headers = {}, body = null, timeoutMs = 4500 } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(urlStr);
    } catch (err) {
      return reject(err);
    }
    const payload = body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { Accept: "application/json", ...headers };
    if (payload !== null) {
      reqHeaders["Content-Type"] = "application/json";
      reqHeaders["Content-Length"] = Buffer.byteLength(payload);
    }
    const req = http.request(
      u,
      { method, headers: reqHeaders, timeout: timeoutMs },
      (res) => {
        let raw = "";
        res.on("data", (c) => (raw += c));
        res.on("end", () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`HTTP ${res.statusCode}`));
          }
          try {
            resolve(JSON.parse(raw));
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error(`Timeout after ${timeoutMs}ms`)));
    req.on("error", reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function createKnowledgeGraphApp(opts = {}) {
  const port = opts.port !== undefined ? opts.port : parseInt(process.env.PORT || "3300", 10) || 3300;
  const basePath = normalizeBasePath(opts.basePath !== undefined ? opts.basePath : process.env.BASE_PATH || "/knowledge-graph");
  const nodeId = opts.nodeId || process.env.NODE_ID || os.hostname().replace(/\.local$/i, "");
  const dataDir = opts.dataDir || process.env.DATA_DIR || path.join(os.homedir(), ".cluster", "knowledge-graph-app");
  const graphPath = opts.graphPath || path.join(dataDir, "knowledge-graph.json");
  const repoRoot = opts.repoRoot || path.resolve(__dirname, "..", "..");

  const clusterAgentUrl = opts.clusterAgentUrl || process.env.CLUSTER_AGENT_URL || "http://127.0.0.1:8080";
  const homeHubUrl = opts.homeHubUrl || process.env.HOME_HUB_URL || "http://127.0.0.1:3100/home-hub";
  const mqttProfilerUrl = opts.mqttProfilerUrl || process.env.MQTT_PROFILER_URL || "http://127.0.0.1:3200/mqtt-profiler";
  const discCasterUrl = opts.discCasterUrl || process.env.DISC_CASTER_URL || "http://127.0.0.1:8095/disc-caster";
  const gameCasterUrl = opts.gameCasterUrl || process.env.GAME_CASTER_URL || "http://127.0.0.1:3400/game-caster";
  const cadStudioUrl = opts.cadStudioUrl || process.env.CAD_STUDIO_URL || "http://127.0.0.1:3500/cad-studio";
  const soundCasterUrl = opts.soundCasterUrl || process.env.SOUND_CASTER_URL || "http://127.0.0.1:3600/sound-caster";
  const nodeRedUrl = opts.nodeRedUrl || process.env.NODERED_URL || "http://127.0.0.1:1880";

  const store = new kg.KnowledgeGraphStore({ filePath: graphPath });
  store.load();

  const disableMqtt = Boolean(opts.disableMqtt || process.env.DISABLE_MQTT === "1");
  const bus = disableMqtt
    ? null
    : opts.bus ||
      eventBus.createBusClient({
        app: "knowledge-graph",
        instanceId: nodeId,
        nodeId,
        version: PKG_VERSION,
        url: `http://127.0.0.1:${port}${basePath}/`,
        capabilities: ["graph", "audit", "curation", "action-resolver"],
        primaryHost: process.env.MQTT_HOST || undefined,
        fallbackHost: process.env.MQTT_FALLBACK_HOST || undefined,
        port: parseInt(process.env.MQTT_PORT || "1883", 10) || 1883,
        clusterAgentUrl,
        clusterToken: process.env.CLUSTER_TOKEN || "",
        autoDiscover: opts.autoDiscover !== false,
      });

  let syncInFlight = null;
  let periodicTimer = null;

  async function runSync(syncOverrides = {}) {
    if (syncInFlight) return syncInFlight;
    syncInFlight = (async () => {
      try {
        return await kg.syncKnowledgeGraph({
          store,
          repoRoot,
          live: true,
          clusterAgentUrl,
          homeHubUrl,
          discCasterUrl,
          soundCasterUrl,
          mqttProfilerUrl,
          gameCasterUrl,
          cadStudioUrl,
          nodeRedUrl,
          ...syncOverrides,
        });
      } finally {
        syncInFlight = null;
      }
    })();
    return syncInFlight;
  }

  async function replicateOverridesToPeers() {
    if (opts.skipReplication) return { replicated: 0 };
    const token = (process.env.CLUSTER_TOKEN || "").trim();
    if (!token) return { replicated: 0, skipped: "missing CLUSTER_TOKEN" };
    try {
      const ov = await fetchJsonNode(`${clusterAgentUrl.replace(/\/+$/, "")}/api/cluster/overview`, { timeoutMs: 3000 });
      const peers = [];
      for (const n of ov.nodes || []) {
        if (!n.online || n.nodeId === nodeId) continue;
        const s = n.status || {};
        const hasApp = (s.hostedApps || []).some((a) => a.name === "knowledge-graph" && (a.state === "run" || a.running));
        if (!hasApp) continue;
        const ip = s.lanIp || s.tailscaleIp;
        if (ip) peers.push(`http://${ip}:${port}${basePath}/api/overrides/sync`);
      }
      let okCount = 0;
      await Promise.all(
        peers.map(async (url) => {
          try {
            await fetchJsonNode(url, {
              method: "POST",
              headers: { "X-Cluster-Token": token },
              body: { overrides: store.state.overrides },
              timeoutMs: 3000,
            });
            okCount += 1;
          } catch {}
        })
      );
      return { replicated: okCount, totalPeers: peers.length };
    } catch {
      return { replicated: 0 };
    }
  }

  function buildGraphPayload() {
    store.ensureLoaded();
    return {
      ok: true,
      version: PKG_VERSION,
      nodeId,
      summary: store.summary(),
      nodes: Object.values(store.state.nodes || {}),
      edges: store.state.edges || [],
      actions: store.listActions(),
      inferences: store.state.inferences || {},
      versionControl: store.getVersionReport(),
      history: store.getGrowthHistory(40),
      overrides: store.state.overrides || {},
      audit: store.buildAuditReport(),
      nodeTypes: kg.NODE_TYPES,
      edgeTypes: kg.EDGE_TYPES,
    };
  }

  function serveStatic(relPath, res, req) {
    if (String(relPath || "").startsWith("/shared-ui/")) {
      return appKit.serveSharedUiAsset(__dirname, relPath.slice("/shared-ui/".length), res, req);
    }
    return appKit.serveStaticFile(PUBLIC_DIR, relPath === "/" || !relPath ? "index.html" : relPath, res, {
      req,
      cacheControl: "no-cache",
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url || "/", `http://127.0.0.1:${port}`);
      if (basePath && u.pathname === "/") {
        res.writeHead(302, { Location: `${basePath}/` });
        return res.end();
      }
      if (basePath && u.pathname === basePath) {
        res.writeHead(302, { Location: `${basePath}/` });
        return res.end();
      }

      const p = stripBasePath(u.pathname, basePath);

      if (p === "/api/health" && req.method === "GET") {
        return sendJson(res, 200, {
          ok: true,
          app: "knowledge-graph",
          version: PKG_VERSION,
          nodeId,
          summary: store.summary(),
          mqtt: bus ? bus.getSnapshot() : { connected: false, disabled: true },
        });
      }

      if (p === "/api/graph" && req.method === "GET") {
        return sendJson(res, 200, buildGraphPayload());
      }

      if (p === "/api/audit" && req.method === "GET") {
        return sendJson(res, 200, {
          ok: true,
          audit: store.buildAuditReport(),
          summary: store.summary(),
          inferences: store.state.inferences || {},
        });
      }

      if (p === "/api/versions" && req.method === "GET") {
        return sendJson(res, 200, {
          ok: true,
          versionControl: store.getVersionReport(),
          history: store.getGrowthHistory(40),
          summary: store.summary(),
        });
      }

      if (p.startsWith("/api/proposals/") && p.endsWith("/accept") && req.method === "POST") {
        const proposalId = decodeURIComponent(p.slice("/api/proposals/".length, -"/accept".length));
        const body = await readJsonBody(req).catch(() => ({}));
        const out = store.acceptProposal(proposalId, body.optionIndex || 0);
        const rep = await replicateOverridesToPeers();
        return sendJson(res, 200, {
          ...out,
          summary: store.summary(),
          audit: store.buildAuditReport(),
          inferences: store.state.inferences || {},
          replication: rep,
        });
      }

      if (p.startsWith("/api/proposals/") && p.endsWith("/dismiss") && req.method === "POST") {
        const proposalId = decodeURIComponent(p.slice("/api/proposals/".length, -"/dismiss".length));
        const out = store.dismissProposal(proposalId);
        const rep = await replicateOverridesToPeers();
        return sendJson(res, 200, {
          ...out,
          summary: store.summary(),
          audit: store.buildAuditReport(),
          inferences: store.state.inferences || {},
          replication: rep,
        });
      }

      if (p === "/api/export" && req.method === "GET") {
        store.ensureLoaded();
        const body = JSON.stringify(store.state, null, 2) + "\n";
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": 'attachment; filename="pocket-cloud-knowledge-graph.json"',
          "Cache-Control": "no-store",
        });
        return res.end(body);
      }

      if (p.startsWith("/api/node/") && req.method === "GET") {
        const id = decodeURIComponent(p.slice("/api/node/".length));
        const resolvedId = store.resolveNodeId(id) || id;
        const node = store.getNode(resolvedId);
        if (!node) return sendJson(res, 404, { ok: false, error: `Unknown node '${id}'` });
        const depth = Math.min(Math.max(parseInt(u.searchParams.get("depth") || "1", 10) || 1, 1), 3);
        return sendJson(res, 200, {
          ok: true,
          node,
          neighborhood: store.neighbors(resolvedId, { depth }),
          impact: store.impactAnalysis(resolvedId, { maxDepth: 4 }),
        });
      }

      if (p.startsWith("/api/node/") && req.method === "PATCH") {
        const id = decodeURIComponent(p.slice("/api/node/".length));
        const body = await readJsonBody(req);
        const updated = store.patchNodeOverride(id, body);
        const rep = await replicateOverridesToPeers();
        return sendJson(res, 200, {
          ok: true,
          node: updated,
          summary: store.summary(),
          audit: store.buildAuditReport(),
          replication: rep,
        });
      }

      if (p === "/api/node" && req.method === "POST") {
        const body = await readJsonBody(req);
        const created = store.addCustomNode(body);
        const rep = await replicateOverridesToPeers();
        return sendJson(res, 201, {
          ok: true,
          node: created,
          summary: store.summary(),
          audit: store.buildAuditReport(),
          replication: rep,
        });
      }

      if (p === "/api/edge" && req.method === "POST") {
        const body = await readJsonBody(req);
        const edge = store.addCustomEdge(body);
        const rep = await replicateOverridesToPeers();
        return sendJson(res, 201, {
          ok: true,
          edge,
          summary: store.summary(),
          audit: store.buildAuditReport(),
          replication: rep,
        });
      }

      if (p === "/api/edge" && req.method === "DELETE") {
        const body = await readJsonBody(req).catch(() => ({}));
        const edgeId = u.searchParams.get("id") || body.edgeId;
        const out = store.removeEdgeOverride(edgeId);
        const rep = await replicateOverridesToPeers();
        return sendJson(res, 200, {
          ...out,
          summary: store.summary(),
          audit: store.buildAuditReport(),
          replication: rep,
        });
      }

      if (p === "/api/sync" && req.method === "POST") {
        const body = await readJsonBody(req).catch(() => ({}));
        const out = await runSync(body.live === false ? { live: false } : {});
        return sendJson(res, 200, {
          ...out,
          audit: store.buildAuditReport(),
        });
      }

      if (p === "/api/resolve" && req.method === "POST") {
        const body = await readJsonBody(req);
        const resolution = store.resolveAction(body.actionId || body.intent || "", body.params || {});
        return sendJson(res, 200, { ok: true, resolution });
      }

      if (p === "/api/action" && req.method === "POST") {
        const body = await readJsonBody(req);
        const action = store.recordAction(body);
        return sendJson(res, 201, { ok: true, action, actions: store.listActions() });
      }

      if (p === "/api/overrides/sync" && req.method === "POST") {
        const expected = (process.env.CLUSTER_TOKEN || "").trim();
        const provided = String(req.headers["x-cluster-token"] || "").trim();
        if (expected && (!provided || !timingSafeMatch(provided, expected))) {
          return sendJson(res, 401, { ok: false, error: "Unauthorized override sync" });
        }
        const body = await readJsonBody(req);
        store.mergeOverrides(body.overrides || {});
        return sendJson(res, 200, { ok: true, nodeId, summary: store.summary() });
      }

      if (req.method === "GET" || req.method === "HEAD") {
        return serveStatic(p, res, req);
      }

      return sendJson(res, 404, { ok: false, error: `Not found: ${req.method} ${p}` });
    } catch (err) {
      const code = err.statusCode || 500;
      return sendJson(res, code, { ok: false, error: err.message || "Internal error" });
    }
  });

  function start() {
    if (bus && typeof bus.start === "function" && !opts.bus) {
      bus.start();
    }
    if (opts.autoSync !== false) {
      runSync().catch(() => {});
      periodicTimer = setInterval(() => {
        runSync().catch(() => {});
      }, 5 * 60 * 1000);
      if (typeof periodicTimer.unref === "function") periodicTimer.unref();
    }
    return new Promise((resolve) => {
      server.listen(port, "0.0.0.0", () => {
        const addr = server.address();
        console.log(`[knowledge-graph] listening on http://0.0.0.0:${addr.port}${basePath}/ (node=${nodeId})`);
        resolve(addr);
      });
    });
  }

  function stop() {
    if (periodicTimer) {
      clearInterval(periodicTimer);
      periodicTimer = null;
    }
    if (bus && !opts.bus) bus.stop();
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return {
    server,
    start,
    stop,
    store,
    runSync,
    buildGraphPayload,
  };
}

if (require.main === module) {
  const app = createKnowledgeGraphApp();
  app.start().catch((err) => {
    console.error("[knowledge-graph] fatal:", err);
    process.exit(1);
  });
}

module.exports = {
  createKnowledgeGraphApp,
};
