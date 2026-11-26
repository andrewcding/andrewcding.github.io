# This script builds the wind lines behind the "Jet Stream Winds" toggle of the web app.
#
# Planes cruise at roughly 10-12 km, where the jet streams are, so the wind layer shows the average
# wind at that altitude (not the wind near the ground).
#
# Data:   NCEP/NCAR Reanalysis 1, long term monthly means 1991-2020, on pressure levels (2.5 degree grid)
#         https://psl.noaa.gov/data/gridded/data.ncep.reanalysis.html
#         The 250 hPa level is used by default (~10.4 km / 34,000 ft, the usual "jet stream" level).
# Method: the 12 monthly means of the u (eastward) and v (northward) wind are averaged into an annual
#         mean. Then ~4000 points spread evenly over the globe are each carried along by that wind for
#         24 hours (12 back in time, 12 forward). Each path is saved as a line that points downwind,
#         so fast winds give long lines and slow winds give short ones.
# Output: wind/wind_{level}hPa.geojson
#         One MultiLineString per wind speed, with the property 's' = average speed along the lines in km/h.
#         Lines that cross the 180th meridian simply continue past +-180 degrees (Mapbox wraps them),
#         so that the animated streaks in the web app do not break there.
#
# Usage:  python scripts/make_wind_lines.py              (downloads the two ~11 MB NetCDF files if needed)
# Needs:  numpy, h5py

import argparse
import json
import os
import tempfile
import urllib.request

import h5py
import numpy as np

DATA_URL = "https://downloads.psl.noaa.gov/Datasets/ncep.reanalysis.derived/pressure/{var}.mon.ltm.1991-2020.nc"
DAYS_IN_MONTH = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
EARTH_RADIUS = 6371000   # metres

SEEDS = 4000             # Number of starting points spread over the globe
HOURS = 24               # How long each point is carried by the wind
STEPS = 32               # Integration steps per line
MAX_LATITUDE = 80        # Lines that get closer to the poles than this are dropped
MAX_SEGMENT = 2.5        # Longest gap between two saved points of a line, in degrees
MIN_LENGTH = 0.5         # Lines shorter than this (in degrees) are dropped, they would be invisible


# Download the NetCDF file for a variable (uwnd / vwnd) unless it is already there
def get_data_file(var, data_dir):
    path = os.path.join(data_dir, f"{var}.mon.ltm.1991-2020.nc")
    if not os.path.exists(path):
        url = DATA_URL.format(var=var)
        print(f"Downloading {url}")
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(request) as response, open(path, "wb") as file:
            file.write(response.read())
    return path


# Read one variable at one pressure level and average the 12 months into an annual mean
def read_annual_mean(path, var, level):
    with h5py.File(path, "r") as file:
        levels = file["level"][:]
        level_index = int(np.argmin(np.abs(levels - level)))
        if levels[level_index] != level:
            raise ValueError(f"Level {level} hPa not in file, available: {levels}")
        monthly = file[var][:, level_index, :, :].astype(np.float64)  # (month, lat, lon)
        lat = file["lat"][:].astype(np.float64)   # 90 ... -90
        lon = file["lon"][:].astype(np.float64)   # 0 ... 357.5
    annual = np.average(monthly, axis=0, weights=DAYS_IN_MONTH)
    return annual, lat, lon


# Bilinear interpolation of a (lat, lon) grid at the given points, wrapping around in longitude
def sample_grid(grid, lat, lon, point_lat, point_lon):
    lat_step = lat[1] - lat[0]   # negative, the grid starts at the north pole
    lon_step = lon[1] - lon[0]

    row = np.clip((point_lat - lat[0]) / lat_step, 0, len(lat) - 1)
    col = ((point_lon - lon[0]) / lon_step) % len(lon)

    row0 = np.minimum(np.floor(row).astype(int), len(lat) - 2)
    col0 = np.floor(col).astype(int) % len(lon)
    col1 = (col0 + 1) % len(lon)
    row_frac = row - row0
    col_frac = col - np.floor(col)

    top = grid[row0, col0] * (1 - col_frac) + grid[row0, col1] * col_frac
    bottom = grid[row0 + 1, col0] * (1 - col_frac) + grid[row0 + 1, col1] * col_frac
    return top * (1 - row_frac) + bottom * row_frac


# Starting points spread evenly over the sphere (a Fibonacci lattice)
def seed_points(count):
    index = np.arange(count) + 0.5
    lat = np.degrees(np.arcsin(1 - 2 * index / count))
    lon = (index * 137.50776405) % 360 - 180   # Each point is turned by the golden angle
    return lat, lon


# Carry points along with the wind for `seconds` (negative = back in time), using a midpoint step
def move_with_wind(u_grid, v_grid, grid_lat, grid_lon, lat, lon, seconds):
    def degrees_moved(at_lat, at_lon):
        u = sample_grid(u_grid, grid_lat, grid_lon, at_lat, at_lon)
        v = sample_grid(v_grid, grid_lat, grid_lon, at_lat, at_lon)
        d_lat = np.degrees(v / EARTH_RADIUS * seconds)
        d_lon = np.degrees(u / (EARTH_RADIUS * np.cos(np.radians(at_lat))) * seconds)
        return d_lat, d_lon

    d_lat, d_lon = degrees_moved(lat, lon)
    mid_lat = np.clip(lat + d_lat / 2, -89, 89)
    d_lat, d_lon = degrees_moved(mid_lat, lon + d_lon / 2)
    return np.clip(lat + d_lat, -89, 89), lon + d_lon


def main():
    parser = argparse.ArgumentParser(description="Build jet stream wind lines for the web app")
    parser.add_argument("--level", type=int, default=250, help="Pressure level in hPa (default 250)")
    parser.add_argument("--data-dir", default=os.path.join(tempfile.gettempdir(), "flightisochrones_wind"),
                        help="Folder the NetCDF files are downloaded to / read from")
    parser.add_argument("--out", default=None, help="Output file (default wind/wind_{level}hPa.geojson next to index.html)")
    args = parser.parse_args()

    project_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_path = args.out or os.path.join(project_dir, "wind", f"wind_{args.level}hPa.geojson")
    os.makedirs(args.data_dir, exist_ok=True)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    u_grid, grid_lat, grid_lon = read_annual_mean(get_data_file("uwnd", args.data_dir), "uwnd", args.level)
    v_grid, _, _ = read_annual_mean(get_data_file("vwnd", args.data_dir), "vwnd", args.level)

    # Trace all lines at once: column STEPS / 2 holds the starting points, later columns are downwind
    seed_lat, seed_lon = seed_points(SEEDS)
    lats = np.zeros((SEEDS, STEPS + 1))
    lons = np.zeros((SEEDS, STEPS + 1))
    middle = STEPS // 2
    lats[:, middle], lons[:, middle] = seed_lat, seed_lon
    step_seconds = HOURS * 3600 / STEPS
    for i in range(middle, STEPS):
        lats[:, i + 1], lons[:, i + 1] = move_with_wind(u_grid, v_grid, grid_lat, grid_lon, lats[:, i], lons[:, i], step_seconds)
    for i in range(middle, 0, -1):
        lats[:, i - 1], lons[:, i - 1] = move_with_wind(u_grid, v_grid, grid_lat, grid_lon, lats[:, i], lons[:, i], -step_seconds)

    # Group the lines by their speed, which keeps the file small (one feature per speed instead of per line)
    lines_by_speed = {}
    line_count = 0
    point_count = 0
    for line_lat, line_lon in zip(lats, lons):
        if np.abs(line_lat).max() > MAX_LATITUDE:
            continue

        # Length of the line in degrees of arc, and from that the average speed along it
        mean_lat = np.radians((line_lat[1:] + line_lat[:-1]) / 2)
        length = np.hypot(np.diff(line_lat), np.diff(line_lon) * np.cos(mean_lat)).sum()
        if length < MIN_LENGTH:
            continue
        speed = int(round(length * 111.19 / HOURS))   # km/h, one degree of arc is 111.19 km

        # Keep only as many points as needed for a smooth line
        points = int(np.clip(np.ceil(length / MAX_SEGMENT) + 1, 2, STEPS + 1))
        keep = np.unique(np.round(np.linspace(0, STEPS, points)).astype(int))
        coordinates = [[round(float(x), 2), round(float(y), 2)] for x, y in zip(line_lon[keep], line_lat[keep])]

        lines_by_speed.setdefault(speed, []).append(coordinates)
        line_count += 1
        point_count += len(coordinates)

    features = [
        {"type": "Feature", "properties": {"s": speed}, "geometry": {"type": "MultiLineString", "coordinates": lines}}
        for speed, lines in sorted(lines_by_speed.items())
    ]
    with open(out_path, "w", encoding="utf-8") as file:
        json.dump({"type": "FeatureCollection", "features": features}, file, separators=(",", ":"))

    print(f"Wrote {line_count} lines ({point_count} points, {os.path.getsize(out_path) / 1024:.0f} KB) to {out_path}")
    print(f"Fastest line: {max(lines_by_speed)} km/h")


if __name__ == "__main__":
    main()
