// World files — the one owner of "what a file in the RealHome folder is called"
// and "which picture is its cover". Rules: docs/20261224-world-file-naming.md.
//
//   20261224 星顶百货.glb      YYYYMMDD, a space, the name
//   20261224 星顶百货.png      cover = same name, any of COVER_EXTS
//
// Pure functions only (no DOM, no network, no IDB) → test/world-files.test.mjs.
// Object / material names INSIDE a glb are a different subject: worldConvention.js.

const WORLD_EXT = /\.(glb|gltf)$/i;

// Also the order of preference when one world has several covers.
const COVER_EXTS = ["png", "jpg", "jpeg", "webp"];
const COVER_EXT = new RegExp(`\\.(${COVER_EXTS.join("|")})$`, "i");

export const isWorldFile = (name) => WORLD_EXT.test(name);
export const isCoverFile = (name) => COVER_EXT.test(name);

const stemOf = (name) => name.replace(WORLD_EXT, "").replace(COVER_EXT, "").trim();
// OneDrive names are case-insensitive, so pairing is too.
const pairKey = (name) => stemOf(name).normalize("NFC").toLowerCase();

// "20261224 星顶百货.glb" → { title: "星顶百货", date: "2026-12-24" }
// "20260710.glb"          → { title: "2026-07-10", date: "2026-07-10" }
// "tropical island.glb"   → { title: "tropical island", date: null }
export function parseWorldName(name) {
  const stem = stemOf(name);
  const m = /^(\d{4})(\d{2})(\d{2})(?:[ _-]+(\S.*))?$/.exec(stem);
  if (!m) return { title: stem, date: null };
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${date}T00:00:00Z`);
  // Round trip rejects numbers that merely look like a date (20261341, 20260231).
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) {
    return { title: stem, date: null };
  }
  return { title: m[4] || date, date };
}

// Newest date first, undated last, then by title.
export function compareWorldNames(a, b) {
  const x = parseWorldName(a), y = parseWorldName(b);
  if (x.date !== y.date) return (y.date || "").localeCompare(x.date || "");
  return x.title.localeCompare(y.title, "zh", { numeric: true });
}

// Folder listing → (world name → its cover entry | null). `files` is any array
// of objects with a `name`.
export function coverFinder(files) {
  const rank = (name) => COVER_EXTS.indexOf(COVER_EXT.exec(name)[1].toLowerCase());
  const byKey = new Map();
  for (const f of files) {
    if (!isCoverFile(f.name)) continue;
    const key = pairKey(f.name);
    const had = byKey.get(key);
    if (!had || rank(f.name) < rank(had.name)) byKey.set(key, f);
  }
  return (worldName) => byKey.get(pairKey(worldName)) || null;
}

// Files dropped / picked together → the world to load and the cover that came
// along. A lone picture counts as the cover even when its name differs.
export function pickWorldAndCover(files) {
  const all = Array.from(files || []);
  const world = all.find((f) => isWorldFile(f.name)) || null;
  if (!world) return { world: null, cover: null };
  const pictures = all.filter((f) => isCoverFile(f.name));
  const cover = coverFinder(pictures)(world.name) || (pictures.length === 1 ? pictures[0] : null);
  return { world, cover };
}

// File name a cover gets when it is uploaded next to `worldName`.
export function coverNameFor(worldName, cover) {
  const ext = COVER_EXT.exec(cover.name || "")?.[1].toLowerCase()
    || { "image/jpeg": "jpg", "image/webp": "webp" }[cover.type]
    || "png";
  return `${stemOf(worldName)}.${ext}`;
}

// What a cached record should take over from its entry in a fresh, successful
// cloud listing. World bytes are not decided here (etag check in cacheWorld).
export function cloudFactsPatch(record, item) {
  const patch = {};
  if (!record.remoteFound) patch.remoteFound = true;
  // Renamed in the folder → the card follows. A record still waiting to upload
  // keeps its own name; pushRecord settles that one.
  if (item.name && item.name !== record.name && !record.pendingUpload) {
    patch.name = item.name;
    patch.remoteName = item.name;
  }
  // Cover removed from the folder. Only when the cover came from there: one the
  // user dropped in that never reached the cloud stays.
  if (record.thumbnailRemoteId && !item.thumbnailRemoteId) {
    patch.thumbnail = null;
    patch.thumbnailRemoteId = null;
    patch.thumbnailEtag = null;
  }
  return patch;
}
