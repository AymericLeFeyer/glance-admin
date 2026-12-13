import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp } from "../server/main.js";
import { localStorage } from "../server/storage.js";

async function start(opts) {
  const dir = await mkdtemp(path.join(tmpdir(), "glance-"));
  await cp(new URL("./fixtures", import.meta.url), dir, { recursive: true });
  const server = createServer(createApp(localStorage(dir), opts));
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body, headers = {}) => {
    const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  return { dir, base, call, close: () => {
    server.closeAllConnections();
    server.close();
  } };
}

test("liste les fichiers et les monitors", async () => {
  const s = await start();
  assert.deepEqual((await s.call("GET", "/api/files")).json, ["glance.yml", "widgets/clock.yml"]);
  const mons = (await s.call("GET", "/api/monitors")).json;
  assert.equal(mons.length, 1);
  assert.equal(mons[0].widgets[0].sites[0].title, "Jellyfin");
  assert.deepEqual(mons[0].widgets[0].sites[1]["alt-status-codes"], [401, 403]);
  s.close();
});

test("modifier un monitor garde les commentaires et crée un .bak", async () => {
  const s = await start();
  const [{ file, hash, widgets }] = (await s.call("GET", "/api/monitors")).json;
  const w = widgets[0];
  const sites = [
    { ...w.sites[1], title: "Dockhand 2" },
    { ...w.sites[0] },
    { title: "Nouveau", url: "http://x", "alt-status-codes": "200, 204" },
  ];
  const r = await s.call("PUT", "/api/monitors", { file, path: w.path, sites, hash });
  assert.equal(r.status, 200);
  const text = await readFile(path.join(s.dir, file), "utf8");
  assert.match(text, /# Services principaux/);
  assert.match(text, /# logo/);
  assert.match(text, /alt-status-codes: \[401, 403\]/); // valeur inchangée : style conservé
  assert.match(text, /Dockhand 2/);
  assert.match(text, /alt-status-codes:\n\s+- 200\n\s+- 204/);
  assert.ok(text.indexOf("Dockhand 2") < text.indexOf("Jellyfin"));
  await readFile(path.join(s.dir, file + ".bak"));
  s.close();
});

test("refuse YAML cassé, conflit et chemins dangereux", async () => {
  const s = await start();
  const bad = await s.call("PUT", "/api/file", { name: "glance.yml", content: "a: [1" });
  assert.equal(bad.status, 400);
  const stale = await s.call("PUT", "/api/file", { name: "glance.yml", content: "a: 1", hash: "0000" });
  assert.equal(stale.status, 409);
  assert.equal((await s.call("GET", "/api/file?name=../etc/passwd.yml")).status, 400);
  assert.equal((await s.call("PUT", "/api/monitors", { file: "glance.yml", path: [9], sites: [] })).status, 404);
  assert.equal((await s.call("PUT", "/api/file", { name: "glance.yml", content: "a: 1" })).status, 200);
  s.close();
});

test("mot de passe optionnel", async () => {
  const s = await start({ password: "secret" });
  assert.equal((await s.call("GET", "/api/files")).status, 401);
  const ok = "Basic " + Buffer.from("x:secret").toString("base64");
  assert.equal((await s.call("GET", "/api/files", undefined, { authorization: ok })).status, 200);
  s.close();
});

test("ajouter / supprimer une section, valider", async () => {
  const s = await start();
  const [{ file, hash }] = (await s.call("GET", "/api/monitors")).json;
  assert.equal((await s.call("POST", "/api/monitors", { file, title: "Nouvelle", hash })).status, 200);
  let widgets = (await s.call("GET", "/api/monitors")).json[0].widgets;
  assert.deepEqual(widgets.map((w) => w.title), ["Services", "Nouvelle"]);
  const h2 = (await s.call("GET", "/api/monitors")).json[0].hash;
  assert.equal((await s.call("DELETE", "/api/monitors", { file, path: widgets[1].path, hash: h2 })).status, 200);
  widgets = (await s.call("GET", "/api/monitors")).json[0].widgets;
  assert.equal(widgets.length, 1);
  assert.match(await readFile(path.join(s.dir, file), "utf8"), /# Services principaux/);

  const bad = (await s.call("POST", "/api/validate", { content: "a: [1\nb: 2" })).json;
  assert.equal(bad[0].severity, "error");
  const hint = (await s.call("POST", "/api/validate", { content: "widgets:\n  - type: nimportequoi\n  - type: monitor\n    sites:\n      - title: x\n" })).json;
  assert.deepEqual(hint.map((m) => m.message).sort(), ["Ce site n'a pas d'url", "Type de widget inconnu : « nimportequoi »"]);
  assert.deepEqual((await s.call("POST", "/api/validate", { content: "a: 1\n" })).json, []);
  s.close();
});

test("création de fichier", async () => {
  const s = await start();
  const r = await s.call("POST", "/api/file", { name: "widgets/jeux.yml", content: "" });
  assert.equal(r.status, 200);
  assert.ok((await s.call("GET", "/api/files")).json.includes("widgets/jeux.yml"));
  assert.equal((await s.call("POST", "/api/file", { name: "widgets/jeux.yml" })).status, 409);
  assert.equal((await s.call("POST", "/api/file", { name: "../x.yml" })).status, 400);
  assert.equal((await s.call("POST", "/api/file", { name: "x.txt" })).status, 400);
  s.close();
});

test("banque d'images : envoi, liste, lecture, suppression", async () => {
  const s = await start();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255, 128, 10]);
  const post = (name, q = "") => fetch(`${s.base}/api/assets?name=${name}${q}`, { method: "POST", body: png });
  assert.deepEqual((await s.call("GET", "/api/assets")).json, { url: "/assets", files: [] });
  assert.equal((await post("logo.png")).status, 200);
  assert.equal((await post("logo.png")).status, 409);
  assert.equal((await post("logo.png", "&overwrite=1")).status, 200);
  assert.equal((await post("evil.txt")).status, 400);
  assert.equal((await post("..%2Fx.png")).status, 400);
  assert.deepEqual((await s.call("GET", "/api/assets")).json.files, [{ name: "logo.png", size: 8 }]);
  const r = await fetch(`${s.base}/api/asset?name=logo.png`);
  assert.equal(r.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), png); // binaire intact
  assert.equal((await s.call("DELETE", "/api/assets?name=logo.png")).status, 200);
  assert.equal((await fetch(`${s.base}/api/asset?name=logo.png`)).status, 404);
  s.close();
});

test("plusieurs $include dans une même map : valide (comme Glance), et enregistrable", async () => {
  const s = await start();
  const content = "pages:\n  - name: Accueil\n    columns:\n      - size: full\n        widgets:\n          $include: widgets/clock.yml\n          $include: widgets/clock.yml\n";
  assert.deepEqual((await s.call("POST", "/api/validate", { content })).json, []);
  assert.equal((await s.call("PUT", "/api/file", { name: "glance.yml", content })).status, 200);
  const dup = (await s.call("POST", "/api/validate", { content: "a: 1\na: 2\n" })).json;
  assert.equal(dup[0].severity, "error"); // les autres clés en double restent refusées
  s.close();
});

test("vue d'ensemble : pages, inclusions résolues, origine des widgets, santé des fichiers", async () => {
  const s = await start();
  await s.call("POST", "/api/file", { name: "widgets/orphelin.yml", content: "- type: clock\n" });
  await writeFile(path.join(s.dir, "widgets/casse.yml"), "a: [1\n"); // l'API refuse d'écrire un YAML cassé
  const o = (await s.call("GET", "/api/overview")).json;
  assert.equal(o.main, "glance.yml");
  assert.equal(o.pages.length, 1);
  const [small, full] = o.pages[0].columns;
  assert.equal(small.size, "small");
  assert.deepEqual(small.widgets.map((w) => [w.type, w.file, w.line]), [["clock", "widgets/clock.yml", 1]]);
  assert.equal(full.widgets[0].type, "monitor");
  assert.equal(full.widgets[0].sites, 2);
  assert.deepEqual(full.widgets[0].monitor, { file: "glance.yml", path: ["pages", 0, "columns", 1, "widgets", 0] });
  const f = Object.fromEntries(o.files.map((x) => [x.name, x]));
  assert.equal(f["glance.yml"].errors.length, 0);
  assert.equal(f["widgets/casse.yml"].errors.length, 1);
  assert.equal(f["widgets/orphelin.yml"].used, false);
  assert.equal(f["widgets/clock.yml"].used, true);

  await s.call("PUT", "/api/file", { name: "glance.yml", content: "pages:\n  - $include: absent.yml\n" });
  const o2 = (await s.call("GET", "/api/overview")).json;
  assert.match(o2.problems[0].message, /introuvable/);
  s.close();
});

test("état des sites : check-url, alt-status-codes, délai, icônes", async () => {
  const site = createServer((req, res) => {
    if (req.url === "/lent") return setTimeout(() => res.end("ok"), 2000);
    if (req.url === "/redir") { res.writeHead(302, { location: "/ok" }); return res.end(); }
    res.writeHead(req.url === "/ok" ? 200 : req.url === "/interdit" ? 403 : 500);
    res.end();
  });
  await new Promise((r) => site.listen(0, r));
  const u = `http://127.0.0.1:${site.address().port}`;
  const s = await start();
  const yaml = `pages:\n  - name: P\n    columns:\n      - size: full\n        widgets:\n          - type: monitor\n            sites:\n`
    + `              - { title: A, url: ${u}/ok, icon: /assets/absente.png }\n`
    + `              - { title: B, url: ${u}/panne, check-url: ${u}/redir }\n`
    + `              - { title: C, url: ${u}/interdit, alt-status-codes: [403] }\n`
    + `              - { title: D, url: ${u}/panne }\n`
    + `              - { title: E, url: ${u}/lent, timeout: 0.5s, icon: ${u}/ok }\n`;
  await s.call("PUT", "/api/file", { name: "glance.yml", content: yaml });
  const r = (await s.call("GET", "/api/status")).json;
  const by = Object.fromEntries(r.sites.map((x) => [x.title, x]));
  assert.equal(by.A.up, true);
  assert.equal(by.A.iconState, "broken");
  assert.equal(by.B.up, true); // check-url suivi d'une redirection
  assert.equal(by.C.up, true);
  assert.equal(by.D.up, false);
  assert.equal(by.D.error, "HTTP 500");
  assert.equal(by.E.up, false);
  assert.equal(by.E.error, "Délai dépassé");
  assert.equal(by.E.iconState, "ok");
  assert.equal(by.B.iconState, "none");
  assert.equal((await s.call("GET", "/api/storage")).json.ok, true);
  s.close();
  site.closeAllConnections();
  site.close();
});

test("logo et favicon servis sans mot de passe ; le reste de l'interface en demande un", async () => {
  const s = await start({ password: "secret", staticDir: new URL("../web/public", import.meta.url).pathname });
  for (const p of ["/favicon.svg", "/logo.svg", "/favicon.png"]) {
    const r = await fetch(s.base + p);
    assert.equal(r.status, 200, p);
  }
  assert.match(await (await fetch(s.base + "/logo.svg")).text(), /<svg/);
  assert.equal((await fetch(s.base + "/")).status, 401);
  assert.equal((await fetch(s.base + "/monitors")).status, 401);
  s.close();
});
