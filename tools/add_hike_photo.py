"""Add a photo to a hike on the hiking map (not to the photo album or the travel map).

Usage:
    python tools/add_hike_photo.py path/to/IMG_1234.JPEG
    python tools/add_hike_photo.py path/to/photo.jpg --at 46.02,7.75 --date 2022-08-14

What it does:
    1. Reads where and when the photo was taken from the file (EXIF). Use --at "lat,lng" and
       --date YYYY-MM-DD when the file has none, or to override it.
    2. Saves a 1280px copy in imgs/hikes/ and a 300px square thumbnail in imgs/hikes/thumbnails/.
       The copies carry no metadata, so the exact GPS position is not published.
    3. Appends the entry to jsons/hike_photos.json (position rounded to about 100 m).

Then run   python tools/build_hiking_data.py   which gives the photo to the hike recorded that
day whose route passes nearest, and says so if it found none.
To remove a photo later, delete its line from jsons/hike_photos.json and re-run the build.

HEIC files need   pip install pillow-heif
"""
import argparse
import json
import os
import re
import sys

from PIL import Image, ImageOps

from add_map_photo import exif_position_and_date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HIKE_PHOTOS = os.path.join(ROOT, "jsons", "hike_photos.json")
HIKE_DIR = os.path.join(ROOT, "imgs", "hikes")
THUMB_DIR = os.path.join(HIKE_DIR, "thumbnails")

MAX_DIM = 1280
JPEG_QUALITY = 78
THUMB_SIZE = 300


def load_hike_photos():
    if not os.path.exists(HIKE_PHOTOS):
        return []
    with open(HIKE_PHOTOS, encoding="utf-8") as f:
        return json.load(f)


def save_hike_photos(photos):
    photos.sort(key=lambda p: (p.get("taken") or p.get("date") or "", p["img"]))
    lines = ",\n".join("  " + json.dumps(p, ensure_ascii=False) for p in photos)
    with open(HIKE_PHOTOS, "w", encoding="utf-8") as f:
        f.write("[\n" + lines + "\n]\n")


def exif_time(image):
    """'HH:MM' the photo was taken, or None."""
    exif = image.getexif()
    taken = exif.get_ifd(0x8769).get(0x9003) or exif.get(0x0132)
    match = re.match(r"\d{4}:\d{2}:\d{2} (\d{2}:\d{2})", str(taken or ""))
    return match.group(1) if match else None


def add_hike_photo(path, position=None, date=None, photos=None):
    """Copy one photo into imgs/hikes/ and append it to the list. Returns the new entry.

    Pass a list as `photos` to add many in a row and save once yourself; otherwise the
    file is read and written here. A photo with no position is kept: the build gives it to
    the hike of its day when there is only one.
    """
    save = photos is None
    if save:
        photos = load_hike_photos()

    source = Image.open(path)
    exif_position, exif_date = exif_position_and_date(source)
    position = position or exif_position
    date = date or exif_date
    if date is None:
        raise ValueError(f"{path} has no capture date: pass one with --date YYYY-MM-DD")

    stem = re.sub(r"[^A-Za-z0-9_-]+", "-", os.path.splitext(os.path.basename(path))[0])
    name = f"{date.replace('-', '')}_{stem}.jpg"
    if any(p["img"] == name for p in photos):
        raise ValueError(f"{name} is already on the hiking map")

    os.makedirs(THUMB_DIR, exist_ok=True)
    image = ImageOps.exif_transpose(source).convert("RGB")
    full = image.copy()
    full.thumbnail((MAX_DIM, MAX_DIM), Image.LANCZOS)
    full.save(os.path.join(HIKE_DIR, name), "JPEG", quality=JPEG_QUALITY, progressive=True, optimize=True)
    ImageOps.fit(image, (THUMB_SIZE, THUMB_SIZE), Image.LANCZOS).save(
        os.path.join(THUMB_DIR, name), "JPEG", quality=JPEG_QUALITY, optimize=True)

    time = exif_time(source)
    entry = {
        "img": name,
        "date": date,
        "taken": f"{date} {time}" if time else date,   # only used to keep a hike's photos in order
        "lng": round(position[0], 3) if position else None,
        "lat": round(position[1], 3) if position else None,
        "w": full.width,
        "h": full.height,
    }
    photos.append(entry)
    if save:
        save_hike_photos(photos)
    return entry


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("image", help="path to the photo to add")
    ap.add_argument("--at", help="'lat,lng' when the file has no GPS position (or to override it)")
    ap.add_argument("--date", help="YYYY-MM-DD when the file has no capture date (or to override it)")
    args = ap.parse_args()

    if not os.path.exists(args.image):
        sys.exit(f"file not found: {args.image}")
    position = None
    if args.at:
        lat, lng = (float(v) for v in args.at.split(","))
        position = (lng, lat)
    try:
        entry = add_hike_photo(args.image, position, args.date)
    except ValueError as e:
        sys.exit(str(e))
    size = os.path.getsize(os.path.join(HIKE_DIR, entry["img"])) // 1024
    print(f"image -> imgs/hikes/{entry['img']} ({size} KB), thumbnail -> imgs/hikes/thumbnails/{entry['img']}")
    print(f"added to jsons/hike_photos.json: {entry['taken']}, {entry['lat']}, {entry['lng']}")
    print("now run: python tools/build_hiking_data.py")


if __name__ == "__main__":
    main()
