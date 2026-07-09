/**
 * Régression du repli « symétrie des moitiés d'image » (détection SBS sans
 * tag ni métadonnées). Nécessite ffmpeg — sauté proprement s'il est absent.
 * Couvre les deux bugs trouvés en test réaliste : frame sondée après la fin
 * d'une vidéo courte, et faux positif top-bottom sur contenu 2D.
 */
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { checkHalfSymmetry } from "../src/detect.js";
import { run, hasBinary } from "../src/exec.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "quest3-sym-"));

async function makeFixture(name, filterArgs) {
  const out = path.join(tmp, name);
  const res = await run("ffmpeg", [
    "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:duration=3:rate=24",
    ...filterArgs, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-y", out,
  ]);
  assert.ok(res.ok, `ffmpeg fixture ${name}: ${res.stderr}`);
  return out;
}

test("symétrie : SBS réel détecté, 2D rejetée (vidéo courte < 5 s)", async (t) => {
  if (!(await hasBinary("ffmpeg"))) return t.skip("ffmpeg absent");

  const sbs = await makeFixture("sbs.mp4", ["-filter_complex", "[0:v]split[a][b];[a][b]hstack"]);
  const flat = await makeFixture("flat.mp4", []);
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // vidéo de 3 s : l'instant de sonde doit être ramené dans la vidéo
  const hit = await checkHalfSymmetry(sbs, { atSeconds: 1.2 });
  assert.ok(hit, "le SBS sans tag doit être détecté");
  assert.equal(hit.layout, "sbs");
  assert.ok(hit.mae < 8);

  // le contenu 2D ne doit déclencher ni SBS ni (surtout) top-bottom
  const miss = await checkHalfSymmetry(flat, { atSeconds: 1.2 });
  assert.equal(miss, null);
});
