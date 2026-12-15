"""Build the data for the travel map (travel.html) from what is already in the repo.

Usage:
    python tools/build_travel_data.py

Reads:
    jsons/photos.js                  the photo album (credits; its captions are shown on photo.html only)
    imgs/photo/*                     for each album photo's GPS position and capture date (EXIF)
    jsons/map_photos.json            photos that are on the map only (added with tools/add_map_photo.py).
                                     Their files are in imgs/map/, or in imgs/hikes/ for one the hiking
                                     map has too: a picture on both maps is saved once
    jsons/Places_Visited.geojson     the dots on the travel map
    jsons/Countries_Visited.geojson  the country polygons

Writes:
    travel-data.js           window.TRAVEL = { stats, photos, placeCountry, countries, outlines }
    travel-tiles/            one small square thumbnail per photo: what the map shows in a place's hover
                             card and in the panel's grid. The page fetches a tile only when it is shown,
                             so nothing about the photos is downloaded until a place is hovered or opened

Photos are not drawn where they were taken: each one is given the nearest place dot ("place", the dot's
id) and the map shows it there. A photo with no dot within SNAP_KM gets no place and is listed when the
script runs; add a dot for it with tools/add_place.py.

Photo positions are rounded to 3 decimals (about 100 m), which is invisible at this map's
zoom levels and keeps exact spots out of the published file.
"""
import json
import math
import os
import re

from PIL import Image, ImageOps
from shapely.geometry import Point, Polygon, shape
from shapely.ops import unary_union

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = ROOT
PHOTO_DIR = os.path.join(ROOT, "imgs", "photo")

TILE_DIR = os.path.join(OUT, "travel-tiles")
TILE_SIZE = 192  # px: the grid shows a tile at about 85 px and the hover card at 64 px, doubled for sharp screens
SNAP_KM = 65     # a photo belongs to the nearest place dot within this distance
# album credits that call a place something other than its dot's name (for photos with no GPS)
PLACE_ALIASES = {"new york city": "new york", "antelope canyon": "page"}


def load_json(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return json.load(f)


def load_photos():
    text = open(os.path.join(ROOT, "jsons", "photos.js"), encoding="utf-8").read()
    return json.loads(re.search(r"window\.PHOTOS\s*=\s*(\[.*\]);", text, re.S).group(1))


def exif_position_and_date(path):
    """(lng, lat) and 'YYYY-MM-DD' from a photo's EXIF, each None when missing."""
    exif = Image.open(path).getexif()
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


def km_between(a, b):
    lng1, lat1, lng2, lat2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


OUTLYING_KM = 500      # a part of a country this far from the rest of it ...
OUTLYING_SHARE = 0.25  # ... is left out of its outline, unless it is this large beside the country's largest part


def country_outline(geom):
    """A few [lng, lat] points around a country: what the map frames when the country is opened.

    A far-off part that is small beside the rest (Alaska and Hawaii beside the lower 48 states) is left
    out, or opening the United States would show half the world; a place visited there is framed
    anyway, because the page adds the country's places to these points."""
    parts = list(geom.geoms) if geom.geom_type == "MultiPolygon" else [geom]
    middles = [p.representative_point() for p in parts]

    def area(k):   # of a part, in km2 near enough
        return parts[k].area * math.cos(math.radians(middles[k].y)) * 111.2 ** 2

    main = max(range(len(parts)), key=area)
    # distances on a flat sheet, in km east and north of the largest part's middle; longitudes are counted
    # from that middle, so a country across the date line (Russia) stays in one piece
    ref_lng, ref_lat = middles[main].x, middles[main].y
    east = math.cos(math.radians(ref_lat)) * 111.2

    def flat(part):
        return Polygon([((((lng - ref_lng + 540) % 360) - 180) * east, lat * 111.2)
                        for lng, lat, *_ in part.convex_hull.exterior.coords])

    hulls = [flat(p) for p in parts]
    kept = {main} | {k for k in range(len(parts)) if area(k) >= OUTLYING_SHARE * area(main)}
    left = set(range(len(parts))) - kept
    grown = True
    while grown:   # a part near a part that is kept is kept too, so a chain of islands hangs together
        near = {k for k in left if any(hulls[k].distance(hulls[j]) <= OUTLYING_KM for j in kept)}
        kept |= near
        left -= near
        grown = bool(near)

    around = unary_union([hulls[k] for k in sorted(kept)]).convex_hull
    west, south, east_edge, north = around.bounds
    around = around.simplify(max(east_edge - west, north - south) * 0.004)
    points = []
    for x, y in list(around.exterior.coords)[:-1]:
        lng = ((ref_lng + x / east + 540) % 360) - 180
        points.append([round(lng, 2), round(y / 111.2, 2)])
    return points


def main():
    photos = load_photos()
    places = load_json("jsons", "Places_Visited.geojson")["features"]
    countries = load_json("jsons", "Countries_Visited.geojson")["features"]
    shapes = [(c["properties"]["COUNTRY"], shape(c["geometry"])) for c in countries]

    def country_at(lng, lat):
        """Name of the country polygon containing the point; nearest within ~1.5 degrees for points just offshore."""
        point = Point(lng, lat)
        for name, geom in shapes:
            if geom.contains(point):
                return name
        name, distance = min(((n, g.distance(point)) for n, g in shapes), key=lambda pair: pair[1])
        return name if distance < 1.5 else None

    place_by_name = {p["properties"]["PlaceName"].lower(): p for p in places}
    lived = [p for p in places if p["properties"]["Lived"] == 1]

    out, notes = [], []
    for index, photo in enumerate(photos):
        credit = photo.get("credit", "")
        # credits look like "Erg Chebbi, Morocco · 2022"
        match = re.match(r"^(.*?)\s*[^\w\s,.'()/&-]+\s*(\d{4})\s*$", credit)
        title, credit_year = (match.group(1), int(match.group(2))) if match else (credit, None)

        position, date = exif_position_and_date(os.path.join(PHOTO_DIR, photo["img"]))
        approximate = False
        if position is None:
            # no GPS in the file: fall back to the map dot with the same name as the credit
            name = title.split(",")[0].strip().lower()
            place = place_by_name.get(PLACE_ALIASES.get(name, name))
            if place:
                position, approximate = tuple(place["geometry"]["coordinates"]), True
        if position is None:
            notes.append(f"NOT ON MAP (no GPS, no matching place): {photo['img']}  {credit}")
            continue

        country = country_at(*position)
        credit_country = title.split(",")[-1].strip()
        if country and credit_country and country != credit_country:
            notes.append(f"country differs: {photo['img']}  credit says '{credit_country}', position is in '{country}'")
        exif_year = int(date[:4]) if date else None
        if credit_year and exif_year and credit_year != exif_year:
            notes.append(f"year differs: {photo['img']}  credit says {credit_year}, file says {exif_year}")
            date = None  # trust the credit; the file date is probably an edit/export date
        if approximate:
            notes.append(f"approximate position (no GPS, used the '{place['properties']['PlaceName']}' dot): {photo['img']}")
        near_home = [p["properties"]["PlaceName"] for p in lived if km_between(position, p["geometry"]["coordinates"]) < 15]
        if near_home and not approximate:
            notes.append(f"taken within 15 km of somewhere you lived ({near_home[0]}): {photo['img']}  {credit}")

        out.append({
            "i": len(out),
            "src": "imgs/photo/" + photo["img"],
            "thumb": "imgs/photo/thumbnails/" + photo["thumb"],
            "title": title,
            "year": credit_year or exif_year,
            "date": date,
            "lng": round(position[0], 3),
            "lat": round(position[1], 3),
            "country": country,
            "album": True,
        })
    album_count = len(out)

    # photos that are on the map only (tools/add_map_photo.py). They come after the album photos,
    # so a merged pin shows an album photo whenever it holds one.
    for photo in load_json("jsons", "map_photos.json") if os.path.exists(os.path.join(ROOT, "jsons", "map_photos.json")) else []:
        country = country_at(photo["lng"], photo["lat"])
        if country is None:
            notes.append(f"map photo is not in any country polygon: {photo['img']}  {photo['title']}")
        folder = "imgs/hikes/" if os.path.exists(os.path.join(ROOT, "imgs", "hikes", photo["img"])) else "imgs/map/"
        if folder == "imgs/hikes/" and os.path.exists(os.path.join(ROOT, "imgs", "map", photo["img"])):
            notes.append(f"SAVED TWICE: the copies in imgs/map/ and imgs/map/thumbnails/ can be deleted: {photo['img']}")
        out.append({
            "i": len(out),
            "src": folder + photo["img"],
            "thumb": folder + "thumbnails/" + photo["img"],
            "title": photo["title"],
            "year": int(photo["date"][:4]) if photo.get("date") else None,
            "date": photo.get("date"),
            "lng": photo["lng"],
            "lat": photo["lat"],
            "country": country,
        })

    # country polygon name for every place dot (the dots' own Country text does not always match)
    place_country = {p["id"]: country_at(*p["geometry"]["coordinates"]) for p in places}

    # each photo goes on the nearest place dot, preferring a dot in the photo's own country
    for photo in out:
        position = (photo["lng"], photo["lat"])
        near = sorted((km_between(position, p["geometry"]["coordinates"]), p) for p in places)
        near = [(km, p) for km, p in near if km <= SNAP_KM]
        same_country = [(km, p) for km, p in near if place_country[p["id"]] == photo["country"]]
        km, place = (same_country or near or [(None, None)])[0]
        photo["place"] = place["id"] if place else None
        if place is None:
            notes.append(f"NO PLACE DOT within {SNAP_KM} km, so not on the map: {photo['src']}  {photo['title']}")
        elif place_country[place["id"]] != photo["country"]:
            notes.append(f"placed on a dot in another country ({place['properties']['PlaceName']}, {km:.0f} km): {photo['src']}  {photo['title']}")

    # A small square tile per photo, cut from the middle of its thumbnail. The album's own thumbnails are
    # a few hundred kB each, far more than a 64 px picture needs. Tiles that are up to date are left
    # alone and tiles of photos that are gone are removed.
    os.makedirs(TILE_DIR, exist_ok=True)
    wanted, made = set(), 0
    for photo in out:
        source = os.path.join(ROOT, photo["thumb"])
        name = os.path.splitext(os.path.basename(photo["src"]))[0] + ".jpg"
        if name in wanted:   # an album photo and a map photo with the same file name
            name = ("album_" if photo.get("album") else "map_") + name
        wanted.add(name)
        tile = os.path.join(TILE_DIR, name)
        if not os.path.exists(tile) or os.path.getmtime(tile) < os.path.getmtime(source):
            image = ImageOps.exif_transpose(Image.open(source)).convert("RGB")
            ImageOps.fit(image, (TILE_SIZE, TILE_SIZE), Image.LANCZOS).save(tile, "JPEG", quality=76, optimize=True, progressive=True)
            made += 1
        photo["thumb"] = os.path.relpath(tile, ROOT).replace(os.sep, "/")
    stale = [f for f in os.listdir(TILE_DIR) if f.lower().endswith(".jpg") and f not in wanted]
    for name in stale:
        os.remove(os.path.join(TILE_DIR, name))
    tile_bytes = sum(os.path.getsize(os.path.join(TILE_DIR, name)) for name in wanted)

    data = {
        "stats": {
            "countries": sum(1 for c in countries if c["properties"]["Visited"] == 1),
            "places": len(places),
            "lived": len(lived),
            "photos": len(out),
        },
        "photos": out,
        "placeCountry": place_country,
        # ISO code -> name of the countries visited: the map colours Mapbox's own country shapes by code
        "countries": {c["properties"]["ISO"]: c["properties"]["COUNTRY"] for c in countries if c["properties"]["Visited"] == 1},
        # country name -> points around it: opening a country on the map frames the whole of it
        "outlines": {c["properties"]["COUNTRY"]: country_outline(shape(c["geometry"]))
                     for c in countries if c["properties"]["Visited"] == 1},
    }
    # a place in a country that is not marked as visited would sit on a grey country
    visited = set(data["countries"].values())
    for name in sorted({c for c in place_country.values() if c and c not in visited}):
        dots = [p["properties"]["PlaceName"] for p in places if place_country[p["id"]] == name]
        notes.append(f"COUNTRY NOT MARKED VISITED: {name} has {len(dots)} place(s) ({', '.join(dots[:4])}) "
                     f"but Visited is not 1 for it in jsons/Countries_Visited.geojson, so it stays grey and uncounted")

    with open(os.path.join(OUT, "travel-data.js"), "w", encoding="utf-8") as f:
        f.write("// Generated by tools/build_travel_data.py from the photo album and the photos' own location data.\n")
        f.write("// Do not edit by hand: re-run the script after adding photos or places.\n")
        f.write("window.TRAVEL = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")

    print(f"{album_count} of {len(photos)} album photos placed, plus {len(out) - album_count} map-only photos; stats: {data['stats']}")
    print(f"tiles: {len(wanted)} in travel-tiles ({made} new, {len(stale)} removed), "
          f"{tile_bytes / len(wanted) / 1000:.1f} kB each on average")
    print(f"years: {sorted({p['year'] for p in out if p['year']})}")
    print(f"countries with photos: {len({p['country'] for p in out})}")
    print(f"places with photos: {len({p['place'] for p in out if p['place'] is not None})}")
    for note in notes:
        print(" -", note.encode("ascii", "replace").decode())


if __name__ == "__main__":
    main()
