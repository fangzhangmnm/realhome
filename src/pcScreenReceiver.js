// PC 屏幕 · 接收状态机。created 2026-12-22 by Claude Fable 5.2
//
// 管「一直想看着那块屏」这件事：连、判断连接还在不在、断了重连、主机没开投屏时
// 隔一会儿再试、口令不对就停下来等人改。连一次的细节在 pcScreenWhep.js。
//
// 「画面不动」不等于「断了」：主机抓的是一个窗口时，窗口里的画面不变就不出新帧（实测）。
// 所以判断断没断看的是连接状态（浏览器报的 connectionState），不是有没有新的包；
// 一段时间没有新的包只标一个 quiet，给界面显示「画面没在动」，不重连。
//
// 不碰 DOM 和 three：连接函数、定时器都从外面给，Node 里用假的就能测（test/pc-screen-receiver.test.mjs）。
//
// 不变量：
//   - 任何时候最多一路连接。每次 start / stop / 重连都换一个代号（gen），旧代号的异步回调
//     回来时发现代号不对就只做清理，不改状态（旧连接不会「复活」）。
//   - 状态只经 set() 改，改了就通知 onChange。
//   - suspended（页面看不见、摘了头显）时不连也不重试，已有的连接关掉；resume 之后从头连。

/**
 * @typedef {'off'|'connecting'|'live'|'waiting'|'denied'} ScreenStatus
 *   off         没开
 *   connecting  正在连，或已连上还在等第一帧
 *   live        有画面
 *   waiting     现在看不到，会自动再试（reason 说明原因）
 *   denied      口令不对，不再自动试
 * @typedef {'no-stream'|'unreachable'|'bad-response'|'stalled'|'no-media'|null} WaitReason
 *   no-stream    主机在，没在投屏
 *   unreachable  连不上主机
 *   bad-response 主机回的东西不对
 *   stalled      连上过，连接断了（正要重连）
 *   no-media     握手成功，但画面这一路一直没连上（多半是防火墙挡了 UDP）
 * @typedef {Object} ScreenState
 * @property {ScreenStatus} status
 * @property {WaitReason} reason
 * @property {MediaStream|null} stream   live / connecting 时是当前这一路的流
 * @property {number} width              画面宽（像素），不知道时为 0
 * @property {number} height
 * @property {boolean} quiet             连接在，但有一阵没有新的包了（画面没在动 / 还没来第一帧）
 * @typedef {Object} ScreenTarget
 * @property {string} url
 * @property {string} [user]
 * @property {string} [pass]
 * @property {RequestInit} [fetchInit]
 */

export const RETRY_DELAYS_MS = [1000, 2000, 3000, 5000];   // 之后一直按最后一个
export const POLL_MS = 500;            // 看门狗多久看一次
export const QUIET_MS = 2500;          // 这么久没有新的包就标 quiet（不重连）
export const DISCONNECT_GRACE_MS = 1500;   // 浏览器报「断开」之后等这么久，没自己恢复就重连

/**
 * @param {Object} deps
 * @param {(o: ScreenTarget & {signal: AbortSignal}) => Promise<import('./pcScreenWhep.js').WhepConnection>} deps.connect
 * @param {(s: ScreenState) => void} [deps.onChange]
 * @param {{setTimeout: Function, clearTimeout: Function}} [deps.timers]
 * @param {() => number} [deps.now]  毫秒
 */
export function createScreenReceiver({ connect, onChange = () => {}, timers = globalThis, now = () => performance.now() }) {
  /** @type {ScreenState} */
  let state = { status: "off", reason: null, stream: null, width: 0, height: 0, quiet: false };
  /** @type {ScreenTarget|null} */
  let target = null;
  let gen = 0;               // 当前这一轮的代号
  let conn = null;           // 当前连接
  let abort = null;          // 当前这次连接请求的中止器
  let timer = null;          // 重试或看门狗的定时器（同一时间只有一个）
  let attempt = 0;           // 连续失败了几次（决定下一次等多久）
  let suspended = false;

  function set(patch) {
    if (!("quiet" in patch) && patch.status && patch.status !== state.status) patch = { ...patch, quiet: false };   // 换状态就把 quiet 清掉
    let changed = false;
    for (const k of Object.keys(patch)) if (state[k] !== patch[k]) { changed = true; break; }
    if (!changed) return;                 // 没变就不通知（重试期间同一个状态会被反复写）
    state = { ...state, ...patch };
    onChange(state);
  }
  function clearTimer() {
    if (timer != null) { timers.clearTimeout(timer); timer = null; }
  }
  // 结束当前这一轮：换代号、停定时器、中止在路上的请求、关连接。不改状态。
  function teardown() {
    gen++;
    clearTimer();
    if (abort) { try { abort.abort(); } catch { /* 无所谓 */ } abort = null; }
    if (conn) { const c = conn; conn = null; c.close().catch(() => {}); }
  }

  function scheduleRetry(reason) {
    const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
    attempt++;
    set({ status: "waiting", reason, stream: null, width: 0, height: 0 });
    const my = gen;
    timer = timers.setTimeout(() => { timer = null; if (my === gen) tryConnect(); }, delay);
  }

  async function tryConnect() {
    if (!target || suspended) return;
    teardown();
    const my = gen;
    // 重连的间隙里保留 waiting 的显示（「没开投屏」不要每隔几秒闪一下「正在连」）。
    if (state.status !== "waiting" && !(state.status === "connecting" && !state.stream)) {
      set({ status: "connecting", reason: null, stream: null, width: 0, height: 0 });
    }
    abort = new AbortController();
    let c;
    try {
      c = await connect({ ...target, signal: abort.signal });
    } catch (e) {
      if (my !== gen) return;                     // 这一轮已经作废
      abort = null;
      const kind = e?.kind || "bad-response";
      if (kind === "aborted") return;
      if (kind === "denied") { set({ status: "denied", reason: null, stream: null, width: 0, height: 0 }); return; }
      scheduleRetry(kind === "no-stream" || kind === "unreachable" ? kind : "bad-response");
      return;
    }
    if (my !== gen) { c.close().catch(() => {}); return; }   // 连上时这一轮已经作废：只清理
    abort = null;
    conn = c;
    set({ status: "connecting", reason: null, stream: c.stream });
    watch(my, c);
  }

  // 看门狗：定时看连接状态和包数。
  //   连接状态 failed / closed，或 disconnected 超过 DISCONNECT_GRACE_MS → 断了，重连。
  //     （主机那头结束时，浏览器大约七秒后才报 disconnected——实测；这段时间画面停在最后一帧。）
  //   包数一阵没涨 → 只标 quiet。
  //   从没连上过就断了（握手成功、画面这一路不通）→ 按间隔慢慢重试，原因记 no-media。
  function watch(my, c) {
    let lastPackets = -1;
    let lastProgressAt = now();
    let gotFrame = false;
    let everConnected = false;
    let disconnectedSince = null;
    const tick = async () => {
      timer = null;
      if (my !== gen) return;
      let p;
      try { p = await c.progress(); } catch { p = null; }
      if (my !== gen) return;
      const t = now();
      const cs = c.pc?.connectionState;
      if (cs === "connected") everConnected = true;
      if (cs === "failed" || cs === "closed") { drop(everConnected); return; }
      if (cs === "disconnected") {
        if (disconnectedSince == null) disconnectedSince = t;
        else if (t - disconnectedSince > DISCONNECT_GRACE_MS) { drop(everConnected); return; }
      } else disconnectedSince = null;
      if (p) {
        if (p.packets !== lastPackets) { lastPackets = p.packets; lastProgressAt = t; }
        if (!gotFrame && p.frames > 0) {
          gotFrame = true;
          attempt = 0;
          set({ status: "live", reason: null, width: p.width, height: p.height, quiet: false });
        } else if (gotFrame && p.width && (p.width !== state.width || p.height !== state.height)) {
          set({ width: p.width, height: p.height });
        }
      }
      set({ quiet: t - lastProgressAt > QUIET_MS });
      timer = timers.setTimeout(tick, POLL_MS);
    };
    function drop(wasConnected) {
      teardown();
      if (wasConnected) {
        // 连上过又断了：马上重连。主机没在投屏的话，重连会得到 no-stream，转成慢速重试。
        set({ status: "waiting", reason: "stalled", stream: null, width: 0, height: 0 });
        tryConnect();
      } else {
        scheduleRetry("no-media");
      }
    }
    timer = timers.setTimeout(tick, POLL_MS);
  }

  return {
    /** 开始（或换一个目标重新开始）。 */
    start(t) {
      target = { ...t };
      attempt = 0;
      teardown();
      if (suspended) { set({ status: "waiting", reason: null, stream: null, width: 0, height: 0 }); return; }
      set({ status: "connecting", reason: null, stream: null, width: 0, height: 0 });
      tryConnect();
    },
    /** 停下并断开。 */
    stop() {
      target = null;
      attempt = 0;
      teardown();
      set({ status: "off", reason: null, stream: null, width: 0, height: 0 });
    },
    /** 页面看不见、摘了头显：断开，不再试。 */
    suspend() {
      if (suspended) return;
      suspended = true;
      if (!target) return;
      teardown();
      set({ status: "waiting", reason: null, stream: null, width: 0, height: 0 });
    },
    /** 回来了：从头连。 */
    resume() {
      if (!suspended) return;
      suspended = false;
      if (!target) return;
      attempt = 0;
      teardown();
      set({ status: "connecting", reason: null, stream: null, width: 0, height: 0 });
      tryConnect();
    },
    /** 现在就再试一次（人点了「重试」）。 */
    retryNow() {
      if (!target || suspended) return;
      attempt = 0;
      teardown();
      set({ status: "connecting", reason: null, stream: null, width: 0, height: 0 });
      tryConnect();
    },
    getState() { return state; },
    /** 当前这一路连接（只读，给「数据」那一行读 pc.getStats() 用）；没有连接时为 null。 */
    getConnection() { return conn; },
  };
}
