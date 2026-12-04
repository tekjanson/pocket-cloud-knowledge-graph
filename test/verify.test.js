"use strict";

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
process.env.POCKET_CLOUD_SITE_CONFIG = "none";
const { createKnowledgeGraphApp } = require("../server");

function reqJson(baseUrl, relPath, { method = "GET", body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(`${baseUrl}${relPath}`);
    const payload = body !== null ? JSON.stringify(body) : null;
    const req = http.request(
      u,
      {
        method,
        headers: payload
          ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }
          : {},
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
