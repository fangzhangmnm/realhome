// PC 屏幕接收状态机 + 地址整理的测试（不跑浏览器：假的连接函数 + 假的定时器）。
// created 2026-12-22 by Claude Fable 5.2
// 守的几件事：口令不对不重试；主机没开投屏时按间隔重试；画面不动只标 quiet、不重连；连接断了才重连；
// 作废的那一轮回来只做清理、不改状态；任何时候最多一路连接。
import { describe, it, eq, assert } from "./runner.mjs";
import { createScreenReceiver, RETRY_DELAYS_MS, POLL_MS, QUIET_MS, DISCONNECT_GRACE_MS } from "../src/pcScreenReceiver.js";
import { whepUrlFromAddress, fetchInitForTarget, sessionUrl, protectedEndpoint } from "../src/pcScreenWhep.js";

// --- 假的时钟和定时器 ---
function makeClock() {
  let t = 0, seq = 0;
  const q = [];
  const settle = () => new Promise((r) => setImmediate(r));
  return {
    now: () => t,
    timers: {
      setTimeout(fn, ms) { const id = ++seq; q.push({ at: t + ms, id, fn }); return id; },
      clearTimeout(id) { const i = q.findIndex((x) => x.id === id); if (i >= 0) q.splice(i, 1); },
    },
    pending: () => q.length,
    settle,
    // 往前走 ms 毫秒，按时间顺序跑到期的定时器；每跑一个都让异步回调落定。
    async advance(ms) {
      const end = t + ms;
      await settle();
      for (;;) {
        q.sort((a, b) => a.at - b.at || a.id - b.id);
        if (!q.length || q[0].at > end) break;
        const x = q.shift();
        t = x.at;
        x.fn();
        await settle();
      }
      t = end;
      await settle();
    },
  };
}

// --- 假的连接 ---
// script：每次 connect 依次取一项。{ ok: true } 连上；{ fail: 'denied' } 抛对应种类；{ hang: true } 挂着等手动放行。
function makeWorld(script) {
  const calls = [];
  const conns = [];
  let open = 0, maxOpen = 0;
  function makeConn() {
    const c = {
      stream: { id: "stream" + conns.length },
      pc: { connectionState: "connected" },
      packets: 0, frames: 0, width: 1280, height: 720,
      closed: false,
      async progress() { return { packets: c.packets, frames: c.frames, width: c.width, height: c.height }; },
      async close() { if (!c.closed) { c.closed = true; open--; } },
    };
    conns.push(c);
    open++; maxOpen = Math.max(maxOpen, open);
    return c;
  }
  async function connect(o) {
    const step = script[calls.length] || { fail: "no-stream" };
    const call = { target: o, step, release: null, aborted: false };
    calls.push(call);
    o.signal.addEventListener("abort", () => { call.aborted = true; });
    if (step.hang) await new Promise((r) => { call.release = r; });
    if (step.fail) { const e = new Error(step.fail); e.kind = step.fail; throw e; }
    return makeConn();
  }
  return { connect, calls, conns, maxOpen: () => maxOpen, open: () => open };
}

function setup(script) {
  const clock = makeClock();
  const world = makeWorld(script);
  const seen = [];
  const rx = createScreenReceiver({ connect: world.connect, timers: clock.timers, now: clock.now, onChange: (s) => seen.push(s.status + (s.reason ? ":" + s.reason : "")) });
  return { clock, world, seen, rx };
}
const TARGET = { url: "http://192.168.0.2:8889/game/whep", user: "viewer", pass: "123456" };

describe("pc screen receiver", () => {
  it("连上、等到第一帧才算有画面，并带上分辨率", async () => {
    const { clock, world, rx } = setup([{ ok: true }]);
    rx.start(TARGET);
    await clock.settle();
    eq(rx.getState().status, "connecting");
    assert(rx.getState().stream, "连上后流应该已经交出来");
    await clock.advance(POLL_MS);
    eq(rx.getState().status, "connecting", "还没有帧");
    world.conns[0].packets = 10; world.conns[0].frames = 1;
    await clock.advance(POLL_MS);
    eq(rx.getState().status, "live");
    eq(rx.getState().width, 1280);
    eq(rx.getState().height, 720);
  });

  it("口令不对：停在 denied，不重试", async () => {
    const { clock, world, rx } = setup([{ fail: "denied" }]);
    rx.start(TARGET);
    await clock.settle();
    eq(rx.getState().status, "denied");
    eq(clock.pending(), 0, "不该留着定时器");
    await clock.advance(60000);
    eq(world.calls.length, 1);
  });

  it("主机没开投屏：按 1、2、3、5、5 秒的间隔重试，期间一直显示 waiting", async () => {
    const { clock, world, seen, rx } = setup([{ fail: "no-stream" }, { fail: "no-stream" }, { fail: "no-stream" }, { fail: "no-stream" }, { fail: "no-stream" }, { ok: true }]);
    rx.start(TARGET);
    await clock.settle();
    eq(rx.getState().status, "waiting");
    eq(rx.getState().reason, "no-stream");
    let expectCalls = 1;
    for (const d of [...RETRY_DELAYS_MS, RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]]) {
      await clock.advance(d - 1);
      eq(world.calls.length, expectCalls, `提前重试了（间隔 ${d}）`);
      await clock.advance(1);
      expectCalls++;
      eq(world.calls.length, expectCalls, `到点没重试（间隔 ${d}）`);
    }
    // 重试的间隙里不闪「正在连」
    const between = seen.slice(seen.indexOf("waiting:no-stream"), seen.lastIndexOf("waiting:no-stream") + 1);
    eq(seen[0], "connecting");
    assert(between.every((s) => s === "waiting:no-stream"), "重试期间状态闪了: " + between.join(","));
    world.conns[0].packets = 5; world.conns[0].frames = 1;
    await clock.advance(POLL_MS);
    eq(rx.getState().status, "live");
  });

  it("有画面之后包数不再涨（画面不动）：只标 quiet，不重连；包又涨了就清掉", async () => {
    const { clock, world, rx } = setup([{ ok: true }, { ok: true }]);
    rx.start(TARGET);
    await clock.settle();
    const c = world.conns[0];
    c.packets = 10; c.frames = 1;
    await clock.advance(POLL_MS);
    eq(rx.getState().status, "live");
    eq(rx.getState().quiet, false);
    await clock.advance(QUIET_MS + POLL_MS * 2);
    eq(rx.getState().status, "live", "画面不动不该掉出 live");
    eq(rx.getState().quiet, true);
    assert(!c.closed, "连接应该留着");
    eq(world.calls.length, 1, "不该重连");
    await clock.advance(60000);
    eq(world.calls.length, 1, "一直不动也不重连");
    c.packets += 5;
    await clock.advance(POLL_MS);
    eq(rx.getState().quiet, false);
  });

  it("连上之后一直没有第一帧（窗口是静止的）：留在 connecting 并标 quiet，不重连", async () => {
    const { clock, world, rx } = setup([{ ok: true }, { ok: true }]);
    rx.start(TARGET);
    await clock.settle();
    await clock.advance(QUIET_MS + POLL_MS * 2);
    eq(rx.getState().status, "connecting");
    eq(rx.getState().quiet, true);
    await clock.advance(60000);
    eq(world.calls.length, 1);
    world.conns[0].packets = 4; world.conns[0].frames = 1;
    await clock.advance(POLL_MS);
    eq(rx.getState().status, "live");
    eq(rx.getState().quiet, false);
  });

  it("浏览器报断开：等一小会儿没恢复就重连；主机说没在投屏就转成慢速重试", async () => {
    const { clock, world, rx } = setup([{ ok: true }, { fail: "no-stream" }]);
    rx.start(TARGET);
    await clock.settle();
    const c = world.conns[0];
    c.packets = 10; c.frames = 1;
    await clock.advance(POLL_MS);
    eq(rx.getState().status, "live");
    c.pc.connectionState = "disconnected";
    await clock.advance(POLL_MS);
    eq(world.calls.length, 1, "刚断开先等一等");
    await clock.advance(DISCONNECT_GRACE_MS + POLL_MS * 2);
    assert(c.closed, "断开的那一路应该被关掉");
    eq(world.calls.length, 2, "应该重连一次");
    eq(rx.getState().status, "waiting");
    eq(rx.getState().reason, "no-stream");
    eq(rx.getState().stream, null);
  });

  it("断开后在宽限期内自己恢复：不重连", async () => {
    const { clock, world, rx } = setup([{ ok: true }, { ok: true }]);
    rx.start(TARGET);
    await clock.settle();
    const c = world.conns[0];
    c.packets = 10; c.frames = 1;
    await clock.advance(POLL_MS);
    c.pc.connectionState = "disconnected";
    await clock.advance(POLL_MS * 2);
    c.pc.connectionState = "connected";
    await clock.advance(DISCONNECT_GRACE_MS + POLL_MS * 4);
    eq(world.calls.length, 1);
    eq(rx.getState().status, "live");
  });

  it("握手成功但画面这一路从没连上：原因记 no-media，按间隔重试，不是马上死循环", async () => {
    const { clock, world, rx } = setup([{ ok: true }, { ok: true }]);
    rx.start(TARGET);
    await clock.settle();
    world.conns[0].pc.connectionState = "connecting";
    await clock.advance(POLL_MS * 3);
    eq(rx.getState().status, "connecting");
    world.conns[0].pc.connectionState = "failed";
    await clock.advance(POLL_MS);
    assert(world.conns[0].closed);
    eq(rx.getState().status, "waiting");
    eq(rx.getState().reason, "no-media");
    eq(world.calls.length, 1, "不该马上重连");
    await clock.advance(RETRY_DELAYS_MS[0]);
    eq(world.calls.length, 2);
  });

  it("浏览器报连接失败：马上重连", async () => {
    const { clock, world, rx } = setup([{ ok: true }, { ok: true }]);
    rx.start(TARGET);
    await clock.settle();
    world.conns[0].packets = 3; world.conns[0].frames = 1;
    await clock.advance(POLL_MS);
    world.conns[0].pc.connectionState = "failed";
    await clock.advance(POLL_MS);
    assert(world.conns[0].closed);
    eq(world.calls.length, 2);
  });

  it("连接还在路上就 stop：回来的连接只被关掉，状态留在 off", async () => {
    const { clock, world, rx } = setup([{ hang: true, ok: true }]);
    rx.start(TARGET);
    await clock.settle();
    rx.stop();
    assert(world.calls[0].aborted, "在路上的请求应该被中止");
    world.calls[0].release();
    await clock.settle();
    eq(rx.getState().status, "off");
    eq(world.conns.length, 1);
    assert(world.conns[0].closed, "迟到的连接应该被关掉");
    await clock.advance(30000);
    eq(rx.getState().status, "off");
    eq(world.calls.length, 1);
  });

  it("换目标重新开始：旧目标迟到的连接被关掉，用新目标的", async () => {
    const { clock, world, rx } = setup([{ hang: true, ok: true }, { ok: true }]);
    rx.start(TARGET);
    await clock.settle();
    rx.start({ ...TARGET, url: "http://192.168.0.3:8889/game/whep" });
    await clock.settle();
    world.calls[0].release();
    await clock.settle();
    eq(world.conns.length, 2);
    // conns 按「连上的先后」排：新目标先连上（旧的挂着），所以 conns[0] 是新目标的
    assert(!world.conns[0].closed, "新目标的连接应该留着");
    assert(world.conns[1].closed, "旧目标迟到的连接应该被关掉");
    eq(world.calls[1].target.url, "http://192.168.0.3:8889/game/whep");
    eq(world.open(), 1);
  });

  it("suspend 断开且不再试；resume 从头连", async () => {
    const { clock, world, rx } = setup([{ ok: true }, { ok: true }]);
    rx.start(TARGET);
    await clock.settle();
    world.conns[0].packets = 3; world.conns[0].frames = 1;
    await clock.advance(POLL_MS);
    eq(rx.getState().status, "live");
    rx.suspend();
    assert(world.conns[0].closed);
    eq(rx.getState().status, "waiting");
    await clock.advance(60000);
    eq(world.calls.length, 1, "suspend 期间不该重试");
    rx.resume();
    await clock.settle();
    eq(world.calls.length, 2);
    world.conns[1].packets = 3; world.conns[1].frames = 1;
    await clock.advance(POLL_MS);
    eq(rx.getState().status, "live");
  });

  it("getConnection：连上之前、断开之后都是 null；连着时是当前这一路（added 2026-12-22 by Claude Opus 5.5）", async () => {
    const { clock, world, rx } = setup([{ ok: true }, { ok: true }]);
    eq(rx.getConnection(), null);
    rx.start(TARGET);
    await clock.settle();
    eq(rx.getConnection(), world.conns[0]);
    rx.retryNow();
    await clock.settle();
    eq(rx.getConnection(), world.conns[1], "重连之后换成新的那一路");
    rx.stop();
    eq(rx.getConnection(), null);
  });

  it("任何时候最多一路连接", async () => {
    const { clock, world, rx } = setup([{ ok: true }, { ok: true }, { ok: true }, { ok: true }]);
    rx.start(TARGET);
    await clock.settle();
    rx.retryNow();
    await clock.settle();
    rx.start(TARGET);
    await clock.settle();
    world.conns[2].packets = 3; world.conns[2].frames = 1;
    await clock.advance(POLL_MS);
    world.conns[2].pc.connectionState = "failed";
    await clock.advance(POLL_MS * 2);               // 连接断了 → 重连
    eq(world.maxOpen(), 1);
    rx.stop();
    eq(world.open(), 0);
  });
});

describe("pc screen address", () => {
  it("只填地址：补上协议、端口和默认路径", () => {
    eq(whepUrlFromAddress("192.168.1.20"), "http://192.168.1.20:8889/game/whep");
    eq(whepUrlFromAddress(" 192.168.1.20 "), "http://192.168.1.20:8889/game/whep");
    eq(whepUrlFromAddress("gamepc"), "http://gamepc:8889/game/whep");
  });
  it("带端口或路径的照填的来", () => {
    eq(whepUrlFromAddress("192.168.1.20:9000"), "http://192.168.1.20:9000/game/whep");
    eq(whepUrlFromAddress("192.168.1.20/screen"), "http://192.168.1.20:8889/screen/whep");
    eq(whepUrlFromAddress("192.168.1.20:9000/screen/"), "http://192.168.1.20:9000/screen/whep");
  });
  it("写了协议的不补端口；https 原样", () => {
    eq(whepUrlFromAddress("https://host.example.ts.net:8443"), "https://host.example.ts.net:8443/game/whep");
    eq(whepUrlFromAddress("https://host.example.ts.net"), "https://host.example.ts.net/game/whep");
    eq(whepUrlFromAddress("http://192.168.1.20:8889/game/whep"), "http://192.168.1.20:8889/game/whep");
  });
  it("本地网络访问：只有 https 页面连 http 地址才带 targetAddressSpace（added 2026-12-22 by Claude Opus 5.5）", () => {
    eq(JSON.stringify(fetchInitForTarget("https:", "http://192.168.1.20:8889/game/whep")), JSON.stringify({ targetAddressSpace: "local" }));
    eq(JSON.stringify(fetchInitForTarget("http:", "http://192.168.1.20:8889/game/whep")), "{}");
    eq(JSON.stringify(fetchInitForTarget("https:", "http://gamepc:8889/game/whep")), JSON.stringify({ targetAddressSpace: "local" }), "主机名也带");
    eq(JSON.stringify(fetchInitForTarget("https:", "http://127.0.0.1:8889/game/whep")), "{}", "回环不带");
    eq(JSON.stringify(fetchInitForTarget("https:", "http://localhost:8889/game/whep")), "{}", "回环不带");
    eq(JSON.stringify(fetchInitForTarget("https:", "https://host.example.ts.net/game/whep")), "{}");
    eq(JSON.stringify(fetchInitForTarget("https:", "not a url")), "{}");
  });
  it("地址里夹带的账号、查询串去掉；认不出来的返回 null", () => {
    eq(whepUrlFromAddress("http://a:b@192.168.1.20:8889/game?x=1#y"), "http://192.168.1.20:8889/game/whep");
    eq(whepUrlFromAddress(""), null);
    eq(whepUrlFromAddress("ftp://x"), null);
    eq(whepUrlFromAddress("http://"), null);
  });
});

describe("WHEP credentials", () => {
  it("媒体端点以外不带口令发 DELETE", () => {
    const url = "https://host.test/game/whep";
    eq(sessionUrl(url, "/game/whep/42"), url + "/42");
    for (const path of ["//other.test/game/whep/42", "http://host.test/game/whep/42", "/screen/whep/42", "../game", null]) eq(sessionUrl(url, path), null);
    eq(protectedEndpoint("http://127.test/game/whep"), false);
    eq(protectedEndpoint("http://[::1]/game/whep"), true);
  });
});
