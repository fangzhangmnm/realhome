// PC 屏幕 · 全屏看（二维）。created 2026-12-22 by Claude Opus 5.5
//
// 盖住整个窗口的黑底层，里面一块 <video>（object-fit: contain）。左上角一条半透明的小工具条：
// 关闭、状态字、「数据」开关、「全屏」（浏览器支持 requestFullscreen 才显示）。点视频区域显示 / 隐藏工具条。
// 视频流、状态字由 pcScreen.js 给；这里不认识接收器的状态机，只在「数据」开着时每秒读一次当前连接的 getStats。

import { show, hide } from "./format.js";
import { videoInboundSample, statsDelta, formatStats } from "./pcScreenModel.js";

const STATS_INTERVAL_MS = 1000;

function quiet(p) { if (p && typeof p.catch === "function") p.catch(() => {}); }

/**
 * @param {Object} o
 * @param {HTMLElement} o.root
 * @param {HTMLVideoElement} o.video
 * @param {HTMLElement} o.bar
 * @param {HTMLElement} o.closeButton
 * @param {HTMLElement} o.statusEl
 * @param {HTMLElement} o.emptyEl          没画面时盖在中间的状态字
 * @param {HTMLElement} o.statsButton
 * @param {HTMLElement} o.statsEl
 * @param {HTMLElement} o.fullscreenButton
 * @param {() => ({pc: RTCPeerConnection}|null)} o.getConnection
 * @param {(open: boolean) => void} o.onOpenChange
 */
export function createPcScreenFullView({
  root, video, bar, closeButton, statusEl, emptyEl, statsButton, statsEl, fullscreenButton,
  getConnection, onOpenChange,
}) {
  let open = false;
  let statsOn = false;
  let statsTimer = null;
  let statsSeq = 0;          // 每次开 / 关「数据」换一个代号，迟到的 getStats 结果对不上就丢掉
  let prevConn = null;
  let prevSample = null;
  let callbackId = null;
  let lastPresentation = null;
  let maxGapMs = null;

  // 仅在数据栏可见时观察浏览器向合成器提交新帧的间隔。停看、换流都丢掉旧样本。
  function resetSamples(observe) {
    statsSeq++;
    prevConn = null;
    prevSample = null;
    lastPresentation = maxGapMs = null;
    if (callbackId != null) video.cancelVideoFrameCallback?.(callbackId);
    callbackId = null;
    statsEl.textContent = "正在取数据…";
    if (!observe || !video.srcObject || !video.requestVideoFrameCallback) return;
    const seq = statsSeq;
    function presented(_, meta) {
      if (seq !== statsSeq) return;
      const t = meta.presentationTime;
      if (Number.isFinite(t)) {
        if (lastPresentation != null && t > lastPresentation) maxGapMs = Math.max(maxGapMs ?? 0, t - lastPresentation);
        lastPresentation = t;
      }
      callbackId = video.requestVideoFrameCallback(presented);
    }
    callbackId = video.requestVideoFrameCallback(presented);
  }

  const canFullscreen = typeof root.requestFullscreen === "function" && document.fullscreenEnabled !== false;
  if (canFullscreen) show(fullscreenButton); else hide(fullscreenButton);

  function setStream(stream) {
    if (video.srcObject === stream) return;
    video.srcObject = stream;
    resetSamples(statsTimer != null);
    // 关了之后才回来的 play() 结果不用管：失败时画面区就是黑的，状态字照常显示。
    if (stream) quiet(video.play());
  }

  function showStatus(text, live) {
    statusEl.textContent = text;
    emptyEl.textContent = text;
    if (live) hide(emptyEl); else show(emptyEl);
  }

  async function sampleStats() {
    const my = statsSeq;
    const conn = getConnection();
    if (!conn) { prevConn = null; prevSample = null; return; }
    let report;
    try { report = await conn.pc.getStats(); } catch { return; }
    if (my !== statsSeq || !open || !statsOn || conn !== getConnection()) return;
    const cur = videoInboundSample(report);
    if (conn !== prevConn) { prevConn = conn; prevSample = cur; maxGapMs = null; return; }
    const d = statsDelta(prevSample, cur);
    prevSample = cur;
    statsEl.textContent = d ? formatStats(d, maxGapMs) : "正在取数据…";
    maxGapMs = null;
  }
  function startStats() {
    if (statsTimer != null) return;
    resetSamples(true);
    show(statsEl);
    sampleStats();
    statsTimer = setInterval(sampleStats, STATS_INTERVAL_MS);
  }
  function stopStats() {
    resetSamples(false);
    if (statsTimer != null) { clearInterval(statsTimer); statsTimer = null; }
    hide(statsEl);
  }

  function openView() {
    if (open) return;
    open = true;
    show(root);
    show(bar);
    if (statsOn) startStats();
    onOpenChange(true);
  }
  function closeView() {
    if (!open) return;
    open = false;
    stopStats();
    if (document.fullscreenElement === root) quiet(document.exitFullscreen?.());
    hide(root);
    onOpenChange(false);
  }

  // 点视频区域：显示 / 隐藏工具条。工具条自己身上的点击不算。
  root.addEventListener("click", (e) => {
    e.stopPropagation();
    if (bar.contains(e.target)) return;
    const hidden = bar.classList.toggle("hidden");
    if (hidden) stopStats(); else if (statsOn) startStats();
  });
  closeButton.addEventListener("click", (e) => { e.stopPropagation(); closeView(); });
  statsButton.addEventListener("click", (e) => {
    e.stopPropagation();
    statsOn = !statsOn;
    statsButton.setAttribute("aria-pressed", String(statsOn));
    if (statsOn && open) startStats(); else stopStats();
  });
  fullscreenButton.addEventListener("click", (e) => {
    e.stopPropagation();
    if (document.fullscreenElement) quiet(document.exitFullscreen?.());
    else quiet(root.requestFullscreen?.());
  });

  return {
    open: openView,
    close: closeView,
    isOpen: () => open,
    setStream,
    showStatus,
  };
}
