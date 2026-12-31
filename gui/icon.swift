import AppKit
import ImageIO

let url = URL(fileURLWithPath:"build/Meridian.icns")
let mark = NSImage(contentsOfFile:"gui/icon.svg")!
let sizes = [16,32,64,128,256,512,1024]
let icon = CGImageDestinationCreateWithURL(url as CFURL,"com.apple.icns" as CFString,sizes.count,nil)!
for pixels in sizes {
    let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:pixels,pixelsHigh:pixels,
        bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,
        colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:bitmap)
    mark.draw(in:NSRect(x:0,y:0,width:pixels,height:pixels))
    NSGraphicsContext.restoreGraphicsState()
    CGImageDestinationAddImage(icon,bitmap.cgImage!,nil)
}
if !CGImageDestinationFinalize(icon) { exit(1) }
