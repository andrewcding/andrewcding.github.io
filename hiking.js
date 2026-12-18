// Hiking map: the travel map's globe (same style, colours and spin), showing recorded hikes
//   - every hike's route, from hiking-data.js (built by build_hiking_data.py from the GPX files in gpx/)
//   - from far out a hike is a dot (nearby dots merge and show a count); past ROUTE_ZOOM the dot
//     gives way to the route itself
//   - a panel with the hike's numbers and elevation profile, the list of hikes in a country, or a
//     table of every hike that can be ranked by any column
//   - a year filter
// Zoomed in, the land gains hillshade and contours so a route has some ground under it, and tilting
// the map (right-drag, two fingers, or the 3D button) raises the ground into real 3D terrain.
// The globe, the panel, the large photo, the hover plumbing, the spin and the floating header are map.js's,
// shared with the travel map; this file is what only the hiking map has.

const H = window.HIKING;
const HIKES = H.hikes;
const TABLE_WIDTH = 620;       // the panel is wider while it holds the table of hikes (any wider and the menu takes two lines in a 1536 px window)
const ROUTE_ZOOM = 8.5;      // further out a hike is a dot, closer in it is its route
const SWAP = 0.15;          // the two trade places within this much zoom either side of ROUTE_ZOOM
const CLUSTER_ZOOM = 12;    // the closest a click on a merged dot goes to show the hikes it stands for
const TILT = 60;            // degrees the 3D button tips the map over
const RELIEF = 1.3;         // how much the 3D terrain's heights are stretched (1 = true to scale)
const RELIEF_ZOOM = 8;       // further out the ground stays flat even when tilted: the grouped dots live there, and their
                            // numbers (a symbol layer) are not reliably drawn over raised terrain
const FLAT = 0.0001;        // ...and while the heights are still loading: as good as flat
const RISE = 450;           // ms the terrain takes to rise
const BROWN = '#736854';    // dots at rest, and the contour lines
const ROUTE = '#51493b';    // a route at rest, once it is drawn as a line: a darker brown, short of the ink of the open one
const INK = '#29292f';      // the page background: the route that is hovered or open, and its markers

const {
    map, isReady, countryFeature, countryAt, panel, panelBody, cameraPadding, setPanelWidth, openPanel, closePanel,
    openViewer, thumbGrid, reach, setHovered, hoveredFeatures, label, hideLabel, clearHover,
    setSpin, spinning, drawPlayButton, tintFloating,
} = createMap({
    center: [100, 45],   // the opening quarter-turn ends over Europe
    maxZoom: 15,
    maxPitch: 75,
    land: Object.keys(H.countries),   // the countries with a hike in them, in the travel map's "visited" colour
    floating: '.wordmark, .site-nav a, .icons a, #stats span, #years .chip, .controls button',
    layers: addLayers,
    click: mapClicked,
    hover: pointerMoved,
    panelFilled,
    panelClosed,
    togglePlay,
    playState,
    layFoot,
});

let activeYear = null;    // null = every year
let openHike = null;      // index of the hike in the panel
let tableOpen = false;    // the panel is showing the table of hikes
let countryOpen = null;   // name of the country whose list of hikes the panel is showing
let sortBy = 'date';      // the table's ranking: a COLUMNS key...
let sortDown = true;      // ...and its direction


// ---------- small helpers ----------

function svg(tag, attributes = {}) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
}

function kmBetween(a, b) {
    const rad = Math.PI / 180;
    const dLat = (b[1] - a[1]) * rad;
    const dLng = (b[0] - a[0]) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(h));
}

const number = (n) => n.toLocaleString('en');
const km = (n) => (n >= 100 ? Math.round(n) : n.toFixed(1));

function fullDate(hike) {
    if (!hike.date) return '';
    return new Date(hike.date + 'T00:00').toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
}

function hoursMinutes(minutes) {
    const h = Math.floor(minutes / 60);
    const m = String(minutes % 60).padStart(2, '0');
    return [`${h}`, `h ${m}`];
}

// hikes in the order they were walked, for earlier / later
const BY_DATE = [...HIKES].sort((a, b) => (a.date || '').localeCompare(b.date || '') || b.i - a.i);
const HIKED = H.countries;                 // ISO code -> name, for the countries with a hike in them

const visibleHikes = () => HIKES.filter((h) => !activeYear || h.year === activeYear);

function dotCollection() {
    return {
        type: 'FeatureCollection',
        features: visibleHikes().map((h) => ({
            type: 'Feature',
            id: h.i,
            properties: { i: h.i },
            geometry: { type: 'Point', coordinates: h.start },
        })),
    };
}

// distance along the drawn line at each of its points, as a share of the whole (0..1)
const shares = new Map();
function lineShares(hike) {
    if (!shares.has(hike.i)) {
        const along = [0];
        const rides = hike.rides || [];   // a ride counts for no distance: the two ends of it are equally far along
        for (let k = 1; k < hike.line.length; k++) along.push(along[k - 1] + (rides.includes(k) ? 0 : kmBetween(hike.line[k - 1], hike.line[k])));
        const total = along[along.length - 1] || 1;
        shares.set(hike.i, along.map((d) => d / total));
    }
    return shares.get(hike.i);
}

// A hike's line in parts: those that were walked (one, as nearly always, or more where a cable car or a
// boat comes in between) or those that were ridden. (hike.rides: the points of the line that a ride arrives at)
function parts(hike, ridden) {
    const rides = new Set(hike.rides);
    const found = [];
    for (let k = 1; k < hike.line.length; k++) {
        if (rides.has(k) !== ridden) continue;
        if (k === 1 || rides.has(k - 1) !== ridden) found.push([hike.line[k - 1]]);
        found[found.length - 1].push(hike.line[k]);
    }
    return found;
}

// the point a given share of the way along a hike
function pointAlong(hike, share) {
    const s = lineShares(hike);
    let lo = 0;
    let hi = s.length - 1;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (s[mid] <= share) lo = mid; else hi = mid;
    }
    const t = s[hi] > s[lo] ? (share - s[lo]) / (s[hi] - s[lo]) : 0;
    const a = hike.line[lo];
    const b = hike.line[hi];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// how far along a hike its nearest point to a coordinate is
function shareNear(hike, lngLat) {
    const s = lineShares(hike);
    const squash = Math.cos(lngLat.lat * Math.PI / 180);
    let best = 0;
    let bestDistance = Infinity;
    for (let k = 0; k < hike.line.length; k++) {
        const d = ((hike.line[k][0] - lngLat.lng) * squash) ** 2 + (hike.line[k][1] - lngLat.lat) ** 2;
        if (d < bestDistance) { bestDistance = d; best = k; }
    }
    return s[best];
}


// ---------- map layers ----------

// the hiking map's own layers, over the countries map.js has drawn
function addLayers() {
    // ground detail that only appears once you are close enough to read a route
    map.addSource('dem', { type: 'raster-dem', url: 'mapbox://mapbox.mapbox-terrain-dem-v1', tileSize: 512, maxzoom: 14 });
    map.addLayer({
        id: 'hillshade',
        type: 'hillshade',
        source: 'dem',
        minzoom: 5,
        paint: {
            'hillshade-shadow-color': '#5b5241',
            'hillshade-highlight-color': '#ffffff',
            'hillshade-accent-color': '#5b5241',
            'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 5, 0, 8, 0.28, 13, 0.4],
            // lit from the map's north-west, not the screen's: with the default ('viewport') Mapbox
            // redraws every tile of 3D ground on every frame instead of reusing them
            'hillshade-illumination-anchor': 'map',
        },
    }, 'water');
    // the same elevation data again for the 3D ground (Mapbox wants terrain and hillshade on separate
    // sources). Nothing is loaded from it until the map is tilted: see syncRelief.
    map.addSource('dem-3d', { type: 'raster-dem', url: 'mapbox://mapbox.mapbox-terrain-dem-v1', tileSize: 512, maxzoom: 14 });
    map.addSource('terrain', { type: 'vector', url: 'mapbox://mapbox.mapbox-terrain-v2' });
    map.addLayer({
        id: 'contours',
        type: 'line',
        source: 'terrain',
        'source-layer': 'contour',
        minzoom: 9.5,
        paint: {
            'line-color': BROWN,
            'line-width': ['match', ['get', 'index'], [5, 10], 0.9, 0.5],
            // in by the zoom a whole hike is usually framed at
            'line-opacity': ['interpolate', ['linear'], ['zoom'], 9.5, 0, 10.5, 0.3],
        },
    }, 'water');
    // routes
    map.addSource('hikes', {
        type: 'geojson',
        data: {
            type: 'FeatureCollection',
            features: HIKES.map((h) => ({
                type: 'Feature',
                id: h.i,
                properties: { i: h.i, year: h.year },
                geometry: { type: 'MultiLineString', coordinates: parts(h, false) },
            })),
        },
    });
    // the cable cars and boats in the middle of a hike
    map.addSource('rides', {
        type: 'geojson',
        data: {
            type: 'FeatureCollection',
            features: HIKES.filter((h) => h.rides).flatMap((h) => parts(h, true).map((line) => ({
                type: 'Feature',
                properties: { i: h.i, year: h.year },
                geometry: { type: 'LineString', coordinates: line },
            }))),
        },
    });
    const round = { 'line-join': 'round', 'line-cap': 'round' };
    const hover = ['boolean', ['feature-state', 'hover'], false];
    // routes come in, and dots go out, over a sliver of zoom around ROUTE_ZOOM
    const routeIn = ['interpolate', ['linear'], ['zoom'], ROUTE_ZOOM - SWAP, 0, ROUTE_ZOOM + SWAP, 1];
    const dotOut = ['interpolate', ['linear'], ['zoom'], ROUTE_ZOOM - SWAP, 1, ROUTE_ZOOM + SWAP, 0];
    // a ride is dashed and thin, under the routes it joins; the open hike's is there at any zoom, as its route is
    const dashed = { 'line-color': INK, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.2, 14, 2], 'line-dasharray': [3, 2.5] };
    map.addLayer({
        id: 'ride-lines',
        type: 'line',
        source: 'rides',
        minzoom: ROUTE_ZOOM - SWAP,
        paint: { ...dashed, 'line-opacity': routeIn },
    });
    map.addLayer({
        id: 'ride-open',
        type: 'line',
        source: 'rides',
        maxzoom: ROUTE_ZOOM + SWAP,
        filter: ['==', ['get', 'i'], -1],
        paint: dashed,
    });
    map.addLayer({
        id: 'hike-casing',
        type: 'line',
        source: 'hikes',
        minzoom: ROUTE_ZOOM - SWAP,
        layout: round,
        paint: {
            'line-color': '#ffffff',
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 4.8, 14, 6.5],
            'line-opacity': ['interpolate', ['linear'], ['zoom'], ROUTE_ZOOM - SWAP, 0, ROUTE_ZOOM + SWAP, 0.85],
        },
    });
    map.addLayer({
        id: 'hike-lines',
        type: 'line',
        source: 'hikes',
        minzoom: ROUTE_ZOOM - SWAP,
        layout: round,
        paint: {
            'line-color': ['case', hover, INK, ROUTE],
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.4, 14, 3.5],
            'line-opacity': routeIn,
        },
    });
    // the open hike is drawn again on top, darker and wider, at any zoom
    map.addLayer({
        id: 'hike-open-casing',
        type: 'line',
        source: 'hikes',
        layout: round,
        filter: ['==', ['get', 'i'], -1],
        paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 5, 10, 7, 14, 9] },
    });
    map.addLayer({
        id: 'hike-open',
        type: 'line',
        source: 'hikes',
        layout: round,
        filter: ['==', ['get', 'i'], -1],
        paint: { 'line-color': INK, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 2.4, 10, 3.4, 14, 4.6] },
    });
    map.addLayer({
        id: 'hike-hit',   // invisible wide line: an easier hover / click target
        type: 'line',
        source: 'hikes',
        minzoom: ROUTE_ZOOM,
        paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 16 },
    });

    // a few names for orientation, close in only; above the routes so a route never hides one
    map.addLayer({
        id: 'peak-names',
        type: 'symbol',
        source: 'composite',
        'source-layer': 'natural_label',
        minzoom: 10.5,
        filter: ['all', ['==', ['get', 'class'], 'landform'], ['==', ['geometry-type'], 'Point'], ['<=', ['get', 'filterrank'], 3]],
        layout: {
            'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']],
            'text-font': ['DIN Pro Italic', 'Arial Unicode MS Regular'],
            'text-size': 11.5,
            'text-max-width': 7,
        },
        paint: { 'text-color': '#6b6252', 'text-halo-color': 'rgba(255, 255, 255, 0.75)', 'text-halo-width': 1.2 },
    });
    map.addLayer({
        id: 'town-names',
        type: 'symbol',
        source: 'composite',
        'source-layer': 'place_label',
        minzoom: 8,
        filter: ['all', ['==', ['get', 'class'], 'settlement'],
            ['<=', ['get', 'symbolrank'], ['interpolate', ['linear'], ['zoom'], 8, 9, 11, 13, 13, 16]]],
        layout: {
            'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']],
            'text-font': ['DIN Pro Regular', 'Arial Unicode MS Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 8, 11, 13, 13.5],
            'text-max-width': 7,
            'symbol-sort-key': ['get', 'symbolrank'],
        },
        paint: { 'text-color': '#5f5f66', 'text-halo-color': 'rgba(255, 255, 255, 0.8)', 'text-halo-width': 1.2 },
    });

    // start and finish of the open hike
    map.addSource('ends', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
        id: 'hike-ends',
        type: 'circle',
        source: 'ends',
        paint: {
            'circle-radius': 5,
            'circle-color': ['match', ['get', 'end'], 'start', '#ffffff', INK],
            'circle-stroke-color': ['match', ['get', 'end'], 'start', INK, '#ffffff'],
            'circle-stroke-width': 2,
        },
    });

    // dots: one per hike, merged into a count while they are too close to tell apart
    map.addSource('dots', {
        type: 'geojson',
        data: dotCollection(),
        cluster: true,   // nearby hikes merge into one numbered dot (tried without on 2026-12-13: grouped was kept)
        clusterRadius: 34,
        clusterMaxZoom: 7,
    });
    map.addLayer({
        id: 'hike-dots',
        type: 'circle',
        source: 'dots',
        maxzoom: ROUTE_ZOOM + SWAP,
        paint: {
            'circle-color': ['case', hover, INK, BROWN],
            'circle-radius': ['case', ['has', 'point_count'], ['step', ['get', 'point_count'], 10, 5, 13, 15, 16], 5],
            'circle-opacity': dotOut,
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 1.5,
            'circle-stroke-opacity': dotOut,
        },
    });
    map.addLayer({
        id: 'hike-dot-count',
        type: 'symbol',
        source: 'dots',
        filter: ['has', 'point_count'],
        layout: {
            'text-field': ['to-string', ['get', 'point_count']],
            'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
            'text-size': 11.5,
            'text-allow-overlap': true,
            'text-ignore-placement': true,
        },
        paint: { 'text-color': '#ffffff' },
    });
}

function applyYear() {
    if (!isReady()) return;
    const filter = activeYear ? ['==', ['get', 'year'], activeYear] : null;
    for (const layer of ['ride-lines', 'hike-casing', 'hike-lines', 'hike-hit']) map.setFilter(layer, filter);
    map.getSource('dots').setData(dotCollection());
    showSpots();
}


// ---------- panel ----------

// The panel itself, and the map sliding aside for it, are map.js's: openPanel, closePanel, setPanelWidth,
// and cameraPadding, which says what the open panel covers of the map.

// On a phone a hike's photos are a scroll down the sheet, not part of what it opens with: the sheet
// stops a little way into their first row, enough to show there is more, and the map keeps the room.
// hiking.html caps the sheet's height at --fold (only the bottom sheet reads it).
const FOLD_PEEK = 22;   // px of the first row of photos left showing
function setFold() {
    const thumbs = panelBody.querySelector('.thumbs');
    if (thumbs) panel.style.setProperty('--fold', `${thumbs.offsetTop + panel.clientTop + FOLD_PEEK}px`);
    else panel.style.removeProperty('--fold');
}
// the text above the photos wraps differently when the sheet changes width, or once the font arrives
new ResizeObserver(setFold).observe(panelBody);

// the panel has its new content (map.js calls this before it slides the map aside: the map keeps clear
// of the sheet as tall as it now is)
function panelFilled() {
    tableOpen = false;
    countryOpen = null;
    setFold();
}

function panelClosed() {
    tableOpen = false;
    countryOpen = null;
    select(null);
}

// mark one hike as the open one (or none)
function select(hike) {
    // whatever was playing belonged to the hike that was open
    playShare = null;
    openHike = hike ? hike.i : null;
    setPlaying(false);
    if (!hike) moveCursor = null;
    releaseThumbs();
    showSpots();
    if (!isReady()) return;
    const filter = ['==', ['get', 'i'], hike ? hike.i : -1];
    map.setFilter('hike-open-casing', filter);
    map.setFilter('hike-open', filter);
    map.setFilter('ride-open', filter);
    const ends = [];
    if (hike) {
        const last = hike.line[hike.line.length - 1];
        if (!hike.loop) ends.push({ type: 'Feature', properties: { end: 'finish' }, geometry: { type: 'Point', coordinates: last } });
        ends.push({ type: 'Feature', properties: { end: 'start' }, geometry: { type: 'Point', coordinates: hike.line[0] } });
    }
    map.getSource('ends').setData({ type: 'FeatureCollection', features: ends });
    setCursor(null);
}

// The spot the elevation profile points at. A marker, not a map layer: it moves every frame while a
// hike plays back, and moving a marker does not make the map redraw.
const cursor = new mapboxgl.Marker({ element: el('div', { className: 'hike-cursor' }) });
let cursorShown = false;

function setCursor(coordinates) {
    if (coordinates) cursor.setLngLat(coordinates);
    if (Boolean(coordinates) === cursorShown) return;
    cursorShown = Boolean(coordinates);
    if (cursorShown) cursor.addTo(map); else cursor.remove();
}

// a flight's pace: it starts and lands gently
const softly = (t) => (1 - Math.cos(Math.PI * t)) / 2;

// fly to a set of bounding boxes, fitted into the part of the map the panel leaves visible
function frame(bboxes, maxZoom, panelOpen = true) {
    const bounds = new mapboxgl.LngLatBounds([bboxes[0][0], bboxes[0][1]], [bboxes[0][2], bboxes[0][3]]);
    for (const b of bboxes) bounds.extend([b[0], b[1]]).extend([b[2], b[3]]);
    // The map is slid aside by half of what the panel covers (map.js), so what stays visible is the
    // middle of the map, short of that half on either side: the bounds are fitted into that.
    // (panelOpen false: the panel is closed, or closing, and the whole window is free)
    const covered = cameraPadding(panelOpen);
    const acrossHalf = (covered.left + covered.right) / 2;
    const downHalf = (covered.top + covered.bottom) / 2;
    // on a phone the sheet leaves a short strip of map: spend less of it on margins
    const margin = narrow.matches ? { top: 16, bottom: 24, left: 30, right: 30 } : { top: 140, bottom: 120, left: 90, right: 90 };
    let camera = null;
    try {
        camera = map.cameraForBounds(bounds, {
            padding: {
                top: downHalf + margin.top,
                bottom: downHalf + margin.bottom,
                left: acrossHalf + margin.left,
                right: acrossHalf + margin.right,
            },
            maxZoom,
            // keep whatever tilt and heading the map already has
            pitch: map.getPitch(),
            bearing: map.getBearing(),
        });
    } catch (error) {
        camera = null;   // no room left to frame anything in: the map has made way for the panel, and stays
    }
    if (!camera) return;
    // Somewhere on screen at about this zoom: glide straight there. Anything else is flown: across, that
    // zooms out and back in, because a straight line would ask for every tile along the way; and down
    // from a dot, it keeps the hike in view as it grows, where a glide swings it far off the screen and
    // back. A flight takes longer the more it zooms, so it never rushes at the ground.
    const far = !map.getBounds().contains(camera.center);
    const levels = Math.abs(camera.zoom - map.getZoom());
    // Terrain already up stays up for a hike in view: the ground there is loaded. Off across the world,
    // or with the terrain not up yet, it goes over flat ground and rises on landing if the map is tilted
    // (see syncRelief).
    flying = far || relief !== 'on';
    syncRelief();
    if (far || levels > 1.5) {
        map.flyTo({ ...camera, duration: Math.min(3400, Math.max(far ? 2600 : 1400, 900 + 240 * levels)), easing: softly });
    } else {
        map.easeTo({ ...camera, duration: 1400 });   // as long as the panel takes to slide in (--slide in map.css)
    }
    map.once('moveend', () => { flying = false; syncRelief(); });
}

function countryButton(name, label = name) {
    const button = el('button', { className: 'textlink', textContent: label });
    button.addEventListener('click', () => showCountry(name));
    return button;
}

function hikeList(hikes) {
    const list = el('div', { className: 'hike-list' });
    for (const hike of hikes) {
        const row = el('button', {},
            el('span', { textContent: hike.name }),
            el('small', { textContent: `${km(hike.km)} km · ${hike.date ? hike.date.slice(0, 4) : ''}` }));
        row.addEventListener('click', () => showHike(hike.i));
        list.append(row);
    }
    return list;
}

// set by the open hike's profile: moves its cursor to a share (0..1) of the way along, or hides it
let moveCursor = null;

// Playing a hike back: the play button (the one that spins the globe when no hike is open) runs a dot
// along the open hike's route and along its elevation profile.
let playShare = null;     // how far along the playback is (0..1); null until it is first played
let playing = false;
let playFrame = 0;

// put the dot on the map and on the profile a share of the way along the open hike, or take it away
function showAt(share) {
    if (moveCursor) moveCursor(share);
    setCursor(share === null || openHike === null ? null : pointAlong(HIKES[openHike], share));
}

function setPlaying(on) {
    playing = on && openHike !== null;
    cancelAnimationFrame(playFrame);
    drawPlayButton();
    if (!playing) return;
    if (playShare === null || playShare >= 1) playShare = 0;   // from the start, or again from the start
    const seconds = Math.min(30, Math.max(10, HIKES[openHike].km * 1.2));
    let last = performance.now();
    const step = (now) => {
        playShare = Math.min(1, playShare + (now - last) / 1000 / seconds);
        last = now;
        showAt(playShare);
        if (playShare >= 1) return setPlaying(false);   // the dot stays at the finish
        playFrame = requestAnimationFrame(step);
    };
    playFrame = requestAnimationFrame(step);
}

function profileChart(hike) {
    const W = 352;
    const HEIGHT = 104;
    const n = hike.profile.length;
    const span = Math.max(hike.top - hike.low, 60);          // a flat walk should look flat
    const floor = hike.low - span * 0.12;
    const x = (k) => (k / (n - 1)) * W;
    const y = (e) => HEIGHT - ((e - floor) / (span * 1.2)) * HEIGHT;

    const ridge = hike.profile.map((e, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)} ${y(e).toFixed(1)}`).join('');
    const chart = svg('svg', { viewBox: `0 0 ${W} ${HEIGHT}`, preserveAspectRatio: 'none', role: 'img' });
    chart.setAttribute('aria-label', `Elevation profile, from ${number(hike.low)} m to ${number(hike.top)} m`);
    const rule = svg('line', { class: 'rule', y1: 0, y2: HEIGHT, visibility: 'hidden' });
    chart.append(
        svg('path', { class: 'area', d: `${ridge}L${W} ${HEIGHT}L0 ${HEIGHT}Z` }),
        svg('path', { class: 'ridge', d: ridge }),
        rule,
    );

    const dot = el('span', { className: 'dot', hidden: true });
    const left = el('span', { textContent: `${number(hike.low)} m low` });
    const right = el('span', { textContent: `${number(hike.top)} m high` });
    const resting = [left.textContent, right.textContent];

    function show(share) {
        if (share === null) {
            rule.setAttribute('visibility', 'hidden');
            dot.hidden = true;
            [left.textContent, right.textContent] = resting;
            left.className = '';
            return;
        }
        const position = share * (n - 1);
        const k = Math.min(Math.floor(position), n - 2);
        const elevation = hike.profile[k] + (hike.profile[k + 1] - hike.profile[k]) * (position - k);
        rule.setAttribute('x1', share * W);
        rule.setAttribute('x2', share * W);
        rule.setAttribute('visibility', 'visible');
        dot.hidden = false;
        dot.style.left = `${share * 100}%`;
        dot.style.top = `${(y(elevation) / HEIGHT) * chart.getBoundingClientRect().height}px`;
        left.textContent = `${(share * hike.km).toFixed(1)} km · ${number(Math.round(elevation))} m`;
        left.className = 'now';
        right.textContent = `${km(hike.km)} km`;
    }
    moveCursor = show;

    function track(event) {
        // while the hike plays, the pointer passing over the profile leaves the dot alone: only a press moves it
        if (playing && event.type === 'pointermove' && !event.buttons) return;
        const box = chart.getBoundingClientRect();
        const share = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
        show(share);
        setCursor(pointAlong(hike, share));
        if (playShare !== null) playShare = share;   // a press mid-playback scrubs; paused, the dot waits here
    }
    chart.addEventListener('pointermove', track);
    chart.addEventListener('pointerdown', track);
    chart.addEventListener('pointerleave', () => showAt(playShare));   // back to the playback dot, or nothing

    return el('figure', { className: 'profile' }, chart, dot, el('div', { className: 'profile-scale' }, left, right));
}

// ---------- a hike's photos ----------

// A hike's photos: a spot on the route where each was taken, and, while the hike is open, a grid of
// thumbnails in the panel. Photos taken close together share a spot, so the spots do not pile up.
// Clicking a thumbnail or a spot opens the photo large, with the hike's others to step through (map.js's viewer).
const SAME_SPOT = 0.075;   // photos nearer than this share of the hike's extent share a spot (about a spot's width once the hike fills the map)
const PEEK = 4;            // photos shown when a spot is hovered
// hovering a spot shows its photos, in a card on the spot (as a place does on the travel map)
const spotPeek = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, maxWidth: 'none', offset: 19, className: 'spot-popup' });

// Every hike shows its spots, open or not, once the map is as close as SPOTS_ZOOM: the same for all of
// them. Further out they are taken away, at once (no fading: half there, they only smudge the route).
// The open hike keeps its spots further out than that if it is a long one, for as long as it is big
// enough on the screen that they do not pile up.
const SPOTS_ZOOM = 12;    // close enough that the spots of all but the shortest hikes stand apart
const HIKE_ZOOM = 14;     // the closest the map goes to frame a hike
const SPOT_ACROSS = { wide: 270, narrow: 180 };   // px the hike must be across (corner to corner) for its spots to show: a phone frames a hike smaller

const extent = (hike) => kmBetween([hike.bbox[0], hike.bbox[1]], [hike.bbox[2], hike.bbox[3]]);

// the zoom from which the open hike shows its spots: where it is that big, or SPOTS_ZOOM if that is further out
// (the Earth is 40,075 km round, drawn 512 px wide at zoom 0 and twice that each zoom)
function spotZoom(hike) {
    const latitude = (hike.bbox[1] + hike.bbox[3]) / 2 * Math.PI / 180;
    return Math.min(SPOTS_ZOOM, Math.log2(SPOT_ACROSS[narrow.matches ? 'narrow' : 'wide'] * 40075 * Math.cos(latitude) / (512 * extent(hike))));
}

// the photos of a hike as map.js's grid of thumbnails and its large viewer take them
const hikeShots = (hike) => hike.photos.map((photo, k) => ({
    src: `imgs/hikes/${photo.img}`,
    thumb: `imgs/hikes/thumbnails/${photo.img}`,
    title: hike.name,
    alt: `Photo ${k + 1} from ${hike.name}`,
    meta: fullDate(hike),
    hint: 'View larger',
}));

// The spots of a hike, made the first time they are needed and kept: [{ where, members: [k, ...], pin, marker }],
// one for each place photos were taken.
const spotsOf = new Map();   // hike.i -> its spots
const spotsUp = new Set();   // the hikes (hike.i) whose spots are on the map
let openThumbs = [];         // the open hike's thumbnails in the panel
let peeking = null;          // the spot whose card is up

function photoSpots(hike) {
    if (spotsOf.has(hike.i)) return spotsOf.get(hike.i);
    const shots = hikeShots(hike);
    const near = extent(hike) * SAME_SPOT;
    const spots = [];
    hike.photos.forEach((photo, k) => {
        if (photo.at === null) return;
        const where = pointAlong(hike, photo.at);
        const spot = spots.find((s) => kmBetween(s.where, where) < near);
        if (spot) spot.members.push(k); else spots.push({ where, members: [k] });
    });
    for (const spot of spots) {
        // A spot is the photo itself, small and round (the first of them, with a count, where several
        // share it). Mapbox moves the button itself with a transform, so the picture that grows on hover
        // is a child of it.
        const picture = el('span');
        picture.style.backgroundImage = `url("${shots[spot.members[0]].thumb}")`;
        spot.pin = el('button', { className: 'photo-spot' }, picture);
        if (spot.members.length > 1) spot.pin.append(el('b', { textContent: spot.members.length }));
        spot.pin.setAttribute('aria-label', `${plural(spot.members.length, 'photo')} from ${hike.name} taken here`);
        spot.pin.addEventListener('click', (e) => {
            e.stopPropagation();   // the map must not take this for a click on whatever is under the spot
            endPeek();
            openViewer(shots, spot.members[0]);
        });
        // Under the pointer a spot shows its photos in a card, and lights up its thumbnails if they are
        // in the panel (a finger does not hover).
        spot.pin.addEventListener('pointerenter', (e) => {
            if (e.pointerType === 'touch') return;
            endPeek();
            peeking = spot;
            if (hike.i === openHike) for (const k of spot.members) openThumbs[k].classList.add('hot');
            const card = el('div', { className: 'spot-peek' });
            spot.members.slice(0, PEEK).forEach((k, n) => {
                const tile = el('span', {}, el('img', { src: shots[k].thumb, alt: '' }));
                // the last one says how many more there are
                if (n === PEEK - 1 && spot.members.length > PEEK) tile.append(el('b', { textContent: `+${spot.members.length - PEEK}` }));
                card.append(tile);
            });
            spotPeek.setLngLat(spot.where).setDOMContent(card).addTo(map);
        });
        spot.pin.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') endPeek(); });
        spot.marker = new mapboxgl.Marker({ element: spot.pin }).setLngLat(spot.where);
    }
    spotsOf.set(hike.i, spots);
    return spots;
}

// the hovered spot's card goes, and its thumbnails go back to rest
function endPeek() {
    peeking = null;
    spotPeek.remove();
    for (const thumb of openThumbs) thumb.classList.remove('hot');
}

// Put up the spots of every hike that is in view, once the map is close enough, and take the others' away. A year
// filter takes the spots of the routes it hides, though never the open hike's.
function showSpots() {
    const zoom = map.getZoom();
    if (zoom < ROUTE_ZOOM && !spotsUp.size) return;   // the usual case far out: nothing to do
    const view = zoom < ROUTE_ZOOM ? null : map.getBounds();
    for (const hike of HIKES) {
        if (!hike.photos.length) continue;
        const [west, south, east, north] = hike.bbox;
        const shown = view !== null
            && (hike.i === openHike || !activeYear || hike.year === activeYear)
            && zoom >= (hike.i === openHike ? spotZoom(hike) : SPOTS_ZOOM)
            && west <= view.getEast() && east >= view.getWest() && south <= view.getNorth() && north >= view.getSouth();
        if (shown === spotsUp.has(hike.i)) continue;
        const spots = photoSpots(hike);
        if (shown) {
            spotsUp.add(hike.i);
            for (const spot of spots) spot.marker.addTo(map);
        } else {
            spotsUp.delete(hike.i);
            if (spots.includes(peeking)) endPeek();   // taken from under the pointer, a spot is never told that it left
            for (const spot of spots) spot.marker.remove();
        }
    }
}
map.on('move', showSpots);   // (zooming is moving too)

// the hike that was open is closing, or making way for another: its spots stay, at rest
function releaseThumbs() {
    endPeek();
    openThumbs = [];
    for (const i of spotsUp) for (const spot of spotsOf.get(i)) spot.pin.classList.remove('hot');
}

// the grid of the open hike's photos for the panel: a thumbnail under the pointer lights up its spot
function hikePhotos(hike) {
    if (!hike.photos.length) return [];
    const grid = thumbGrid(hikeShots(hike));
    openThumbs = [...grid.children];
    for (const spot of photoSpots(hike)) {
        for (const k of spot.members) {
            openThumbs[k].addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') spot.pin.classList.add('hot'); });
            openThumbs[k].addEventListener('pointerleave', () => spot.pin.classList.remove('hot'));
        }
    }
    return [grid];
}

function showHike(i) {
    const hike = HIKES[i];
    const position = BY_DATE.indexOf(hike);
    const step = (offset, label) => {
        const target = BY_DATE[position + offset];
        const button = el('button', { className: 'textlink', textContent: label, disabled: !target });
        if (target) button.addEventListener('click', () => showHike(target.i));
        return button;
    };
    const figure = (value, unit, label) => el('div', {},
        el('dt', { textContent: label }),
        el('dd', {}, value, ' ', el('small', { textContent: unit })));
    const minutes = hike.moving || hike.elapsed;   // only the second for a route put together without a recording, neither if its times are not known

    const kicker = el('p', { className: 'panel-kicker' }, fullDate(hike));
    if (hike.country) kicker.append(' · ', countryButton(hike.country));
    if (hike.kind !== 'hike') kicker.append(` · ${hike.kind}`);

    const back = el('button', { className: 'textlink', textContent: '← all hikes' });
    back.addEventListener('click', () => showAll());

    select(hike);   // first: it lets go of the last hike's thumbnails and profile cursor
    openPanel(
        el('p', { className: 'panel-back' }, back),
        kicker,
        el('h2', { className: 'panel-title', textContent: hike.name }),
        el('dl', { className: 'figures' },
            figure(km(hike.km), 'km', 'distance'),
            figure(number(hike.up), 'm', 'gain'),
            figure(number(hike.top), 'm', 'highest point'),
            ...(minutes ? [figure(...hoursMinutes(minutes), hike.moving ? 'moving time' : 'total time')] : [])),
        profileChart(hike),
        ...hikePhotos(hike),
        el('div', { className: 'panel-nav' },
            step(-1, '← earlier'),
            el('span', { textContent: `${position + 1} / ${BY_DATE.length}` }),
            step(1, 'later →')),
    );
    frame([hike.bbox], HIKE_ZOOM);
}

function totals(hikes) {
    return [
        plural(hikes.length, 'hike'),
        `${number(Math.round(hikes.reduce((sum, h) => sum + h.km, 0)))} km`,
        `${number(hikes.reduce((sum, h) => sum + h.up, 0))} m gain`,
    ].join(' · ');
}

// A country's hikes: those of the chosen year while the year filter is on, like the map and the stats.
// (move false: the list is only being drawn again for another year, and the map stays where it is)
function showCountry(name, move = true) {
    const inCountry = HIKES.filter((h) => h.country === name);
    if (!inCountry.length) return closePanel();
    const hikes = inCountry.filter((h) => !activeYear || h.year === activeYear);
    openPanel(
        el('h2', { className: 'panel-title', textContent: name }),
        el('p', { className: 'panel-meta', textContent: hikes.length ? [activeYear, totals(hikes)].filter(Boolean).join(' · ') : `no hikes in ${activeYear}` }),
        ...(hikes.length ? [hikeList(hikes)] : []),
    );
    countryOpen = name;   // after openPanel, which forgets the last one (panelFilled)
    select(null);
    // a year with no hike here still shows the country
    if (move) frame((hikes.length ? hikes : inCountry).map((h) => h.bbox), 9);
}

// the table's columns: what each one sorts by, what it shows, and which way it sorts first
const COLUMNS = [
    { key: 'name', label: 'hike', by: (h) => h.name.toLowerCase(), down: false },
    { key: 'date', label: 'date', by: (h) => h.date || '', down: true,
        show: (h) => (h.date ? new Date(h.date + 'T00:00').toLocaleDateString('en', { month: 'short', year: 'numeric' }) : '') },
    { key: 'km', label: 'distance', by: (h) => h.km, down: true, show: (h) => `${km(h.km)} km` },
    { key: 'up', label: 'gain', by: (h) => h.up, down: true, show: (h) => `${number(h.up)} m` },
    { key: 'top', label: 'highest', by: (h) => h.top, down: true, show: (h) => `${number(h.top)} m` },
    { key: 'time', label: 'time', title: 'Moving time', by: (h) => h.moving || h.elapsed || 0, down: true,
        show: (h) => (h.moving || h.elapsed ? hoursMinutes(h.moving || h.elapsed).join(' ') : '–') },
];

function hikeTable(hikes) {
    const column = COLUMNS.find((c) => c.key === sortBy);
    const ranked = [...hikes].sort((a, b) => {
        const [x, y] = [column.by(a), column.by(b)];
        const order = typeof x === 'string' ? x.localeCompare(y) : x - y;
        return (sortDown ? -order : order) || (b.date || '').localeCompare(a.date || '');   // ties: newest first
    });

    const head = el('tr', {}, el('th', { className: 'rank', scope: 'col', textContent: '#' }));
    for (const c of COLUMNS) {
        const active = c === column;
        const button = el('button', { title: c.title || '' }, c.label, active ? (sortDown ? ' ↓' : ' ↑') : '');
        button.addEventListener('click', () => {
            if (active) sortDown = !sortDown;
            else [sortBy, sortDown] = [c.key, c.down];
            showAll();
            panelBody.querySelector('th[aria-sort] button').focus({ preventScroll: true });
        });
        const th = el('th', { className: c.key === 'name' ? 'name' : 'num', scope: 'col' }, button);
        if (active) th.setAttribute('aria-sort', sortDown ? 'descending' : 'ascending');
        head.append(th);
    }

    const body = el('tbody');
    ranked.forEach((hike, position) => {
        const open = el('button', { textContent: hike.name });
        const row = el('tr', {},
            el('td', { className: 'rank', textContent: position + 1 }),
            el('td', { className: 'name' }, open, el('small', { textContent: hike.country || '' })),
            ...COLUMNS.slice(1).map((c) => el('td', { className: c === column ? 'num on' : 'num', textContent: c.show(hike) })));
        row.addEventListener('click', () => showHike(hike.i));
        body.append(row);
    });
    return el('div', { className: 'table-wrap' }, el('table', { className: 'hike-table' }, el('thead', {}, head), body));
}

function showAll() {
    const hikes = visibleHikes();
    openPanel(
        el('h2', { className: 'panel-title', textContent: activeYear ? `Hikes in ${activeYear}` : 'All hikes' }),
        el('p', { className: 'panel-meta', textContent: totals(hikes) }),
        hikeTable(hikes),
    );
    tableOpen = true;
    setPanelWidth(TABLE_WIDTH);   // wider than the panel openPanel made room for: the map slides further aside
    select(null);
}

// ---------- clicking and hovering the map ----------

// A dot or a route counts as under the pointer from a little way off (as on the travel map): map.js's
// reach() px from the middle of a single dot or of a route's line, more for a finger than for a mouse.
const DOT_RADIUS = 6.5;        // a single dot with its rim, as drawn
const HIT_HALF_WIDTH = 8;      // half the width of the invisible 'hike-hit' line

const around = (point, r) => [[point.x - r, point.y - r], [point.x + r, point.y + r]];

function topHit(point) {
    const within = reach();
    // either side of ROUTE_ZOOM both the dots and the routes exist, but only one of the two is on screen
    if (map.getZoom() < ROUTE_ZOOM) {
        // the nearest dot whose rim is within reach
        const slack = within - DOT_RADIUS;
        let best = null;
        let bestGap = Infinity;
        for (const dot of map.queryRenderedFeatures(around(point, slack), { layers: ['hike-dots'] })) {
            const at = map.project(dot.geometry.coordinates);
            const count = dot.properties.point_count;
            const radius = count ? (count < 5 ? 10 : count < 15 ? 13 : 16) + 1.5 : DOT_RADIUS;
            const gap = Math.hypot(at.x - point.x, at.y - point.y) - radius;
            if (gap < bestGap) { bestGap = gap; best = dot; }
        }
        if (best && bestGap <= slack) return best;
    } else {
        // The routes in reach. Of several, the one right under the pointer wins, then the one within
        // half the reach; of several at the same distance, the open one.
        const slack = within - HIT_HALF_WIDTH;
        const pick = (routes) => routes.find((f) => f.properties.i === openHike) || routes[0];
        const inReach = map.queryRenderedFeatures(around(point, slack), { layers: ['hike-hit'] });
        if (new Set(inReach.map((f) => f.properties.i)).size > 1) {
            for (const r of [0, slack / 2]) {
                const nearer = map.queryRenderedFeatures(r ? around(point, r) : point, { layers: ['hike-hit'] });
                if (nearer.length) return pick(nearer);
            }
        }
        if (inReach.length) return pick(inReach);
    }
    // a country only when no dot or route is in reach
    return countryAt(point);
}

const isCountry = (hit) => hit.layer.id === 'countries-fill';
const countryName = (hit) => HIKED[hit.properties.iso_3166_1] || hit.properties.name_en;
// (closer in than map.js's COUNTRY_ZOOM, countryAt() finds no country at all)
const countryLive = (hit) => hit.properties.iso_3166_1 in HIKED;

function mapClicked(e) {
    const hit = topHit(e.point);
    if (!hit) return closePanel();

    if (hit.layer.id === 'hike-dots' && hit.properties.cluster) {
        // a merged dot: zoom in until every hike it stands for is in view, each with its whole route
        map.getSource('dots').getClusterLeaves(hit.properties.cluster_id, hit.properties.point_count, 0, (error, leaves) => {
            if (error || !leaves.length) return;
            closePanel();
            frame(leaves.map((leaf) => HIKES[leaf.properties.i].bbox), CLUSTER_ZOOM, false);
        });
    } else if (!isCountry(hit)) {
        showHike(hit.properties.i);
    } else if (countryLive(hit)) {
        showCountry(countryName(hit));
    } else {
        closePanel();
    }
}

// the pointer over the map: map.js calls this once per frame, however often the mouse reports a move
function pointerMoved(e) {
    // over a photo spot its own card is up: no label for the route or the country underneath
    if (e.originalEvent.target.closest('.photo-spot')) return clearHover();
    const hit = topHit(e.point);
    const live = Boolean(hit);   // far out, every country shows its name
    map.getCanvas().style.cursor = hit && (!isCountry(hit) || countryLive(hit)) ? 'pointer' : '';

    // over the open hike's route: the elevation profile follows along, unless the hike is playing (a
    // pointer passing over the route then leaves the playing dot where it is)
    const onOpen = hit && !isCountry(hit) && !hit.properties.cluster && hit.properties.i === openHike && hit.layer.id === 'hike-hit';
    if (moveCursor && openHike !== null && !playing) {
        if (onOpen) {
            const share = shareNear(HIKES[openHike], e.lngLat);
            showAt(share);
            if (playShare !== null) playShare = share;   // paused: playing goes on from here
        } else {
            showAt(playShare);   // back to the playback dot, or nothing
        }
    }

    if (!live) {
        clearHover();
    } else if (isCountry(hit)) {
        setHovered([countryFeature(hit.id)]);
        label('map_label', countryName(hit), e.lngLat, 12);
    } else if (hit.properties.cluster) {
        setHovered([{ source: 'dots', id: hit.id }]);
        label('map_label2', `${hit.properties.point_count} hikes`, hit.geometry.coordinates, 16);
    } else {
        const hike = HIKES[hit.properties.i];
        setHovered([{ source: 'hikes', id: hike.i }, { source: 'dots', id: hike.i }]);
        if (onOpen) hideLabel();
        else label('map_label2', `${hike.name} · ${km(hike.km)} km`, e.lngLat, 12);
    }
}



// ---------- year filter and stats ----------

const statsLine = document.getElementById('stats');

function drawStats() {
    const hikes = visibleHikes();
    const all = el('button', { title: 'List them' }, el('b', { textContent: hikes.length }), hikes.length === 1 ? ' hike' : ' hikes');
    all.addEventListener('click', showAll);
    const part = (value, text) => el('span', {}, ' · ', el('b', { textContent: value }), text);
    statsLine.replaceChildren(
        el('span', {}, all),
        part(number(Math.round(hikes.reduce((sum, h) => sum + h.km, 0))), ' km'),
        part(number(hikes.reduce((sum, h) => sum + h.up, 0)), ' m gain'),
        part(new Set(hikes.map((h) => h.country).filter(Boolean)).size, ' countries'),
    );
}
drawStats();

const yearBar = document.getElementById('years');
const years = [...new Set(HIKES.map((h) => h.year).filter(Boolean))].sort();
for (const year of [null, ...years]) {
    const chip = el('button', { className: 'chip', textContent: year || 'all years' });
    chip.setAttribute('aria-pressed', String(year === null));
    chip.addEventListener('click', () => {
        activeYear = year;
        yearBar.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
        applyYear();
        drawStats();
        layFoot();   // the line is a different length now
        tintFloating();
        if (tableOpen) showAll();
        else if (countryOpen) showCountry(countryOpen, false);
        // an open hike from another year would be left hanging without its line
        if (openHike !== null && year && HIKES[openHike].year !== year) closePanel();
    });
    yearBar.append(chip);
}


// ---------- play ----------

// One play / pause button: it plays the open hike back, or spins the globe when no hike is open. map.js
// draws it and spins the globe; these two say what it is and does while a hike is open.
function playState() {
    if (openHike === null) return null;
    return { on: playing, label: playing ? 'Pause the hike' : 'Play the hike along its route' };
}

function togglePlay() {
    if (openHike !== null) setPlaying(!playing);
    else setSpin(!spinning());
}


// ---------- 3D terrain ----------

// The ground is only 3D while the map is tilted (right-drag, two fingers, or the 3D button). Looking
// straight down there is no terrain at all, which is the fast way for Mapbox to draw a map, and it keeps
// the fit of a hike exact. Flying to a hike also happens over flat ground, with the terrain rising on
// landing.
//
// Rising takes two steps. The heights are loaded first, with the ground still as good as flat, and only
// then does it rise. Raised before its heights are in, Mapbox re-reads the zoom against the ground when
// they arrive and can leave the camera inside the mountain (a 5,000 m hike did exactly that).
let relief = 'off';     // 'off', 'loading' (heights on their way, ground still flat) or 'on'
let flying = false;     // frame() is flying to a hike: the ground stays flat until it lands
let riseFrame = 0;

function syncRelief() {
    if (!isReady()) return;
    if (map.getPitch() <= 1 || flying || map.getZoom() < RELIEF_ZOOM) {
        if (relief === 'off') return;
        relief = 'off';
        cancelAnimationFrame(riseFrame);
        map.setTerrain(null);
        return;
    }
    if (relief === 'off') {
        relief = 'loading';
        map.setTerrain({ source: 'dem-3d', exaggeration: FLAT });
    }
    if (relief === 'loading' && map.queryTerrainElevation(map.getCenter(), { exaggerated: false }) != null) {
        relief = 'on';
        const start = performance.now();
        const rise = (now) => {
            const t = Math.min((now - start) / RISE, 1);
            map.setTerrain({ source: 'dem-3d', exaggeration: Math.max(FLAT, RELIEF * t * (2 - t)) });   // easing out
            if (t < 1) riseFrame = requestAnimationFrame(rise);
        };
        riseFrame = requestAnimationFrame(rise);
    }
}
for (const event of ['pitch', 'zoom', 'moveend', 'idle']) map.on(event, syncRelief);
// the heights arrive a tile at a time: look again as they do
map.on('sourcedata', (e) => { if (relief === 'loading' && e.sourceId === 'dem-3d') syncRelief(); });

// the 3D button: tip the map over to see the terrain, or lay it flat and north-up again
const tiltButton = document.getElementById('tilt');
tiltButton.addEventListener('click', () => {
    const flat = map.getPitch() <= 1;
    map.easeTo({ pitch: flat ? TILT : 0, bearing: flat ? map.getBearing() : 0, duration: 900 });
});
map.on('pitch', () => {
    const tilted = map.getPitch() > 1;
    tiltButton.setAttribute('aria-pressed', String(tilted));
    tiltButton.setAttribute('aria-label', tilted ? 'Lay the map flat' : 'Tilt the map to see the terrain in 3D');
});

// ---------- footer ----------

// when the footer has little room (a small window, or a wide panel beside it) the year chips get their own row
const foot = document.querySelector('.map-foot');
const footPart = (selector) => foot.querySelector(selector);
function layFoot() {
    // side by side, the chips sit in the middle between two columns of equal width: the stats must fit in theirs on one line
    foot.classList.remove('wrapped');
    const room = foot.clientWidth - 2 * parseFloat(getComputedStyle(foot).paddingLeft);
    const side = Math.max(footPart('.stats').scrollWidth, footPart('.controls').offsetWidth);
    const chips = [...footPart('.years').children].reduce((sum, chip) => sum + chip.offsetWidth + 8, -8);
    foot.classList.toggle('stacked', room < chips + 2 * (side + 20));
    // only when even a row of their own (beside the buttons) is too short may the stats take two lines
    foot.classList.toggle('wrapped', room < footPart('.stats').scrollWidth + 20 + footPart('.controls').offsetWidth);
}
