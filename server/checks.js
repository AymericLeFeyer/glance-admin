// Vérification en lecture seule des sites des monitors, comme le fait Glance : GET sur `check-url` (sinon `url`),
// délai court, certificat invalide accepté avec `allow-insecure`, codes de `alt-status-codes` acceptés en plus
// des codes < 400. Les icônes sont vérifiées aussi (CDN des préfixes si:, mdi:, sh:, di:, URL, banque d'images).
import http from "node:http";
import https from "node:https";

const UA = "glance-admin (vérification des monitors)";

/** « 3s », « 500ms », « 1m » → millisecondes, borné entre 0,5 et 5 s (3 s par défaut, comme Glance). */
export function timeoutMs(v) {
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s|m)?$/.exec(String(v ?? "").trim());
  if (!m) return 3000;
  const n = Number(m[1]) * ({ ms: 1, s: 1000, m: 60_000 }[m[2] ?? "s"]);
  return Math.max(500, Math.min(5000, n));
}

/** GET qui s'arrête aux en-têtes ; suit jusqu'à 5 redirections. → { status, ms } ou { error, ms } */
export function probe(url, { insecure = false, timeout = 3000, redirects = 5 } = {}) {
  const t0 = performance.now();
  return new Promise((resolve) => {
    let u;
    try {
      u = new URL(url);
      if (!/^https?:$/.test(u.protocol)) throw new Error();
    } catch {
      return resolve({ error: "URL invalide", ms: 0 });
    }
    const lib = u.protocol === "https:" ? https : http;
    const done = (r) => resolve({ ...r, ms: Math.round(performance.now() - t0) });
    const req = lib.request(u, { method: "GET", headers: { "user-agent": UA, accept: "*/*" }, rejectUnauthorized: !insecure, timeout }, (res) => {
      res.destroy();
      const loc = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && loc && redirects > 0) {
        const left = Math.max(200, timeout - (performance.now() - t0));
        probe(new URL(loc, u).href, { insecure, timeout: left, redirects: redirects - 1 }).then((r) => done({ ...r, ms: undefined }));
        return;
      }
      done({ status: res.statusCode });
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("Délai dépassé"), { code: "TIMEOUT" })));
    req.on("error", (e) => done({ error: errorText(e) }));
    req.end();
  });
}

function errorText(e) {
  const c = e.code ?? e.cause?.code;
  return ({
    TIMEOUT: "Délai dépassé",
    ECONNREFUSED: "Connexion refusée",
    ENOTFOUND: "Nom de domaine introuvable",
    EAI_AGAIN: "Nom de domaine introuvable",
    EHOSTUNREACH: "Hôte injoignable",
    ENETUNREACH: "Réseau injoignable",
    ECONNRESET: "Connexion coupée",
    CERT_HAS_EXPIRED: "Certificat expiré",
    DEPTH_ZERO_SELF_SIGNED_CERT: "Certificat auto-signé (allow-insecure ?)",
    SELF_SIGNED_CERT_IN_CHAIN: "Certificat auto-signé (allow-insecure ?)",
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: "Certificat non vérifiable (allow-insecure ?)",
    ERR_TLS_CERT_ALTNAME_INVALID: "Certificat d'un autre domaine",
  })[c] ?? e.message ?? "Erreur";
}

/** Exécute `fn` sur chaque élément, `n` à la fois. */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

/** URL d'une icône telle que Glance la charge ; `asset` pour une image de la banque ; null si invérifiable. */
export function iconTarget(icon, assetsUrl = "/assets") {
  if (typeof icon !== "string" || !icon.trim()) return null;
  const m = /^(si|mdi|sh|di):(.+)$/.exec(icon.trim());
  if (m) {
    const [, kind, raw] = m;
    const ext = /\.(svg|png|webp)$/.exec(raw)?.[1];
    const name = ext ? raw.slice(0, -ext.length - 1) : raw;
    return {
      url: {
        si: `https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/${name}.svg`,
        mdi: `https://cdn.jsdelivr.net/npm/@mdi/svg@latest/svg/${name}.svg`,
        sh: `https://cdn.jsdelivr.net/gh/selfhst/icons/${ext ?? "svg"}/${name}.${ext ?? "svg"}`,
        di: `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/${ext ?? "svg"}/${name}.${ext ?? "svg"}`,
      }[kind],
    };
  }
  if (icon.startsWith(assetsUrl + "/")) return { asset: icon.slice(assetsUrl.length + 1) };
  if (/^https?:\/\//.test(icon)) return { url: icon };
  return null;
}

/**
 * Vérifie tous les sites. `monitors` : sortie de /api/monitors. `assets` : noms des images de la banque (ou null).
 * Cache : les icônes 10 min (elles changent peu), le résultat entier tant que `maxAge` n'est pas dépassé.
 */
export function createChecker({ assetsUrl = "/assets", maxAge = 60_000, probeFn = probe } = {}) {
  const icons = new Map(); // url → { ok, error, at }
  let last = null;
  let running = null;

  async function checkIcon(icon, assets) {
    const t = iconTarget(icon, assetsUrl);
    if (!icon) return { state: "none" };
    if (!t) return { state: "unknown" };
    if (t.asset !== undefined) {
      if (!assets) return { state: "unknown" };
      return assets.includes(t.asset) ? { state: "ok" } : { state: "broken", error: "Image absente de la banque" };
    }
    const hit = icons.get(t.url);
    if (hit && Date.now() - hit.at < 600_000) return hit.r;
    const p = await probeFn(t.url, { timeout: 4000 });
    const r = p.error ? { state: "broken", error: p.error } : p.status >= 400 ? { state: "broken", error: `HTTP ${p.status}` } : { state: "ok" };
    icons.set(t.url, { r, at: Date.now() });
    return r;
  }

  async function run(monitors, assets) {
    const jobs = [];
    for (const g of monitors) {
      for (const w of g.widgets) {
        w.sites.forEach((s, i) => jobs.push({ file: g.file, path: w.path, i, section: w.title, s }));
      }
    }
    const sites = await pool(jobs, 8, async ({ file, path, i, section, s }) => {
      const target = s["check-url"] || s.url;
      const alt = [].concat(s["alt-status-codes"] ?? []).map(Number);
      const [p, icon] = await Promise.all([
        target ? probeFn(String(target), { insecure: !!s["allow-insecure"], timeout: timeoutMs(s.timeout) }) : { error: "Pas d'URL", ms: 0 },
        checkIcon(s.icon, assets),
      ]);
      const up = !p.error && (p.status < 400 || alt.includes(p.status));
      return {
        file, path, i, section, title: s.title ?? "", url: s.url ?? "", target: target ?? "",
        up, status: p.status ?? null, ms: p.ms ?? null, error: p.error ?? (up ? null : `HTTP ${p.status}`),
        icon: s.icon ?? null, iconState: icon.state, iconError: icon.error ?? null,
      };
    });
    return { checkedAt: Date.now(), sites };
  }

  return {
    /** Résultat en cache s'il est assez récent (ou si `force` est faux et qu'une vérification tourne déjà). */
    async check(load, { force = false } = {}) {
      if (last && !force && Date.now() - last.checkedAt < maxAge) return last;
      if (last && force && Date.now() - last.checkedAt < 5_000) return last; // anti-rafale
      running ??= (async () => {
        try {
          const { monitors, assets } = await load();
          last = await run(monitors, assets);
          return last;
        } finally {
          running = null;
        }
      })();
      return running;
    },
  };
}
