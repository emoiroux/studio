#!/usr/bin/env node
/**
 * Étape 1 du plan de construction : détection seule, sans UI.
 *
 *   node src/cli.js <url> [<url>…]        table lisible
 *   node src/cli.js --json <url> [<url>…] sortie JSON
 *
 * Valide yt-dlp + ffprobe + heuristiques sur de vraies URLs et permet de
 * mesurer faux positifs / faux négatifs avant de brancher le bot.
 */
import { probeUrl } from "./detect.js";
import { hasBinary } from "./exec.js";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const urls = args.filter((a) => !a.startsWith("--"));

if (urls.length === 0) {
  console.error("Usage: node src/cli.js [--json] <url> [<url>…]");
  process.exit(2);
}

for (const bin of ["yt-dlp", "ffprobe", "ffmpeg"]) {
  if (!(await hasBinary(bin))) {
    console.error(`⚠ ${bin} introuvable dans le PATH — la détection sera dégradée (tags titre/URL uniquement).`);
  }
}

const results = [];
for (const url of urls) {
  process.stderr.write(`Sonde ${url} …\n`);
  try {
    const r = await probeUrl(url);
    results.push(r ?? { url, type: "erreur", reason: "sonde impossible (yt-dlp et extension de fichier ont échoué)" });
  } catch (e) {
    results.push({ url, type: "erreur", reason: e.message });
  }
}

if (asJson) {
  console.log(JSON.stringify(results, null, 2));
  process.exit(0);
}

const pad = (s, n) => String(s ?? "—").padEnd(n).slice(0, n);
console.log("");
console.log(pad("TYPE", 12) + pad("LAYOUT", 8) + pad("RÉS.", 10) + pad("SIGNAL", 44) + "TITRE");
console.log("-".repeat(110));
for (const r of results) {
  const res = r.best?.label ?? (r.height ? `${r.height}p` : "—");
  console.log(pad(r.type, 12) + pad(r.layout, 8) + pad(res, 10) + pad(r.reason, 44) + (r.title ?? r.url));
}
const kept = results.filter((r) => r.type !== "2d" && r.type !== "erreur").length;
console.log(`\n${kept}/${results.length} classées 3D (les 2D seraient écartées du pipeline).`);
