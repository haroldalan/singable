// Singable's icon: a Korean 아 becoming an A, on a rounded square (not Spotify's green, not a
// circle). 아 is the sound "a", as the Tamil அ of the first icon and the Japanese あ are: the
// letter is the first listeners' own (docs/positioning-checklist.md). macOS only. The published icon:
//   swiftc -O tools/brand/icon.swift -o /tmp/icon
//   for s in 16 48 128; do /tmp/icon public/icon$s.png $s 2E2A6B FFB547 FFFFFF; done
import AppKit
// icon <out.png> <size> <background> <아 colour> <A colour>, colours as RRGGBB.
let a = CommandLine.arguments
let out = a[1]; let size = CGFloat(Double(a[2])!)
func color(_ h: String) -> NSColor {
  let v = UInt32(h, radix: 16)!
  return NSColor(srgbRed: CGFloat((v >> 16) & 255)/255, green: CGFloat((v >> 8) & 255)/255, blue: CGFloat(v & 255)/255, alpha: 1)
}
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size), pixelsHigh: Int(size), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let rect = NSRect(x: 0, y: 0, width: size, height: size)
color(a[3]).setFill()
NSBezierPath(roundedRect: rect, xRadius: size * 0.22, yRadius: size * 0.22).fill()
let hangul = NSFont(name: "AppleSDGothicNeo-ExtraBold", size: size * 0.50) ?? NSFont.systemFont(ofSize: size * 0.5, weight: .heavy)
let latin = NSFont.systemFont(ofSize: size * 0.54, weight: .heavy)
let s = NSMutableAttributedString()
s.append(NSAttributedString(string: "아", attributes: [.font: hangul, .foregroundColor: color(a[4])]))
s.append(NSAttributedString(string: "A", attributes: [.font: latin, .foregroundColor: color(a[5]), .kern: 0]))
let b = s.boundingRect(with: rect.size, options: [.usesLineFragmentOrigin])
let line = CTLineCreateWithAttributedString(s)
let glyphs = CTLineGetImageBounds(line, NSGraphicsContext.current!.cgContext)
let ctx = NSGraphicsContext.current!.cgContext
ctx.textPosition = CGPoint(x: (size - glyphs.width) / 2 - glyphs.minX, y: (size - glyphs.height) / 2 - glyphs.minY)
CTLineDraw(line, ctx)
_ = b
NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
