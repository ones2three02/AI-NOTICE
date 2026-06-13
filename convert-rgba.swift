import AppKit
import Foundation

let args = CommandLine.arguments
if args.count < 3 {
    print("Usage: swift convert.swift <input> <output>")
    exit(1)
}

let input = args[1]
let output = args[2]

guard let image = NSImage(contentsOfFile: input) else {
    print("Error: Failed to load image \(input)")
    exit(1)
}

let size = image.size
guard let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: Int(size.width),
    pixelsHigh: Int(size.height),
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 32
) else {
    print("Error: Failed to create bitmap representation")
    exit(1)
}

NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
image.draw(in: NSRect(origin: .zero, size: size), from: .zero, operation: .copy, fraction: 1.0)
NSGraphicsContext.restoreGraphicsState()

if let pngData = rep.representation(using: .png, properties: [:]) {
    do {
        try pngData.write(to: URL(fileURLWithPath: output))
        print("Success: Converted \(input) to 32-bit RGBA PNG.")
    } catch {
        print("Error: Failed to write to \(output): \(error)")
        exit(1)
    }
} else {
    print("Error: Failed to generate PNG representation")
    exit(1)
}
