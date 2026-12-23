// PC 屏幕 · 纯逻辑的测试：设置整理、世界键、状态字、摆放算式、「数据」那一行的差分。
// created 2026-12-22 by Claude Opus 5.5
import { describe, it, eq, assert } from "./runner.mjs";
import {
  normalizeSettings, clampWidth, targetFromSettings, urlFromSettings, worldPlaceKey, readPlace,
  statusText, placeInFront, screenHeight, statsDelta, formatStats, videoInboundSample,
  WIDTH_DEFAULT, WIDTH_MIN, WIDTH_MAX, SCREEN_USER,
} from "../src/pcScreenModel.js";

const near = (a, b, msg, tol = 1e-9) => assert(Math.abs(a - b) <= tol, `${msg || "不够近"}: 期望 ${b}，实得 ${a}`);

describe("pc screen settings", () => {
  it("没存过：默认没开、空地址、宽 1.6 米", () => {
    const s = normalizeSettings(null);
    eq(s.enabled, false); eq(s.address, ""); eq(s.pass, ""); eq(s.width, WIDTH_DEFAULT); eq(s.source, "game");
  });
  it("画面来源：只认 game / screen；地址里没写路径时用它，写错播放页路径也以选择框为准", () => {
    eq(normalizeSettings({ source: "screen" }).source, "screen");
    eq(normalizeSettings({ source: "../etc" }).source, "game");
    eq(urlFromSettings({ address: "192.168.1.20", source: "screen" }), "http://192.168.1.20:8889/screen/whep");
    eq(urlFromSettings({ address: "https://h.example.ts.net:8443", source: "screen" }), "https://h.example.ts.net:8443/screen/whep");
    eq(urlFromSettings({ address: "192.168.1.20/game", source: "screen" }), "http://192.168.1.20:8889/screen/whep");
    eq(urlFromSettings({ address: "", source: "game" }), null);
  });
  it("存着的值原样读回；宽度夹到范围里，不是数就用默认", () => {
    const s = normalizeSettings({ enabled: true, address: "192.168.1.20", pass: "123456", width: 2.3 });
    eq(s.enabled, true); eq(s.address, "192.168.1.20"); eq(s.pass, "123456"); eq(s.width, 2.3);
    eq(clampWidth(0.1), WIDTH_MIN); eq(clampWidth(99), WIDTH_MAX); eq(clampWidth("x"), WIDTH_DEFAULT);
    eq(normalizeSettings({ enabled: "yes" }).enabled, false, "只有 true 才算开");
  });
  it("头显只需键入 tailnet 域名，粘贴整屏地址也服从游戏窗口选择", () => {
    eq(urlFromSettings({address: "pc.home.ts.net/screen/", source: "game"}), "https://pc.home.ts.net:8443/game/whep");
    eq(urlFromSettings({address: "pc.home.ts.net:8444", source: "game"}), "https://pc.home.ts.net:8444/game/whep");
  });
  it("带口令的请求要 HTTPS 或回环，无口令合成测试可使用 LNA", () => {
    eq(targetFromSettings({ enabled: false, address: "192.168.1.20", pass: "1", width: 1.6 }, "http:"), null);
    eq(targetFromSettings({ enabled: true, address: "ftp://x", pass: "1", width: 1.6 }, "http:"), null);
    eq(targetFromSettings({enabled:true, address:"192.168.1.20", pass:"42"}, "https:"), null);
    const t = targetFromSettings({ enabled: true, address: "127.0.0.1", pass: "42", width: 1.6 }, "http:");
    eq(t.url, "http://127.0.0.1:8889/game/whep"); eq(t.user, SCREEN_USER); eq(t.pass, "42");
    eq(JSON.stringify(t.fetchInit), "{}");
    const ts = targetFromSettings({ enabled: true, address: "192.168.1.20", pass: "", width: 1.6 }, "https:");
    eq(ts.fetchInit.targetAddressSpace, "local");
  });
});

describe("pc screen world key", () => {
  it("有 remoteId 用 source:remoteId（缓存不缓存都一样）；只有 id 的用 id；都没有为 null", () => {
    eq(worldPlaceKey({ id: "u1", source: "bundled", remoteId: "./worlds/a.glb" }), "bundled:./worlds/a.glb");
    eq(worldPlaceKey({ id: null, source: "bundled", remoteId: "./worlds/a.glb" }), "bundled:./worlds/a.glb");
    eq(worldPlaceKey({ id: "u2", source: "local", remoteId: null }), "id:u2");
    eq(worldPlaceKey({ id: null, source: null, remoteId: null }), null);
  });
  it("位置记录不完整就当没记过", () => {
    eq(JSON.stringify(readPlace({ x: 1, y: 2, z: 3, yaw: 0.5 })), JSON.stringify({ x: 1, y: 2, z: 3, yaw: 0.5 }));
    eq(readPlace({ x: 1, y: 2, z: 3 }), null);
    eq(readPlace({ x: 1, y: NaN, z: 3, yaw: 0 }), null);
    eq(readPlace(null), null);
  });
});

describe("pc screen status text", () => {
  const ctx = { enabled: true, url: "https://pc.example/game/whep", pageProtocol: "http:" };
  const st = (status, reason = null, extra = {}) => ({ status, reason, width: 0, height: 0, ...extra });
  it("每个状态一句话", () => {
    eq(statusText(st("off"), { ...ctx, enabled: false }), "没开");
    eq(statusText(st("connecting"), ctx), "正在连…");
    eq(statusText(st("live", null, { width: 1920, height: 1080 }), ctx), "已连上 · 1920×1080");
    eq(statusText(st("waiting", "no-stream"), ctx), "电脑在，没在投屏");
    eq(statusText(st("waiting", "unreachable"), ctx), "连不上电脑");
    eq(statusText(st("waiting", "stalled"), ctx), "画面断了，正在重连…");
    eq(statusText(st("waiting", "bad-response"), ctx), "电脑回的东西不对");
    eq(statusText(st("waiting", null), ctx), "已暂停");
    eq(statusText(st("denied"), ctx), "口令不对");
    eq(statusText(st("waiting", "no-media"), ctx), "握手成功，画面连不上（多半是电脑的防火墙挡住了）");
  });
  it("画面不动：有画面时加一句；还没来第一帧时说在等", () => {
    eq(statusText(st("live", null, { width: 1920, height: 1080, quiet: true }), ctx), "已连上 · 1920×1080 · 画面没在动");
    eq(statusText(st("connecting", null, { quiet: true, stream: {} }), ctx), "已连上，等画面动起来");
    eq(statusText(st("connecting", null, { quiet: true, stream: null }), ctx), "正在连…");
  });
  it("开着但没有地方在显示画面：待命，不连", () => {
    eq(statusText(st("off"), { ...ctx, idle: true }), "待命（打开全屏看或进入世界时才连）");
    eq(statusText(st("off"), { ...ctx, enabled: false, idle: true }), "没开");
  });
  it("https 页面连 http 地址连不上：多一句说明；https 地址不加", () => {
    eq(statusText(st("waiting", "unreachable"), { ...ctx, pageProtocol: "https:", url: "http://192.168.1.20/game/whep" }),
      "连不上电脑（这个页面是 https、地址是 http：浏览器问「本地网络」时要点允许；iPad、iPhone 上要换成 https 的地址）");
    eq(statusText(st("waiting", "unreachable"), { ...ctx, pageProtocol: "https:", url: "https://h.ts.net/game/whep" }), "连不上电脑");
  });
  it("开着但地址认不出来", () => {
    eq(statusText(st("off"), { ...ctx, url: null }), "地址认不出来");
    eq(statusText(st("off"), { ...ctx, enabled: false, url: null }), "没开");
  });
});

describe("pc screen placement", () => {
  const up = { x: 0, y: 1, z: 0 };
  it("往视线的水平方向前 2 米，中心比眼睛低 0.1 米，正面朝向眼睛", () => {
    const p = placeInFront({ eye: { x: 1, y: 1.7, z: 5 }, forward: { x: 0, y: 0, z: -1 }, up, floorY: 0, height: 0.9 });
    near(p.x, 1); near(p.y, 1.6); near(p.z, 3);
    // 法线 (sin yaw, 0, cos yaw) 指向眼睛
    near(Math.sin(p.yaw), 0, "法线 x"); near(Math.cos(p.yaw), 1, "法线 z");
  });
  it("斜着往下看也只取水平方向；朝 +X 看时屏幕在 +X 那边、法线朝 −X", () => {
    const f = { x: Math.SQRT1_2, y: -Math.SQRT1_2, z: 0 };
    const p = placeInFront({ eye: { x: 0, y: 1.6, z: 0 }, forward: f, up, floorY: 0, height: 0.9 });
    near(p.x, 2); near(p.z, 0); near(p.y, 1.5);
    near(Math.sin(p.yaw), -1, "法线 x"); near(Math.cos(p.yaw), 0, "法线 z", 1e-9);
  });
  it("屏幕下沿不低于地面 0.3 米（坐着、蹲着时）", () => {
    const p = placeInFront({ eye: { x: 0, y: 0.8, z: 0 }, forward: { x: 0, y: 0, z: -1 }, up, floorY: 0, height: 0.9 });
    near(p.y, 0.3 + 0.45);
    const q = placeInFront({ eye: { x: 0, y: 10.8, z: 0 }, forward: { x: 0, y: 0, z: -1 }, up, floorY: 10, height: 0.9 });
    near(q.y, 10.75, "地面按玩家脚底算");
  });
  it("低头看脚下（视线竖直）：用相机的「上」定前方", () => {
    // 朝 −Z 低头 90°：视线 (0,−1,0)，相机的上 = (0,0,−1)
    const p = placeInFront({ eye: { x: 0, y: 1.6, z: 0 }, forward: { x: 0, y: -1, z: 0 }, up: { x: 0, y: 0, z: -1 }, floorY: 0, height: 0.9 });
    near(p.x, 0); near(p.z, -2);
    // 朝 −Z 抬头 90°：视线 (0,1,0)，相机的上 = (0,0,1)
    const q = placeInFront({ eye: { x: 0, y: 1.6, z: 0 }, forward: { x: 0, y: 1, z: 0 }, up: { x: 0, y: 0, z: 1 }, floorY: 0, height: 0.9 });
    near(q.x, 0); near(q.z, -2);
  });
  it("屏幕高按画面宽高比，没画面按 16:9", () => {
    near(screenHeight(1.6, 1280, 720), 0.9);
    near(screenHeight(1.6, 0, 0), 0.9);
    near(screenHeight(2, 1000, 1000), 2);
  });
});

describe("pc screen stats", () => {
  const s = (t, frames, emit, delay, decode, lost = 0) => ({
    t, framesDecoded: frames, jitterBufferEmittedCount: emit, jitterBufferDelay: delay,
    totalDecodeTime: decode, packetsLost: lost, width: 1280, height: 720,
  });
  it("差分：帧率、缓冲毫秒、解码毫秒、丢包", () => {
    const d = statsDelta(s(1000, 100, 100, 3.0, 0.2), s(2000, 160, 160, 5.4, 0.32, 3));
    near(d.fps, 60); near(d.bufferMs, 40); near(d.decodeMs, 2); eq(d.lost, 3);
    assert(formatStats(d).includes("解码 60 帧/秒"));
    assert(formatStats(d).includes("本段净丢包 3"));
  });
  it("只除以同一个区间的有效分母，零帧不沿用旧值", () => {
    const start = s(1000, 100, 100, 3, 0.2, 8);
    const d = statsDelta(start, s(2000, 100, 100, 3, 0.2, 7));
    eq(d.fps, 0); eq(d.decodeMs, null); eq(d.bufferMs, null); eq(d.lost, -1);
    eq(statsDelta(start, s(2000, 130, 100, 3, 0.3)).fps, 30);
    eq(statsDelta(null, start), null); eq(statsDelta(start, start), null);
    eq(statsDelta(start, s(2000, 2, 2, 0.1, 0.1)), null);
    eq(statsDelta(start, { ...start, t: 2000, id: "new" }), null);
  });
  it("缓冲目标、最低值和丢包、丢帧、冻结均取本段差值", () => {
    const a = { ...s(0, 100, 90, 2, 0.1, 7), jitterBufferTargetDelay: 1, jitterBufferMinimumDelay: 0.3, framesDropped: 3, freezeCount: 2 };
    const b = { ...s(1000, 130, 140, 4, 0.2, 9), jitterBufferTargetDelay: 2, jitterBufferMinimumDelay: 0.8, framesDropped: 6, freezeCount: 3 };
    const d = statsDelta(a, b);
    near(d.bufferMs, 40); near(d.targetMs, 20); near(d.minimumMs, 10);
    eq(d.dropped, 3); eq(d.freezes, 1); eq(d.lost, 2);
    assert(formatStats(d, 32.7).includes("最长呈现间隔 33 毫秒"));
  });
  it("缺失指标显示未知，不假定零", () => {
    const d = statsDelta({t:0}, {t:1000, width:640, height:360});
    eq(d.fps,null); eq(d.bufferMs,null); eq(d.lost,null);
    assert(formatStats(d).includes("目标 —，最低 —"));
  });
  it("只取视频的 inbound-rtp", () => {
    const report = new Map([
      ["a", { type: "inbound-rtp", kind: "audio", framesDecoded: 9 }],
      ["v", { type: "inbound-rtp", kind: "video", timestamp: 5, framesDecoded: 7, frameWidth: 1280, frameHeight: 720 }],
      ["c", { type: "candidate-pair" }],
    ]);
    const x = videoInboundSample(report);
    eq(x.t, 5); eq(x.framesDecoded, 7); eq(x.width, 1280);
    eq(videoInboundSample(new Map()), null);
  });
});
