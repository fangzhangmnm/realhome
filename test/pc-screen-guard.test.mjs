// PC 屏幕 · 结构守卫（不跑浏览器，扫 src/pcScreen*.js 的源码）。created 2026-12-22 by Claude Opus 5.5
// 守三件事：
//   1. 接收端只收不发：不建 DataChannel、不取摄像头 / 麦克风 / 屏幕、不往连接上加本地轨、不出现 sendonly / sendrecv。
//      （stream.addTrack(ev.track) 是把收到的轨放进 MediaStream，允许。）
//   2. 没有写死的主机名或网址：http:// https:// 后面带东西的、stun: turn: 开头的字面量、IP 样子的字面量都不许
//      （注释里可以写；占位用的 placeholder 在 index.html 里）。单独的 "http://" 是补协议用的，允许。
//   3. 地址、口令不出这几个文件：不写日志（console.*）、不进错误栏（logError / setStatus）、不进 Cache、不改 document.title、
//      不进 localStorage / sessionStorage。
import { describe, it, eq, assert } from "./runner.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const FILES = readdirSync(SRC).filter((f) => /^pcScreen.*\.js$/.test(f)).sort();

// 去掉注释（换成空格，保留换行好报行号），字符串和模板串原样留着。不认正则字面量：
// 正则里的 `//` 会被当成行注释吃掉那一行剩下的部分——这几个文件里只会少扫几个字符，不会多报。
function stripComments(src) {
  let out = "", i = 0, q = null;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (q) {
      out += c;
      if (c === "\\") { out += n ?? ""; i += 2; continue; }
      if (c === q) q = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { q = c; out += c; i++; continue; }
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") { out += " "; i++; } continue; }
    if (c === "/" && n === "*") {
      out += "  "; i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) { out += src[i] === "\n" ? "\n" : " "; i++; }
      out += "  "; i += 2;
      continue;
    }
    out += c; i++;
  }
  return out;
}
function literals(code) {
  const out = [];
  const re = /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
  let m;
  while ((m = re.exec(code))) out.push({ text: m[2], line: code.slice(0, m.index).split("\n").length });
  return out;
}
function scan(test) {
  const hits = [];
  for (const f of FILES) {
    const code = stripComments(readFileSync(join(SRC, f), "utf8"));
    for (const h of test(code)) hits.push(`${f}:${h}`);
  }
  return hits;
}
function lineHits(code, re, label) {
  const hits = [];
  code.split("\n").forEach((l, i) => { if (re.test(l)) hits.push(`${i + 1}: ${label}`); });
  return hits;
}

describe("pc screen guard", () => {
  it("扫到了这些文件", () => {
    for (const f of ["pcScreen.js", "pcScreenFullView.js", "pcScreenModel.js", "pcScreenPanel.js", "pcScreenReceiver.js", "pcScreenWhep.js"]) {
      assert(FILES.includes(f), `没扫到 ${f}`);
    }
  });

  it("只收不发：没有 DataChannel、取流、加本地轨、sendonly / sendrecv", () => {
    const hits = scan((code) => [
      ...lineHits(code, /createDataChannel/, "createDataChannel"),
      ...lineHits(code, /getUserMedia/, "getUserMedia"),
      ...lineHits(code, /getDisplayMedia/, "getDisplayMedia"),
      ...lineHits(code, /\bsend(only|recv)\b/, "sendonly / sendrecv"),
      ...lineHits(code, /(?<!\bstream\s*)\.\s*addTrack\s*\(/, "addTrack（只许 stream.addTrack）"),
      ...lineHits(code, /\baddTrack\b(?!\s*\()/, "addTrack 被取成引用"),
    ]);
    eq(hits.join("\n"), "");
  });

  it("没有写死的主机名或网址", () => {
    const bad = /^(https?:\/\/\S|stun:|turns?:)|^\d{1,3}(\.\d{1,3}){3}/i;
    const hits = scan((code) => literals(code).filter((l) => bad.test(l.text)).map((l) => `${l.line}: ${JSON.stringify(l.text)}`));
    eq(hits.join("\n"), "");
  });

  it("地址、口令不进日志、错误栏、Cache、标题、localStorage", () => {
    const hits = scan((code) => [
      ...lineHits(code, /\bconsole\s*\./, "console.*"),
      ...lineHits(code, /\blogError\b|\bsetStatus\s*\(/, "错误栏 / HUD 状态"),
      ...lineHits(code, /\bcaches\b/, "Cache Storage"),
      ...lineHits(code, /document\s*\.\s*title/, "document.title"),
      ...lineHits(code, /\b(localStorage|sessionStorage)\b/, "localStorage / sessionStorage"),
    ]);
    eq(hits.join("\n"), "");
  });

  it("守卫自己认得出来（假的源码）", () => {
    const code = stripComments([
      'const a = "http://" + host;            // 只有协议，允许',
      "// 注释里写 https://example.com 不算",
      'pc.addTrack(t); stream.addTrack(ev.track);',
      'const u = "https://evil.example/x"; const s = `stun:${x}`;',
    ].join("\n"));
    eq(literals(code).filter((l) => /^(https?:\/\/\S|stun:)/.test(l.text)).length, 2);
    eq(lineHits(code, /(?<!\bstream\s*)\.\s*addTrack\s*\(/, "x").length, 1);
    assert(!code.includes("example.com"), "注释应该被去掉");
  });
});
