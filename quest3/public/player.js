/**
 * Player WebXR — spec §04 et §05.
 *
 * - Entrée immersive directe : requestSession('immersive-vr') au clic vignette.
 * - referenceSpace 'local' imposé en dur (requiredFeatures) — mode stationnaire,
 *   aucune négociation.
 * - Géométrie par format : sphère inversée (360°), demi-sphère (VR180),
 *   plan à UV divisées (SBS). Stéréo rendue par couches three.js
 *   (layer 1 = œil gauche, layer 2 = œil droit).
 * - Barre de contrôle ancrée en bas du champ de vision : seek, lecture/pause,
 *   suivant, quitter.
 * - Enchaînement automatique en fin de lecture (spec §06 plan, étape 5).
 */
import * as THREE from "three";

const LAYER_LEFT = 1;
const LAYER_RIGHT = 2;

let renderer = null;
let scene, camera, videoEl, texture;
let eyeMeshes = [];
let panel, panelCtx, panelTexture, panelRegions;
let controllers = [];
let queue = [];
let queueIndex = 0;
let session = null;
let onExitCb = null;
const raycaster = new THREE.Raycaster();
const tmpMatrix = new THREE.Matrix4();

export function xrAvailable() {
  return Boolean(navigator.xr);
}

/**
 * Point d'entrée : appelé depuis le clic sur une vignette (geste utilisateur
 * requis pour requestSession).
 * @param {Array} videos file filtrée 3D-only venant de l'API
 * @param {number} startIndex
 * @param {(reason:string)=>void} onExit retour à la liste
 */
export async function enterImmersive(videos, startIndex, onExit) {
  if (!navigator.xr) throw new Error("WebXR indisponible dans ce navigateur");
  queue = videos;
  queueIndex = startIndex;
  onExitCb = onExit;

  initRenderer();
  // 'local' fixé en dur — équivalent du mode stationnaire (spec §04.2)
  session = await navigator.xr.requestSession("immersive-vr", { requiredFeatures: ["local"] });
  renderer.xr.setReferenceSpaceType("local");
  await renderer.xr.setSession(session);
  session.addEventListener("end", handleSessionEnd);

  buildStage();
  await playIndex(queueIndex);
  renderer.setAnimationLoop(renderFrame);
}

// --- Mise en place -----------------------------------------------------------

function initRenderer() {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.xr.enabled = true;
  renderer.setPixelRatio(1);
  renderer.setSize(2, 2); // jamais affiché en 2D
  renderer.domElement.style.display = "none";
  document.body.appendChild(renderer.domElement);

  videoEl = document.createElement("video");
  videoEl.playsInline = true;
  videoEl.preload = "auto";
  videoEl.style.display = "none";
  document.body.appendChild(videoEl);
  videoEl.addEventListener("ended", () => nextVideo());
}

function buildStage() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  camera = new THREE.PerspectiveCamera(70, 1, 0.05, 2000);
  scene.add(camera);

  buildPanel();

  controllers = [0, 1].map((i) => {
    // getController renvoie le même objet d'une session à l'autre :
    // purge écouteur et rayon précédents avant de ré-attacher
    const c = renderer.xr.getController(i);
    c.removeEventListener("selectstart", onSelect);
    c.clear();
    c.addEventListener("selectstart", onSelect);
    const ray = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -2)]),
      new THREE.LineBasicMaterial({ color: 0x5fd6c5, transparent: true, opacity: 0.6 })
    );
    c.add(ray);
    scene.add(c);
    return c;
  });
}

// --- Lecture d'un élément de la file ------------------------------------------

async function playIndex(i) {
  queueIndex = ((i % queue.length) + queue.length) % queue.length;
  const item = queue[queueIndex];

  disposeEyeMeshes();
  if (texture) texture.dispose();

  videoEl.src = item.stream;
  texture = new THREE.VideoTexture(videoEl);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  eyeMeshes = buildProjection(item, texture);
  for (const m of eyeMeshes) scene.add(m);

  try {
    await videoEl.play();
  } catch {
    videoEl.muted = true; // autoplay refusé avec son → on lance muet
    await videoEl.play().catch(() => {});
  }
  drawPanel();
}

function nextVideo() {
  if (queue.length === 0) return;
  playIndex(queueIndex + 1);
}

// --- Projections (spec §02, colonne « Projection appliquée ») -----------------

/**
 * Fabrique les meshes par œil selon la classification.
 * layout 'sbs' : gauche = moitié gauche de la texture ; 'tb' : gauche = moitié haute.
 */
function buildProjection(item, tex) {
  const { type, layout } = item;

  if (type === "360") {
    const geo = new THREE.SphereGeometry(500, 64, 48);
    geo.scale(-1, 1, 1);
    return [makeMesh(geo, tex, 0)];
  }

  if (type === "360-stereo") {
    const mk = (eye) => {
      const geo = new THREE.SphereGeometry(500, 64, 48);
      geo.scale(-1, 1, 1);
      remapUv(geo, layout, eye);
      return makeMesh(geo, tex, eye === "left" ? LAYER_LEFT : LAYER_RIGHT);
    };
    return [mk("left"), mk("right")];
  }

  if (type === "vr180") {
    // demi-sphère frontale : phiStart π/2, phiLength π, inversée
    const mk = (eye) => {
      const geo = new THREE.SphereGeometry(500, 64, 48, Math.PI / 2, Math.PI);
      geo.scale(-1, 1, 1);
      remapUv(geo, layout, eye);
      return makeMesh(geo, tex, eye === "left" ? LAYER_LEFT : LAYER_RIGHT);
    };
    return [mk("left"), mk("right")];
  }

  // SBS 3D plat : plan à UV découpées gauche/droite, ~3 m devant
  const perEyeW = layout === "sbs" ? (item.width ?? 3840) / 2 : (item.width ?? 1920);
  const perEyeH = layout === "tb" ? (item.height ?? 2160) / 2 : (item.height ?? 1080);
  const aspect = perEyeW > 0 && perEyeH > 0 ? perEyeW / perEyeH : 16 / 9;
  const H = 2.4;
  const mk = (eye) => {
    const geo = new THREE.PlaneGeometry(H * aspect, H);
    remapUv(geo, layout, eye);
    const mesh = makeMesh(geo, tex, eye === "left" ? LAYER_LEFT : LAYER_RIGHT);
    mesh.position.set(0, 1.4, -3);
    return mesh;
  };
  return [mk("left"), mk("right")];
}

function makeMesh(geo, tex, layer) {
  const mat = new THREE.MeshBasicMaterial({ map: tex });
  const mesh = new THREE.Mesh(geo, mat);
  if (layer !== 0) mesh.layers.set(layer);
  return mesh;
}

/** Restreint les UV d'une géométrie à la moitié de texture de l'œil demandé. */
function remapUv(geo, layout, eye) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    let u = uv.getX(i);
    let v = uv.getY(i);
    if (layout === "tb") {
      // convention : moitié haute = œil gauche
      v = eye === "left" ? v * 0.5 + 0.5 : v * 0.5;
    } else {
      u = eye === "left" ? u * 0.5 : u * 0.5 + 0.5;
    }
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

function disposeEyeMeshes() {
  for (const m of eyeMeshes) {
    scene.remove(m);
    m.geometry.dispose();
    m.material.dispose();
  }
  eyeMeshes = [];
}

// --- Barre de contrôle immersive (spec §05) -----------------------------------

const PANEL_W = 1024;
const PANEL_H = 232;

function buildPanel() {
  const canvas = document.createElement("canvas");
  canvas.width = PANEL_W;
  canvas.height = PANEL_H;
  panelCtx = canvas.getContext("2d");
  panelTexture = new THREE.CanvasTexture(canvas);
  panelTexture.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.PlaneGeometry(0.9, 0.9 * (PANEL_H / PANEL_W));
  const mat = new THREE.MeshBasicMaterial({ map: panelTexture, transparent: true });
  panel = new THREE.Mesh(geo, mat);
  // ancré en bas du champ de vision : enfant de la caméra
  panel.position.set(0, -0.42, -1.1);
  panel.rotation.x = -0.35;
  camera.add(panel);
  drawPanel();
}

function fmtTime(t) {
  if (!Number.isFinite(t)) return "–:––";
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function drawPanel() {
  const ctx = panelCtx;
  const item = queue[queueIndex];
  ctx.clearRect(0, 0, PANEL_W, PANEL_H);

  // fond
  ctx.fillStyle = "rgba(18,20,15,0.88)";
  roundRect(ctx, 0, 0, PANEL_W, PANEL_H, 28);
  ctx.fill();

  // titre + position dans la file
  ctx.fillStyle = "#e9e8df";
  ctx.font = "600 34px sans-serif";
  ctx.fillText(truncate(item?.title ?? "", 40), 36, 56);
  ctx.fillStyle = "#a3a596";
  ctx.font = "26px sans-serif";
  ctx.fillText(`${item?.type ?? ""} · ${queueIndex + 1}/${queue.length}`, 36, 94);

  // seek bar
  const seek = { x: 150, y: 122, w: PANEL_W - 300, h: 14 };
  const dur = videoEl?.duration;
  const cur = videoEl?.currentTime ?? 0;
  const frac = Number.isFinite(dur) && dur > 0 ? cur / dur : 0;
  ctx.fillStyle = "#3a3d2e";
  roundRect(ctx, seek.x, seek.y, seek.w, seek.h, 7);
  ctx.fill();
  ctx.fillStyle = "#5fd6c5";
  roundRect(ctx, seek.x, seek.y, Math.max(10, seek.w * frac), seek.h, 7);
  ctx.fill();
  ctx.fillStyle = "#a3a596";
  ctx.font = "24px monospace";
  ctx.fillText(fmtTime(cur), 36, seek.y + 14);
  ctx.fillText(fmtTime(dur), PANEL_W - 128, seek.y + 14);

  // boutons : quitter, lecture/pause, suivant
  const by = 186;
  const buttons = [
    { id: "exit", cx: PANEL_W / 2 - 160, label: "✕" },
    { id: "playpause", cx: PANEL_W / 2, label: videoEl?.paused ? "▶" : "❚❚" },
    { id: "next", cx: PANEL_W / 2 + 160, label: "▶▶" },
  ];
  ctx.font = "600 34px sans-serif";
  ctx.textAlign = "center";
  for (const b of buttons) {
    ctx.fillStyle = "#23261b";
    ctx.beginPath();
    ctx.arc(b.cx, by, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e9e8df";
    ctx.fillText(b.label, b.cx, by + 12);
  }
  ctx.textAlign = "left";

  panelRegions = {
    seek: { x: seek.x, y: seek.y - 18, w: seek.w, h: seek.h + 36 },
    buttons: buttons.map((b) => ({ id: b.id, x: b.cx - 44, y: by - 44, w: 88, h: 88 })),
  };
  panelTexture.needsUpdate = true;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function truncate(s, n) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

// --- Interaction contrôleurs ----------------------------------------------------

function onSelect(event) {
  const controller = event.target;
  tmpMatrix.identity().extractRotation(controller.matrixWorld);
  raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
  raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tmpMatrix);

  const hits = raycaster.intersectObject(panel, false);
  if (hits.length === 0) return;
  const uv = hits[0].uv;
  const px = uv.x * PANEL_W;
  const py = (1 - uv.y) * PANEL_H;

  const s = panelRegions.seek;
  if (px >= s.x && px <= s.x + s.w && py >= s.y && py <= s.y + s.h) {
    const frac = (px - s.x) / s.w;
    if (Number.isFinite(videoEl.duration)) videoEl.currentTime = frac * videoEl.duration;
    return;
  }
  for (const b of panelRegions.buttons) {
    if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
      if (b.id === "exit") session?.end();
      else if (b.id === "playpause") videoEl.paused ? videoEl.play() : videoEl.pause();
      else if (b.id === "next") nextVideo();
      return;
    }
  }
}

// --- Boucle et sortie -------------------------------------------------------------

let lastPanelDraw = 0;

function renderFrame(time) {
  if (time - lastPanelDraw > 400) {
    drawPanel();
    lastPanelDraw = time;
  }
  renderer.render(scene, camera);
}

function handleSessionEnd() {
  renderer.setAnimationLoop(null);
  videoEl.pause();
  videoEl.removeAttribute("src");
  videoEl.load();
  disposeEyeMeshes();
  if (texture) texture.dispose();
  if (panelTexture) panelTexture.dispose();
  texture = null;
  session = null;
  onExitCb?.("session terminée");
}
