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
  const discourseStore = kg.standards.createDiscourseStore(
    opts.discourseDbPath || process.env.POCKET_CLOUD_DISCOURSE_DB || null
  );
  const codeStore = kg.standards.createCodeStore(
    opts.codeDbPath || process.env.POCKET_CLOUD_CODE_DB || null
  );
  const benchmarkPath =
    opts.benchmarkPath ||
    process.env.POCKET_CLOUD_GUMBRIDGE_BENCH ||
    path.join(os.homedir(), ".cluster", "data", "knowledge-graph", "gumbridge-benchmark.json");
  const vectorStore = kg.standards.semantic.createVectorStore(
    graphPath.replace(/\.json$/i, "") + ".vectors.json",
    { sqliteStore: store._sqliteStore || null }
  );
  const localAi =
    opts.localAi !== undefined
      ? opts.localAi
      : appKit.createLocalAiClient({
          ollamaUrl: opts.ollamaUrl || process.env.LOCAL_AI_URL || undefined,
        });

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
  const overlayPath = path.join(dataDir, "workstation-overlay.json");

  function applyWorkstationOverlay() {
    try {
      if (!fs.existsSync(overlayPath)) return { appliedNodes: 0, appliedEdges: 0 };
      const ov = JSON.parse(fs.readFileSync(overlayPath, "utf8"));
      let appliedNodes = 0;
      let appliedEdges = 0;
      for (const n of Array.isArray(ov.nodes) ? ov.nodes : []) {
        if (!n || !n.id || !n.type) continue;
        if (store.getNode(n.id)) continue;
        store.upsertNode(n);
        appliedNodes += 1;
      }
      for (const e of Array.isArray(ov.edges) ? ov.edges : []) {
        if (!e || !e.from || !e.to || !e.type) continue;
        store.upsertEdge(e);
        appliedEdges += 1;
      }
      if (appliedNodes > 0 || appliedEdges > 0) store.save();
      return { appliedNodes, appliedEdges };
    } catch {
      return { appliedNodes: 0, appliedEdges: 0 };
    }
  }

  async function runSync(syncOverrides = {}) {
    if (syncInFlight) return syncInFlight;
    syncInFlight = (async () => {
      try {
        const res = await kg.syncKnowledgeGraph({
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
        applyWorkstationOverlay();
        return res;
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

  function readBenchmarkReport() {
    try {
      if (benchmarkPath && fs.existsSync(benchmarkPath)) {
        return JSON.parse(fs.readFileSync(benchmarkPath, "utf8"));
      }
    } catch {}
    return null;
  }

  function buildGraphPayload() {
    store.ensureLoaded();
    return {
      ok: true,
      version: PKG_VERSION,
      nodeId,
      summary: store.summary(),
      storage: store.getStorageStats(),
      discourse: discourseStore.getStats(),
      code: codeStore.getStats(),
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
      gumbridgeSubtypes: kg.GUMBRIDGE_SUBTYPES,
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
          storage: store.getStorageStats(),
          discourse: discourseStore.getStats(),
          code: codeStore.getStats(),
          mqtt: bus ? bus.getSnapshot() : { connected: false, disabled: true },
        });
      }

      if (p === "/api/discourse" && req.method === "GET") {
        const genre = u.searchParams.get("genre") || null;
        const sourceKind = u.searchParams.get("sourceKind") || null;
        const limit = Math.min(Math.max(parseInt(u.searchParams.get("limit") || "100", 10) || 100, 1), 300);
        return sendJson(res, 200, {
          ok: true,
          stats: discourseStore.getStats(),
          taxonomy: kg.standards.gumbridge.GUMBRIDGE_TAXONOMY,
          negativeRules: kg.standards.gumbridge.GUMBRIDGE_NEGATIVE_RULES,
          docs: discourseStore.listDocs({ genre, sourceKind, limit }),
          federation: discourseStore.federatedJoinWithCore(store.dbPath, { limit: 60 }),
          benchmark: readBenchmarkReport(),
          storage: store.getStorageStats(),
        });
      }

      if (p === "/api/discourse/subgraphs" && req.method === "GET") {
        return sendJson(res, 200, {
          ok: true,
          subgraphs: typeof discourseStore.listSubgraphs === "function" ? discourseStore.listSubgraphs() : [],
          stats: discourseStore.getStats(),
        });
      }

      if (p === "/api/capabilities" && req.method === "GET") {
        const sq = store._sqliteStore;
        const recs = sq && typeof sq.listCapabilitySummaries === "function" ? sq.listCapabilitySummaries() : [];
        const cards = recs.map((r) => r.capabilityCard).filter(Boolean);
        return sendJson(res, 200, {
          ok: true,
          count: cards.length,
          cards,
          atlas: kg.standards.capabilitySummarizer.buildCapabilityAtlas(cards),
        });
      }

      if (p === "/api/capabilities/build" && req.method === "POST") {
        const body = await readJsonBody(req);
        const out = await kg.standards.capabilitySummarizer.buildAllCapabilityCards({
          store,
          codeStore: codeStore.isAvailable() ? codeStore : null,
          discourseStore: discourseStore.isAvailable() ? discourseStore : null,
          repoRoot: path.resolve(__dirname, "..", ".."),
          mode: body.mode || "deterministic",
          force: Boolean(body.force),
          includeIntegrations: body.includeIntegrations !== false,
          persist: true,
        });
        return sendJson(res, 200, {
          ok: out.ok,
          built: out.built,
          cached: out.cached,
          total: out.total,
          cards: out.cards,
          atlas: out.atlas,
        });
      }

      if (p === "/api/combos" && req.method === "GET") {
        const sq = store._sqliteStore;
        const status = u.searchParams.get("status") || null;
        const ownerId = u.searchParams.get("owner") || null;
        const limit = Math.min(Math.max(parseInt(u.searchParams.get("limit") || "50", 10) || 50, 1), 200);
        const proposals = sq && typeof sq.listBridgeProposals === "function"
          ? sq.listBridgeProposals({ status, ownerId, limit })
          : [];
        return sendJson(res, 200, { ok: true, count: proposals.length, proposals });
      }

      if (p === "/api/combos/explore" && req.method === "POST") {
        const body = await readJsonBody(req);
        const sq = store._sqliteStore;
        const stored = sq && typeof sq.listCapabilitySummaries === "function" ? sq.listCapabilitySummaries() : [];
        const cards = stored.length
          ? stored.filter((r) => body.includeIntegrations || r.kind === "app" || r.kind === "shared_lib").map((r) => r.capabilityCard).filter(Boolean)
          : (await kg.standards.capabilitySummarizer.buildAllCapabilityCards({
              store,
              codeStore: codeStore.isAvailable() ? codeStore : null,
              discourseStore: discourseStore.isAvailable() ? discourseStore : null,
              repoRoot: path.resolve(__dirname, "..", ".."),
              mode: "deterministic",
              includeIntegrations: Boolean(body.includeIntegrations),
            })).cards;
        const vs = kg.standards.semantic.createVectorStore(
          store.filePath ? store.filePath.replace(/\.json$/i, "") + ".vectors.json" : null,
          { sqliteStore: sq || null }
        );
        const out = await kg.standards.bridgeExplorer.exploreBridgeCombos({
          store,
          codeStore: codeStore.isAvailable() ? codeStore : null,
          discourseStore: discourseStore.isAvailable() ? discourseStore : null,
          cards,
          vectorStore: vs,
          mode: body.mode || "deterministic",
          top: Math.min(Math.max(Number(body.top) || 20, 1), 50),
          ownerFilter: body.owner || null,
          includeExisting: Boolean(body.includeExisting),
          persist: true,
        });
        return sendJson(res, 200, out);
      }

      if (p === "/api/combos/benchmark" && req.method === "GET") {
        const sq = store._sqliteStore;
        const stored = sq && typeof sq.listCapabilitySummaries === "function" ? sq.listCapabilitySummaries() : [];
        const cards = stored.length
          ? stored.filter((r) => r.kind === "app" || r.kind === "shared_lib").map((r) => r.capabilityCard).filter(Boolean)
          : (await kg.standards.capabilitySummarizer.buildAllCapabilityCards({
              store,
              codeStore: codeStore.isAvailable() ? codeStore : null,
              discourseStore: discourseStore.isAvailable() ? discourseStore : null,
              repoRoot: path.resolve(__dirname, "..", ".."),
              mode: "deterministic",
              includeIntegrations: false,
            })).cards;
        const vs = kg.standards.semantic.createVectorStore(
          store.filePath ? store.filePath.replace(/\.json$/i, "") + ".vectors.json" : null,
          { sqliteStore: sq || null }
        );
        return sendJson(
          res,
          200,
          kg.standards.bridgeExplorer.runRetrodictionBenchmark({
            store,
            codeStore: codeStore.isAvailable() ? codeStore : null,
            discourseStore: discourseStore.isAvailable() ? discourseStore : null,
            cards,
            vectorStore: vs,
          })
        );
      }

      if (p.startsWith("/api/combos/") && p.endsWith("/feedback") && req.method === "POST") {
        const id = decodeURIComponent(p.slice("/api/combos/".length, -"/feedback".length));
        const body = await readJsonBody(req);
        const out = kg.standards.bridgeExplorer.recordComboFeedback(store, id, {
          status: body.status || "accepted",
          feedbackNote: body.note || body.feedbackNote || "",
        });
        return sendJson(res, out.ok ? 200 : 404, out);
      }

      if (p === "/api/discourse/search" && req.method === "GET") {
        const q = u.searchParams.get("q") || "";
        const limit = Math.min(Math.max(parseInt(u.searchParams.get("limit") || "20", 10) || 20, 1), 100);
        const hits = discourseStore.searchDiscourse(q, { limit });
        return sendJson(res, 200, { ok: true, query: q, count: hits.length, hits });
      }

      if (p.startsWith("/api/discourse/doc/") && req.method === "GET") {
        const rawId = decodeURIComponent(p.slice("/api/discourse/doc/".length));
        const lookupId = rawId.startsWith("discourse_doc:")
          ? (() => {
              const n = store.getNode(rawId);
              return (n && n.attrs && n.attrs.docId) || rawId.replace(/^discourse_doc:/, "");
            })()
          : rawId;
        const doc = discourseStore.getDoc(lookupId) || discourseStore.getDoc(rawId);
        if (!doc) return sendJson(res, 404, { ok: false, error: `Unknown discourse document '${rawId}'` });
        return sendJson(res, 200, {
          ok: true,
          doc,
          federation: discourseStore.federatedJoinWithCore(store.dbPath, { docId: doc.docId, limit: 10 }),
        });
      }

      if (p === "/api/discourse/extract" && req.method === "POST") {
        const body = await readJsonBody(req);
        if (!body.text || String(body.text).trim().length < 20) {
          return sendJson(res, 400, { ok: false, error: "text (>= 20 chars) is required" });
        }
        const extracted = await kg.standards.gumbridge.extractDocumentDiscourse(
          {
            docId: body.docId || null,
            title: body.title || "Ad-hoc Discourse Sample",
            text: String(body.text),
            genre: body.genre || "general",
            sourceKind: body.sourceKind || "manual",
            parentNodeId: body.parentNodeId || null,
            anchorDate: body.anchorDate || null,
          },
          { localAi, model: body.model || "qwen2.5:3b", mode: body.mode || "auto" }
        );
        discourseStore.upsertDocumentDiscourse(extracted);
        return sendJson(res, 200, { ok: true, doc: extracted, stats: discourseStore.getStats() });
      }

      if (p === "/api/discourse/sync" && req.method === "POST") {
        const expected = (process.env.CLUSTER_TOKEN || "").trim();
        const provided = String(req.headers["x-cluster-token"] || "").trim();
        if (expected && (!provided || !timingSafeMatch(provided, expected))) {
          return sendJson(res, 401, { ok: false, error: "Unauthorized discourse sync" });
        }
        const body = await readJsonBody(req, 8 * 1024 * 1024);
        const docs = Array.isArray(body.docs) ? body.docs : [];
        let syncedDocs = 0;
        for (const d of docs) {
          if (!d || !d.docId) continue;
          discourseStore.upsertDocumentDiscourse(d);
          syncedDocs += 1;
        }
        if (body.benchmark && typeof body.benchmark === "object" && benchmarkPath) {
          fs.mkdirSync(path.dirname(benchmarkPath), { recursive: true });
          fs.writeFileSync(benchmarkPath, JSON.stringify(body.benchmark, null, 2) + "\n", "utf8");
        }
        return sendJson(res, 200, {
          ok: true,
          nodeId,
          syncedDocs,
          stats: discourseStore.getStats(),
        });
      }

      if (p === "/api/code" && req.method === "GET") {
        const ownerNodeId = u.searchParams.get("owner") || null;
        const bridgeKind = u.searchParams.get("kind") || null;
        const query = u.searchParams.get("q") || null;
        const limit = Math.min(Math.max(parseInt(u.searchParams.get("limit") || "120", 10) || 120, 1), 300);
        const contractAudit = codeStore.getContractAudit();
        return sendJson(res, 200, {
          ok: true,
          stats: codeStore.getStats(),
          auditSummary: contractAudit
            ? {
                auditedAt: contractAudit.auditedAt,
                totalFindings: contractAudit.totalFindings,
                countsByKind: contractAudit.countsByKind,
              }
            : null,
          taxonomy: kg.standards.codeBridge.CODE_BRIDGE_TAXONOMY,
          files: codeStore.listFiles({ ownerNodeId, query, limit }),
          bridges: codeStore.listBridges({ bridgeKind, ownerNodeId, query, limit }),
          federation: codeStore.federatedJoinWithCore(store.dbPath, { limit: 80 }),
        });
      }

      if (p === "/api/code/audit" && req.method === "GET") {
        const forceRefresh = u.searchParams.get("refresh") === "true" || u.searchParams.get("refresh") === "1";
        let contractAudit = !forceRefresh ? codeStore.getContractAudit() : null;
        if (!contractAudit && fs.existsSync(path.join(repoRoot, "apps"))) {
          const indexed = kg.standards.codeBridge.indexCodebase({
            rootDir: repoRoot,
            discourseStore: discourseStore.isAvailable() ? discourseStore : null,
          });
          contractAudit = indexed.contractAudit || null;
          if (contractAudit) codeStore.saveContractAudit(contractAudit);
        }
        return sendJson(res, 200, {
          ok: true,
          audit: contractAudit || {
            auditedAt: null,
            totalFindings: 0,
            countsByKind: {
              "stale-doc-ref": 0,
              "orphan-route-call": 0,
              "orphan-mqtt-pub": 0,
              "unreferenced-schema-table": 0,
            },
            findings: [],
          },
        });
      }

      if (p === "/api/code/search" && req.method === "GET") {
        const q = u.searchParams.get("q") || "";
        const limit = Math.min(Math.max(parseInt(u.searchParams.get("limit") || "25", 10) || 25, 1), 100);
        const hits = codeStore.searchCode(q, { limit });
        return sendJson(res, 200, { ok: true, query: q, count: hits.length, hits });
      }

      if (p === "/api/code/file" && req.method === "GET") {
        const filePath = u.searchParams.get("path") || "";
        const detail = codeStore.getFileDetail(filePath);
        if (!detail) return sendJson(res, 404, { ok: false, error: `Unknown indexed file '${filePath}'` });
        return sendJson(res, 200, { ok: true, file: detail });
      }

      if (p === "/api/code/impact" && req.method === "GET") {
        const target = u.searchParams.get("target") || "";
        const depth = Math.min(Math.max(parseInt(u.searchParams.get("depth") || "4", 10) || 4, 1), 6);
        const limit = Math.min(Math.max(parseInt(u.searchParams.get("limit") || "100", 10) || 100, 10), 250);
        if (!target) return sendJson(res, 400, { ok: false, error: "target query param is required" });
        return sendJson(res, 200, { ok: true, ...codeStore.traceCodeImpact(target, { maxDepth: depth, limit }) });
      }

      if (p === "/api/code/index" && req.method === "POST") {
        if (!fs.existsSync(path.join(repoRoot, "apps"))) {
          return sendJson(res, 400, { ok: false, error: `Repo root '${repoRoot}' not available on this host` });
        }
        const indexed = kg.standards.codeBridge.indexCodebase({
          rootDir: repoRoot,
          discourseStore: discourseStore.isAvailable() ? discourseStore : null,
        });
        const saved = codeStore.replaceIndex(indexed);
        return sendJson(res, 200, { ok: saved.ok, durationMs: indexed.meta.durationMs, stats: saved.stats });
      }

      if (p === "/api/code/sync" && req.method === "POST") {
        const expected = (process.env.CLUSTER_TOKEN || "").trim();
        const provided = String(req.headers["x-cluster-token"] || "").trim();
        if (expected && (!provided || !timingSafeMatch(provided, expected))) {
          return sendJson(res, 401, { ok: false, error: "Unauthorized code sync" });
        }
        const body = await readJsonBody(req, 32 * 1024 * 1024);
        const saved = codeStore.importSyncBundle(body);
        return sendJson(res, 200, { ok: saved.ok, nodeId, stats: saved.stats });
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

      if (p === "/api/context-sync/status" && req.method === "GET") {
        const wcs = kg.standards.waymarkContextSync;
        return sendJson(res, 200, wcs.getContextSyncStatus());
      }

      if (p === "/api/context-sync/run" && req.method === "POST") {
        const wcs = kg.standards.waymarkContextSync;
        const body = await readJsonBody(req).catch(() => ({}));
        const dryRun = Boolean(body.dryRun);
        const status = wcs.getContextSyncStatus();
        if (!dryRun && !status.tokenPresent) {
          return sendJson(res, 503, {
            ok: false,
            error: "Waymark OAuth token not available on this host",
            oauthTokenPath: status.oauthTokenPath,
          });
        }
        store.ensureLoaded();
        const compile = (knownIds = {}) =>
          wcs.compileContextBundle({
            store,
            codeStore: codeStore && codeStore.isAvailable() ? codeStore : null,
            repoDir: repoRoot,
            privacyMax: "private",
            knownIds,
          });
        const prev = wcs.loadSyncState();
        const bundle = compile({
          folderId: prev.folderId,
          sheets: Object.fromEntries(Object.entries(prev.sheets || {}).map(([k, v]) => [k, v && v.sheetId])),
          docs: Object.fromEntries(Object.entries(prev.docs || {}).map(([k, v]) => [k, v && v.fileId])),
        });
        const out = await wcs.publishContextBundle({
          bundle,
          recompileWithIds: (ids) => compile(ids),
          dryRun,
          force: Boolean(body.force),
          includeDocs: body.includeDocs !== false,
          includeSheets: body.includeSheets !== false,
        });
        return sendJson(res, 200, out);
      }

      if (p === "/api/export" && req.method === "GET") {
        store.ensureLoaded();
        const format = u.searchParams.get("format") || "json";
        const privacyMax = u.searchParams.get("privacy") || "vault";
        const namespace = u.searchParams.get("namespace") || null;
        const includeRetired = u.searchParams.get("includeRetired") === "true" || format === "json";
        const exported = kg.standards.exportGraph(store.state, format, {
          privacyMax,
          namespace,
          includeRetired,
        });
        res.writeHead(200, {
          "Content-Type": exported.contentType,
          "Content-Disposition": `attachment; filename="pocket-cloud-knowledge-graph.${exported.extension}"`,
          "Cache-Control": "no-store",
        });
        return res.end(exported.body);
      }

      if (p === "/api/schema" && req.method === "GET") {
        return sendJson(res, 200, {
          ok: true,
          ...kg.standards.schemaRegistry.describe(),
          collectors: kg.standards.collectorRegistry.listCollectors(),
        });
      }

      if (p === "/api/embed" && req.method === "POST") {
        const body = await readJsonBody(req).catch(() => ({}));
        const out = await kg.standards.semantic.embedGraphNodes(store, localAi, {
          vectorStore,
          model: body.model || "nomic-embed-text",
          limit: body.limit || 1500,
          force: Boolean(body.force),
        });
        return sendJson(res, 200, out);
      }

      if (p === "/api/query" && req.method === "POST") {
        const body = await readJsonBody(req);
        const mode = String(body.mode || "pattern").toLowerCase();
        if (mode === "semantic" || (mode === "context" && body.useEmbeddings !== false)) {
          const result = await kg.standards.semantic.semanticContextSearch(store, body.query || "", {
            localAi: body.useEmbeddings === false ? null : localAi,
            vectorStore,
            discourseStore,
            codeStore,
            recentTurns: Array.isArray(body.recentTurns) ? body.recentTurns : [],
            privacyMax: body.privacyMax || "lan",
            namespaces: body.namespaces || null,
            tokenBudget: body.tokenBudget || 1200,
            surface: body.surface || "api",
            asOf: body.asOf || null,
          });
          const summary = store.summary();
          const overviewText = `KG: ${summary.nodeCount} nodes, ${summary.edgeCount} edges, ${summary.hostsCount} hosts (${(summary.onlineHosts || []).slice(0, 6).join(", ")}).`;
          return sendJson(res, 200, { ok: true, mode, overviewText, ...result });
        }
        if (mode === "context") {
          const result = store.compileContext({ ...body, discourseStore, codeStore });
          const summary = store.summary();
          const overviewText = `KG: ${summary.nodeCount} nodes, ${summary.edgeCount} edges, ${summary.hostsCount} hosts.`;
          return sendJson(res, 200, { ok: true, mode: "context", overviewText, ...result });
        }
        if (mode === "fts") {
          const hits = store.searchFts(body.query || "", body);
          return sendJson(res, 200, { ok: true, mode: "fts", count: hits.length, hits });
        }
        const result = store.queryPattern(body);
        return sendJson(res, 200, { ok: true, mode: "pattern", ...result });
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

      if (p === "/api/run" && req.method === "POST") {
        const body = await readJsonBody(req);
        const mergedParams = { ...(body.params || {}), confirmCritical: Boolean(body.confirmCritical) };
        const resolution = store.resolveAction(body.actionId || body.intent || "", mergedParams);
        if (!resolution.matched) {
          return sendJson(res, 404, {
            ok: false,
            matched: false,
            error: `No cached action matched '${body.actionId || body.intent || ""}'`,
            resolution,
          });
        }
        if (resolution.requiresConfirmation) {
          return sendJson(res, 409, {
            ok: false,
            matched: true,
            requiresConfirmation: true,
            warning: resolution.warning,
            resolution,
          });
        }
        if (body.dryRun) {
          return sendJson(res, 200, { ok: true, dryRun: true, executed: false, resolution });
        }
        const startedAt = Date.now();
        const results = [];
        const tok = (process.env.CLUSTER_TOKEN || "").trim();
        const headers = tok ? { "X-Cluster-Token": tok } : {};
        try {
          for (const step of resolution.steps || []) {
            if (step.kind === "bus_cmd") {
              const out = await fetchJsonNode(`${clusterAgentUrl.replace(/\/+$/, "")}/api/cmd/dispatch`, {
                method: "POST",
                headers,
                body: {
                  actionId: step.actionId,
                  params: step.params || {},
                  source: { surface: "web-agy", actor: "knowledge-graph" },
                  options: { confirmCritical: Boolean(body.confirmCritical) },
                },
                timeoutMs: 10000,
              });
              results.push({ kind: "bus_cmd", actionId: step.actionId, result: out });
            } else if (step.kind === "http") {
              const out = await fetchJsonNode(step.url, {
                method: step.method || "GET",
                headers,
                body: step.body || null,
                timeoutMs: 10000,
              });
              results.push({ kind: "http", url: step.url, result: out });
            } else {
              throw new Error(`Step kind '${step.kind}' requires CLI or MCP execution`);
            }
          }
          const latencyMs = Date.now() - startedAt;
          store.recordActionOutcome(resolution.actionId, { ok: true, latencyMs });
          return sendJson(res, 200, { ok: true, executed: true, latencyMs, resolution, results });
        } catch (err) {
          const latencyMs = Date.now() - startedAt;
          store.recordActionOutcome(resolution.actionId, { ok: false, latencyMs, error: err.message });
          return sendJson(res, 502, { ok: false, error: err.message, latencyMs, resolution, results });
        }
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

      if (p === "/api/snapshot/sync" && req.method === "POST") {
        const expected = (process.env.CLUSTER_TOKEN || "").trim();
        const provided = String(req.headers["x-cluster-token"] || "").trim();
        if (expected && (!provided || !timingSafeMatch(provided, expected))) {
          return sendJson(res, 401, { ok: false, error: "Unauthorized snapshot sync" });
        }
        const body = await readJsonBody(req, 8 * 1024 * 1024);
        const nodes = Array.isArray(body.nodes) ? body.nodes : [];
        const edges = Array.isArray(body.edges) ? body.edges : [];
        fs.mkdirSync(path.dirname(overlayPath), { recursive: true });
        fs.writeFileSync(
          overlayPath,
          JSON.stringify({ syncedAt: body.syncedAt || new Date().toISOString(), nodes, edges }) + "\n",
          "utf8"
        );
        for (const n of nodes) {
          if (n && n.id && n.type) store.upsertNode(n);
        }
        for (const e of edges) {
          if (e && e.from && e.to && e.type) store.upsertEdge(e);
        }
        store.save();
        return sendJson(res, 200, {
          ok: true,
          nodeId,
          mergedNodes: nodes.length,
          mergedEdges: edges.length,
          summary: store.summary(),
        });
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
