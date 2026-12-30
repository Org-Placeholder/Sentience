# Makes the lighter copies of the largest assets for the web build, in web/assets. They are committed, so this
# only has to run again when one of the originals changes. Needs Python with Pillow, and ffmpeg.
#
#   python web/make-assets.py [path of ffmpeg]
#
# Each picture keeps its name. web/build.mjs puts it in place of the original and tells the engine the original
# size, so no scene or script notices the difference.
import os
import subprocess
import sys

from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "web", "assets")
IMAGES = os.path.join(ROOT, "assets", "images")
FFMPEG = sys.argv[1] if len(sys.argv) > 1 else "ffmpeg"


def smaller(im, size):
    """Resizes with the transparency taken into account, and gives clear pixels their neighbours' colour, as Godot's
    "fix alpha border" does, so edges get no dark line."""
    if im.mode != "RGBA":
        return im.resize(size, Image.LANCZOS)
    im = im.convert("RGBa").resize(size, Image.LANCZOS)
    around = im.filter(ImageFilter.BoxBlur(3)).convert("RGBA")
    around.putalpha(0)
    im = im.convert("RGBA")
    return Image.composite(im, around, im.getchannel("A").point(lambda a: 255 if a else 0))


def webp(name, size, quality):
    im = smaller(Image.open(os.path.join(IMAGES, name)), size)
    path = os.path.join(OUT, os.path.splitext(os.path.basename(name))[0] + ".webp")
    im.save(path, quality=quality, method=6, exact=True, alpha_quality=100)
    print(os.path.basename(path), im.size, os.path.getsize(path) // 1024, "KB")


os.makedirs(OUT, exist_ok=True)

# The background holds shades of grey only: one byte a pixel instead of four, without any loss (64 MB of video
# memory instead of 256).
gray = Image.open(os.path.join(IMAGES, "bgs", "gray.png")).getchannel("R")
gray.save(os.path.join(OUT, "gray.png"), optimize=True)

# The robot's sheets: 640 pixels a frame instead of 1024. A full HD window shows a frame 576 pixels large.
webp("spritesheets/running_sprites.png", (3200, 3200), 92)
webp("spritesheets/gun_walking_sprites.png", (3840, 4480), 92)
# The red veil and the menus' pictures, for a full HD window as well.
webp("damage.png", (2002, 1127), 90)
webp("LevelSelect.jpg", (3072, 2048), 88)
webp("GameOverScreen.jpg", (2880, 1620), 88)

# The page's tab icon, also used by the engine.
icon = Image.open(os.path.join(IMAGES, "icon.png"))
side = max(icon.size)
square = Image.new("RGBA", (side, side))
square.paste(icon, ((side - icon.width) // 2, (side - icon.height) // 2))
smaller(square, (128, 128)).save(os.path.join(OUT, "icon.png"), optimize=True)

# The title's film, 4K in the original, which an engine in a browser is far too slow for. So the page plays film.webm,
# which the browser decodes, and gives its pictures to the engine (web/page/index.html). The engine itself decodes
# only a small copy, which sets the pace and shows until the other one is there. The film's sound is silence.
FILM = ["-i", os.path.join(ROOT, "assets", "videos", "MainMenu.webm"), "-an"]
subprocess.check_call([FFMPEG, "-v", "error", "-y", *FILM, "-vf", "scale=1920:1080:flags=lanczos", "-c:v",
    "libvpx-vp9", "-b:v", "0", "-crf", "46", "-g", "300", "-row-mt", "1", "-cpu-used", "1", "-pix_fmt", "yuv420p",
    os.path.join(OUT, "film.webm")])
subprocess.check_call([FFMPEG, "-v", "error", "-y", *FILM, "-vf", "scale=322:182:flags=area", "-c:v", "libvpx",
    "-b:v", "120k", "-g", "300", "-deadline", "best", os.path.join(OUT, "MainMenu.webm")])
# The levels' music: Vorbis instead of 11 MB of plain samples.
subprocess.check_call([FFMPEG, "-v", "error", "-y", "-i", os.path.join(ROOT, "Music", "cyberpunk-street.wav"),
    "-c:a", "libvorbis", "-q:a", "6", "-map_metadata", "-1", os.path.join(OUT, "cyberpunk-street.ogg")])
