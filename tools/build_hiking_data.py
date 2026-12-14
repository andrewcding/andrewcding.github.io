"""Build the data for the hiking map (hiking.html) from the GPX recordings in gpx/.

Usage:
    python tools/build_hiking_data.py

Reads:
    gpx/*.gpx                        one recorded track per file (AllTrails exports)
    jsons/Countries_Visited.geojson  the country polygons, to name each hike's country
    jsons/Places_Visited.geojson     only to warn about tracks that start near somewhere you lived

Writes:
    hiking-data.js           window.HIKING = { stats, countries, hikes }
                             (countries: ISO code -> name, for the countries with a hike in them;
                             the map colours them by that code)

Each track is thinned to the points that matter at this map's zoom levels (about 6 m tolerance) and
rounded to 5 decimals. Only the date is kept, not the per-point timestamps of the recording.

A cable car or a boat in the middle of a hike: give every point it arrives at <type>ride</type> in the
GPX file (just the one at the far end if nothing was recorded on the way). The way to such a point
then counts for no distance and no climb, and the map draws it dashed. (A ride at the start or the end
is simply deleted from the file.)
"""
import glob
import json
import math
import os
import re
import statistics
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta

from shapely.geometry import LineString, Point, shape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = ROOT
NS = {"g": "http://www.topografix.com/GPX/1/1"}

TOLERANCE_M = 6        # how far the thinned line may stray from the recording
PROFILE_POINTS = 110   # samples in each elevation profile
PAUSE_KMH = 0.7        # slower than this counts as standing still, for moving time
NEAR_HOME_KM = 15
PHOTO_KM = 3           # a photo belongs to a hike when it was taken this near its route, on one of its days

# Hikes along a cliff edge, where a GPS position a few metres off reads the height of the valley floor or
# of the top, and every such jump would count as climbing. Their gain is worked out from heights evened out
# over this many metres to either side; the line and the profile stay as they are.
CLIFF_M = {"Angels Landing Trail": 150}

# AllTrails names a recording "Afternoon hike at <trail>" unless you rename it
AUTO_NAME = re.compile(r"^(?:early morning|morning|afternoon|evening|night|lunch)\s+([a-z /&-]+?)\s+at\s+", re.I)


def load_json(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return json.load(f)


def km_between(a, b):
    lng1, lat1, lng2, lat2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def file_date(path):
    """The date in metadata/time: for a route put together by hand, whose points have no times."""
    time = ET.parse(path).getroot().findtext("g:metadata/g:time", namespaces=NS)
    return datetime.fromisoformat(time.replace("Z", "+00:00")) if time else None


def ride_arrivals(path):
    """The (lng, lat, time) of each point that a ride arrives at (see the top of this file)."""
    root = ET.parse(path).getroot()
    return {(float(p.get("lon")), float(p.get("lat")), p.findtext("g:time", namespaces=NS))
            for p in root.iterfind("g:trk/g:trkseg/g:trkpt", NS) if p.findtext("g:type", namespaces=NS) == "ride"}


def read_track(path):
    """The recording's name and its points as (lng, lat, elevation, time), all segments in order."""
    root = ET.parse(path).getroot()
    name = (root.findtext("g:trk/g:name", namespaces=NS) or root.findtext("g:metadata/g:name", namespaces=NS) or "").strip()
    points = []
    for point in root.iterfind("g:trk/g:trkseg/g:trkpt", NS):
        ele = point.findtext("g:ele", namespaces=NS)
        time = point.findtext("g:time", namespaces=NS)
        points.append((
            float(point.get("lon")),
            float(point.get("lat")),
            float(ele) if ele else None,
            datetime.fromisoformat(time.replace("Z", "+00:00")) if time else None,
        ))
    return name, points


def tidy_name(name):
    """('Sunapee Mountain via Andrew Brook Trail', 'hike') from 'Afternoon hike at Sunapee Mountain via ...'."""
    name = re.sub(r"\s+", " ", name).strip()
    match = AUTO_NAME.match(name)
    if not match:
        return name, "hike"
    kind = re.sub(r"\s*/\s*", " / ", match.group(1).lower().strip())
    return name[match.end():].strip(), kind


def climb(elevations, threshold=3.0):
    """Total ascent in metres, ignoring wobbles smaller than the threshold."""
    gain, anchor = 0.0, elevations[0]
    for e in elevations[1:]:
        if e - anchor >= threshold:
            gain += e - anchor
            anchor = e
        elif anchor - e >= threshold:
            anchor = e
    return gain


def climb_by_cliff(elevations, along, reach):
    """Total ascent from the middle height within reach metres of each spot, every 10 m of the way."""
    step, every, cursor = 10, [], 0
    for k in range(int((along[-1] - along[0]) * 1000 / step) + 1):
        while cursor < len(along) - 2 and (along[cursor + 1] - along[0]) * 1000 < k * step:
            cursor += 1
        every.append(elevations[cursor])
    n = reach // step
    middle = [statistics.median(every[max(0, i - n):i + n + 1]) for i in range(len(every))]
    return climb([statistics.mean(middle[max(0, i - 3):i + 4]) for i in range(len(middle))])


def thin(points):
    """Douglas-Peucker in local metres; returns the indices of the points to keep."""
    lat0 = math.radians(points[0][1])
    kx, ky = 111320 * math.cos(lat0), 110540
    line = LineString([(p[0] * kx, p[1] * ky) for p in points]).simplify(TOLERANCE_M, preserve_topology=False)
    wanted = [(round(x, 3), round(y, 3)) for x, y in line.coords]
    kept, cursor = [], 0
    for i, p in enumerate(points):
        if cursor < len(wanted) and (round(p[0] * kx, 3), round(p[1] * ky, 3)) == wanted[cursor]:
            kept.append(i)
            cursor += 1
    return kept if cursor == len(wanted) else list(range(len(points)))


def main():
    countries = load_json("jsons", "Countries_Visited.geojson")["features"]
    shapes = [(c["properties"]["COUNTRY"], shape(c["geometry"])) for c in countries]
    iso = {c["properties"]["COUNTRY"]: c["properties"]["ISO"] for c in countries}
    lived = [p for p in load_json("jsons", "Places_Visited.geojson")["features"] if p["properties"]["Lived"] == 1]

    def country_at(lng, lat):
        point = Point(lng, lat)
        for name, geom in shapes:
            if geom.contains(point):
                return name
        name, distance = min(((n, g.distance(point)) for n, g in shapes), key=lambda pair: pair[1])
        return name if distance < 1.5 else None

    hikes, notes = [], []
    for path in sorted(glob.glob(os.path.join(ROOT, "gpx", "*.gpx"))):
        file = os.path.basename(path)
        raw_name, points = read_track(path)
        points = [p for p in points if p[2] is not None]
        if len(points) < 2:
            notes.append(f"SKIPPED (no usable track): {file}")
            continue

        # The points a ride arrives at, and the parts that were walked, as (first, end) indices: more than
        # one where a ride comes between. Points recorded on the way of a ride are in no part.
        arrivals = {(lng, lat, datetime.fromisoformat(t.replace("Z", "+00:00")) if t else None) for lng, lat, t in ride_arrivals(path)}
        rides = {i for i, p in enumerate(points) if i and (p[0], p[1], p[3]) in arrivals}
        cuts = [0] + sorted(rides) + [len(points)]
        parts = [(first, stop) for first, stop in zip(cuts, cuts[1:]) if stop not in rides or first not in rides or stop - first > 1]

        # distance along the track, and moving time (time spent faster than a slow shuffle)
        along, moving = [0.0], 0.0
        for i, (a, b) in enumerate(zip(points, points[1:]), start=1):
            if i in rides:
                along.append(along[-1])
                continue
            step = km_between(a[:2], b[:2])
            along.append(along[-1] + step)
            if a[3] and b[3]:
                seconds = (b[3] - a[3]).total_seconds()
                if 0 < seconds < 120 and step / seconds * 3600 >= PAUSE_KMH:
                    moving += seconds
        distance = along[-1]

        # elevation, lightly smoothed so GPS jitter does not count as climbing
        window = 5
        smooth = [p[2] for p in points]
        for first, stop in parts:
            raw = smooth[first:stop]
            smooth[first:stop] = [sum(raw[max(0, i - window):i + window + 1]) / len(raw[max(0, i - window):i + window + 1]) for i in range(len(raw))]

        # the profile: elevation at evenly spaced distances
        profile, cursor = [], 0
        for k in range(PROFILE_POINTS):
            target = distance * k / (PROFILE_POINTS - 1)
            while cursor < len(along) - 2 and along[cursor + 1] < target:
                cursor += 1
            span = along[cursor + 1] - along[cursor]
            t = (target - along[cursor]) / span if span else 0
            profile.append(round(smooth[cursor] + (smooth[cursor + 1] - smooth[cursor]) * min(max(t, 0), 1)))

        kept = {first + i for first, stop in parts for i in thin(points[first:stop])}
        for (_, left), (back, _) in zip(parts, parts[1:]):
            kept |= {left - 1 + i for i in thin(points[left - 1:back + 1])}   # the way of a ride
        kept = sorted(kept)
        walked = [e for first, stop in parts for e in smooth[first:stop]]
        line = [[round(points[i][0], 5), round(points[i][1], 5)] for i in kept]

        start, end = points[0], points[-1]
        middle = points[len(points) // 2]
        # local date from the longitude (about solar time): good enough to land on the right day
        when = (start[3] + timedelta(hours=start[0] / 15)) if start[3] else file_date(path)
        if when is None:
            notes.append(f"no date (no times on the points, none in metadata/time): {file}")
        elapsed = (end[3] - start[3]).total_seconds() if start[3] and end[3] else None
        # every local day the recording touches, for matching photos to it
        days = set()
        if when:
            last = (end[3] + timedelta(hours=end[0] / 15)).date() if end[3] else when.date()
            day = when.date()
            while day <= last:
                days.add(day.isoformat())
                day += timedelta(days=1)
        name, kind = tidy_name(raw_name or os.path.splitext(file)[0].replace("_", " "))
        country = country_at(*middle[:2]) or country_at(*start[:2])
        if country is None:
            notes.append(f"not in any country polygon: {file}")

        lngs, lats = [p[0] for p in points], [p[1] for p in points]
        if name in CLIFF_M:
            up = sum(climb_by_cliff([p[2] for p in points[first:stop]], along[first:stop], CLIFF_M[name]) for first, stop in parts)
        else:
            up = sum(climb(smooth[first:stop]) for first, stop in parts)

        hikes.append({
            "name": name,
            "kind": kind,
            "date": when.strftime("%Y-%m-%d") if when else None,
            "year": when.year if when else None,
            "country": country,
            "km": round(distance, 1),
            "up": round(up),
            "top": round(max(walked)),
            "low": round(min(walked)),
            "moving": round(moving / 60) if moving else None,       # minutes
            "elapsed": round(elapsed / 60) if elapsed else None,    # minutes
            "loop": km_between(start[:2], end[:2]) < max(0.3, distance * 0.05),
            "start": [round(start[0], 5), round(start[1], 5)],
            "bbox": [round(min(lngs), 5), round(min(lats), 5), round(max(lngs), 5), round(max(lats), 5)],
            "line": line,
            # the points of the line that a ride arrives at (left out when there are none, as nearly always)
            **({"rides": [k for k, i in enumerate(kept) if i in rides]} if rides else {}),
            "profile": profile,
            "photos": [],
            "_file": file,
            "_days": days,
        })

        for label, point in (("starts", start), ("ends", end)):
            near = [p["properties"]["PlaceName"] for p in lived if km_between(point[:2], p["geometry"]["coordinates"]) < NEAR_HOME_KM]
            if near:
                notes.append(f"{label} within {NEAR_HOME_KM} km of somewhere you lived ({near[0]}): {file}")
                break
        if elapsed and elapsed > 36 * 3600:
            notes.append(f"recording spans {elapsed / 86400:.1f} days: {file}")

    # newest first; the index is the id the map uses
    hikes.sort(key=lambda h: h["date"] or "", reverse=True)
    for i, hike in enumerate(hikes):
        hike["i"] = i

    # Photos (added with tools/add_hike_photo.py) go to the hike recorded that day whose route passes
    # nearest. The map only gets how far along the route each was taken, not the position itself.
    # A photo taken on the trail of a hike but on another day (walking back down the next morning) has
    # that hike's date as "hike_date" in the list.
    photos_path = os.path.join(ROOT, "jsons", "hike_photos.json")
    photos = load_json("jsons", "hike_photos.json") if os.path.exists(photos_path) else []
    placed = 0
    for photo in sorted(photos, key=lambda p: (p.get("taken") or p["date"], p["img"])):
        day = photo.get("hike_date") or photo["date"]
        same_day = [h for h in hikes if day in h["_days"]]
        entry = {"img": photo["img"], "w": photo["w"], "h": photo["h"], "at": None}
        if photo.get("lng") is not None:
            spot = (photo["lng"], photo["lat"])
            best = None
            for hike in same_day:
                k = min(range(len(hike["line"])), key=lambda n: km_between(hike["line"][n], spot))
                gap = km_between(hike["line"][k], spot)
                if gap <= PHOTO_KM and (best is None or gap < best[0]):
                    best = (gap, hike, k)
            if best is None:
                notes.append(f"photo not near any hike of {day}: {photo['img']}")
                continue
            _, hike, k = best
            run = [0.0]
            for n, (a, b) in enumerate(zip(hike["line"], hike["line"][1:]), start=1):
                run.append(run[-1] + (0 if n in hike.get("rides", []) else km_between(a, b)))
            entry["at"] = round(run[k] / run[-1], 4) if run[-1] else 0
        elif len(same_day) == 1:
            hike = same_day[0]
        else:
            notes.append(f"photo has no position and {len(same_day)} hikes on {day}: {photo['img']}")
            continue
        hike["photos"].append(entry)
        placed += 1

    for hike in hikes:
        del hike["_file"], hike["_days"]

    data = {
        "stats": {
            "hikes": len(hikes),
            "km": round(sum(h["km"] for h in hikes)),
            "up": round(sum(h["up"] for h in hikes)),
            "countries": len({h["country"] for h in hikes if h["country"]}),
        },
        "countries": {iso[name]: name for name in sorted({h["country"] for h in hikes if h["country"]})},
        "hikes": hikes,
    }
    target = os.path.join(OUT, "hiking-data.js")
    with open(target, "w", encoding="utf-8") as f:
        f.write("// Generated by tools/build_hiking_data.py from the GPX recordings in gpx/.\n")
        f.write("// Do not edit by hand: re-run the script after adding recordings.\n")
        f.write("window.HIKING = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")

    def plain(text):
        return str(text).encode("ascii", "replace").decode()

    print(f"{len(hikes)} hikes; stats: {data['stats']}; {os.path.getsize(target) / 1024:.0f} kB")
    print(f"points kept: {sum(len(h['line']) for h in hikes)}")
    print(f"photos: {placed} of {len(photos)} on {sum(1 for h in hikes if h['photos'])} hikes")
    print(f"years: {sorted({h['year'] for h in hikes if h['year']})}")
    print(f"countries: {plain(sorted({h['country'] for h in hikes if h['country']}))}")
    print(f"kinds: {sorted({h['kind'] for h in hikes})}")
    for note in notes:
        print(" -", plain(note))


if __name__ == "__main__":
    main()
