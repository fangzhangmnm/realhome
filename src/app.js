import * as THREE from "three";
import { createScene } from "./scene.js";
import { createPlayer } from "./player.js";
import { createFlatControls } from "./controls.js";
import { createXrControls } from "./xrControls.js";
import { createCollision } from "./collision.js";
import { createVignette } from "./vignette.js";
import { loadGlbFromFile, loadGlbFromBlob, bindRenderer as bindWorldLoaderRenderer } from "./worldLoader.js";
import {
  addWorld, getWorld, listWorlds, touchWorld, deleteWorld,
  findByRemoteId, updateRemoteSync, requestPersist,
  migrateLegacyTombstones,
  clearAllWorlds, clearAllSettings,
  getSetting, setSetting,
  applySyncPatch,
  isTombstoned, insertTombstone, deleteTombstone,
  hasEverSignedIn, markSignedIn,
  getUsage, getEvictableBytes, evictUnpinnedLRU,
} from "./worldStore.js";
import { providers, getProvider } from "./providers.js";
import { worldSession } from "./worldSession.js";
import { createWorldLifecycle } from "./worldLifecycle.js";
import { createHud } from "./hud.js";
import { createGalleryView } from "./galleryView.js";
import { pickWorldAndCover, coverNameFor, cloudFactsPatch } from "./worldFiles.js";
import { makeIcon, formatBytes, show, hide } from "./format.js";
import { isOneDriveConfigured, SEATED_BUMP_M } from "./config.js";
import { installSwUpdates } from "./swUpdates.js";
import { guardGlContext } from "./glResilience.js";
import { makeInputFrame } from "./inputSource.js";
import { createPcScreen } from "./pcScreen.js";

// Detected at boot: is this user agent capable of immersive-vr sessions?
// Resolves async — by the time the user clicks a world card on Quest, set.
let xrSupported = false;
if (navigator.xr) {
  navigator.xr.isSessionSupported("immersive-vr").then((v) => { xrSupported = v; }).catch(() => {});
}

// DOM
const canvas = document.getElementById("canvas");
const overlay = document.getElementById("startOverlay");
const dropOverlay = document.getElementById("dropOverlay");
const fileInput = document.getElementById("fileInput");
const pickButton = document.getElementById("pickButton");
const worldsListEl = document.getElementById("worldsList");
const cleanCacheButton = document.getElementById("cleanCacheButton");
const forceUpdateButton = document.getElementById("forceUpdateButton");
const drawerVersion = document.getElementById("drawerVersion");
const seatedToggle = document.getElementById("seatedToggle");
const refreshButton = document.getElementById("refreshButton");
const menuToggle = document.getElementById("menuToggle");
const menuToggleBadge = document.getElementById("menuToggleBadge");
const menuDrawer = document.getElementById("menuDrawer");
const menuBackdrop = document.getElementById("menuBackdrop");
const menuClose = document.getElementById("menuClose");
const hudName = document.getElementById("hudName");
const hudStatus = document.getElementById("hudStatus");
const updateToast = document.getElementById("updateToast");
const updateReload = document.getElementById("updateReload");
const worldUpdateToast = document.getElementById("worldUpdateToast");
const worldUpdateText = document.getElementById("worldUpdateText");
const progressBar = document.getElementById("progressBar");
const progressFill = document.getElementById("progressFill");
const progressLabel = document.getElementById("progressLabel");
const errorLog = document.getElementById("errorLog");
const onedriveBar = document.getElementById("onedriveBar");
const onedriveStatus = document.getElementById("onedriveStatus");
const onedriveSignIn = document.getElementById("onedriveSignIn");
const onedriveSignOut = document.getElementById("onedriveSignOut");
const enterPrompt = document.getElementById("enterPrompt");
const enterPromptName = document.getElementById("enterPromptName");
const enterPromptButton = document.getElementById("enterPromptButton");
const enterPromptCancel = document.getElementById("enterPromptCancel");
const pauseOverlay = document.getElementById("pauseOverlay");
const pauseGalleryButton = document.getElementById("pauseGalleryButton");
// PC 屏幕（设置那一节、顶栏的钮、全屏看）——接线在 pcScreen.js
const pcScreenEls = {
  watchButton: document.getElementById("pcScreenWatch"),
  addressInput: document.getElementById("pcScreenAddress"),
  passInput: document.getElementById("pcScreenPass"),
  sourceSelect: document.getElementById("pcScreenSource"),
  enabledToggle: document.getElementById("pcScreenEnabled"),
  statusEl: document.getElementById("pcScreenStatus"),
  widthInput: document.getElementById("pcScreenWidth"),
  widthValue: document.getElementById("pcScreenWidthValue"),
  topButton: document.getElementById("pcScreenButton"),
  view: {
    root: document.getElementById("pcScreenView"),
    video: document.getElementById("pcScreenVideo"),
    bar: document.getElementById("pcScreenBar"),
    closeButton: document.getElementById("pcScreenClose"),
    statusEl: document.getElementById("pcScreenViewStatus"),
    emptyEl: document.getElementById("pcScreenViewEmpty"),
    statsButton: document.getElementById("pcScreenStatsToggle"),
    statsEl: document.getElementById("pcScreenStats"),
    fullscreenButton: document.getElementById("pcScreenFullscreen"),
  },
};

// WebGL context creation can fail when the system is out of GPU memory (another
// app / the Quest compositor holding it). guardGlContext catches that, shows the
// Chinese retry overlay + capped-backoff auto-reload, and re-throws to abort the
// rest of module init (renderer is required everywhere below). See glResilience.js.
const { renderer, scene, camera, playerRig, setWorld } = guardGlContext(() => createScene(canvas));
bindWorldLoaderRenderer(renderer);   // KTX2Loader needs renderer to pick ASTC/BC7

// Scene state for the currently loaded world. `collision` is rebuilt on each
// installWorld. Session IDENTITY (which world / is a load in flight / loadedEtag)
// lives in worldSession — this object is render-side state only.
const current = {
  root: null, skyboxes: [], colliders: [], collision: null,
};


const player = createPlayer(playerRig, camera, () => current.collision);
const flat = createFlatControls(camera, player, canvas);
const xr = createXrControls(renderer, player);
const vignette = createVignette(camera);

// --- Pointer lock (flat desktop) / VR session (Quest) ---
function tryLock() {
  if (renderer.xr.isPresenting) return;
  if (flat.isLocked()) return;
  if (pcScreen.isViewOpen()) return;     // 全屏看开着：鼠标不锁定，三维世界不收输入
  // requestPointerLock rejects with "the root document is not valid for pointer
  // lock" when the document isn't focused — the usual case right after alt-tab,
  // before our window has actually taken focus. Attempting anyway just spams the
  // console with an unhandled rejection and still fails, so skip it: the pause /
  // menu overlay stays up and the user's next click (which focuses the page)
  // retries via the overlay's click handler.
  if (document.hasFocus && !document.hasFocus()) return;
  // Call requestPointerLock directly (not controls.lock()) so we can OWN the
  // returned promise. controls.lock() drops it on the floor, turning every
  // transient failure (focus race, Chrome's ~1.25s re-lock cooldown) into an
  // unhandled rejection. The pointerlockchange event still drives the lock/
  // unlock listeners regardless of who calls requestPointerLock.
  try {
    const p = canvas.requestPointerLock?.();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch (_) { /* not supported on this browser */ }
}
// Fire requestSession synchronously inside the user gesture. World swap (if any)
// happens in parallel; VR enters showing the current scene, new scene cuts in
// once parsed.
function enterVR() {
  navigator.xr.requestSession("immersive-vr", { optionalFeatures: ["local-floor"] })
    .then((session) => renderer.xr.setSession(session))
    .catch((err) => console.error("VR session failed:", err));
}

canvas.addEventListener("click", () => {
  enterImmersive();
});
overlay.addEventListener("click", (e) => {
  if (e.target !== overlay) return;
  enterImmersive();
});
// True once a world is parsed into the scene (identity is set). Distinguishes
// "pointer lock dropped mid-session" (→ pause, keep the world) from "no world
// yet / booting" (→ world list).
const hasWorld = () => !!(worldSession.id || worldSession.remoteId);

flat.controls.addEventListener("lock", () => { hide(overlay); hide(pauseOverlay); });
flat.controls.addEventListener("unlock", () => {
  // Pointer lock drops for two very different reasons: the window merely lost
  // focus (alt-tab, a notification) or the user hit Esc — vs. the user actually
  // wanting to switch worlds. Only the world-list button is the latter, so
  // DEFAULT to PAUSE whenever a world is loaded: the world stays rendered
  // behind a translucent scrim and resuming re-locks in place (position kept).
  // The world list is reached explicitly (pause → 世界列表) or at boot.
  if (hasWorld() && !renderer.xr.isPresenting) {
    show(pauseOverlay);
  } else {
    show(overlay);
  }
  checkRemoteUpdates();           // re-poll sources every time the menu reappears
  flushPendingUploads().catch(() => {});
});
// Pause overlay: clicking anywhere on it — or Esc — resumes in place. Only the
// "世界列表" button drops to the full world list (to switch worlds). The resume
// button lives inside the overlay, so its click bubbles up to this handler.
pauseOverlay.addEventListener("click", () => tryLock());
pauseGalleryButton.addEventListener("click", (e) => {
  e.stopPropagation();            // don't let the backdrop's resume fire
  hide(pauseOverlay);
  show(overlay);
  checkRemoteUpdates();
  flushPendingUploads().catch(() => {});
});
// Esc re-locks (resume) whenever the pause overlay OR the world list is up and
// we're not in XR. The browser-native Esc-unlocks-pointer behaviour during
// gameplay is preserved (that first Esc is swallowed by the browser to exit
// lock; a second Esc reaches us here to resume).
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  // 全屏看开着时 Esc 只关全屏看（回到原来的菜单），不去锁鼠标。
  if (pcScreen.isViewOpen()) { pcScreen.closeView(); return; }
  if (renderer.xr.isPresenting) return;
  if (flat.isLocked()) return;
  const paused = !pauseOverlay.classList.contains("hidden");
  const inMenu = !overlay.classList.contains("hidden");
  if (!paused && !inMenu) return;
  tryLock();
});
// Track whether the current XR session granted dom-overlay. When granted,
// we keep #startOverlay visible (Quest's compositor draws it inside the
// XR view) so the user can pick a different world without leaving VR.
// When NOT granted, hide the overlay — the DOM is invisible in immersive
// anyway, and Quest's "running in background" panel takes over.
// In-VR menu is not supported on Quest browser today. See docs/20260522-user-flows.md.
// The menu DOM is hidden during XR; user exits via Meta button to switch.
renderer.xr.addEventListener("sessionstart", () => {
  document.body.classList.add("xr-active");
  hide(overlay);
});
renderer.xr.addEventListener("sessionend", () => {
  document.body.classList.remove("xr-active");
  show(overlay);
  checkRemoteUpdates();
  flushPendingUploads().catch(() => {});
});

// --- Settings drawer (right slide-in) ---
function openDrawer() {
  menuDrawer.classList.add("open");
  menuBackdrop.classList.add("show");
  menuDrawer.setAttribute("aria-hidden", "false");
}
function closeDrawer() {
  menuDrawer.classList.remove("open");
  menuBackdrop.classList.remove("show");
  menuDrawer.setAttribute("aria-hidden", "true");
}
menuToggle.addEventListener("click", (e) => { e.stopPropagation(); openDrawer(); });
menuClose.addEventListener("click", (e) => { e.stopPropagation(); closeDrawer(); });
menuBackdrop.addEventListener("click", closeDrawer);

// --- Clean cache (OneDrive-style "remove local copies") ---
// Itemized clean-cache (constraint #2). Counts what's about to vanish at
// each protection level so the user can decide. Default action = cancel.
cleanCacheButton.addEventListener("click", async (e) => {
  e.stopPropagation();
  const all = await listWorlds();
  const local = all.filter((w) => w.source === "local");
  const pendingCount = all.filter((w) => w.pendingUpload && !w.uploadDeferred).length;
  const cloud = all.filter((w) => w.source === "onedrive");
  const bundled = all.filter((w) => w.source === "bundled");
  const fmt = (arr) => arr.length
    ? `${arr.length} (${formatBytes(arr.reduce((s, w) => s + (w.byteLength || 0), 0))})`
    : "0";
  const lines = [
    "Clean ALL local cache?",
    "",
    `  • Local-only worlds: ${fmt(local)} ⚠ NOT recoverable`,
  ];
  if (pendingCount > 0) {
    lines.push(`    └ ${pendingCount} not yet uploaded to OneDrive — those bytes will be lost`);
  }
  lines.push(
    `  • OneDrive cached worlds: ${fmt(cloud)} (re-downloadable when online)`,
    `  • Bundled cached worlds: ${fmt(bundled)} (re-cacheable)`,
    "",
    "All settings (tombstones, seated mode, ...) also reset.",
  );
  const ok = confirm(lines.join("\n"));
  if (!ok) return;
  await clearAllWorlds();
  await clearAllSettings();
  location.reload();
});

// --- Seated mode toggle ---
// On = lift the rig by SEATED_BUMP_M (config; 0.4m by convention).
// Off = no offset. Persisted per-device so a seated user's preference
// survives reload.
seatedToggle.addEventListener("change", () => {
  const on = !!seatedToggle.checked;
  player.setSeatedBump(on ? SEATED_BUMP_M : 0);
  setSetting("seatedMode", on).catch(() => {});
});

// --- Manual refresh (re-poll sources for updates) ---
refreshButton.addEventListener("click", async (e) => {
  e.stopPropagation();
  await renderWorldsList();       // also re-pulls provider.list() in case of new bundled entries
  checkRemoteUpdates();
});

// --- File picker ---
pickButton.addEventListener("click", (e) => { e.stopPropagation(); fileInput.click(); });
fileInput.addEventListener("change", () => {
  loadFiles(fileInput.files);
  fileInput.value = "";  // allow re-picking the same file
});

// --- Drag-and-drop anywhere on window ---
window.addEventListener("dragover", (e) => { e.preventDefault(); show(dropOverlay); });
window.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) hide(dropOverlay);
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  hide(dropOverlay);
  loadFiles(e.dataTransfer?.files);
});

// --- Worlds list (event delegation, list re-renders on changes) ---
worldsListEl.addEventListener("click", async (e) => {
  e.stopPropagation();
  const cacheBtn = e.target.closest(".world-cache");
  if (cacheBtn) {
    await handleCache(
      cacheBtn.dataset.source,
      cacheBtn.dataset.remoteId,
      cacheBtn.dataset.worldName,
      cacheBtn.dataset.thumbnailRemoteId || null,
    );
    return;
  }
  const deleteRemoteBtn = e.target.closest(".world-delete-remote");
  if (deleteRemoteBtn) { await handleDeleteRemote(deleteRemoteBtn.dataset.id); return; }
  const deleteBtn = e.target.closest(".world-delete");
  if (deleteBtn) { await handleDelete(deleteBtn.dataset.id); return; }
  const item = e.target.closest(".world-card");
  if (item) await handleEnter(item);
});

// Tap on world body = enter. Two cases:
//   - cached entry  → switchToWorld (read IDB blob + parse)
//   - uncached      → streamOpenWorld (download + parse, no IDB write)
//
// Order: LOAD FIRST, then enter VR / lock pointer. The load runs while
// the user is still in menu state — DOM menu covers the canvas so the
// previous world's geometry isn't visible, and setWorld() does an
// atomic swap when the new world is parsed. No blackout needed.
//
// User-gesture: requestSession / pointer-lock both need a "transient
// activation" that lasts ~5s after a click in Chrome. If the load
// finishes inside that window we fire the request automatically. If
// not, we show the enter prompt — a full-screen "Tap to enter" overlay
// that solicits a fresh gesture from the user.
const GESTURE_WINDOW_MS = 4000;     // safe margin under Chrome's ~5s

async function handleEnter(item) {
  if (worldSession.loading) return;
  hideEnterPrompt();

  const id = item.dataset.id;
  const source = item.dataset.source;
  const remoteId = item.dataset.remoteId;
  const name = item.dataset.worldName
    || item.querySelector(".world-name")?.textContent
    || id || remoteId || "world";
  const isCurrent = worldSession.isCurrent({ id, source, remoteId });

  const gestureTime = performance.now();

  if (id) {
    // Cached world. ALWAYS check the cloud etag before entering — this is the
    // fix for "artist updated the glb but I have to switch away and back to
    // see it". cacheWorld does a conditional fetch: an etag-only round-trip
    // when unchanged, a full download only when the artist actually changed
    // the file, updating the IDB blob + remoteEtag in place. Offline / 304 /
    // local-source all resolve to the existing record, so we still enter with
    // whatever bytes we have.
    let rec = await getWorld(id);
    if (rec?.remoteId && rec.source !== "local") {
      rec = (await cacheWorld(rec.source, rec.remoteId, rec.name, { quietErrors: true })) || rec;
    }
    // Re-parse when this isn't the live world, OR when the scene in memory was
    // built from an older etag than what's now in IDB.
    const stale = !isCurrent || rec?.remoteEtag !== worldSession.loadedEtag;
    if (stale) await switchToWorld(id, { force: true });
  } else {
    // Uncached / streamed — always fetches fresh bytes anyway.
    if (!isCurrent) await streamOpenWorld(source, remoteId, name);
  }

  // Bail if the load failed (current state didn't move to the target).
  if (!worldSession.isCurrent({ id, source, remoteId })) return;

  if (performance.now() - gestureTime < GESTURE_WINDOW_MS) {
    enterImmersive();
  } else {
    showEnterPrompt(name);
  }
}

// Re-fetch + re-parse the world the user is currently standing in. Invoked by
// the in-VR live-reload shortcut (both grips held — see xrControls.js) so an
// artist iterating in Blender → OneDrive can see the new export WITHOUT
// leaving immersive VR (the DOM gallery is invisible inside a Quest session).
// Reuses the exact same conditional-fetch + force-reparse path as handleEnter.
async function liveReloadCurrentWorld() {
  if (worldSession.loading) return;
  if (worldSession.id) {
    const rec = await getWorld(worldSession.id);
    if (rec?.remoteId && rec.source !== "local") {
      // quiet: the DOM progress bar isn't visible in immersive VR anyway.
      await cacheWorld(rec.source, rec.remoteId, rec.name, { quiet: true }).catch(() => {});
    }
    await switchToWorld(worldSession.id, { force: true });
  } else if (worldSession.source && worldSession.remoteId) {
    // Streamed (uncached) world — re-stream fresh bytes in place.
    const { source, remoteId } = worldSession;
    await streamOpenWorld(source, remoteId, hudName.textContent || "world");
  }
}

// Fire VR session / pointer-lock using whatever live user activation the
// caller has. Caller must be inside a fresh-enough gesture context.
function enterImmersive() {
  if (xrSupported && !renderer.xr.isPresenting) enterVR();
  else tryLock();
}

function showEnterPrompt(name) {
  enterPromptName.textContent = name;
  show(enterPrompt);
}
function hideEnterPrompt() {
  hide(enterPrompt);
}
enterPromptButton.addEventListener("click", (e) => {
  e.stopPropagation();
  hideEnterPrompt();
  enterImmersive();
});
enterPromptCancel.addEventListener("click", (e) => {
  e.stopPropagation();
  hideEnterPrompt();
});

// ↓ button on uncached entries. Persists the blob to IDB and runs the
// optimizer — but does NOT enter the world. User can tap the body afterwards
// (or right now to enter and re-render from IDB on next session).
async function handleCache(source, remoteId, name, thumbnailRemoteId = null) {
  const rec = await cacheWorld(source, remoteId, name, { thumbnailRemoteId });
  if (rec) await refreshThumbnailForRec(rec, thumbnailRemoteId);
  await renderWorldsList();
}

// × button. Local-cache delete only (does NOT touch the cloud). For
// remote-backed records we write a tombstone pinned to the current etag
// so the next mergeRemoteList won't silently re-discover and resurrect
// the row — see docs/20260524-sync-constraints.md constraint #2 + etag-pinning.
// A later cloud-side change to the same item (new etag) invalidates
// the tombstone automatically (we re-discover the new version).
async function handleDelete(id) {
  if (id === worldSession.id) return;  // can't delete the currently-loaded world
  const record = await getWorld(id);
  if (!record) return;
  const msg = record.source === "local"
    ? `Delete "${record.name}"?\n\nLocal uploads have no remote copy — this can't be undone.`
    : `Remove "${record.name}" from cache?\n\nThe cloud copy stays; you can ↓ it again anytime. ` +
      `Background sync won't re-add it as available until the cloud version changes.`;
  if (!confirm(msg)) return;
  if (record.remoteId) {
    await insertTombstone(record.source, record.remoteId, record.remoteEtag);
  }
  await deleteWorld(id);
  await renderWorldsList();
}

// "Delete from OneDrive too" — for cached worlds with source="onedrive".
// Removes the remote item via Graph + the local IDB record. Permanent;
// scarier confirm dialog. Other devices' cached copies are unaffected at
// the time of deletion, but their next background sync will see the file
// is gone (the local record stays; user can × it manually).
async function handleDeleteRemote(id) {
  if (id === worldSession.id) return;
  const record = await getWorld(id);
  if (!record || record.source !== "onedrive" || !record.remoteId) return;
  const ok = confirm(
    `Delete "${record.name}" from OneDrive?\n\n` +
    `This affects all your devices: the file will be removed from your ` +
    `OneDrive RealHome folder permanently. Other devices that still have ` +
    `it cached will keep their local copy until they refresh.\n\n` +
    `This can't be undone.`
  );
  if (!ok) return;
  // Per constraint #2 / P1.10: cloud-delete failure aborts the whole op
  // (don't pretend it's gone if it isn't). User retries when online.
  const provider = getProvider(record.source);
  try {
    await provider.delete(record.remoteId);
  } catch (err) {
    logError(`delete-remote:${record.remoteId}`,
      `OneDrive delete failed (try again when online): ${err.message || err}`);
    return;
  }
  // Defensive tombstone — if cloud delete propagation lags, this stops
  // a fast follow-up mergeRemoteList from resurrecting the row.
  await insertTombstone(record.source, record.remoteId, record.remoteEtag);
  await deleteWorld(id);
  await renderWorldsList();
}

// --- World loading paths ---
//
// loadFiles is the local-side ingest path (file picker + drag/drop): one glb,
// plus the picture that came with it as its cover. Per
// constraint #4 (in-app upload semantics):
//   - signed in at drag time → save locally + mark pendingUpload=true,
//     push opportunistically. Retry across sessions until success.
//   - NOT signed in → save locally, NO pendingUpload (consent doesn't
//     extrapolate to "push to whatever cloud I might add later").
//
// Either way: world is immediately playable from IDB. The push runs in
// background via flushPendingUploads.
// HUD surface — status line, progress bar, deduped error log, upstream-update
// toast. Created here (before worldLifecycle, which injects a few of these) and
// destructured back into the names the rest of app.js already uses.
const hud = createHud({
  hudStatus, progressBar, progressFill, progressLabel,
  errorLog, worldUpdateToast, worldUpdateText, makeIcon,
});
const {
  setStatus, showProgress, hideProgress,
  showLoading, updateLoading, hideLoading,
  logError, clearError, showWorldUpdateToast,
} = hud;

// Worlds gallery view — owns the world-list DOM rendering + the render-token
// race guard. Cards carry dataset attrs; app.js's click delegation dispatches.
const { renderWorldsList } = createGalleryView({ worldsListEl, logError, clearError });

// The single owner of the load skeleton (guard, install-then-adopt ordering,
// error triad, cleanup). The three loaders below supply only their byte source.
const worldLifecycle = createWorldLifecycle({
  worldSession, installWorld, renderWorldsList, setStatus, hideLoading, logError,
});

// PC 屏幕：一个接收器 + 全屏看 + 房间里的屏幕（挂在 scene 下，换世界不受影响）。
const pcScreen = createPcScreen({
  scene, camera, playerRig, xr: renderer.xr, worldSession,
  inRoom: () => hasWorld() && (renderer.xr.isPresenting ||
    (flat.isLocked() && [overlay, pauseOverlay, enterPrompt].every(el => el.classList.contains("hidden")))),
  getSetting, setSetting, openDrawer, closeDrawer, els: pcScreenEls,
});
// 无头测试用的只读快照（网址带 ?pcScreenDebug 才挂；不含地址和口令）。
if (new URLSearchParams(location.search).has("pcScreenDebug")) window.__pcScreenDebug = () => pcScreen.debugState();

async function loadFiles(files) {
  if (!files?.length) return;
  const { world: file, cover } = pickWorldAndCover(files);
  if (!file) { setStatus("not a .glb/.gltf"); return; }
  await worldLifecycle.run(`upload:${file.name}`, async () => {
    hudName.textContent = file.name;
    showLoading("Loading", file.name, -1);
    const finalBlob = file instanceof Blob ? file : new Blob([file], { type: "model/gltf-binary" });
    const result = await loadGlbFromBlob(finalBlob, file.name);

    // Save first (pinned, source=local). pendingUpload depends on whether the
    // user is signed in RIGHT NOW (their drag-time intent) — don't await an
    // account fetch on the critical path; flushPendingUploads reconciles. The
    // record is COMPLETE before install, so an interrupted load leaves a valid
    // saved world, never a half-create (interrupt = cancel red-line).
    const signedIn = await isSignedInQuick();
    const record = await addWorld(finalBlob, file.name, {
      source: "local",
      pinned: true,
      pendingUpload: signedIn,
      thumbnail: cover,
    });
    return {
      result,
      name: file.name,
      record,
      status: signedIn ? "saved, uploading…" : "saved locally",
      onDone: () => { if (signedIn) flushPendingUploads().catch(() => {}); },
    };
  }, { failStatus: "save failed" });
}

// Lightweight signed-in check used by drag-time intent. Doesn't kick off
// MSAL init — if MSAL hasn't loaded, we report "not signed in" (which is
// a safe default — won't auto-push to a cloud we can't reach anyway).
async function isSignedInQuick() {
  if (!isOneDriveConfigured()) return false;
  try {
    const { getAccount } = await import("./onedriveAuth.js");
    return !!(await getAccount());
  } catch {
    return false;
  }
}

// Push one record to its provider's cloud. Used by flushPendingUploads.
// Handles collision via three-option prompt (overwrite / rename / defer).
// Returns one of: "ok" (record upgraded to source=onedrive), "deferred"
// (user chose keep-local-don't-upload), "skip" (provider not available
// right now, try again later), "fail" (logged the error).
async function pushRecord(rec) {
  if (!rec || !rec.blob || !rec.pendingUpload) return "skip";
  // Where is this record going? If source is "local", it needs to migrate
  // to the OneDrive source on success. If already "onedrive" (e.g. a
  // retry after offline), keep current source.
  const targetSource = rec.source === "local" ? "onedrive" : rec.source;
  const provider = getProvider(targetSource);
  if (!provider || typeof provider.upload !== "function") return "skip";
  // Signed-in gate. flushPendingUploads also checks this before iterating
  // but worth being defensive.
  if (targetSource === "onedrive") {
    try {
      const { getAccount } = await import("./onedriveAuth.js");
      if (!(await getAccount())) return "skip";
    } catch { return "skip"; }
  }

  // Collision precheck — see constraint P1.6 ("default preserve both,
  // not overwrite") and #7 ("surface duplicates, require rename").
  let existing = null;
  try {
    existing = provider.getItemByName ? await provider.getItemByName(rec.name) : null;
  } catch (err) {
    logError(`upload:${rec.name}`, `precheck: ${err.message || err}`);
    return "fail";
  }
  let overwrite = false;
  let uploadName = rec.name;
  if (existing && existing.remoteId !== rec.remoteId) {
    // Three-option prompt. We use one confirm() (overwrite Y/N) and a
    // follow-up confirm() (rename Y / skip N) for portability. A nicer
    // modal UI is a future task.
    const wantsOverwrite = confirm(
      `"${rec.name}" already exists on OneDrive (modified ` +
      `${existing.size ? formatBytes(existing.size) : "?"}).\n\n` +
      `OK = overwrite the cloud version with your local copy.\n` +
      `Cancel = keep both (you'll be asked how next).`
    );
    if (wantsOverwrite) {
      overwrite = true;
    } else {
      const rename = confirm(
        `Upload as a renamed copy?\n\n` +
        `OK = upload as "${rec.name.replace(/\.glb$/i, "")} (offline copy).glb"\n` +
        `Cancel = keep this file local-only, don't upload (you can ↑ later)`
      );
      if (rename) {
        uploadName = rec.name.replace(/\.glb$/i, " (offline copy).glb");
      } else {
        await applySyncPatch(rec.id, { pendingUpload: false, uploadDeferred: true });
        return "deferred";
      }
    }
  }

  showProgress(`Uploading ${uploadName} to OneDrive…`, 0);
  try {
    const result = await provider.upload(uploadName, rec.blob, {
      overwrite,
      onProgress: (loaded, total) => {
        const f = total > 0 ? loaded / total : -1;
        const label = total > 0
          ? `Uploading ${uploadName}… ${formatBytes(loaded)} / ${formatBytes(total)}`
          : `Uploading ${uploadName}… ${formatBytes(loaded)}`;
        showProgress(label, f);
      },
    });
    hideProgress();
    await applySyncPatch(rec.id, {
      source: targetSource,
      remoteId: result.remoteId,
      remoteEtag: result.etag,
      remoteName: uploadName,
      name: uploadName,        // if we suffixed, reflect locally too
      pendingUpload: false,
      remoteFound: true,
      lastSyncedAt: Date.now(),
    });
    await pushCover(provider, rec, uploadName, overwrite);
    return "ok";
  } catch (err) {
    hideProgress();
    logError(`upload:${rec.name}`, `OneDrive upload: ${err.message || err}`);
    return "fail";
  }
}

// Upload the cover the user dropped in with a world, next to that world and
// under its name. Runs after the world itself is safely up; a failure here is
// logged and leaves the local cover in place.
async function pushCover(provider, rec, worldName, overwrite) {
  if (!rec.thumbnail || rec.thumbnailRemoteId) return;
  const name = coverNameFor(worldName, rec.thumbnail);
  try {
    const up = await provider.upload(name, rec.thumbnail, { overwrite });
    await applySyncPatch(rec.id, { thumbnailRemoteId: up.remoteId, thumbnailEtag: up.etag });
  } catch (err) {
    logError(`upload:${name}`, `OneDrive upload (cover): ${err.message || err}`);
  }
}

// Iterate all pendingUpload records and try to push each. Triggered on:
//   - app boot (after MSAL init)
//   - window.online event
//   - sign-in success
//   - drag-drop (kicks one off immediately)
// No polling. No aggressive retry on failure — failed records keep
// pendingUpload=true; next opportunity tries again.
let _flushInFlight = false;
async function flushPendingUploads() {
  if (_flushInFlight) return;
  _flushInFlight = true;
  try {
    if (!isOneDriveConfigured()) return;
    const { getAccount } = await import("./onedriveAuth.js");
    const account = await getAccount();
    if (!account) return;
    const all = await listWorlds();
    const pending = all.filter((w) => w.pendingUpload && !w.uploadDeferred && w.blob);
    if (pending.length === 0) return;
    for (const w of pending) {
      const outcome = await pushRecord(w);
      if (outcome === "ok") {
        await renderWorldsList().catch(() => {});
      }
      // "fail" / "skip" / "deferred" don't trigger re-render of others;
      // pendingUpload stays true for failures, will retry next chance.
      if (outcome === "fail" || outcome === "skip") break;  // stop on first error
    }
  } catch (err) {
    console.warn("flushPendingUploads:", err);
  } finally {
    _flushInFlight = false;
  }
}

// `force` re-parses even when id === current.id — used to swap in freshly-
// synced bytes for the world the user is already standing in (live reload).
async function switchToWorld(id, { force = false } = {}) {
  if (id === worldSession.id && !force) return;   // same world, no-op (not a busy guard)
  await worldLifecycle.run(`load:${id}`, async () => {
    setStatus("loading…");
    showLoading("Loading", "", -1);
    const record = await getWorld(id);
    if (!record || !record.blob) throw new Error("world not found");
    showLoading("Loading", record.name, -1);
    const result = await loadGlbFromBlob(record.blob, record.name);
    await touchWorld(id);
    return { result, name: record.name, record };   // scene will reflect this record's etag
  });
}

// Open an uncached (provider-available) world without persisting. Fresh bytes
// every time — slower than a cached open, but doesn't fill IDB for one-shot
// previews. User can tap ↓ separately to persist.
async function streamOpenWorld(source, remoteId, name) {
  await worldLifecycle.run(`stream:${source}:${remoteId}`, async () => {
    setStatus("loading…");
    hudName.textContent = name;
    showLoading("Downloading", name, 0);
    const p = getProvider(source);
    if (!p) throw new Error(`no provider for ${source}`);
    const result = await p.fetch(remoteId, undefined, (loaded, total) => {
      const f = total > 0 ? loaded / total : -1;
      const det = total > 0
        ? `${name} · ${formatBytes(loaded)} / ${formatBytes(total)}`
        : `${name} · ${formatBytes(loaded)}`;
      updateLoading("Downloading", det, f);
    });
    if (!result) throw new Error("source unavailable");
    updateLoading("Loading", name, -1);
    const parsed = await loadGlbFromBlob(result.blob, name);
    // streamed = not in IDB → adopt by (source, remoteId), id null, etag from parse.
    return {
      result: parsed,
      name,
      adoptOverrides: { id: null, source, remoteId, loadedEtag: result.etag ?? null },
    };
  });
}

function installWorld(result, name) {
  // Tear down the old collision system before the geometry it referenced is
  // disposed by setWorld. We cloned the geometry into the BVH so this is
  // strictly for releasing the BVH and the clones.
  if (current.collision) {
    current.collision.dispose();
    current.collision = null;
  }

  current.root = result.root;
  current.skyboxes = result.skyboxes;
  current.colliders = result.colliders;
  setWorld(result.root);

  // Build collision from the world's `_collider` meshes. updateMatrixWorld
  // ensures the BVH bakes correct world transforms (the freshly-added root may
  // not have current matrixWorld yet).
  if (result.colliders.length) {
    result.root.updateMatrixWorld(true);
    current.collision = createCollision(result.colliders);
  }

  // Spawn convention: if the glb has an Empty named `_spawn` (or just
  // `spawn`), the player resets to its world-space position + Y rotation.
  // Otherwise falls back to (0, 0, 0). See worldLoader.extractSpawn.
  player.setSpawnPoint(result.spawn);
  // Reset player to spawn. In VR, reset captures the current HMD pose as
  // tracking_origin so the user lands at virtual origin regardless of where
  // local-floor anchored.
  player.reset();
  // Flat mode: PointerLockControls owns camera.quaternion via mouse-look.
  // player.reset() doesn't touch it (mouse-look state is rig-relative).
  // On world swap we want a clean look-forward — otherwise the user lands
  // in the new world still pitched 60° up because that's where their
  // mouse left off in the previous world.
  if (!renderer.xr.isPresenting) camera.quaternion.identity();
  hudName.textContent = name;
  // 网页标题永远只是「RealHome」（index.html 写死）：世界名进标题 = 浏览器历史按世界名记那个地址
  //   （user 2026-10-14「就放一个自己的名字，不解释，google也这么干的」，全家族同一标准）。Quest 后台面板照样读到「RealHome」。
  const note = [];
  if (result.skyboxes.length) note.push(`skybox×${result.skyboxes.length}`);
  if (result.colliders.length) note.push(`collider×${result.colliders.length}`);
  if (result.spawn) note.push("spawn");
  setStatus(note.join(" · "));
}

// --- Provider-based cache (unifies bundled / onedrive) ---
// Fetches the latest bytes via the provider and writes to IDB. No optimize
// pass — bytes are stored verbatim (the artist's Blender export is the
// authoritative form). Failure during download = no IDB write.
//
// `quiet`: suppresses the HUD chatter for background invalidation checks.
// `thumbnailRemoteId`: when provided (and the provider has fetchThumbnail),
//                      remembered so the cover can be pulled into IDB after
//                      the world is saved (refreshThumbnailForRec).
// `quietErrors`: keep the download progress bar, but don't write a persistent
// error-log entry / "fetch failed" status when the fetch dies. Used by the
// enter-time freshness check (handleEnter) so a re-enter while offline doesn't
// spam the menu's error log — the cached bytes are served regardless.
async function cacheWorld(source, remoteId, name, opts = {}) {
  const { quiet = false, quietErrors = false, thumbnailRemoteId = null } = opts;
  const p = getProvider(source);
  if (!p) throw new Error(`no provider for source=${source}`);
  const existing = await findByRemoteId(source, remoteId);
  // Manual ↓ supersedes any tombstone for this (source, remoteId).
  // (Background mergeRemoteList respects tombstones; explicit user action
  // doesn't.) Idempotent — no-op if no tombstone exists.
  if (!quiet) await deleteTombstone(source, remoteId).catch(() => {});
  if (!quiet) showProgress(`Downloading ${name}…`, 0);
  let result;
  try {
    result = await p.fetch(remoteId, existing?.remoteEtag, (loaded, total) => {
      if (quiet) return;
      const f = total > 0 ? loaded / total : -1;
      const label = total > 0
        ? `Downloading ${name}… ${formatBytes(loaded)} / ${formatBytes(total)}`
        : `Downloading ${name}… ${formatBytes(loaded)}`;
      showProgress(label, f);
    });
  } catch (err) {
    if (!quiet) hideProgress();
    if (!quiet && !quietErrors) {
      setStatus("fetch failed");
      logError(`cache:${source}:${remoteId}`, `fetch ${name}: ${err.message || err}`);
    }
    return existing || null;
  }
  if (!result) {
    if (!quiet) hideProgress();
    return existing;
  }

  // No optimize pass. Write the bytes straight to IDB.
  if (!quiet) hideProgress();
  let rec;
  if (existing) {
    await updateRemoteSync(existing.id, result.blob, result.etag);
    rec = await getWorld(existing.id);
  } else {
    rec = await addWorld(result.blob, name, {
      source, remoteId, remoteEtag: result.etag,
      thumbnailRemoteId,                     // remember for offline re-display
    });
  }
  if (!quiet) setStatus("");
  return rec;
}

// Bring a cached world's cover up to date. Called from:
//   - handleCache (manual ↓): grabs the first cover at cache time
//   - checkRemoteUpdates (background): the listing says which cover the world
//     has NOW — added after caching, replaced by another file, or edited
// `thumbId` / `etag` come from the provider.list() entry. Same id + same etag
// + bytes already here = nothing to download.
// Failure is silent — the gradient placeholder is the fallback.
async function refreshThumbnailForRec(rec, thumbId, etag = "") {
  if (!rec || !thumbId) return;
  if (rec.thumbnail && etag && rec.thumbnailRemoteId === thumbId && rec.thumbnailEtag === etag) return;
  const p = getProvider(rec.source);
  if (!p?.fetchThumbnail) return;
  try {
    const blob = await p.fetchThumbnail(thumbId);
    if (blob) {
      await applySyncPatch(rec.id, {
        thumbnail: blob, thumbnailRemoteId: thumbId, thumbnailEtag: etag || null,
      });
      renderWorldsList().catch(() => {});
    }
  } catch (err) {
    console.warn(`refreshThumbnail ${rec.name}:`, err);
  }
}

// Background sync: per-provider merge + cached-record content refresh.
// Per docs/20260524-sync-constraints.md:
//   - List failure → no record mutation at all (U3 — only successful
//     lists can flip remoteFound)
//   - Empty-list safety net (#2 detail) — refuse to batch-ghost when 0
//     items returned but we had N cached for that source
//   - Per-item: mark remoteFound, clear stale tombstones (etag mismatch),
//     conditional content refresh, thumbnail refresh
// Stub creation deferred: v1 doesn't materialize remote-only items into
// IDB rows; the render layer synthesizes them from provider.list().
async function checkRemoteUpdates() {
  const cached = await listWorlds();
  for (const p of providers) {
    if (typeof p.list !== "function") continue;
    const cachedForSource = cached.filter((w) => w.source === p.source && w.remoteId);

    let items;
    try {
      items = await p.list();
    } catch (err) {
      console.warn(`mergeRemoteList ${p.source} failed:`, err.message || err);
      continue;       // no signal → no mutation
    }
    const seen = new Map();
    for (const it of items) seen.set(it.remoteId, it);

    // Empty-list safety net: if remote returned [] but local has cached
    // records for this source, assume transient and DO NOT batch-ghost.
    // Per-item processing still runs for items that ARE in the list.
    const ghostingAll = items.length === 0 && cachedForSource.length > 0;
    if (ghostingAll) {
      console.warn(`mergeRemoteList ${p.source}: empty list but ${cachedForSource.length} cached — safety net engaged, skipping ghost marks`);
    }

    // Per-cached-record: remoteFound flip + content refresh
    for (const w of cachedForSource) {
      const matchingItem = seen.get(w.remoteId);
      if (matchingItem) {
        // Found upstream. Un-ghost, follow a rename, drop a removed cover;
        // then refresh content if etag changed.
        const patch = cloudFactsPatch(w, matchingItem);
        if (Object.keys(patch).length) {
          await applySyncPatch(w.id, { ...patch, lastSyncedAt: Date.now() });
        }
        cacheWorld(w.source, w.remoteId, patch.name || w.name, { quiet: true })
          .then((rec) => {
            if (rec && rec.remoteEtag !== w.remoteEtag) {
              const isCurrent = worldSession.isCurrent({ id: rec.id, source: rec.source, remoteId: rec.remoteId });
              showWorldUpdateToast(rec.name, isCurrent);
              renderWorldsList().catch(() => {});
            }
          })
          .catch((err) => console.warn(`refresh ${w.source}:${w.remoteId}:`, err));
        refreshThumbnailForRec(w, matchingItem.thumbnailRemoteId, matchingItem.thumbnailEtag)
          .catch(() => {});
      } else if (!ghostingAll) {
        // Genuinely missing from a successful list → mark ghost.
        // Keep blob (constraint P1.8 — ghosts never auto-delete).
        if (w.remoteFound !== false) {
          await applySyncPatch(w.id, { remoteFound: false });
        }
      }
    }

    // Stale tombstone GC: for any item currently in the remote list with
    // an etag different from a stored tombstone, clear the tombstone so
    // the new version isn't suppressed forever (constraint P1.7).
    for (const it of items) {
      const stillMatches = await isTombstoned(p.source, it.remoteId, it.etag);
      if (!stillMatches) {
        await deleteTombstone(p.source, it.remoteId).catch(() => {});
      }
    }
  }
  renderWorldsList().catch(() => {});
}


// --- OneDrive sign-in UI ---
// Wires the sign-in / sign-out buttons. Sign-in is interactive (loginRedirect
// reloads the page). On boot we drain MSAL's redirect state and refresh the
// status row.
async function refreshOneDriveStatus() {
  if (!isOneDriveConfigured()) {
    hide(onedriveBar);
    hide(menuToggleBadge);
    return;
  }
  show(onedriveBar);
  try {
    const { getAccount } = await import("./onedriveAuth.js");
    const account = await getAccount();
    if (account) {
      onedriveStatus.textContent = `Signed in: ${account.username}`;
      hide(onedriveSignIn);
      show(onedriveSignOut);
      hide(menuToggleBadge);
    } else {
      onedriveStatus.textContent = "Not signed in";
      show(onedriveSignIn);
      hide(onedriveSignOut);
      // Show the orange dot on the hamburger — hints there's a sign-in
      // action available inside, without putting sign-in UI in the main area.
      show(menuToggleBadge);
    }
  } catch (err) {
    // MSAL bundle failed to load, init threw, etc. Leave the bar in its
    // default "Not signed in" state — the user can still click sign-in to
    // retry, and everything else (bundled / cached worlds) keeps working.
    // No errorLog: this fires on every boot when offline; would be noise.
    console.warn("OneDrive status refresh failed:", err);
  }
}
onedriveSignIn.addEventListener("click", async (e) => {
  e.stopPropagation();
  try {
    const { signIn } = await import("./onedriveAuth.js");
    await signIn();   // navigates away — code below doesn't run
  } catch (err) {
    logError("onedrive:signin", `sign-in failed: ${err.message || err}`);
  }
});
onedriveSignOut.addEventListener("click", async (e) => {
  e.stopPropagation();
  try {
    const { signOut } = await import("./onedriveAuth.js");
    await signOut();   // local cache clear only — no navigation
    await refreshOneDriveStatus();
    await renderWorldsList();   // re-render so OneDrive entries drop out
  } catch (err) {
    logError("onedrive:signout", `sign-out failed: ${err.message || err}`);
  }
});

// --- Boot ---
// Menu-first: don't auto-load any world. Entering a world (cached or
// available) always requires the user to tap it — which they have to do
// anyway because WebXR session entry / pointer-lock both need a user gesture.
//
// Render order:
//   1. (sync) Show OneDrive sign-in bar in default state so the button is
//      visible on first paint — DO NOT await MSAL init here.
//   2. Render cached worlds list (no provider calls yet).
//   3. (async, background) Drain MSAL redirect + probe. If signed in, swap
//      bar to "Signed in: ..." and re-render to show OneDrive entries.
//
// MSAL.initialize() + handleRedirectPromise() + silent token probe can take
// several seconds (especially when the silent-renew iframe lands on a
// chrome-error page during a redirect URI mismatch — see docs). Blocking
// the menu paint on this == "user sees no Sign in button for many seconds."
async function bootstrap() {
  await migrateLegacyTombstones();          // one-shot from previous localStorage build

  // Restore persisted settings (seated mode, future locomotion knobs).
  // Sync write to player.setSeatedBump so the rig position is correct
  // before the first frame.
  const seatedMode = !!(await getSetting("seatedMode", false));
  seatedToggle.checked = seatedMode;
  player.setSeatedBump(seatedMode ? SEATED_BUMP_M : 0);

  // Show the OneDrive bar synchronously with the default "Not signed in"
  // state. If MSAL later discovers a cached account, refreshOneDriveStatus()
  // swaps the text + button visibility.
  if (isOneDriveConfigured()) {
    show(onedriveBar);
    onedriveStatus.textContent = "Not signed in";
    show(onedriveSignIn);
    hide(onedriveSignOut);
  }

  await renderWorldsList();
  checkRemoteUpdates();

  // Quota check (constraint #2). If we're over 90% AND eviction would
  // free meaningful space → quietly evict the oldest unpinned. If we're
  // over 90% AND nothing is evictable (everything is pinned user data),
  // surface the warning — only the user can free space via Clean cache.
  checkStorageQuota().catch(() => {});

  // Kick off MSAL init in the background. When it resolves and we have an
  // active account:
  //   - refresh the sign-in bar
  //   - re-render worlds list (OneDrive provider now returns real entries)
  //   - on FIRST-EVER signin (hasEverSignedIn was false) and there are
  //     pre-existing local records, set them pendingUpload=true so the
  //     first-time-signin auto-promote runs. Migration guard: if there's
  //     already a cached MSAL account but hasEverSignedIn was never set
  //     (old user, pre-this-code), silently mark and skip auto-promote.
  //   - flushPendingUploads (handles both fresh pending and just-flagged)
  //
  // Failures here are silent (console only). MSAL flaking — offline, third-
  // party cookies blocked, Microsoft outage — must not surface as a red
  // banner. Bundled + local + cached-onedrive worlds remain fully usable.
  if (isOneDriveConfigured()) {
    (async () => {
      try {
        const { getPCA, getAccount } = await import("./onedriveAuth.js");
        await getPCA();
        const account = await getAccount();
        if (account) {
          const wasFirstTime = !(await hasEverSignedIn());
          await markSignedIn();
          if (wasFirstTime) {
            // Auto-promote ONLY when there's no prior tracked sign-in.
            // For users who had an MSAL cached account from before this
            // code shipped, wasFirstTime is technically true but we want
            // to be conservative — only auto-promote if the user has any
            // source=local records waiting AND hasn't expressed otherwise.
            const localPending = (await listWorlds()).filter((w) =>
              w.source === "local" && !w.uploadDeferred && !w.pendingUpload);
            for (const w of localPending) {
              await applySyncPatch(w.id, { pendingUpload: true });
            }
            if (localPending.length > 0) {
              setStatus(`Pushing ${localPending.length} local world(s) to OneDrive…`);
            }
          }
        }
        await refreshOneDriveStatus();
        await renderWorldsList();
        flushPendingUploads().catch(() => {});
      } catch (err) {
        console.warn("OneDrive boot failed (offline?):", err);
      }
    })();
  }
}

// Storage pressure check — see constraint #2 ("pinned data never auto-
// evicts"). Three tiers:
//   < 90%   : nothing to do
//   >= 90% AND something is unpinned : evict oldest unpinned silently
//   >= 90% AND everything is pinned  : surface a warning so the user
//                                       can Clean cache or × specific
//                                       worlds. We CANNOT silently delete
//                                       their pinned data.
async function checkStorageQuota() {
  const { usage, quota } = await getUsage();
  if (!quota || usage / quota < 0.9) return;
  const evictable = await getEvictableBytes();
  if (evictable > 0) {
    // Silent freeing — aim to bring usage to 70% by evicting unpinned.
    const target = usage - quota * 0.7;
    const freed = await evictUnpinnedLRU(target);
    console.log(`storage pressure: freed ${formatBytes(freed)} unpinned`);
    renderWorldsList().catch(() => {});
    return;
  }
  // All pinned — surface to user. The errorLog is the right channel
  // here (it persists in the menu and the user can dismiss).
  logError("storage:full",
    `Local storage is ${Math.round(usage / quota * 100)}% full (${formatBytes(usage)} of ${formatBytes(quota)}). ` +
    `Everything cached is pinned (your uploads / your manual ↓). ` +
    `Use Clean cache or × specific worlds to free space.`);
}

// Retry triggers for pendingUpload — per constraint #4 / P1.4 these are
// the event-driven opportunities (no polling).
window.addEventListener("online", () => {
  flushPendingUploads().catch(() => {});
  checkRemoteUpdates().catch(() => {});
});
// Menu reappear (controls.unlock, xr.sessionend) → also a good moment.
// The existing handlers in this file already call checkRemoteUpdates;
// add flushPendingUploads alongside.


// --- Render loop ---
// ── System tracking-reset handling ────────────────────────────────────────
//
// Quest's "Reset View" (long-press Meta button) fires `reset` on the
// XRReferenceSpace. We must compensate or roomscale interprets the
// apparent HMD jump as user-walked → player_pos drags into invalid
// space → user appears to fall through the floor. See docs/20260521-vr-locomotion.md.
//
// event.transform: an XRRigidTransform describing the new origin's pose
// in the OLD frame's coords. The yaw component tells us how much the
// reference frame rotated; we add that to player_rot so world heading
// stays stable. tracking_origin is snapped in handleTrackingReset.
//
// Capture-and-defer: we set a pending flag in the event handler and
// apply in the next animation tick, where camera.position is guaranteed
// to reflect the new reference frame.
let _pendingTrackingResetYaw = null;
let _resetListenerAttached = false;
const _resetQuat = new THREE.Quaternion();
const _resetEuler = new THREE.Euler(0, 0, 0, "YXZ");
function ensureResetListenerAttached() {
  if (_resetListenerAttached) return;
  if (!renderer.xr.isPresenting) return;
  const refSpace = renderer.xr.getReferenceSpace?.();
  if (!refSpace || typeof refSpace.addEventListener !== "function") return;
  refSpace.addEventListener("reset", (event) => {
    const t = event?.transform;
    if (!t) { _pendingTrackingResetYaw = 0; return; }
    _resetQuat.set(t.orientation.x, t.orientation.y, t.orientation.z, t.orientation.w);
    _resetEuler.setFromQuaternion(_resetQuat, "YXZ");
    _pendingTrackingResetYaw = _resetEuler.y;
  });
  _resetListenerAttached = true;
}
renderer.xr.addEventListener("sessionend", () => {
  _resetListenerAttached = false;
  _pendingTrackingResetYaw = null;
});

// Render loop. Two clocks:
//   - render dt (variable, tied to display refresh): drives camera-look,
//     the interpolated rig write, vignette, the render call itself.
//   - physics dt (fixed 1/60): drives player_pos / player_rot / tracking_origin
//     / velY / grounded / collision. Each step has identical numerical behavior
//     regardless of render rate (deterministic, engine-ready). Accumulator
//     pattern: residue < PHYS_DT carries to the next frame and is the interp
//     alpha; runs of multiple steps in one frame (tab-throttle spike) are
//     capped by MAX_PHYS_STEPS to prevent spiral-of-death.
//
// Display refresh ≠ 60 used to cause sub-frame translation jitter (visible as
// dash judder); render interpolation (below) fixes it, so the fixed rate no
// longer needs to match any particular display refresh.
// ── Fixed-dt physics (60 Hz) + render interpolation ──────────────────────
// Physics runs at a deterministic fixed 60 Hz (engine-integration-ready ground
// truth); the render frame INTERPOLATES the locomotion rig between the two
// latest physics states (alpha = accumulator/dt) → smooth at any display rate.
// The HMD/camera is never interpolated (the XR runtime owns it live). See
// docs/20260521-vr-locomotion.md.
const PHYS_DT = 1 / 60;
const MAX_PHYS_STEPS = 5;
const RENDER_DT_CAP = 0.1;     // last-resort safety cap on getDelta (browser tab spikes)
const clock = new THREE.Clock();
let physAccumulator = 0;
let wasPresenting = false;
// Render-interpolation snapshots (rig state {x,y,z,rotY}) — prev = state before
// the last physics step, cur = current state; the frame renders lerp(prev,cur,alpha).
const _prevRig = { x: 0, y: 0, z: 0, rotY: 0 };
const _curRig = { x: 0, y: 0, z: 0, rotY: 0 };
player.captureRigState(_prevRig);
player.captureRigState(_curRig);
function _copyRig(src, dst) { dst.x = src.x; dst.y = src.y; dst.z = src.z; dst.rotY = src.rotY; }

renderer.setAnimationLoop(() => {
  const renderDt = Math.min(RENDER_DT_CAP, clock.getDelta());
  const isXR = renderer.xr.isPresenting;

  // First XR frame: capture HMD pose into tracking_origin. Drop physics
  // accumulator so the new session starts clean.
  if (isXR && !wasPresenting) {
    player.reset();
    ensureResetListenerAttached();
    physAccumulator = 0;
  }
  wasPresenting = isXR;

  // System tracking-reset compensation (Quest "Reset View"). Must run
  // BEFORE any physics step consumes tracking_origin.
  if (isXR) {
    ensureResetListenerAttached();
    if (_pendingTrackingResetYaw !== null) {
      player.handleTrackingReset(_pendingTrackingResetYaw);
      _pendingTrackingResetYaw = null;
    }
  }

  // Per-render-frame: camera-look representation. In VR, the HMD writes
  // camera.position + camera.quaternion via WebXR. In flat, gamepad
  // smooth-look writes camera.quaternion here (PointerLockControls
  // handles mouse-look via mousemove events). Either way, camera state
  // is current for the upcoming render.
  // 全屏看开着：三维世界不收输入（这一帧的输入换成中立的；适配器照读，把按键的边沿取走）。
  const screenViewOpen = pcScreen.isViewOpen();
  if (!isXR && !screenViewOpen) flat.applyLook(renderDt);

  // Read gameplay inputs once per render frame. Same inputs are used by
  // all physics steps in this frame — that's correct (inputs don't
  // change between sub-frame physics ticks).
  const rawInputs = isXR ? xr.readInputs() : flat.readInputs();
  const inputs = screenViewOpen ? makeInputFrame() : rawInputs;

  // In-VR two-hand shortcuts (edge-latched in xrControls, fire once per press):
  //   L3+R3 held → live-reload current world (re-fetch + reparse).
  //   both grips → respawn to the world's spawn marker (player.reset).
  // Fire-and-forget; liveReloadCurrentWorld's `loading` guard serializes.
  if (isXR && inputs.reload) liveReloadCurrentWorld().catch(() => {});
  if (isXR && inputs.respawn) player.reset();

  // Fixed-dt physics + render interpolation. Snapshot the rig state BEFORE each
  // step into _prevRig (Gaffer "Fix Your Timestep"): after the loop, _prevRig =
  // state before the last step, _curRig = current state, and we render
  // lerp(prev, cur, alpha). HMD/camera is never interpolated.
  physAccumulator += renderDt;
  // Catch teleports that fired BEFORE the step loop this frame (respawn,
  // first-XR-frame reset, tracking reset) as well as in-loop snap-turns.
  let stepCount = 0, discontinuity = player.consumeDiscontinuity();
  while (physAccumulator >= PHYS_DT && stepCount < MAX_PHYS_STEPS) {
    player.captureRigState(_prevRig);
    if (isXR) player.stepVR(inputs, PHYS_DT);
    else      player.stepFlat(inputs, PHYS_DT);
    if (player.consumeDiscontinuity()) discontinuity = true;
    physAccumulator -= PHYS_DT;
    stepCount++;
  }
  if (stepCount === MAX_PHYS_STEPS) physAccumulator = 0;   // spike → drop residue
  player.captureRigState(_curRig);
  // A teleport/snap this frame → render the destination, don't smear across it.
  if (discontinuity) _copyRig(_curRig, _prevRig);
  player.writeRigLerp(_prevRig, _curRig, physAccumulator / PHYS_DT);

  // Vignette reads current HMD pose vs tracking_origin (HMD pose is live).
  vignette.update(isXR ? player.getVignetteAmount() : 0, renderDt);

  // PC 屏幕：摆放（进新世界 / 两个扳机 / T 键）、流的去向、贴图兜底更新。在物理步之后，相机已在这一帧的位置。
  pcScreen.frame(inputs.placeScreen);

  // ONE render pass, identical for flat and XR. Skyboxes are ordinary layer-0
  // meshes (worldConvention.applySkyboxTweaks) depth-sorted with everything else,
  // so PC and VR render byte-for-byte the same. Camera near/far are owned solely
  // by scene.js (config NEAR/FAR); nothing here mutates them.
  // 全屏看盖住整个窗口时（非 XR）不画三维，省电。
  if (isXR || !screenViewOpen) renderer.render(scene, camera);
});

// --- Service worker + PWA update detection (canonical 4-path pattern) ---
// The whole app-side SW lifecycle lives in swUpdates.js (register timing, the
// 4 detection paths, skip-waiting reload, force-reset, version watermark). Wired
// at MODULE TOP-LEVEL — do NOT move this call into an event listener (pitfall #0
// in swUpdates.js: a type=module `load` may already have fired). app.js owns the
// DOM handles + status line; swUpdates owns the SW wiring behind this one call.
installSwUpdates({ updateToast, updateReload, forceUpdateButton, drawerVersion, setStatus });

// --- Init ---
requestPersist().then((granted) => {
  console.log("persistent storage:", granted ? "granted" : "best-effort");
});
bootstrap();
pcScreen.load().catch((err) => console.warn("PC screen settings load failed:", err?.name || "error"));
