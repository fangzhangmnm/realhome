#!/usr/bin/env bash
# RealHome PC 屏幕 · 打主机包。created 2026-12-22 by Claude Fable 5.2
#
# 把 host/kit/ 里的脚本加上两个第三方程序，拼成一个可以拿到 Windows 电脑上双击安装的文件夹（和一个 zip）。
# 第三方程序不进仓，从检疫桶目录取（没有就下载），按下面钉死的 sha256 核对：
#   MediaMTX v1.23.0  windows_amd64  https://github.com/bluenviron/mediamtx/releases/tag/v1.23.0   （MIT）
#   FFmpeg 9.1        essentials     https://github.com/GyanD/codexffmpeg/releases/tag/9.1          （GPL v3，gyan.dev 构建）
#
# 用法：host/pack.sh <输出目录> [--config <config.json>] [--no-zip]
#   --config  预先放进包里的配置（比如预先定好的口令、诊断发给哪台设备）。不给就由安装脚本现生成。
# 输出：<输出目录>/RealHome-PC-Screen/、<输出目录>/RealHome-PC-Screen.zip，以及一个和 zip 放在一起用的「一步安装」启动文件。
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:?用法：pack.sh <输出目录> [--config file] [--no-zip]}"; shift
CONFIG=""; ZIP=1
while [ $# -gt 0 ]; do case "$1" in --config) CONFIG="$2"; shift 2 ;; --no-zip) ZIP=0; shift ;; *) echo "不认识的参数 $1" >&2; exit 2 ;; esac; done

TP="${THIRD_PARTY:-$HOME/jupyter/third-party}"
MTX_ZIP="$TP/mediamtx/v1.23.0/mediamtx_v1.23.0_windows_amd64.zip"
MTX_URL="https://github.com/bluenviron/mediamtx/releases/download/v1.23.0/mediamtx_v1.23.0_windows_amd64.zip"
MTX_SHA="4bd2a2d5347c9644faa1479aacfb6bd7d376870f4b27a60de829ac8d3c5a1534"
FF_ZIP="$TP/ffmpeg-gyan/9.1/ffmpeg-9.1-essentials_build.zip"
FF_URL="https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip"
FF_SHA="b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd"

fetch() { # 文件 网址 sha256
  if [ ! -f "$1" ]; then mkdir -p "$(dirname "$1")"; echo "[pack] 下载 $2"; curl -sSL -m 600 -o "$1" "$2"; fi
  echo "$3  $1" | sha256sum -c - >/dev/null || { echo "[pack] 校验和不对：$1" >&2; exit 1; }
}
fetch "$MTX_ZIP" "$MTX_URL" "$MTX_SHA"
fetch "$FF_ZIP" "$FF_URL" "$FF_SHA"

DEST="$OUT/RealHome-PC-Screen"
rm -rf "$DEST"; mkdir -p "$DEST/bin" "$DEST/scripts"

# 脚本：Windows 自带的 PowerShell 5.1 读没有 BOM 的文件按本地编码读，中文会乱，所以打包时补上 BOM。
bom() { printf '\xEF\xBB\xBF' > "$2"; cat "$1" >> "$2"; }
for f in "$HERE"/kit/scripts/*.ps1; do bom "$f" "$DEST/scripts/$(basename "$f")"; done
for f in "$HERE"/kit/*.cmd; do cp "$f" "$DEST/"; done
printf '\xEF\xBB\xBF' > "$DEST/说明.txt"; sed 's/$/\r/' "$HERE/kit/说明.txt" >> "$DEST/说明.txt"

unzip -o -j -q "$MTX_ZIP" mediamtx.exe -d "$DEST/bin"
unzip -o -j -q "$MTX_ZIP" LICENSE -d "$DEST/bin" && mv "$DEST/bin/LICENSE" "$DEST/bin/LICENSE-mediamtx.txt"
unzip -o -j -q "$FF_ZIP" "ffmpeg-9.1-essentials_build/bin/ffmpeg.exe" -d "$DEST/bin"
unzip -o -j -q "$FF_ZIP" "ffmpeg-9.1-essentials_build/LICENSE" -d "$DEST/bin" && mv "$DEST/bin/LICENSE" "$DEST/bin/LICENSE-ffmpeg.txt"

if [ -n "$CONFIG" ]; then cp "$CONFIG" "$DEST/config.json"; fi

if [ "$ZIP" = 1 ]; then
  rm -f "$OUT/RealHome-PC-Screen.zip"
  ( cd "$OUT" && python3 -I - <<'EOF'
import os, zipfile
root = 'RealHome-PC-Screen'
with zipfile.ZipFile(root + '.zip', 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for d, _, files in os.walk(root):
        for f in sorted(files):
            p = os.path.join(d, f)
            z.write(p, p)            # 非 ASCII 的文件名 zipfile 会自动标成 UTF-8
EOF
  )
  # 旧主机只需要这些脚本。不要把预置配置、配对信息或日志塞进更新包。
  ( cd "$OUT" && python3 -I - <<'EOF'
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
root = Path("RealHome-PC-Screen")
with ZipFile("RealHome-Quest-Update.zip", "w", ZIP_DEFLATED) as z:
    for f in [root / "更新已装主机.cmd", *sorted((root / "scripts").glob("*.ps1"))]:
        z.write(f, Path("RealHome-Quest-Update") / f.relative_to(root))
EOF
  )
  echo "[pack] $(du -h "$OUT/RealHome-PC-Screen.zip" | cut -f1)  $OUT/RealHome-PC-Screen.zip"
  # 一步安装：把它和 zip 放在同一个文件夹里，双击 = 解压到临时目录再运行安装脚本。
  cp "$HERE/setup-from-zip.cmd" "$OUT/安装 RealHome PC 屏幕.cmd"
fi
echo "[pack] 完成：$DEST"
