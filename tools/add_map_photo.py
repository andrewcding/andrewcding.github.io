"""Add a photo to the travel map only (not to the photo album).

Usage:
    python tools/add_map_photo.py path/to/IMG_1234.JPEG --title "Zermatt, Switzerland"
    python tools/add_map_photo.py path/to/photo.jpg --title "Zermatt, Switzerland" --at 46.02,7.75 --date 2022-08-14

What it does:
    1. Reads where and when the photo was taken from the file (EXIF). Use --at "lat,lng" and
       --date YYYY-MM-DD when the file has none, or to override it.
    2. Saves a 1280px copy in imgs/map/ and a 300px square thumbnail in imgs/map/thumbnails/.
       The copies carry no metadata, so the exact GPS position is not published.
       A photo the hiking map already has is not saved again: the map uses the one in imgs/hikes/.
    3. Appends the entry to jsons/map_photos.json (position rounded to about 100 m).

Then run   python tools/build_travel_data.py   to rebuild the map's data.
To retitle or remove a map photo later, edit jsons/map_photos.json and re-run the build.

HEIC files need   pip install pillow-heif
"""
import argparse
import json
import os
import re
import sys

from PIL import Image, ImageOps

try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except ImportError:
    pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAP_PHOTOS = os.path.join(ROOT, "jsons", "map_photos.json")
MAP_DIR = os.path.join(ROOT, "imgs", "map")
THUMB_DIR = os.path.join(MAP_DIR, "thumbnails")
HIKE_DIR = os.path.join(ROOT, "imgs", "hikes")   # the hiking map's photos

MAX_DIM = 1280
JPEG_QUALITY = 78
THUMB_SIZE = 300


def load_map_photos():
    if not os.path.exists(MAP_PHOTOS):
        return []
    with open(MAP_PHOTOS, encoding="utf-8") as f:
        return json.load(f)


def save_map_photos(photos):
    photos.sort(key=lambda p: (p.get("date") or "", p["img"]))
    lines = ",\n".join("  " + json.dumps(p, ensure_ascii=False) for p in photos)
    with open(MAP_PHOTOS, "w", encoding="utf-8") as f:
        f.write("[\n" + lines + "\n]\n")


def exif_position_and_date(image):
    """(lng, lat) and 'YYYY-MM-DD' from an opened image's EXIF, each None when missing."""
    exif = image.getexif()
    position = None
    gps = exif.get_ifd(0x8825)
    if gps.get(2) and gps.get(4):
        def degrees(dms, ref):
            value = float(dms[0]) + float(dms[1]) / 60 + float(dms[2]) / 3600
            return -value if ref in ("S", "W") else value
        position = (degrees(gps[4], gps.get(3, "E")), degrees(gps[2], gps.get(1, "N")))
    taken = exif.get_ifd(0x8769).get(0x9003) or exif.get(0x0132)
    date = None
    if taken and re.match(r"\d{4}:\d{2}:\d{2}", str(taken)):
        date = str(taken)[:10].replace(":", "-")
    return position, date


def add_map_photo(path, title, position=None, date=None, photos=None):
    """Copy one photo into imgs/map/ and append it to the list. Returns the new entry.

    Pass a list as `photos` to add many in a row and save once yourself; otherwise the
    file is read and written here.
    """
    save = photos is None
    if save:
        photos = load_map_photos()

    source = Image.open(path)
    exif_position, exif_date = exif_position_and_date(source)
    position = position or exif_position
    date = date or exif_date
    if position is None:
        raise ValueError(f"{path} has no GPS position: pass one with --at lat,lng")

    # 20221218_IMG_8665.jpg: the date keeps names unique across trips, the rest finds the original again
    stem = re.sub(r"[^A-Za-z0-9_-]+", "-", os.path.splitext(os.path.basename(path))[0])
    name = f"{(date or 'undated').replace('-', '')}_{stem}.jpg"
    if any(p["img"] == name for p in photos):
        raise ValueError(f"{name} is already on the map")

    if not os.path.exists(os.path.join(HIKE_DIR, name)):
        os.makedirs(THUMB_DIR, exist_ok=True)
        image = ImageOps.exif_transpose(source).convert("RGB")
        full = image.copy()
        full.thumbnail((MAX_DIM, MAX_DIM), Image.LANCZOS)
        full.save(os.path.join(MAP_DIR, name), "JPEG", quality=JPEG_QUALITY, progressive=True, optimize=True)
        ImageOps.fit(image, (THUMB_SIZE, THUMB_SIZE), Image.LANCZOS).save(
            os.path.join(THUMB_DIR, name), "JPEG", quality=JPEG_QUALITY, optimize=True)

    entry = {
        "img": name,
        "title": title,
        "date": date,
        "lng": round(position[0], 3),
        "lat": round(position[1], 3),
    }
    photos.append(entry)
    if save:
        save_map_photos(photos)
    return entry


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("image", help="path to the photo to add")
    ap.add_argument("--title", help="place shown on the map, e.g. 'Zermatt, Switzerland'")
    ap.add_argument("--at", help="'lat,lng' when the file has no GPS position (or to override it)")
    ap.add_argument("--date", help="YYYY-MM-DD when the file has no capture date (or to override it)")
    args = ap.parse_args()

    if not os.path.exists(args.image):
        sys.exit(f"file not found: {args.image}")
    position = None
    if args.at:
        lat, lng = (float(v) for v in args.at.split(","))
        position = (lng, lat)
    title = args.title or input("place (e.g. 'Zermatt, Switzerland'): ").strip()

    try:
        entry = add_map_photo(args.image, title, position, args.date)
    except ValueError as e:
        sys.exit(str(e))
    if os.path.exists(os.path.join(MAP_DIR, entry["img"])):
        size = os.path.getsize(os.path.join(MAP_DIR, entry["img"])) // 1024
        print(f"image -> imgs/map/{entry['img']} ({size} KB), thumbnail -> imgs/map/thumbnails/{entry['img']}")
    else:
        print(f"already saved for the hiking map: using imgs/hikes/{entry['img']}")
    print(f"added to jsons/map_photos.json: {entry['title']}, {entry['date']}, {entry['lat']}, {entry['lng']}")
    print("now run: python tools/build_travel_data.py")


if __name__ == "__main__":
    main()
