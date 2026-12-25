# 世界文件的命名和封面

> Claude · Claude Code · 2026-12-24。user 当日：「帮我系统的整理一下realhome的命名规范，是不是也要遵循yyyymmdd 然后对应的gallery也可以更新一下，以及封面的支持的问题」「appfolder里面的东西我也授权你改名一下」。细则是 AI 归纳的，user 改口以 user 为准。
> 代码：`src/worldFiles.js`（唯一一处解析和配对），测试 `test/world-files.test.mjs`。

管的是 OneDrive `Apps/RealHome/` 里和拖进来的**文件叫什么**。glb 里面的物体名、材质名（`_col`、`spawn`、`skybox`）是另一件事，见 [20260626-world-naming-convention.md](20260626-world-naming-convention.md)。

## 名字

```
YYYYMMDD 名字[ - 出处][ vN].glb
YYYYMMDD 名字[ - 出处][ vN].png      ← 封面，和世界同名
```

- **日期**
  - 自己的作品：立项日期，和作品仓文件夹的日期一样。重做、重新导出不换日期，旧作按有依据的历史日期。
  - 收藏来的世界：放进 RealHome 的那天。
- **名字**
  - 有作品仓的，整个文件名就用仓文件夹的名字：`20261224 星顶百货/` → `20261224 星顶百货.glb`。仓里 `world/` 下的构建产物可以用别的代号（`Polaris.glb`），送进 AppFolder 时改成这个名字，封面一起改。
  - 别处来的保留原名，词之间用空格，不用下划线。出处放在 ` - ` 后面：`Outset Island - Wind Waker`。
  - 只有日期也可以（`20260710.glb`）。
- **版本**：同一个世界要并排留几版时，末尾加空格和 `v1`、`v2`。只更新内容就覆盖同名文件，不加版本号。
- 随 app 发的 `worlds/RealHomeDefaultWorld.glb` 不走这套，它的网址就是身份，显示名写在 `providers.js`。

名字不合这套的文件照样能打开，卡片把整个文件名当名字，排在有日期的后面。

## 封面

- 和世界同名，`png` / `jpg` / `jpeg` / `webp`，不分大小写。同时有几张时按这个先后取第一张。
- 正方形，768×768。不是正方形的居中裁。下面约三分之一会压上名字，要紧的东西放上半部分。
- 照片感的画面用 jpg（100–200 KB），比 png 的 1 MB 省。
- 封面随时可以补、换、删，已经缓存过的设备下次刷新列表时跟上。
- 从设备上拖进来或用 Add 选文件时，把图和 glb 一起选上。只有一张图时不同名也算封面。登录了 OneDrive 就一起传上去，名字自动改成和世界一样。
- app 里点「从 OneDrive 删除」只删世界，封面文件留在文件夹里。

### 为什么不用 glTF 2.1 的内嵌封面

user 2026-12-24 看过两种做法的比较后：「确实看起来不用改」。同名图片继续当封面。

- 2.1 的 `asset.thumbnail`（指向 `images` 里的一张图）当天还在草案分支 `draft-2.1`，没有定稿。
- 封面写进 glb，换一次封面整个世界的 eTag 就变，缓存过的设备要重新下载全部内容。
- 列一次文件夹就能配好所有同名封面。内嵌的要对每个世界分段读取。

以后 2.1 定稿、GPT 或 CatsUp 出的 glb 真的带了内嵌封面，可以加作兜底：同名图片 → 内嵌封面 → 渐变底。现在的文件和命名不用动。

## 图库怎么显示

- 卡片第一行是名字，第二行是日期，第三行是大小。鼠标停上去是完整文件名。
- 缓存过的世界在前，按最近进去的时间。没缓存的在后，新的日期在前。
- 云端改了名，缓存过的卡片跟着改名。OneDrive 改名会换 eTag，所以每台设备上缓存过的世界会重新下载一次内容。以前从列表里拿掉的世界也会因此重新出现。

## 2026-12-24 改名对照

文件内容没动。日期取自文件修改日期。四件 GenAI 作品取自作品仓。`20260710.glb` 和 `20260711 v2.glb` 本来就合，没改。

| 原名 | 现名 |
| --- | --- |
| `RealHomeDefaultWorldv1.glb` | `20260521 RealHomeDefaultWorld v1.glb` |
| `RealHomeDefaultWorldv2.glb` | `20260521 RealHomeDefaultWorld v2.glb` |
| `tropical_island.glb` | `20260624 tropical island.glb` |
| `snowy_mountain_road_scene.glb` | `20260624 snowy mountain road scene.glb` |
| `maazee.glb` | `20260624 maazee.glb` |
| `Anime Bedroom.glb` | `20260626 Anime Bedroom.glb` |
| `BlackoutSphere.glb` | `20260701 BlackoutSphere.glb` |
| `Fairy Island - Wind Waker.glb` | `20260702 Fairy Island - Wind Waker.glb` |
| `Spectacle Island - Wind Waker.glb` | `20260702 Spectacle Island - Wind Waker.glb` |
| `Outset Island - Wind Waker.glb` | `20260702 Outset Island - Wind Waker.glb` |
| `Windfall Island - Wind Waker.glb` | `20260704 Windfall Island - Wind Waker.glb` |
| `Private Oasis - Wind Waker.glb` | `20260704 Private Oasis - Wind Waker.glb` |
| `Skyloft - Skyward Sword.glb` | `20260705 Skyloft - Skyward Sword.glb` |
| `Prontera - Ragnarok Online.glb` | `20260705 Prontera - Ragnarok Online.glb` |
| `Country Home (texbake) - NDogs.glb` | `20260705 Country Home (texbake) - NDogs.glb` |
| `Country Home - NDogs.glb` | `20260705 Country Home - NDogs.glb` |
| `SnowHub.glb` | `20231225 雪山间的小木屋.glb` |
| `Sunwake.glb` | `20261222 阳光房.glb` |
| `Sunwake.png` | `20261222 阳光房.png` |
| `Polaris.glb` | `20261224 星顶百货.glb` |
| `Polaris.png` | `20261224 星顶百货.png` |
| `AlsoAwake.glb` | `20261224 亦未寝.glb` |
| `AlsoAwake.png` | `20261224 亦未寝.png` |
