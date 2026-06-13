#!/bin/bash
set -e

# Make sure we are in the script's directory
cd "$(dirname "$0")"

echo "=== 1. 编译 Bun 二进制 ==="
export PATH="$HOME/.bun/bin:$PATH"
npm run build:bun

echo "=== 2. 创建 App 骨架 ==="
APP_DIR="dist-release/AI-Notice.app"
rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS"
mkdir -p "$APP_DIR/Contents/Resources"

# 复制可执行程序和静态网页
cp dist-release/ai-notice "$APP_DIR/Contents/MacOS/"
cp -r dist-release/public "$APP_DIR/Contents/MacOS/"

# 生成 macOS App 图标并配置入 Resources 目录
echo "=== 2.5 生成并配置 macOS 图标 ==="
TMP_DIR="tmp.iconset"
mkdir -p "$TMP_DIR"
sips -s format png -z 16 16     assets/icon.png --out "$TMP_DIR/icon_16x16.png"
sips -s format png -z 32 32     assets/icon.png --out "$TMP_DIR/icon_16x16@2x.png"
sips -s format png -z 32 32     assets/icon.png --out "$TMP_DIR/icon_32x32.png"
sips -s format png -z 64 64     assets/icon.png --out "$TMP_DIR/icon_32x32@2x.png"
sips -s format png -z 128 128   assets/icon.png --out "$TMP_DIR/icon_128x128.png"
sips -s format png -z 256 256   assets/icon.png --out "$TMP_DIR/icon_128x128@2x.png"
sips -s format png -z 256 256   assets/icon.png --out "$TMP_DIR/icon_256x256.png"
sips -s format png -z 512 512   assets/icon.png --out "$TMP_DIR/icon_256x256@2x.png"
sips -s format png -z 512 512   assets/icon.png --out "$TMP_DIR/icon_512x512.png"
sips -s format png -z 1024 1024 assets/icon.png --out "$TMP_DIR/icon_512x512@2x.png"
iconutil -c icns "$TMP_DIR" -o "$APP_DIR/Contents/Resources/icon.icns"
rm -rf "$TMP_DIR"

# 写入 Info.plist (增加图标声明)
cat << 'EOF' > "$APP_DIR/Contents/Info.plist"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key>
    <string>ai-notice</string>
    <key>CFBundleIconFile</key>
    <string>icon.icns</string>
    <key>CFBundleIdentifier</key>
    <string>com.ones2three02.ai-notice</string>
    <key>CFBundleName</key>
    <string>AI-Notice</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>1.0.0</string>
    <key>LSMinimumSystemVersion</key>
    <string>10.12.0</string>
    <key>LSUIElement</key>
    <string>1</string>
</dict>
</plist>
EOF

echo "=== 3. 制作 DMG ==="
rm -f dist-release/AI-Notice-Bun.dmg
create-dmg \
  --volname "AI-Notice Installer" \
  --window-pos 200 120 \
  --window-size 600 300 \
  --icon-size 100 \
  --icon "AI-Notice.app" 175 120 \
  --hide-extension "AI-Notice.app" \
  --app-drop-link 425 120 \
  "dist-release/AI-Notice-Bun.dmg" \
  "$APP_DIR"

echo "=== 4. 清理临时二进制 ==="
rm -f dist-release/ai-notice
echo "🎉 DMG 制作完成！文件位于 dist-release/AI-Notice-Bun.dmg"
