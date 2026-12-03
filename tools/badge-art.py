# Turns a generated badge picture (badge on a plain dark background) into a small see-through picture for the site.
# python tools/badge-art.py <picture> <badge id> <level 1-5>      ->  public/img/badges/<badge id>-<level>.webp
import sys, os
from PIL import Image, ImageChops, ImageDraw, ImageFilter

def cut(src, out, size=256, close=0):
    im = Image.open(src).convert('RGB')
    im.thumbnail((640, 640), Image.LANCZOS)
    w, h = im.size
    bg = im.getpixel((3, 3))
    r, g, b = ImageChops.difference(im, Image.new('RGB', im.size, bg)).split()
    dist = ImageChops.lighter(ImageChops.lighter(r, g), b)           # how far each pixel is from the background colour
    HARD = 70                                                        # past this it is the badge itself, not background or glow
    solid = dist.point(lambda v: 255 if v > HARD else 0)
    if close: solid = solid.filter(ImageFilter.MaxFilter(close))     # a thin gap in the rim would let the background colour inside the badge go see-through
    for xy in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)): ImageDraw.floodfill(solid, xy, 128)
    outside = solid.point(lambda v: 255 if v == 128 else 0)          # background and glow reached from the corners
    if close: outside = outside.filter(ImageFilter.MaxFilter(close))
    soft = dist.point(lambda v: 0 if v < 14 else min(255, int((v - 14) * 255 / (HARD - 14))))   # the glow stays, half see-through
    alpha = Image.composite(soft, Image.new('L', im.size, 255), outside)
    im.putalpha(alpha)
    box = alpha.point(lambda v: 255 if v > 40 else 0).getbbox()
    im = im.crop(box)
    side = max(im.size); sq = Image.new('RGBA', (side, side), (0, 0, 0, 0)); sq.paste(im, ((side - im.size[0]) // 2, (side - im.size[1]) // 2))
    sq = sq.resize((size, size), Image.LANCZOS)
    sq.save(out, 'WEBP', quality=90, method=6)
    return os.path.getsize(out)

if __name__ == '__main__':
    src, bid, lvl = sys.argv[1], sys.argv[2], int(sys.argv[3])
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'img', 'badges', '%s-%d.webp' % (bid, lvl))
    print(os.path.basename(out), cut(src, out, close=int(sys.argv[4]) if len(sys.argv) > 4 else 0), 'bytes')   # a 4th number (odd, like 9) closes gaps in the rim
