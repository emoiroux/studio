/**
 * Bout-en-bout sans yt-dlp/ffprobe : un serveur de fixtures joue le rôle du
 * site distant (page HTML + fichiers vidéo avec support Range). Le pipeline
 * complet est exercé : scan → crawl → détection (repli tags) → filtrage
 * 3D-only → proxy de streaming avec Range passthrough.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API = "http://127.0.0.1:18080";

const FAKE_MEDIA = Buffer.alloc(4096, 7);

function startFixtureSite() {
  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    if (url === "/voyages") {
      res.setHeader("content-type", "text/html");
      res.end(`<html><body>
        <video src="/media/rando_volcan_vr180_sbs.mp4"></video>
        <a href="/media/visite_appartement.mp4">visite 2D</a>
        <a href="/media/concert_360_video.mp4">concert 360</a>
      </body></html>`);
      return;
    }
    if (url.startsWith("/media/")) {
      res.setHeader("content-type", "video/mp4");
      res.setHeader("accept-ranges", "bytes");
      const range = req.headers.range?.match(/bytes=(\d+)-(\d*)/);
      if (range) {
        const start = Number(range[1]);
        const end = range[2] ? Number(range[2]) : FAKE_MEDIA.length - 1;
        res.statusCode = 206;
        res.setHeader("content-range", `bytes ${start}-${end}/${FAKE_MEDIA.length}`);
        res.end(FAKE_MEDIA.subarray(start, end + 1));
      } else {
        res.end(FAKE_MEDIA);
      }
      return;
    }
    res.statusCode = 404;
    res.end("not found");
  });
  return new Promise((resolve) => server.listen(18081, "127.0.0.1", () => resolve(server)));
}

async function waitFor(fn, { tries = 50, delayMs = 100 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const v = await fn();
      if (v) return v;
      last = v;
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error(`waitFor épuisé : ${last}`);
}

test("scan → filtrage 3D-only → proxy Range", async (t) => {
  const site = await startFixtureSite();
  const serverProc = spawn(process.execPath, [path.join(__dirname, "..", "src", "server.js")], {
    env: { ...process.env, PORT: "18080" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => {
    serverProc.kill("SIGKILL");
    site.close();
  });

  await waitFor(async () => (await fetch(`${API}/api/videos`)).ok);

  // lance le bot sur la page fixture
  const scanRes = await fetch(`${API}/api/scan`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pages: ["http://127.0.0.1:18081/voyages"] }),
  });
  assert.equal(scanRes.status, 200);

  const job = await waitFor(async () => {
    const j = await (await fetch(`${API}/api/scan`)).json();
    return j.status === "done" ? j : null;
  });

  // la 2D est écartée, VR180 + 360 retenues (via repli tags URL, sans yt-dlp)
  assert.equal(job.skipped2d, 1);
  const types = job.videos.map((v) => v.type).sort();
  assert.deepEqual(types, ["360", "vr180"]);
  const vr180 = job.videos.find((v) => v.type === "vr180");
  assert.equal(vr180.layout, "sbs");
  assert.ok(vr180.stream.startsWith("/api/stream/"));

  // proxy direct avec Range passthrough
  const media = await fetch(`${API}${vr180.stream}`, { headers: { range: "bytes=0-99" } });
  assert.equal(media.status, 206);
  assert.equal(media.headers.get("content-range"), `bytes 0-99/4096`);
  const body = Buffer.from(await media.arrayBuffer());
  assert.equal(body.length, 100);
  assert.equal(body[0], 7);

  // id inconnu → 404
  const missing = await fetch(`${API}/api/stream/000000000000`);
  assert.equal(missing.status, 404);
});
