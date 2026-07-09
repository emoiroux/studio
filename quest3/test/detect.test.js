import test from "node:test";
import assert from "node:assert/strict";
import { extractSignals, classify, pickBestFormat, isManifestProtocol } from "../src/detect.js";

function classifyOf(partial) {
  return classify({ url: "", title: "", width: null, height: null, spherical: false, stereoMode: null, ...partial });
}

test("VR180 : métadonnées sv3d (spherical + stéréo) + tag 180", () => {
  const v = classifyOf({ spherical: true, stereoMode: "sbs", title: "Randonnée volcan VR180" });
  assert.equal(v.type, "vr180");
  assert.equal(v.layout, "sbs");
});

test("VR180 : repli tag titre/URL sans métadonnées", () => {
  const v = classifyOf({ title: "Plage au coucher du soleil [VR180 4K]" });
  assert.equal(v.type, "vr180");
  const v2 = classifyOf({ url: "https://ex.com/videos/sunset_180_sbs.mp4" });
  assert.equal(v2.type, "vr180");
});

test("360 mono : métadonnées spherical sans stéréo", () => {
  const v = classifyOf({ spherical: true });
  assert.equal(v.type, "360");
  assert.equal(v.layout, "mono");
});

test("360 mono : repli ratio 2:1 strict", () => {
  const v = classifyOf({ width: 3840, height: 1920 });
  assert.equal(v.type, "360");
});

test("360 mono : le cinémascope 2.39:1 n'est PAS pris pour du 360", () => {
  const v = classifyOf({ width: 4096, height: 1716 });
  assert.equal(v.type, "2d");
});

test("« 360p » dans le titre n'est pas un tag 360", () => {
  const v = classifyOf({ title: "Interview 360p basse qualité" });
  assert.equal(v.type, "2d");
});

test("360 stéréo : StereoMode (WebM/MKV) + spherical", () => {
  const v = classifyOf({ spherical: true, stereoMode: "tb" });
  assert.equal(v.type, "360-stereo");
  assert.equal(v.layout, "tb");
});

test("360 stéréo : repli tag 360 + ratio 1:1", () => {
  const v = classifyOf({ title: "Concert 360 video", width: 2880, height: 2880 });
  assert.equal(v.type, "360-stereo");
  assert.equal(v.layout, "tb");
});

test("SBS 3D : tag titre/URL", () => {
  const v = classifyOf({ title: "Plongée récif corail (HSBS)" });
  assert.equal(v.type, "sbs");
  assert.equal(v.layout, "sbs");
});

test("SBS 3D : StereoMode sans métadonnées sphériques", () => {
  const v = classifyOf({ stereoMode: "sbs" });
  assert.equal(v.type, "sbs");
});

test("2D : aucun signal → écartée", () => {
  const v = classifyOf({ title: "Visite appartement", width: 1920, height: 1080 });
  assert.equal(v.type, "2d");
});

test("extractSignals : side data ffprobe Spherical Mapping + Stereo 3D", () => {
  const s = extractSignals({
    url: "u",
    ffprobe: {
      streams: [{
        codec_type: "video", width: 5760, height: 5760,
        side_data_list: [
          { side_data_type: "Spherical Mapping", projection: "equirectangular" },
          { side_data_type: "Stereo 3D", type: "top and bottom" },
        ],
      }],
    },
  });
  assert.equal(s.spherical, true);
  assert.equal(s.stereoMode, "tb");
  assert.equal(classify(s).type, "360-stereo");
});

test("extractSignals : tag stereo_mode Matroska", () => {
  const s = extractSignals({
    url: "u",
    ffprobe: { streams: [{ codec_type: "video", width: 3840, height: 1080, tags: { stereo_mode: "left_right" } }] },
  });
  assert.equal(s.stereoMode, "sbs");
});

test("pickBestFormat : le rendition le plus haut est retenu explicitement", () => {
  const info = {
    formats: [
      { url: "a", vcodec: "avc1", acodec: "mp4a", height: 720, tbr: 2000 },
      { url: "b", vcodec: "avc1", acodec: "mp4a", height: 2160, tbr: 12000 },
      { url: "c", vcodec: "avc1", acodec: "mp4a", height: 1080, tbr: 4000 },
    ],
  };
  const best = pickBestFormat(info);
  assert.equal(best.url, "b");
  assert.equal(best.needsRemux, false);
});

test("pickBestFormat : vidéo seule plus haute → remux avec meilleure piste audio", () => {
  const info = {
    formats: [
      { url: "prog", vcodec: "avc1", acodec: "mp4a", height: 1080, tbr: 4000 },
      { url: "vid4k", vcodec: "vp9", acodec: "none", height: 2160, tbr: 15000 },
      { url: "aud", vcodec: "none", acodec: "opus", abr: 160 },
    ],
  };
  const best = pickBestFormat(info);
  assert.equal(best.url, "vid4k");
  assert.equal(best.audioUrl, "aud");
  assert.equal(best.needsRemux, true);
});

test("pickBestFormat : manifeste HLS → remux", () => {
  const info = {
    formats: [{ url: "https://x/v.m3u8", vcodec: "avc1", acodec: "mp4a", height: 2160, protocol: "m3u8_native" }],
  };
  const best = pickBestFormat(info);
  assert.equal(best.isManifest, true);
  assert.equal(best.needsRemux, true);
});

test("isManifestProtocol", () => {
  assert.equal(isManifestProtocol("m3u8_native", ""), true);
  assert.equal(isManifestProtocol(null, "https://x/master.m3u8?tok=1"), true);
  assert.equal(isManifestProtocol("https", "https://x/v.mp4"), false);
});
