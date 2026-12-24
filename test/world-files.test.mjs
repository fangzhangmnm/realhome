// 世界文件的名字和封面配对（docs/20261224-world-file-naming.md）。
// Claude · Claude Code · 2026-12-24
import { describe, it, eq } from "./runner.mjs";
import {
  parseWorldName, compareWorldNames, coverFinder, pickWorldAndCover, coverNameFor, cloudFactsPatch,
} from "../src/worldFiles.js";

const parsed = (n) => { const { title, date } = parseWorldName(n); return `${title}|${date}`; };
const files = (...names) => names.map((name) => ({ name }));

describe("世界文件名", () => {
  it("YYYYMMDD 名字 → 名字 + 日期", () => {
    eq(parsed("20261224 星顶百货.glb"), "星顶百货|2026-12-24");
    eq(parsed("20260702 Outset Island - Wind Waker.glb"), "Outset Island - Wind Waker|2026-07-02");
    eq(parsed("20260711 v2.glb"), "v2|2026-07-11");
  });
  it("只有日期：日期就是名字", () => eq(parsed("20260710.glb"), "2026-07-10|2026-07-10"));
  it("没有日期、日期不成立：整个当名字", () => {
    eq(parsed("maazee.glb"), "maazee|null");
    eq(parsed("20260231 x.glb"), "20260231 x|null");
    eq(parsed("202612245.glb"), "202612245|null");
    eq(parsed("RealHome Default"), "RealHome Default|null");
  });
  it("新的在前，没日期的在最后", () => {
    eq(["maazee.glb", "20231225 b.glb", "20261224 乙.glb", "20261224 甲.glb"].sort(compareWorldNames).join(),
      ["20261224 甲.glb", "20261224 乙.glb", "20231225 b.glb", "maazee.glb"].join());
  });
});

describe("封面配对", () => {
  it("同名的 png / jpg / jpeg / webp 都认，不分大小写", () => {
    for (const ext of ["png", "JPG", "jpeg", "webp"]) {
      eq(coverFinder(files("A.glb", `a.${ext}`))("A.glb")?.name, `a.${ext}`);
    }
  });
  it("有几张时 png 优先；别的世界的不拿；没有就是 null", () => {
    const of = coverFinder(files("a.webp", "a.jpg", "a.png", "ab.png"));
    eq(of("a.glb").name, "a.png");
    eq(of("b.glb"), null);
  });
  it("名字里带点、带 .png 字样也不配错", () => {
    eq(coverFinder(files("v1.2.jpg"))("v1.2.glb")?.name, "v1.2.jpg");
    eq(coverFinder(files("v1.jpg"))("v1.2.glb"), null);
  });
  it("一起拖进来：同名的当封面；只有一张图时不同名也算；没有世界就不收", () => {
    eq(pickWorldAndCover(files("x.png", "a.glb", "a.jpg")).cover.name, "a.jpg");
    eq(pickWorldAndCover(files("x.png", "a.glb")).cover.name, "x.png");
    eq(pickWorldAndCover(files("x.png", "y.png", "a.glb")).cover, null);
    eq(pickWorldAndCover(files("x.png")).world, null);
  });
  it("上传时封面跟世界同名，扩展名跟图走", () => {
    eq(coverNameFor("20261224 星顶百货.glb", { name: "shot.JPG" }), "20261224 星顶百货.jpg");
    eq(coverNameFor("a.glb", { type: "image/webp" }), "a.webp");
  });
});

describe("缓存的世界跟随云端", () => {
  const rec = { name: "Polaris.glb", remoteFound: true, thumbnailRemoteId: "c1", pendingUpload: false };
  const patch = (r, i) => JSON.stringify(cloudFactsPatch({ ...rec, ...r }, { name: "Polaris.glb", thumbnailRemoteId: "c1", ...i }));
  it("没变 = 不写", () => eq(patch({}, {}), "{}"));
  it("云端改名 → 跟着改；还没传完的不动", () => {
    eq(patch({}, { name: "20261224 星顶百货.glb" }), '{"name":"20261224 星顶百货.glb","remoteName":"20261224 星顶百货.glb"}');
    eq(patch({ pendingUpload: true }, { name: "x.glb" }), "{}");
  });
  it("云端拿掉封面 → 清掉；自己拖进来还没上云的封面留着", () => {
    eq(patch({}, { thumbnailRemoteId: null }), '{"thumbnail":null,"thumbnailRemoteId":null,"thumbnailEtag":null}');
    eq(patch({ thumbnailRemoteId: null }, { thumbnailRemoteId: null }), "{}");
  });
});
