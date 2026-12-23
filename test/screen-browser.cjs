// GPT-6（小版本、变体未知）· Codex · 2026-12-23
// PW=/absolute/path/to/playwright node test/screen-browser.cjs
// Only local files and synthetic WebRTC peers. The XR visibility events are simulated.
const { chromium } = require(process.env.PW || "playwright");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const assert = require("node:assert/strict");

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME,
    args: ["--enable-unsafe-swiftshader", "--disable-background-networking"] });
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const origin = "https://realhome.test";
    await page.route("**/*", async r => {
      const u = new URL(r.request().url());
      if (u.origin !== origin) return r.abort();
      const file = u.pathname === "/" ? "/index.html" : u.pathname;
      if (file !== "/index.html" && !/^\/(src|dist|worlds)\//.test(file)) return r.abort();
      const filename = path.join(__dirname, "..", file);
      try {
        if (file === "/index.html" && u.searchParams.has("xrFixture")) {
          // Keep the real app wiring, substitute just the room + presentation sensors.
          const src = (await readFile(filename,"utf8")).replace(/src="\.\/dist\/realhome-[\da-f]+\.mjs"/, 'src="./src/app.js"');
          return r.fulfill({ contentType: "text/html", body: src });
        }
        if (file === "/src/app.js") {
          const src = (await readFile(filename,"utf8")).replace("inRoom: () => hasWorld()", "inRoom: () => (window.room || hasWorld())")
            .replace("worldSession,\n  inRoom:", 'worldSession: { id: "fixture" },\n  inRoom:')
            .replace("xr: renderer.xr, worldSession:", "xr: window.xr, worldSession:")
            .replace("() => (window.room || hasWorld()) && (renderer.xr.isPresenting", "() => (window.room || hasWorld()) && (window.xr.active")
            + "\nwindow.screenTick = (place) => pcScreen.frame(place);";
          return r.fulfill({contentType:"text/javascript",body:src});
        }
        return await r.fulfill({path:filename});
      } catch { return r.abort(); }
    });
    await page.addInitScript(() => {
      window.posts = window.deletes = 0;
      window.xr = Object.assign(new EventTarget(), { active:false, getSession: () => window.session });
      window.session = Object.assign(new EventTarget(), { visibilityState: "visible" });
      const peers = new Map();
      const realFetch = window.fetch;
      window.fetch = async (url, opts) => {
        if (!String(url).startsWith("https://pc.test/")) return realFetch(url, opts);
        if (opts.redirect !== "error" || opts.headers.Authorization !== "Basic " + btoa("viewer:123456")) throw Error("auth");
        if (opts.method === "DELETE") {
          peers.get(url)?.(); peers.delete(url); window.deletes++;
          return new Response(null, {status:204});
        }
        if (url !== "https://pc.test/game/whep") return new Response(null,{status:401});
        const loc = url + "/" + (++window.posts);
        const pc = new RTCPeerConnection({iceServers:[]});
        const c = document.createElement("canvas");
        c.width = 320; c.height = 180;
        const ctx = c.getContext("2d");
        let t = 0;
        const tick = setInterval(() => {
          ctx.fillStyle = "#191919"; ctx.fillRect(0,0,320,180);
          ctx.fillStyle = "#fff"; ctx.fillRect(++t % 300,50,15,15);
        }, 33);
        const stream = c.captureStream(30);
        pc.addTrack(stream.getVideoTracks()[0], stream);
        peers.set(loc, () => { clearInterval(tick); pc.close(); stream.getTracks().forEach(t => t.stop()); });
        await pc.setRemoteDescription({type:"offer",sdp:opts.body});
        await pc.setLocalDescription(await pc.createAnswer());
        if (pc.iceGatheringState !== "complete") await new Promise(resolve => {
          pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === "complete") resolve(); };
          setTimeout(resolve, 1200);
        });
        return new Response(pc.localDescription.sdp, { status:201, headers:{ Location:loc } });
      };
    });
    const wait = async fn => page.waitForFunction(fn);
    const state = () => page.evaluate(() => window.__pcScreenDebug());
    const start = origin + "/?screen=1&pcScreenDebug";
    await page.goto(start);
    await wait(() => window.__pcScreenDebug && !document.getElementById("pcScreenAddress").disabled);
    await page.fill("#pcScreenAddress","https://pc.test/screen/");
    await page.fill("#pcScreenPass","123456");
    await page.check("#pcScreenEnabled");
    assert.equal(await page.evaluate(() => window.posts), 0);
    await page.click("#pcScreenWatch");
    await wait(() => window.__pcScreenDebug().status === "live" && document.getElementById("pcScreenVideo").videoWidth === 320);
    await page.click("#pcScreenStatsToggle");
    await wait(() => /fps|帧/.test(document.getElementById("pcScreenStats").textContent));
    console.log("built PWA + flat WebRTC", await page.textContent("#pcScreenStats"));
    assert.match(await page.textContent("#pcScreenStats"), /最长呈现间隔 [0-9]+ 毫秒/);
    await page.click("#pcScreenVideo");
    assert.equal(await page.isVisible("#pcScreenStats"),false);
    await page.click("#pcScreenVideo");
    await wait(() => /净丢包/.test(document.getElementById("pcScreenStats").textContent));
    await page.click("#pcScreenClose");
    await wait(() => window.deletes === 1 && !window.__pcScreenDebug().running);
    await page.reload();
    await wait(() => window.__pcScreenDebug?.().status === "live");
    assert.equal((await state()).viewOpen,true);
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await wait(() => window.deletes === 1 && !window.__pcScreenDebug().streamId);
    await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    await wait(() => window.__pcScreenDebug().status === "live" && window.posts === 2);
    console.log("bookmark, pagehide, pageshow OK");
    await page.goto(start+"&xrFixture");
    await wait(() => window.__pcScreenDebug?.().status === "live");
    const flat = await state();
    await page.evaluate(() => { window.room = window.xr.active = true; window.xr.dispatchEvent(new Event("sessionstart")); window.screenTick(true); });
    await wait(() => window.__pcScreenDebug().panel.showingVideo && window.__pcScreenDebug().panel.textureVersion > 2);
    const panel = await state();
    assert.equal(flat.streamId, panel.streamId);
    assert.equal(panel.placedKey,"id:fixture");
    assert.equal(panel.viewOpen,false);
    await wait(() => window.__pcScreenDebug().panel.rvfcCount > 6);
    for (const visibilityState of ["visible-blurred","hidden"]) {
      const setVisibility = s => page.evaluate(value => { window.session.visibilityState = value; window.session.dispatchEvent(new Event("visibilitychange")); }, s);
      await setVisibility(visibilityState);
      await wait(() => !window.__pcScreenDebug().streamId && !window.__pcScreenDebug().panel.showingVideo);
      await setVisibility("visible");
      await wait(() => window.__pcScreenDebug().panel.showingVideo);
    }
    await page.evaluate(() => { window.xr.active = false; window.xr.dispatchEvent(new Event("sessionend")); });
    await wait(() => !window.__pcScreenDebug().running && window.posts === window.deletes);
    assert.deepEqual(errors,[]);
    console.log("same stream, room texture + placement, simulated XR blur/hide/resume and menu stop OK");
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
