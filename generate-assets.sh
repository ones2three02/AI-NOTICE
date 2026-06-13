#!/bin/bash
set -e

if [ -z "$1" ]; then
    echo "使用方法: ./generate-assets.sh <原始图片路径.png>"
    exit 1
fi

SRC_IMG="$1"
echo "=== 1. 开始生成 macOS 图标集 ==="
TMP_DIR="tmp.iconset"
rm -rf "$TMP_DIR"
mkdir -p "$TMP_DIR"

# 根据 macOS 规范缩放各种尺寸的图标图片 (强制输出格式为 png 并进行 sRGB 色彩空间匹配)
sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 16 16     "$SRC_IMG" --out "$TMP_DIR/icon_16x16.png"
sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 32 32     "$SRC_IMG" --out "$TMP_DIR/icon_16x16@2x.png"
sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 32 32     "$SRC_IMG" --out "$TMP_DIR/icon_32x32.png"
sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 64 64     "$SRC_IMG" --out "$TMP_DIR/icon_32x32@2x.png"
sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 128 128   "$SRC_IMG" --out "$TMP_DIR/icon_128x128.png"
sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 256 256   "$SRC_IMG" --out "$TMP_DIR/icon_128x128@2x.png"
sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 256 256   "$SRC_IMG" --out "$TMP_DIR/icon_256x256.png"
sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 512 512   "$SRC_IMG" --out "$TMP_DIR/icon_256x256@2x.png"
sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 512 512   "$SRC_IMG" --out "$TMP_DIR/icon_512x512.png"
sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 1024 1024 "$SRC_IMG" --out "$TMP_DIR/icon_512x512@2x.png"

# 使用 iconutil 组合打包生成 icns 格式文件
iconutil -c icns "$TMP_DIR" -o icon.icns
rm -rf "$TMP_DIR"
echo "icon.icns 生成成功！"

# 4. 生成 Tauri 托盘需要的图标
echo "=== 2. 应用图标到 Tauri 项目 ==="
TAURI_ICONS_DIR="src-tauri/icons"
if [ -d "$TAURI_ICONS_DIR" ]; then
    cp icon.icns "$TAURI_ICONS_DIR/"
    sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 32 32 "$SRC_IMG" --out "$TAURI_ICONS_DIR/32x32.png"
    sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 128 128 "$SRC_IMG" --out "$TAURI_ICONS_DIR/128x128.png"
    sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 256 256 "$SRC_IMG" --out "$TAURI_ICONS_DIR/128x128@2x.png"
    sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 512 512 "$SRC_IMG" --out "$TAURI_ICONS_DIR/icon.png"
    
    # 仅强制将分发到 Tauri 中的 PNG 图标转为 RGBA 格式以防编译报错
    for file in "$TAURI_ICONS_DIR"/*.png; do
        if [ -f "$file" ]; then
            swift convert-rgba.swift "$file" "$file"
        fi
    done
    
    # 覆盖 icon.icns 路径
    cp icon.icns "$TAURI_ICONS_DIR/icon.icns"
    echo "已替换 Tauri 图标 (icons/)"
fi

# 5. 生成 assets/icon.png 供 README 和其它位置使用
mkdir -p assets
sips -s format png --matchTo "/System/Library/ColorSync/Profiles/sRGB Profile.icc" -z 512 512 "$SRC_IMG" --out assets/icon.png
swift convert-rgba.swift assets/icon.png assets/icon.png
echo "已替换 assets/icon.png"

# 6. 清理当前目录生成的临时 icon.icns
rm -f icon.icns
echo "🎉 所有图标生成并分发成功！"
