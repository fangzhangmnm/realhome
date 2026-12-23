// PC 屏幕 · 纯逻辑：设置整理、状态字、摆放算式、「数据」那一行的差分。created 2026-12-22 by Claude Opus 5.5
//
// 不碰 DOM 和 three，Node 里直接测（test/pc-screen-model.test.mjs）。设置、全屏看、房间里的屏幕
// 三处显示的状态字都从 statusText() 来，只有这一份映射。

import { whepUrlFromAddress, fetchInitForTarget, protectedEndpoint } from "./pcScreenWhep.js";

// ── 设置（存在本机 worldStore 的 settings 里，不同步） ──────────────────────
export const SETTINGS_KEY = "pcScreen";        // { enabled, address, pass, source, width }
export const PLACE_KEY = "pcScreenPlace";      // { [世界键]: { x, y, z, yaw } }，世界坐标，米和弧度
export const SCREEN_USER = "viewer";           // 主机那边的只读账号，用户名固定
// 画面来源 = 主机包里的两路。game：只抓游戏那一个窗口；screen：整块显示器（主机只给 tailnet 里的设备）。
export const SOURCES = ["game", "screen"];
export const SOURCE_DEFAULT = "game";
export const WIDTH_DEFAULT = 1.6;              // 房间里屏幕的宽，米
export const WIDTH_MIN = 0.8;
export const WIDTH_MAX = 4;
export const WIDTH_STEP = 0.1;

/** @param {unknown} w @returns {number} 夹到 [WIDTH_MIN, WIDTH_MAX]；不是数就用默认 */
export function clampWidth(w) {
  const n = typeof w === "number" ? w : Number(w);
  if (!Number.isFinite(n)) return WIDTH_DEFAULT;
  return Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, n));
}

/**
 * @typedef {Object} PcScreenSettings
 * @property {boolean} enabled
 * @property {string} address   用户填的地址原文（整理成网址的是 whepUrlFromAddress）
 * @property {string} pass
 * @property {'game'|'screen'} source  画面来源（主机包的 game / screen 以选择框为准）
 * @property {number} width     米
 */
/** @param {unknown} raw getSetting 读回来的值（可能是 null） @returns {PcScreenSettings} */
export function normalizeSettings(raw) {
  const r = raw && typeof raw === "object" ? /** @type {any} */ (raw) : {};
  return {
    enabled: r.enabled === true,
    address: typeof r.address === "string" ? r.address : "",
    pass: typeof r.pass === "string" ? r.pass : "",
    source: SOURCES.includes(r.source) ? r.source : SOURCE_DEFAULT,
    width: "width" in r ? clampWidth(r.width) : WIDTH_DEFAULT,
  };
}

/**
 * 设置 → 接收器的目标。没开、或地址整理不出来时返回 null（接收器该 stop）。
 * @param {PcScreenSettings} s
 * @param {string} pageProtocol location.protocol
 */
export function targetFromSettings(s, pageProtocol) {
  if (!s.enabled) return null;
  const url = urlFromSettings(s);
  if (!url || (s.pass && !protectedEndpoint(url))) return null;
  return { url, user: SCREEN_USER, pass: s.pass, fetchInit: fetchInitForTarget(pageProtocol, url) };
}

/** 设置里的地址 + 来源 → WHEP 网址；地址认不出来时为 null。 @param {PcScreenSettings} s */
export function urlFromSettings(s) {
  const url = whepUrlFromAddress(s.address, s.source);
  if (!url) return null;
  const u = new URL(url);
  // 复制了主机自带播放页时也不能让 /screen/ 覆盖「游戏窗口」。
  if (/^\/(game|screen)\/whep$/.test(u.pathname)) u.pathname = "/" + (s.source === "screen" ? "screen" : "game") + "/whep";
  return u.href;
}

// ── 世界键：每个世界记一个屏幕的位置 ───────────────────────────────────
// 有 remoteId 的世界（内置、OneDrive）用 source:remoteId：同一个世界缓存 / 不缓存、清缓存后重新下载，
// IDB 的 id 会换，remoteId 不换。只有本地上传的世界没有 remoteId，用 id。
/** @param {{id?: string|null, source?: string|null, remoteId?: string|null}} w @returns {string|null} */
export function worldPlaceKey(w = {}) {
  if (w.source && w.remoteId) return `${w.source}:${w.remoteId}`;
  if (w.id) return `id:${w.id}`;
  return null;
}

/** @param {unknown} p @returns {{x:number,y:number,z:number,yaw:number}|null} 记录不完整时返回 null（当没记过） */
export function readPlace(p) {
  if (!p || typeof p !== "object") return null;
  const { x, y, z, yaw } = /** @type {any} */ (p);
  if (![x, y, z, yaw].every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  return { x, y, z, yaw };
}

// ── 状态字 ───────────────────────────────────────────────────────────
// https 页面连 http 地址：Chromium 系会弹一次「本地网络」权限（点了不允许就连不上）；iPad / iPhone 的浏览器直接不让连。
const MIXED_NOTE = "（这个页面是 https、地址是 http：浏览器问「本地网络」时要点允许；iPad、iPhone 上要换成 https 的地址）";

/**
 * @param {{status: string, reason: string|null, width?: number, height?: number, quiet?: boolean, stream?: any}} state 接收器的 getState()
 * @param {Object} ctx
 * @param {boolean} ctx.enabled
 * @param {string|null} ctx.url        整理出来的 WHEP 网址；地址认不出来时为 null
 * @param {string} ctx.pageProtocol    location.protocol
 * @param {boolean} [ctx.idle]         开着，但现在没有地方在显示画面，所以没去连
 * @returns {string}
 */
export function statusText(state, { enabled, url, pageProtocol, idle = false }) {
  if (enabled && !url) return "地址认不出来";
  if (enabled && idle && !protectedEndpoint(url)) return "请填配对页的 HTTPS 地址，普通 HTTP 不发送口令";
  if (enabled && idle) return "待命（打开全屏看或进入世界时才连）";
  switch (state?.status) {
    case "connecting": return state.quiet && state.stream ? "已连上，等画面动起来" : "正在连…";
    case "live": {
      const size = state.width && state.height ? ` · ${state.width}×${state.height}` : "";
      return "已连上" + size + (state.quiet ? " · 画面没在动" : "");
    }
    case "denied": return "口令不对";
    case "waiting":
      switch (state.reason) {
        case "no-stream": return "电脑在，没在投屏";
        case "unreachable": return "连不上电脑" + (isMixed(pageProtocol, url) ? MIXED_NOTE : "");
        case "stalled": return "画面断了，正在重连…";
        case "no-media": return "握手成功，画面连不上（多半是电脑的防火墙挡住了）";
        case "bad-response": return "电脑回的东西不对";
        default: return "已暂停";
      }
    default: return "没开";
  }
}
function isMixed(pageProtocol, url) {
  if (pageProtocol !== "https:" || !url) return false;
  try { return new URL(url).protocol === "http:"; } catch { return false; }
}

// ── 摆放：放到面前 ─────────────────────────────────────────────────────
export const PLACE_DISTANCE_M = 2;            // 沿视线的水平分量往前
export const PLACE_BELOW_EYE_M = 0.1;         // 屏幕中心比眼睛低一点
export const PLACE_MIN_ABOVE_FLOOR_M = 0.3;   // 屏幕下沿至少离地这么高

/** 屏幕高 = 宽 / 画面宽高比；还没有画面时按 16:9。 */
export function screenHeight(width, videoW, videoH) {
  const aspect = videoW > 0 && videoH > 0 ? videoW / videoH : 16 / 9;
  return width / aspect;
}

/**
 * 「放到面前」的算式。只转 yaw：屏幕正面（PlaneGeometry 的 +Z 法线）朝向眼睛，不俯仰不侧倾。
 * yaw 的约定 = three 的 rotation.y：法线 (sin yaw, 0, cos yaw)。
 * @param {Object} o
 * @param {{x:number,y:number,z:number}} o.eye      相机的世界位置
 * @param {{x:number,y:number,z:number}} o.forward  相机的世界朝向（单位向量）
 * @param {{x:number,y:number,z:number}} o.up       相机的世界「上」，视线几乎竖直时用它定水平方向
 * @param {number} o.floorY   地面高（玩家脚底）
 * @param {number} o.height   屏幕高，米
 * @returns {{x:number,y:number,z:number,yaw:number}} 屏幕中心和朝向
 */
export function placeInFront({ eye, forward, up, floorY, height }) {
  let fx = forward.x, fz = forward.z;
  let len = Math.hypot(fx, fz);
  if (len < 1e-4) {
    // 低头看脚下时「上」指向前方，抬头看天时指向身后。
    const s = forward.y < 0 ? 1 : -1;
    fx = up.x * s; fz = up.z * s;
    len = Math.hypot(fx, fz);
  }
  if (len < 1e-9) { fx = 0; fz = -1; len = 1; }
  fx /= len; fz /= len;
  return {
    x: eye.x + fx * PLACE_DISTANCE_M,
    y: Math.max(eye.y - PLACE_BELOW_EYE_M, floorY + PLACE_MIN_ABOVE_FLOOR_M + height / 2),
    z: eye.z + fz * PLACE_DISTANCE_M,
    yaw: Math.atan2(-fx, -fz),
  };
}

// ── 「数据」那一行 ───────────────────────────────────────────────────
/**
 * 从 pc.getStats() 的报告里取视频 inbound-rtp 的几个累计量。
 * @param {{forEach: Function}} report
 */
export function videoInboundSample(report) {
  let out = null;
  report.forEach((r) => {
    if (r.type !== "inbound-rtp" || r.kind !== "video") return;
    out = {
      id: r.id,
      t: r.timestamp,                                   // 毫秒
      framesDecoded: r.framesDecoded,
      jitterBufferDelay: r.jitterBufferDelay,           // 秒（累计）
      jitterBufferTargetDelay: r.jitterBufferTargetDelay,
      jitterBufferMinimumDelay: r.jitterBufferMinimumDelay,
      freezeCount: r.freezeCount,
      framesDropped: r.framesDropped,
      jitterBufferEmittedCount: r.jitterBufferEmittedCount,
      totalDecodeTime: r.totalDecodeTime,               // 秒（累计）
      packetsLost: r.packetsLost,
      width: r.frameWidth || 0,
      height: r.frameHeight || 0,
    };
  });
  return out;
}

/**
 * 两次取样之间的差分。缓冲 = Δ jitterBufferDelay / Δ jitterBufferEmittedCount，
 * 解码 = Δ totalDecodeTime / Δ framesDecoded。静止区间显示 0 帧，只将无分母的指标标成未知。
 * packetsLost 是累计净丢包，迟到的包可能让差值为负。换流和时钟回退要重新取基线。
 */
export function statsDelta(prev, cur) {
  if (!prev || !cur || prev.id !== cur.id) return null;
  const dt = (cur.t - prev.t) / 1000;
  const diff = key => Number.isFinite(cur[key]) && Number.isFinite(prev[key]) ? cur[key] - prev[key] : null;
  const count = key => {
    const n = diff(key);
    return n != null && n >= 0 ? n : null;
  };
  const avgMs = (key, n) => {
    const seconds = count(key);
    return seconds != null && n > 0 ? seconds * 1000 / n : null;
  };
  const frames = diff("framesDecoded");
  const emitted = diff("jitterBufferEmittedCount");
  if (!(dt > 0) || frames < 0 || emitted < 0) return null;
  return {
    width: cur.width,
    height: cur.height,
    fps: frames == null ? null : frames / dt,
    bufferMs: avgMs("jitterBufferDelay", emitted),
    targetMs: avgMs("jitterBufferTargetDelay", emitted),
    minimumMs: avgMs("jitterBufferMinimumDelay", emitted),
    decodeMs: avgMs("totalDecodeTime", frames),
    lost: diff("packetsLost"),
    dropped: count("framesDropped"),
    freezes: count("freezeCount"),
  };
}

/** @param {NonNullable<ReturnType<typeof statsDelta>>} d */
export function formatStats(d, maxGapMs = null) {
  const f = (v, digits = 0) => v == null ? "—" : v.toFixed(digits);
  const size = d.width && d.height ? d.width + "×" + d.height : "—";
  return [
    [size, "解码 " + f(d.fps) + " 帧/秒", "每帧 " + f(d.decodeMs, 1) + " 毫秒"].join(" · "),
    "缓冲 " + f(d.bufferMs) + " 毫秒（目标 " + f(d.targetMs) + "，最低 " + f(d.minimumMs) + "）",
    "本段净丢包 " + f(d.lost) + " · 丢帧 " + f(d.dropped) + " · 冻结 " + f(d.freezes),
    "最长呈现间隔 " + f(maxGapMs) + " 毫秒",
  ].join("\n");
}
