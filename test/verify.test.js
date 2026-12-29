"use strict";

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
process.env.POCKET_CLOUD_SITE_CONFIG = "none";
const { createKnowledgeGraphApp } = require("../server");

function reqJson(baseUrl, relPath, { method = "GET", body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(`${baseUrl}${relPath}`);
    const payload = body !== null ? JSON.stringify(body) : null;
    const req = http.request(
      u,
      {
        method,
        headers: payload
          ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload), ...headers }
          : { ...headers },
      },
      (res) => {
        let raw = "";
        res.on("data", (c) => (raw += c));
        res.on("end", () => {
          let parsed = raw;
          try {
            parsed = JSON.parse(raw);
          } catch {}
          resolve({ status: res.statusCode, data: parsed, headers: res.headers });
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kg-app-test-"));
  const repoRoot = path.join(tmpDir, "fixture-repo");
  fs.mkdirSync(path.join(repoRoot, "apps", "home-hub", "lib"), { recursive: true });
  fs.writeFileSync(
    path.join(repoRoot, "apps", "catalog.json"),
    JSON.stringify({
      apps: {
        "home-hub": { displayName: "Home Hub", port: 3100, version: "1.0.0", basePath: "/home-hub", routePrefix: "/home-hub", sharedLibs: ["event-bus", "app-kit", "ui-kit"] },
        "disc-caster": { displayName: "Disc Caster", port: 8095, version: "1.0.0", basePath: "/disc-caster", routePrefix: "/disc-caster", sharedLibs: ["media-core", "event-bus", "app-kit", "ui-kit"] },
        "knowledge-graph": { displayName: "Knowledge Graph", port: 3300, version: "1.0.0", basePath: "/knowledge-graph", routePrefix: "/knowledge-graph", sharedLibs: ["knowledge-graph", "app-kit", "ui-kit"] },
      },
    })
  );
  fs.writeFileSync(
    path.join(repoRoot, "apps", "home-hub", "lib", "house-model.js"),
    `module.exports = {
      FLOORS: [{ id: "downstairs", name: "Downstairs", level: 1 }],
      ROOMS: [
        { id: "kitchen", name: "Kitchen", floorId: "downstairs", aliases: ["kitchen"] },
        { id: "office", name: "Office", floorId: "downstairs", aliases: ["office"] }
      ],
      DOOR_LOCK_NAMES: ["Front door lock", "Back door lock", "Garage door lock"],
      Z2M_EXACT_ROOM: { "Kitchen sink light": "kitchen" },
      HA_INTEGRATIONS_CATALOG: [{ name: "Zigbee2MQTT", domain: "mqtt", host: "cluster", summary: "Zigbee" }],
      HOUSE_AUTOMATIONS_CATALOG: []
    };`
  );
  const app = createKnowledgeGraphApp({
    port: 0,
    basePath: "/knowledge-graph",
    dataDir: tmpDir,
    discourseDbPath: path.join(tmpDir, "doc-discourse.db"),
    codeDbPath: path.join(tmpDir, "code-graph.db"),
    benchmarkPath: path.join(tmpDir, "gumbridge-benchmark.json"),
    repoRoot,
    disableMqtt: true,
    autoSync: false,
    skipReplication: true,
  });

  try {
    const addr = await app.start();
    const baseUrl = `http://127.0.0.1:${addr.port}/knowledge-graph`;

    await app.runSync({
      fleetOverview: {
        nodes: [
          {
            nodeId: "node-android-2",
            online: true,
            inventory: { roles: ["worker", "web"], platform: "android", lanIp: "192.0.2.12" },
            status: {
              lanIp: "192.0.2.12",
              platform: "android",
              hostedApps: [{ name: "mosquitto", state: "run", port: 1883 }],
            },
          },
          {
            nodeId: "mac-host-1",
            online: true,
            inventory: { roles: ["media"], platform: "macos", lanIp: "192.0.2.52" },
            status: {
              lanIp: "192.0.2.52",
              platform: "macos",
              hostedApps: [{ name: "disc-caster", state: "run", port: 8095 }],
            },
          },
        ],
      },
      homeOverview: { house: { floors: [] } },
      discState: { ok: false },
      profilerContext: {},
    });

    const htmlRes = await reqJson(baseUrl, "/");
    assert.strictEqual(htmlRes.status, 200);
    assert(String(htmlRes.data).includes("Pocket Cloud Knowledge Graph"));

    const health = await reqJson(baseUrl, "/api/health");
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.data.app, "knowledge-graph");
    assert.strictEqual(health.data.storage.engine, "sqlite-wal");

    const discExtract = await reqJson(baseUrl, "/api/discourse/extract", {
      method: "POST",
      body: {
        docId: "api_test_doc",
        title: "API Discourse Test",
        genre: "conversation",
        mode: "heuristic",
        text: "We parked near a house on Tuesday, February 2nd. The door was locked, so we walked to another building the following week.",
      },
    });
    assert.strictEqual(discExtract.status, 200);
    assert.strictEqual(discExtract.data.ok, true);

    const discList = await reqJson(baseUrl, "/api/discourse");
    assert.strictEqual(discList.status, 200);
    assert.ok(discList.data.docs.some((d) => d.docId === "api_test_doc"));

    const discDoc = await reqJson(baseUrl, "/api/discourse/doc/api_test_doc");
    assert.strictEqual(discDoc.status, 200);
    assert.strictEqual(discDoc.data.doc.docId, "api_test_doc");

    const discSearch = await reqJson(baseUrl, "/api/discourse/search?q=locked");
    assert.strictEqual(discSearch.status, 200);
    assert.ok(discSearch.data.hits.some((h) => h.docId === "api_test_doc"));

    const graph = await reqJson(baseUrl, "/api/graph");
    assert.strictEqual(graph.status, 200);
    assert(graph.data.nodes.length > 20);
    assert.ok(graph.data.versionControl, "graph payload includes versionControl");
    assert.ok(graph.data.history, "graph payload includes history");

    const vers = await reqJson(baseUrl, "/api/versions");
    assert.strictEqual(vers.status, 200);
    assert.strictEqual(vers.data.ok, true);
    assert.ok(vers.data.versionControl && vers.data.versionControl.apps);
    assert.ok(vers.data.history && vers.data.history.count >= 1);

    // Patch node curation + verify
    const patched = await reqJson(baseUrl, "/api/node/host:node-android-2", {
      method: "PATCH",
      body: { verified: true, roomId: "office", notes: "MQTT primary shelf" },
    });
    assert.strictEqual(patched.status, 200);
    assert.strictEqual(patched.data.node.verified, true);
    assert.strictEqual(patched.data.node.attrs.roomId, "office");

    // Add + delete custom edge
    const addEdge = await reqJson(baseUrl, "/api/edge", {
      method: "POST",
      body: { from: "device:cluster_power", to: "host:mac-host-1", type: "DEPENDS_ON" },
    });
    assert.strictEqual(addEdge.status, 201);
    const delEdge = await reqJson(baseUrl, `/api/edge?id=${encodeURIComponent(addEdge.data.edge.id)}`, {
      method: "DELETE",
    });
    assert.strictEqual(delEdge.status, 200);

    // Resolve intents (including critical guard)
    const resPlay = await reqJson(baseUrl, "/api/resolve", {
      method: "POST",
      body: { intent: "play dvd upstairs" },
    });
    assert.strictEqual(resPlay.status, 200);
    assert.strictEqual(resPlay.data.resolution.actionId, "media.play_disc");

    const resCrit = await reqJson(baseUrl, "/api/resolve", {
      method: "POST",
      body: { intent: "turn off cluster-power" },
    });
    assert.strictEqual(resCrit.status, 200);
    assert.strictEqual(resCrit.data.resolution.requiresConfirmation, true);

    const audit = await reqJson(baseUrl, "/api/audit");
    assert.strictEqual(audit.status, 200);
    assert(audit.data.audit.verifiedCount >= 1);
    assert(Array.isArray(audit.data.audit.proposals));

    if (audit.data.audit.proposals.length > 0) {
      const firstProp = audit.data.audit.proposals[0];
      const acc = await reqJson(baseUrl, `/api/proposals/${encodeURIComponent(firstProp.id)}/accept`, {
        method: "POST",
        body: { optionIndex: 0 },
      });
      assert.strictEqual(acc.status, 200);
      assert.strictEqual(acc.data.ok, true);
    }

    const exp = await reqJson(baseUrl, "/api/export");
    assert.strictEqual(exp.status, 200);

    const expLd = await reqJson(baseUrl, "/api/export?format=jsonld&privacy=lan");
    assert.strictEqual(expLd.status, 200);
    assert.ok(expLd.data["@context"] && Array.isArray(expLd.data["@graph"]));

    const expMl = await reqJson(baseUrl, "/api/export?format=graphml&privacy=lan");
    assert.strictEqual(expMl.status, 200);
    assert.ok(String(expMl.data).includes("<graphml"));

    const schemaRes = await reqJson(baseUrl, "/api/schema");
    assert.strictEqual(schemaRes.status, 200);
    assert.strictEqual(schemaRes.data.ok, true);
    assert.ok(Array.isArray(schemaRes.data.nodeTypes) && Array.isArray(schemaRes.data.collectors));

    const patRes = await reqJson(baseUrl, "/api/query", {
      method: "POST",
      body: {
        mode: "pattern",
        nodeFilter: { type: "host" },
        hops: [{ edgeType: "HOSTS", direction: "out" }],
      },
    });
    assert.strictEqual(patRes.status, 200);
    assert.strictEqual(patRes.data.ok, true);
    assert.ok(patRes.data.count >= 1);

    const ctxRes = await reqJson(baseUrl, "/api/query", {
      method: "POST",
      body: { mode: "context", query: "mosquitto", privacyMax: "lan", tokenBudget: 600 },
    });
    assert.strictEqual(ctxRes.status, 200);
    assert.strictEqual(ctxRes.data.ok, true);
    assert.ok(Array.isArray(ctxRes.data.nodes) && ctxRes.data.estimatedTokens <= 600);

    // Test federated code-graph endpoints (/api/code, /sync, /search, /file, /impact)
    const syncBundle = {
      meta: { indexedAt: new Date().toISOString(), gitHead: "test123", durationMs: 5, bridgeCountsByKind: { "route-bridge": 1 } },
      contractAudit: {
        auditedAt: new Date().toISOString(),
        totalFindings: 1,
        countsByKind: { "stale-doc-ref": 1, "orphan-route-call": 0, "orphan-mqtt-pub": 0, "unreferenced-schema-table": 0 },
        findings: [{ kind: "stale-doc-ref", severity: "warn", contractKey: "apps/demo/old.js", filePath: "AGENTS.md", line: 1, message: "Doc cites missing path", evidence: "" }],
      },
      files: [
        { filePath: "apps/demo/server.js", ownerNodeId: "app:demo", lang: "js", sizeBytes: 120, lineCount: 10, contentHash: "aaa", summary: "handleDemo" },
        { filePath: "apps/demo/public/app.js", ownerNodeId: "app:demo", lang: "js", sizeBytes: 80, lineCount: 6, contentHash: "bbb", summary: "loadDemo" },
      ],
      symbols: [
        { id: "sym:1", filePath: "apps/demo/server.js", ownerNodeId: "app:demo", name: "handleDemo", kind: "function", lineStart: 2, exported: true },
      ],
      refs: [],
      bridges: [
        {
          id: "cb:1",
          bridgeKind: "route-bridge",
          subtype: "entity-associative",
          family: "entity",
          kgEdgeHint: "BRIDGES_TO",
          contractKey: "/api/demo/items",
          fromFile: "apps/demo/public/app.js",
          toFile: "apps/demo/server.js",
          fromOwner: "app:demo",
          toOwner: "app:demo",
          fromLine: 2,
          toLine: 4,
          confidence: 0.94,
          rationale: "Calls /api/demo/items",
          evidence: "fetch('/api/demo/items')",
        },
      ],
    };
    const syncHeaders = process.env.CLUSTER_TOKEN ? { "X-Cluster-Token": process.env.CLUSTER_TOKEN } : {};
    const codeSyncRes = await reqJson(baseUrl, "/api/code/sync", { method: "POST", headers: syncHeaders, body: syncBundle });
    assert.strictEqual(codeSyncRes.status, 200);
    assert.strictEqual(codeSyncRes.data.ok, true);
    assert.strictEqual(codeSyncRes.data.stats.bridgeCount, 1);

    const codeOverviewRes = await reqJson(baseUrl, "/api/code");
    assert.strictEqual(codeOverviewRes.status, 200);
    assert.strictEqual(codeOverviewRes.data.stats.fileCount, 2);
    assert.ok(codeOverviewRes.data.auditSummary && codeOverviewRes.data.auditSummary.totalFindings === 1);

    const codeAuditRes = await reqJson(baseUrl, "/api/code/audit");
    assert.strictEqual(codeAuditRes.status, 200);
    assert.strictEqual(codeAuditRes.data.audit.totalFindings, 1);

    const semRes = await reqJson(baseUrl, "/api/query", {
      method: "POST",
      body: {
        mode: "semantic",
        useEmbeddings: false,
        query: "how does handleDemo work on it",
        privacyMax: "private",
        recentTurns: [{ role: "user", text: "Checking apps/demo/server.js on node-1" }],
      },
    });
    assert.strictEqual(semRes.status, 200);
    assert.ok(Array.isArray(semRes.data.codeBridges) && semRes.data.codeBridges.some((b) => b.filePath === "apps/demo/server.js"));
    assert.ok(Array.isArray(semRes.data.resolvedBridges) && semRes.data.resolvedBridges.length >= 1);

    const codeSearchRes = await reqJson(baseUrl, "/api/code/search?q=handleDemo");
    assert.strictEqual(codeSearchRes.status, 200);
    assert.ok(codeSearchRes.data.count >= 1);

    const codeFileRes = await reqJson(baseUrl, "/api/code/file?path=" + encodeURIComponent("apps/demo/server.js"));
    assert.strictEqual(codeFileRes.status, 200);
    assert.strictEqual(codeFileRes.data.file.inboundBridges.length, 1);

    const codeImpactRes = await reqJson(baseUrl, "/api/code/impact?target=" + encodeURIComponent("/api/demo/items"));
    assert.strictEqual(codeImpactRes.status, 200);
    assert.ok(codeImpactRes.data.impactedFiles.length >= 2);

    console.log("PASS apps/knowledge-graph/test/verify.test.js");
  } finally {
    await app.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
