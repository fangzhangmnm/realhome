// PC 屏幕 · 这个功能的接线：设置那一节、接收器、全屏看、房间里的屏幕之间怎么连。
// created 2026-12-22 by Claude Opus 5.5
//
// 一个接收器（任何时候最多一路连接），两种看法各有自己的 <video>：
//   全屏看 = pcScreenFullView.js（二维）；房间里的屏幕 = pcScreenPanel.js（三维，挂在 scene 下）。
// 同一时间只有看得见的那个在播：全屏看开着 → 它播；否则当前有世界 → 房间里的屏幕播；都不是 → 都停。
// 只有真的有地方在显示画面时才去连主机（主机是「有人看才采集」的：停在菜单里不该让它白白采集）。
// edited by Claude Fable 5.2 2026-12-22：按需连接、画面来源。
//
// 设置存在本机（worldStore 的 getSetting / setSetting，不同步）；地址、口令只进接收器的目标，
// 不进日志、错误栏、状态字（test/pc-screen-guard.test.mjs 守着）。
// app.js 只做接线：建一次、启动时 load()、渲染循环里每帧 frame()。

import * as THREE from "three";
import { whepConnect } from "./pcScreenWhep.js";
import { createScreenReceiver } from "./pcScreenReceiver.js";
import { createPcScreenPanel } from "./pcScreenPanel.js";
import { createPcScreenFullView } from "./pcScreenFullView.js";
import {
  SETTINGS_KEY, PLACE_KEY,
  normalizeSettings, targetFromSettings, urlFromSettings, statusText, clampWidth, SOURCES,
  worldPlaceKey, readPlace, placeInFront,
} from "./pcScreenModel.js";
import { show, hide } from "./format.js";

const _eye = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * @param {Object} o
 * @param {THREE.Scene} o.scene
 * @param {THREE.Camera} o.camera
 * @param {THREE.Object3D} o.playerRig        玩家脚底（地面高取它的 y）
 * @param {any} o.xr                          renderer.xr
 * @param {{id: any, source: any, remoteId: any}} o.worldSession
 * @param {() => boolean} o.inRoom
 * @param {(k: string, fallback?: any) => Promise<any>} o.getSetting
 * @param {(k: string, v: any) => Promise<void>} o.setSetting
 * @param {() => void} o.openDrawer
 * @param {() => void} o.closeDrawer
 * @param {Object} o.els                      DOM（app.js 取好传进来）
 */
export function createPcScreen({ scene, camera, playerRig, xr, worldSession, inRoom, getSetting, setSetting, openDrawer, closeDrawer, els }) {
  let settings = normalizeSettings(null);
  let places = {};             // 世界键 → 位置。原样存回去，读的时候才检查（readPlace）
  let loaded = false;          // 设置读回来之前不摆放、不连
  let placedKey = null;        // 已经摆过的世界（换了世界才重新摆）
  let xrSession = null;
  let leaving = false;
  let running = false;         // 接收器现在是不是开着（有地方在显示画面才开）

  const receiver = createScreenReceiver({ connect: whepConnect, onChange: refresh });
  const panel = createPcScreenPanel({ scene });
  const view = createPcScreenFullView({
    ...els.view,
    getConnection: () => receiver.getConnection(),
    onOpenChange: () => route(),
  });

  // ── 状态字和流的去向 ───────────────────────────────────────────────
  function currentUrl() { return urlFromSettings(settings); }
  function panelShown() { return settings.enabled && !view.isOpen() && inRoom(); }
  // 现在有没有地方在显示画面：全屏看开着，或者在世界里（房间里的屏幕）。
  function hasConsumer() { return view.isOpen() || panelShown(); }
  function refresh() {
    els.watchButton.disabled = !loaded || !targetFromSettings(settings, location.protocol);
    const state = receiver.getState();
    const text = statusText(state, {
      enabled: settings.enabled, url: currentUrl(), pageProtocol: location.protocol,
      idle: loaded && !running,
    });
    els.statusEl.textContent = text;
    view.showStatus(text, state.status === "live");
    panel.setStatusText(text);
    route();
  }
  // 按需连接：有地方在显示画面、设置也齐了才开接收器；没有就停（主机那边 10 秒后停采集）。
  function syncReceiver() {
    if (!loaded) return;
    const wanted = hasConsumer();
    if (wanted === running) return;
    const t = wanted ? targetFromSettings(settings, location.protocol) : null;
    if (t && !running) { running = true; receiver.start(t); refresh(); }
    else if (!t && running) { running = false; receiver.stop(); refresh(); }
  }
  function route() {
    syncReceiver();
    const stream = receiver.getState().stream;
    const viewOpen = view.isOpen();
    panel.setVisible(panelShown());
    view.setStream(viewOpen ? stream : null);
    panel.setStream(!viewOpen && panelShown() ? stream : null);
  }

  // 设置改了：按新的设置重新开始（先停，再由 syncReceiver 按需要开）。
  function applyTarget() {
    if (running) { running = false; receiver.stop(); }
    if (settings.enabled) show(els.topButton); else hide(els.topButton);
    refresh();
  }
  function saveSettings() {
    setSetting(SETTINGS_KEY, { ...settings }).catch(() => {});
  }

  // ── 摆放 ─────────────────────────────────────────────────────────
  function placeHere(key) {
    camera.getWorldPosition(_eye);
    camera.getWorldDirection(_fwd);
    camera.getWorldQuaternion(_q);
    _up.set(0, 1, 0).applyQuaternion(_q);
    const pose = placeInFront({ eye: _eye, forward: _fwd, up: _up, floorY: playerRig.position.y, height: panel.height() });
    panel.setPose(pose);
    places = { ...places, [key]: pose };
    setSetting(PLACE_KEY, places).catch(() => {});
  }
  function placeForWorld(key) {
    const rec = readPlace(places[key]);
    if (rec) panel.setPose(rec); else placeHere(key);
  }

  // ── 页面 / 头显看不见时断开 ────────────────────────────────────────
  // VR 以会话为准，系统菜单遮挡也停。先更新去向再恢复，退出 XR 时不能闪连已隐藏的世界。
  function syncSuspend() {
    const hidden = leaving || (xrSession ? xrSession.visibilityState !== "visible" : document.hidden);
    if (hidden) receiver.suspend();
    route();
    if (!hidden) receiver.resume();
  }
  document.addEventListener("visibilitychange", syncSuspend);
  document.addEventListener("pointerlockchange", syncSuspend);
  window.addEventListener("pagehide", () => { leaving = true; syncSuspend(); });
  window.addEventListener("pageshow", () => { leaving = false; syncSuspend(); });
  xr.addEventListener("sessionstart", () => {
    xrSession = xr.getSession();
    xrSession?.addEventListener("visibilitychange", syncSuspend);
    view.close();
    syncSuspend();
  });
  xr.addEventListener("sessionend", () => {
    xrSession?.removeEventListener("visibilitychange", syncSuspend);
    xrSession = null;
    syncSuspend();
  });

  // ── 设置那一节 ───────────────────────────────────────────────────
  const { addressInput, passInput, sourceSelect, enabledToggle, widthInput, widthValue, topButton } = els;
  function showWidth(w) { widthValue.textContent = `${w.toFixed(1)} 米`; }
  function setInputsDisabled(d) {
    for (const el of [addressInput, passInput, sourceSelect, enabledToggle, widthInput]) el.disabled = d;
  }
  setInputsDisabled(true);
  addressInput.addEventListener("change", () => {
    if (!loaded) return;
    // 修改配对主机时不把旧口令自动发到新地址。
    const before = currentUrl();
    settings = { ...settings, address: addressInput.value };
    if (before && before !== currentUrl()) settings.pass = passInput.value = "";
    saveSettings();
    applyTarget();
  });
  passInput.addEventListener("change", () => {
    if (!loaded) return;
    settings = { ...settings, pass: passInput.value };
    saveSettings();
    applyTarget();
  });
  sourceSelect.addEventListener("change", () => {
    if (!loaded) return;
    settings = { ...settings, source: SOURCES.includes(sourceSelect.value) ? sourceSelect.value : settings.source };
    saveSettings();
    applyTarget();
  });
  enabledToggle.addEventListener("change", () => {
    if (!loaded) return;
    settings = { ...settings, enabled: !!enabledToggle.checked };
    saveSettings();
    applyTarget();
  });
  widthInput.addEventListener("input", () => {
    if (!loaded) return;
    const w = clampWidth(widthInput.value);
    settings = { ...settings, width: w };
    panel.setWidth(w);
    showWidth(w);
  });
  widthInput.addEventListener("change", () => { if (loaded) saveSettings(); });
  els.watchButton.addEventListener("click", () => { closeDrawer(); view.open(); });
  topButton.addEventListener("click", (e) => { e.stopPropagation(); view.open(); });
  refresh();                              // 设置读回来之前先显示「没开」

  return {
    /** 启动时读设置；开着且地址有效就连。网址带 ?screen=1 时直接打开全屏看（没配置好就打开抽屉）。 */
    async load() {
      const [rawSettings, rawPlaces] = await Promise.all([
        getSetting(SETTINGS_KEY, null),
        getSetting(PLACE_KEY, null),
      ]);
      settings = normalizeSettings(rawSettings);
      places = rawPlaces && typeof rawPlaces === "object" ? rawPlaces : {};
      addressInput.value = settings.address;
      passInput.value = settings.pass;
      sourceSelect.value = settings.source;
      enabledToggle.checked = settings.enabled;
      widthInput.value = String(settings.width);
      showWidth(settings.width);
      panel.setWidth(settings.width);
      syncSuspend();                      // 页面是在后台打开的：先记成暂停，回到前台才连
      loaded = true;
      setInputsDisabled(false);
      applyTarget();
      if (new URLSearchParams(location.search).get("screen") === "1") {
        if (targetFromSettings(settings, location.protocol)) view.open();
        else {
          openDrawer();
          addressInput.closest("section")?.scrollIntoView({ block: "nearest" });
        }
      }
    },

    /**
     * 渲染循环里每帧调一次（物理步之后、renderer.render 之前）。
     * @param {boolean} placeRequested 这一帧的 InputFrame.placeScreen
     */
    frame(placeRequested) {
      route();
      if (!loaded || !panelShown()) return;
      const key = worldPlaceKey(worldSession);
      if (key && key !== placedKey) { placedKey = key; placeForWorld(key); }
      if (placeRequested && key) placeHere(key);
      panel.update();
    },

    isViewOpen: () => view.isOpen(),
    closeView: () => view.close(),

    /** 调试用的只读快照（无头测试读它；不含地址和口令）。 */
    debugState() {
      const s = receiver.getState();
      return {
        status: s.status, reason: s.reason, width: s.width, height: s.height,
        streamId: s.stream?.id ?? null,        // 换了一路连接就会变（看「关了全屏看有没有重连」）
        enabled: settings.enabled, source: settings.source, running, quiet: !!s.quiet, viewOpen: view.isOpen(), placedKey,
        panel: panel.debugState(),
      };
    },
  };
}
