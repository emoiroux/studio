import test from "node:test";
import assert from "node:assert/strict";
import { extractVideoUrls, looksLikeDirectVideo } from "../src/crawler.js";

const BASE = "https://exemple.com/voyages/";

test("extrait <video>/<source>, og:video, liens fichiers et iframes connus", () => {
  const html = `
    <html><head>
      <meta property="og:video:secure_url" content="/media/rando_vr180.mp4">
    </head><body>
      <video src="clip1.webm"></video>
      <video><source src="https://cdn.ex.com/clip2.mp4?tok=a&amp;b=2"></video>
      <a href="/dl/concert_360.mkv">télécharger</a>
      <a href="/page/about.html">à propos</a>
      <iframe src="https://www.youtube.com/embed/abc123"></iframe>
      <script>var s = {"file":"https://cdn.ex.com/stream/master.m3u8?sig=x"};</script>
    </body></html>`;
  const urls = extractVideoUrls(html, BASE);
  // l'ordre d'extraction (par motif) est sans importance — on compare l'ensemble
  assert.deepEqual([...urls].sort(), [
    "https://cdn.ex.com/clip2.mp4?tok=a&b=2",
    "https://cdn.ex.com/stream/master.m3u8?sig=x",
    "https://exemple.com/dl/concert_360.mkv",
    "https://exemple.com/media/rando_vr180.mp4",
    "https://exemple.com/voyages/clip1.webm",
    "https://www.youtube.com/embed/abc123",
  ].sort());
});

test("déduplique et ignore les URLs invalides", () => {
  const html = `<video src="a.mp4"></video><a href="a.mp4">x</a><a href="javascript:void(0)">y</a>`;
  const urls = extractVideoUrls(html, BASE);
  assert.deepEqual(urls, ["https://exemple.com/voyages/a.mp4"]);
});

test("looksLikeDirectVideo", () => {
  assert.equal(looksLikeDirectVideo("https://x/v.mp4"), true);
  assert.equal(looksLikeDirectVideo("https://x/v.m3u8?t=1"), true);
  assert.equal(looksLikeDirectVideo("https://x/page"), false);
});
