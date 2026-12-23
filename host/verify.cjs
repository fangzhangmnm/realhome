// RealHome PC 屏幕 · 远程核对：用 RealHome 的页面连一台装好主机包的电脑，打印状态和「数据」那一行。
// created 2026-12-22 by Claude Fable 5.2
//
// 用法（无头，不截图、不保存画面）：
//   PW=<playwright 的路径> node host/verify.cjs <电脑地址> <口令> [game|screen] [秒数]
//   例：PW=../20260524\ WeebPaint/node_modules/playwright node host/verify.cjs https://<主机>.<tailnet>.ts.net:8443 123456 game 20
// 环境变量 BASE 可以换成别的 RealHome 地址（默认线上的开发版；主机包只认 RealHome 的网页来源，
// 所以本地起的页面连不上装好的主机——要测本地的包，先在主机的 mediamtx.yml 里临时加来源）。
const { chromium } = require(process.env.PW || "playwright");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const [addr, pass, source = "game", secs = "15"] = process.argv.slice(2);
  if (!addr || !pass) { console.error("用法：node host/verify.cjs <电脑地址> <口令> [game|screen] [秒数]"); process.exit(2); }
  const base = process.env.BASE || "https://fangzhangmnm.github.io/realhome/dev/";
  const origin = new URL(base).origin;
  const browser = await chromium.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // 新版 Chromium 连局域网 / tailnet 地址要「本地网络」权限；无头里没人点允许，这里直接授予。
  try { await ctx.grantPermissions(["local-network-access"], { origin }); } catch { /* 老版本没有这个权限名 */ }
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[页面报错]", e.message));
  page.on("console", (m) => { if (m.type() === "error") console.log("[控制台]", m.text().replace(/https?:\/\/[^\s']+/g, "<网址>").slice(0, 200)); });
  await page.goto(base + "?pcScreenDebug", { waitUntil: "load" });
  await sleep(2500);
  console.log("RealHome：", await page.textContent("#drawerVersion"));
  await page.click("#menuToggle"); await sleep(300);
  await page.fill("#pcScreenAddress", addr); await page.press("#pcScreenAddress", "Tab");
  await page.fill("#pcScreenPass", pass); await page.press("#pcScreenPass", "Tab");
  await page.selectOption("#pcScreenSource", source);
  await page.check("#pcScreenEnabled"); await sleep(300);
  await page.click("#menuClose"); await sleep(300);
  await page.click("#pcScreenButton");
  await page.click("#pcScreenStatsToggle");
  const t0 = Date.now(); let lastStatus = "", lastStats = "", liveAt = null;
  const stats = [];
  while (Date.now() - t0 < Number(secs) * 1000) {
    await sleep(1000);
    const st = await page.textContent("#pcScreenViewStatus");
    if (st !== lastStatus) { console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${st}`); lastStatus = st; }
    if (st.startsWith("已连上 ·") && liveAt == null) liveAt = Date.now() - t0;
    const line = await page.textContent("#pcScreenStats");
    if (line && line !== lastStats && /帧\/秒/.test(line)) { stats.push(line); lastStats = line; }
  }
  const v = await page.evaluate(() => { const v = document.getElementById("pcScreenVideo"); return { w: v.videoWidth, h: v.videoHeight, t: +v.currentTime.toFixed(2) }; });
  console.log("出画面用时：", liveAt == null ? "没出画面" : `${liveAt} ms`);
  console.log("画面：", `${v.w}×${v.h}，播了 ${v.t} 秒`);
  console.log("数据（每秒一行，取后 6 行）：");
  for (const l of stats.slice(-6)) console.log("  " + l);
  await browser.close();
  process.exit(liveAt == null ? 1 : 0);
})();
