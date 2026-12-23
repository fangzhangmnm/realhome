// PC 屏幕 · WHEP 只读接收。created 2026-12-22 by Claude Fable 5.2
//
// WHEP（WebRTC-HTTP Egress Protocol）：向主机发一个只收不发的 SDP offer（一次 HTTP POST），
// 拿回 answer，之后画面走 WebRTC（UDP）。这个模块只管「连一次」：成功返回连接句柄，失败抛出
// 带 kind 的错误。重连、状态、超时归 pcScreenReceiver.js。
//
// 只在家里的局域网或 tailnet 里用：不配 STUN / TURN，不向任何第三方发请求。
// 接收端没有任何输入通道：这里只建 recvonly 的收发器，不建 DataChannel。

/**
 * 连接失败的种类。
 * @typedef {'denied'|'no-stream'|'unreachable'|'bad-response'|'aborted'} WhepErrorKind
 *   denied       口令不对（401 / 403）
 *   no-stream    主机在，但没有在投屏（404；或按需采集没启动起来，主机回 400 并说明超时）
 *   unreachable  请求没发到主机（主机没开、不在同一个网、被浏览器拦下）
 *   bad-response 主机回的不是 WHEP 应答
 *   aborted      调用方中止
 */

export class WhepError extends Error {
  /** @param {WhepErrorKind} kind @param {string} message @param {number} [status] */
  constructor(kind, message, status) {
    super(message);
    this.name = "WhepError";
    this.kind = kind;
    this.status = status ?? 0;
  }
}

// 把用户填的地址整理成 WHEP 端点。能接受的写法：
//   192.168.1.20              → http://192.168.1.20:8889/game/whep
//   192.168.1.20:8889/desk    → http://192.168.1.20:8889/desk/whep
//   https://host.ts.net:8443  → https://host.ts.net:8443/game/whep
//   完整的 …/whep             → 原样
// 地址里没写路径时用 defaultPath（主机包里有两路：game = 游戏窗口，screen = 整个屏幕）。
export const DEFAULT_PORT = 8889;
export const DEFAULT_PATH = "game";

/**
 * @param {string} input
 * @param {string} [defaultPath] 地址里没写路径时用哪一路
 * @returns {string|null} WHEP 端点；写法认不出来时返回 null
 */
export function whepUrlFromAddress(input, defaultPath = DEFAULT_PATH) {
  let s = String(input || "").trim();
  if (!s) return null;
  const hadScheme = /^https?:\/\//i.test(s);
  if (!hadScheme && s.includes("://")) return null;      // 别的协议不认
  // 头显少打协议和端口。Tailscale Serve 的默认配对端口是 8443。
  const tail = !hadScheme && /^[a-z0-9.-]+\.ts\.net(?::[0-9]+)?(?:\/|$)/i.test(s);
  if (!hadScheme) s = (tail ? "https://" : "http://") + s;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (!u.hostname) return null;
  if (!hadScheme && !u.port) u.port = String(tail ? 8443 : DEFAULT_PORT);
  let path = u.pathname.replace(/\/+$/, "");
  if (!path) path = "/" + (/^[A-Za-z0-9_-]+$/.test(defaultPath) ? defaultPath : DEFAULT_PATH);
  if (!/\/whep$/.test(path)) path += "/whep";
  u.pathname = path;
  u.search = "";
  u.hash = "";
  u.username = "";
  u.password = "";
  return u.toString();
}

/**
 * 从 https 页面连 http 的局域网地址要走浏览器的「本地网络访问」：fetch 带上 targetAddressSpace: "local"，
 * 浏览器弹一次权限、并且不按混合内容拦（Chromium 142 起；WebKit 没有这个机制，照拦）。
 * 目标是本机回环（127.x / localhost / ::1）时不带：回环的 http 本来就不算混合内容，带错了地址空间反而会被拒。
 * added 2026-12-22 by Claude Opus 5.5 · edited by Claude Fable 5.2 同日（回环不带）
 * @param {string} pageProtocol location.protocol，如 "https:"
 * @param {string} whepUrl      整理好的 WHEP 端点
 * @returns {RequestInit}
 */
export function fetchInitForTarget(pageProtocol, whepUrl) {
  let u;
  try { u = new URL(whepUrl); } catch { return {}; }
  if (pageProtocol !== "https:" || u.protocol !== "http:") return {};
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(h)) return {};
  return { targetAddressSpace: "local" };
}

// 有口令的请求只走 HTTPS，保留本机回环自测。LNA 授权不提供传输保护。
export function protectedEndpoint(url) {
  const u = new URL(url);
  return u.protocol === "https:" || (u.protocol === "http:" &&
    (u.hostname === "localhost" || u.hostname === "[::1]" || /^127\./.test(u.hostname) && /^\d+(\.\d+){3}$/.test(u.hostname)));
}

// 只允许释放同一个主机上刚创建的 WHEP 会话。
export function sessionUrl(url, location) {
  if (!location) return null;
  try {
    const base = new URL(url), next = new URL(location, base);
    if (next.origin !== base.origin || next.username || next.password ||
        !next.pathname.startsWith(base.pathname + "/")) return null;
    return next.href;
  } catch { return null; }
}

function gatheringDone(pc, timeoutMs) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, timeoutMs);
    function done() {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    }
    function check() { if (pc.iceGatheringState === "complete") done(); }
    pc.addEventListener("icegatheringstatechange", check);
  });
}

/**
 * 一次连接已建立后的句柄。
 * @typedef {Object} WhepConnection
 * @property {RTCPeerConnection} pc
 * @property {MediaStream} stream            收到的轨都加在这里；交给 <video>.srcObject
 * @property {() => Promise<{packets:number, frames:number, width:number, height:number}>} progress
 *           收到的包数和解出的帧数（给看门狗判断画面还在不在走）
 * @property {() => Promise<void>} close     关连接，并通知主机释放这一路
 */

/**
 * 连一次。
 * @param {Object} o
 * @param {string} o.url                 WHEP 端点
 * @param {string} [o.user]
 * @param {string} [o.pass]
 * @param {boolean} [o.audio]            要不要声音（默认不要）
 * @param {number|null} [o.jitterBufferTargetMs]  接收端播放缓冲的目标，毫秒；null = 浏览器默认
 * @param {AbortSignal} [o.signal]
 * @param {RequestInit} [o.fetchInit]    附加到 fetch 上的选项（本地网络访问用）
 * @returns {Promise<WhepConnection>}
 */
export async function whepConnect({ url, user = "", pass = "", audio = false, jitterBufferTargetMs = 0, signal, fetchInit = {} }) {
  if (pass && !protectedEndpoint(url)) throw new WhepError("unreachable", "HTTPS required");
  const options = { ...fetchInit, redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" };
  const pc = new RTCPeerConnection({ iceServers: [] });
  const stream = new MediaStream();
  let resourceUrl = null;
  let closed = false;

  const video = pc.addTransceiver("video", { direction: "recvonly" });
  if (audio) pc.addTransceiver("audio", { direction: "recvonly" });
  pc.addEventListener("track", (ev) => { stream.addTrack(ev.track); });

  // 压低接收端的播放缓冲。0 = 尽量低；丢包多时浏览器会自己涨上去。
  if (jitterBufferTargetMs != null) {
    try { if ("jitterBufferTarget" in video.receiver) video.receiver.jitterBufferTarget = jitterBufferTargetMs; } catch { /* 不支持就用默认 */ }
  }

  const headers = { "Content-Type": "application/sdp" };
  if (user) headers.Authorization = "Basic " + btoa(user + ":" + pass);

  async function close() {
    if (closed) return;
    closed = true;
    try { pc.close(); } catch { /* 已经关了 */ }
    if (resourceUrl) {
      try { await fetch(resourceUrl, { ...options, method: "DELETE", headers, keepalive: true }); } catch { /* 主机会自己超时回收 */ }
    }
  }

  async function progress() {
    let packets = 0, frames = 0, width = 0, height = 0;
    const report = await pc.getStats();
    report.forEach((r) => {
      if (r.type === "inbound-rtp" && r.kind === "video") {
        packets = r.packetsReceived || 0;
        frames = r.framesDecoded || 0;
        width = r.frameWidth || 0;
        height = r.frameHeight || 0;
      }
    });
    return { packets, frames, width, height };
  }

  try {
    await pc.setLocalDescription(await pc.createOffer());
    // 等自己的候选地址收齐再发（一次 POST 说完，不走逐条补发）。没有 STUN，很快。
    await gatheringDone(pc, 1000);
    let res;
    try {
      res = await fetch(url, { ...options, method: "POST", headers, body: pc.localDescription.sdp, signal });
    } catch (e) {
      if (signal?.aborted) throw new WhepError("aborted", "aborted");
      throw new WhepError("unreachable", String(e?.message || e));
    }
    if (res.status === 401 || res.status === 403) throw new WhepError("denied", "HTTP " + res.status, res.status);
    if (res.status === 404) throw new WhepError("no-stream", "HTTP 404", 404);
    if (res.status !== 201) {
      // 主机按需启动采集、但没起来（比如游戏窗口没开）时，回的是 400 加一句「source of path … has timed out」。
      // 这也是「主机在、没在投屏」。应答正文只用来分类，不往外传。
      let body = "";
      try { body = (await res.text()).slice(0, 300); } catch { /* 读不到就按应答不对算 */ }
      if (res.status === 400 && /timed out|no stream/i.test(body)) throw new WhepError("no-stream", "HTTP 400", 400);
      throw new WhepError("bad-response", "HTTP " + res.status, res.status);
    }
    resourceUrl = sessionUrl(url, res.headers.get("Location"));
    const sdp = await res.text();
    if (signal?.aborted) throw new WhepError("aborted", "aborted");
    await pc.setRemoteDescription({ type: "answer", sdp });
  } catch (e) {
    await close();
    if (e instanceof WhepError) throw e;
    throw new WhepError("bad-response", String(e?.message || e));
  }

  return { pc, stream, progress, close };
}
