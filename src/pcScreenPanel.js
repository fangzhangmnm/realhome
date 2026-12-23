// PC 屏幕 · 房间里的屏幕（three.js 部分）。created 2026-12-22 by Claude Opus 5.5
//
// 一个 Group 直接挂在 scene 下、和 worldRoot 并列：换世界时 setWorld 只清 worldRoot，这块屏不受影响。
// 里面两块平面：前面是画面（VideoTexture；没画面时换成一张画着状态字的 CanvasTexture），
// 后面垫一块稍大一圈的黑背板当边框。普通的 layer-0 网格，跟着唯一那一遍渲染一起画（ADR-0001），
// 两只眼共用同一张贴图、每帧最多上传一次。
//
// 画面帧的更新：three r180 的 VideoTexture 靠 requestVideoFrameCallback 自己标 needsUpdate。
// XR 会话里这个回调触不触发没有核实，所以 update() 每个渲染帧被调一次做兜底：最近 RVFC_STALE_MS
// 没收到过视频帧回调、视频又在播，就在 currentTime 变了的那一帧手动标 needsUpdate。

import * as THREE from "three";
import { screenHeight, WIDTH_DEFAULT } from "./pcScreenModel.js";

const BORDER_M = 0.04;          // 背板比画面每边多出来的宽度
const BACK_OFFSET_M = 0.01;     // 背板在画面后面多远
const RVFC_STALE_MS = 250;
const CANVAS_W = 1024;          // 状态字画布，16:9（没画面时屏幕也按 16:9）
const CANVAS_H = 576;

export function createPcScreenPanel({ scene }) {
  const group = new THREE.Group();
  group.name = "pcScreen";
  group.visible = false;
  scene.add(group);

  // 屏幕自己的 <video>，不放进 DOM（不进版面就不会被浏览器当成「滚出视野的静音自动播放」暂停）。
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.setAttribute("playsinline", "");

  const videoTex = new THREE.VideoTexture(video);
  videoTex.colorSpace = THREE.SRGBColorSpace;

  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  const textTex = new THREE.CanvasTexture(canvas);
  textTex.colorSpace = THREE.SRGBColorSpace;

  // 两个材质各管一张贴图，换的时候换材质（不改 material.map：VideoTexture 和普通贴图的着色器参数不同）。
  const videoMat = new THREE.MeshBasicMaterial({ map: videoTex, toneMapped: false, fog: false });
  const textMat = new THREE.MeshBasicMaterial({ map: textTex, toneMapped: false, fog: false });
  const backMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, toneMapped: false, fog: false });

  const quad = new THREE.PlaneGeometry(1, 1);
  const screen = new THREE.Mesh(quad, textMat);
  screen.name = "pcScreenPicture";
  const back = new THREE.Mesh(quad, backMat);
  back.name = "pcScreenBack";
  back.position.z = -BACK_OFFSET_M;
  group.add(back, screen);

  let width = WIDTH_DEFAULT;
  let vw = 0, vh = 0;              // 当前按的画面像素尺寸（0 = 还没有画面，按 16:9）
  let showingVideo = false;
  let statusLine = null;

  // 自己的视频帧回调（three 的那条链在 VideoTexture 里面，看不到），只用来知道「最近有没有回调」。
  let lastRvfcAt = -Infinity;
  let rvfcCount = 0;
  let manualUpdates = 0;
  let lastTime = -1;
  const hasRvfc = "requestVideoFrameCallback" in video;
  function onVideoFrame() {
    lastRvfcAt = performance.now();
    rvfcCount++;
    video.requestVideoFrameCallback(onVideoFrame);
  }
  if (hasRvfc) video.requestVideoFrameCallback(onVideoFrame);

  function layout() {
    const h = screenHeight(width, vw, vh);
    screen.scale.set(width, h, 1);
    back.scale.set(width + 2 * BORDER_M, h + 2 * BORDER_M, 1);
  }
  layout();

  // 深色底 + 一行小标题 + 状态字（太长就折行）。
  function drawStatus(text) {
    ctx.fillStyle = "#14161a";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const family = '-apple-system, "Segoe UI", system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    ctx.fillStyle = "rgba(232, 214, 168, 0.55)";
    ctx.font = `500 40px ${family}`;
    ctx.fillText("PC 屏幕", CANVAS_W / 2, CANVAS_H * 0.3);
    ctx.fillStyle = "#e8d6a8";
    ctx.font = `600 64px ${family}`;
    const lines = wrap(text, CANVAS_W * 0.86);
    const lineH = 84;
    const top = CANVAS_H * 0.56 - ((lines.length - 1) * lineH) / 2;
    lines.forEach((l, i) => ctx.fillText(l, CANVAS_W / 2, top + i * lineH));
    textTex.needsUpdate = true;
  }
  // 按字折行（中文没有空格）；括号里的补充说明另起一行。
  function wrap(text, maxW) {
    const out = [];
    for (const part of String(text).split(/(?=（)/)) {
      let line = "";
      for (const ch of part) {
        if (line && ctx.measureText(line + ch).width > maxW) { out.push(line); line = ""; }
        line += ch;
      }
      if (line) out.push(line);
    }
    return out.length ? out : [""];
  }

  return {
    group,

    setVisible(v) { group.visible = !!v; },

    /** 只有看得见的那块屏在播：传 null 就停（srcObject = null）。 */
    setStream(stream) {
      if (video.srcObject === stream) return;
      video.srcObject = stream;
      // XR 暂停时未必还有下一帧可渲染，断开即撤下上一张纹理。
      if (!stream && showingVideo) {
        showingVideo = false;
        screen.material = textMat;
        vw = 0; vh = 0;
        layout();
      }
      lastTime = -1;
      if (stream) {
        const p = video.play();
        // 迟到的结果不管：播放失败时 update() 照旧显示状态字（readyState / videoWidth 判断有没有画面）。
        if (p && typeof p.catch === "function") p.catch(() => {});
      }
    },

    setStatusText(text) {
      if (text === statusLine) return;
      statusLine = text;
      drawStatus(text);
    },

    setWidth(w) {
      if (w === width) return;
      width = w;
      layout();
    },

    setPose({ x, y, z, yaw }) {
      group.position.set(x, y, z);
      group.rotation.set(0, yaw, 0);
    },

    /** 当前屏幕的高（米）：按现在的画面宽高比，没画面时按 16:9。 */
    height() { return screenHeight(width, vw, vh); },

    /** 每个渲染帧调一次（在 renderer.render 之前）。 */
    update() {
      if (!group.visible) return;
      const hasPicture = !!video.srcObject && video.readyState >= 2 && video.videoWidth > 0;
      if (hasPicture !== showingVideo) {
        showingVideo = hasPicture;
        screen.material = hasPicture ? videoMat : textMat;
        if (!hasPicture) { vw = 0; vh = 0; layout(); }
      }
      if (!hasPicture) return;
      if (video.videoWidth !== vw || video.videoHeight !== vh) {
        vw = video.videoWidth;
        vh = video.videoHeight;
        layout();
      }
      const t = video.currentTime;
      if (!video.paused && t !== lastTime && performance.now() - lastRvfcAt > RVFC_STALE_MS) {
        videoTex.needsUpdate = true;
        manualUpdates++;
      }
      lastTime = t;
    },

    /** 调试用的只读快照（无头测试读它）。没有地址、口令。 */
    debugState() {
      return {
        visible: group.visible,
        inScene: group.parent === scene,
        showingVideo,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        currentTime: video.currentTime,
        paused: video.paused,
        hasStream: !!video.srcObject,
        textureVersion: videoTex.version,
        rvfcCount,
        manualUpdates,
        statusLine,
        position: { x: group.position.x, y: group.position.y, z: group.position.z },
        yaw: group.rotation.y,
        width,
        height: screenHeight(width, vw, vh),
      };
    },
  };
}
