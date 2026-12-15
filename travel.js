// Travel map: the current globe (same style, colours and spin), plus
//   - photos: the album's, plus map-only ones from jsons/map_photos.json. Each photo belongs to the dot of
//     a visited place, not to where it was taken (travel-data.js, built by build_travel_data.py). The map
//     shows every place as a dot; hovering one shows its first photos, clicking it opens all of them
//   - a panel that opens when you click a place or a visited country; a photo in it opens large, over
//     the page, and steps through the others from there
// The globe, the panel, the large photo, the hover plumbing, the spin and the floating header are map.js's,
// shared with the hiking map; this file is what only the travel map has.

const T = window.TRAVEL;
const PHOTOS = T.photos;
const VISITED = T.countries;   // ISO code -> name, of the countries visited
// Hong Kong and Macau have shapes of their own in Mapbox's country boundaries. Here they are part of
// China: coloured in, lit up, named and opened with it (their places are China's already), and never
// counted as countries of their own.
const PART_OF = { HK: 'CN', MO: 'CN' };
const visitedCode = (iso) => (iso in VISITED ? iso : PART_OF[iso] in VISITED ? PART_OF[iso] : null);
// the shapes coloured in as one visited country: its own and those of the parts that go with it
const shapesOf = (code) => [code, ...Object.keys(PART_OF).filter((part) => PART_OF[part] === code)];

const {
    map, isReady, countryFeature, countryAt, cameraPadding, openPanel, closePanel, thumbGrid,
    reach, setHovered, label, card, clearHover,
} = createMap({
    center: [0, 20],
    maxZoom: 9,
    maxPitch: 0,   // always seen from straight above: a right-drag turns the globe but never tilts it
    land: Object.keys(VISITED).flatMap(shapesOf),
    floating: '.wordmark, .site-nav a, .icons a, #stats > span:not(.tip), .controls button',
    popupMaxWidth: 'none',
    layers: addLayers,
    ready: mapReady,
    click: mapClicked,
    hover,
    hoverEnded,
    panelClosed: () => select(null),
});

const NAMES_ZOOM = 7.5;   // each place's name fades in beside its dot from this zoom, fully there half a level later (the map stops at maxZoom, 9)

let places = [];          // features of Places_Visited.geojson
let placeById = new Map();
// asked for straight away, so it arrives while the map itself is still loading
const placesLoading = fetch('jsons/Places_Visited.geojson').then((r) => r.json());


// ---------- small helpers ----------

function monthYear(photo) {
    if (!photo.date) return photo.year ? String(photo.year) : '';
    return new Date(photo.date + 'T00:00').toLocaleDateString('en', { month: 'long', year: 'numeric' });
}

// the photos of each place, the album's first
const photosOf = new Map();
for (const p of PHOTOS) {
    if (p.place === null || p.place === undefined) continue;
    if (!photosOf.has(p.place)) photosOf.set(p.place, []);
    photosOf.get(p.place).push(p.i);
}


// ---------- map layers ----------

// the travel map's own layers, over the countries map.js has drawn
async function addLayers() {
    const placesData = await placesLoading;
    places = placesData.features;
    placeById = new Map(places.map((f) => [f.id, f]));
    for (const f of places) f.properties.n = (photosOf.get(f.id) || []).length;   // photos from there

    map.addSource('places_source', { type: 'geojson', data: placesData });
    const grown = ['all', ['boolean', ['feature-state', 'hover'], false], ['!=', ['get', 'Lived'], 1]];
    const FAR_GREY = '#736854';   // a dot seen from far out: the grey-brown, rimless dot of the original travel map
    const FAR = 3;    // up to this zoom the dots are grey and rimless...
    const NEAR = 5;   // ...and from this zoom they are the full dot
    map.addLayer({
        id: 'places_point',
        type: 'circle',
        source: 'places_source',
        // Every place is the same dark dot with a white rim, whether it has photos or not; the one under
        // the pointer is the same dot, larger (a place I lived in enlarges its star instead).
        // From far out the dots crowd each other: there they are smaller, a solid grey (not see-through)
        // and have no rim, and they come into the full dot between FAR and NEAR, as they spread apart.
        // The hovered one is always full.
        paint: {
            'circle-color': ['interpolate', ['linear'], ['zoom'], FAR, ['case', grown, '#29292f', FAR_GREY], NEAR, '#29292f'],
            // with the whole globe in view (zoom 2 and further out) they are a little smaller still
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, ['case', grown, 4, 1.6], FAR, ['case', grown, 4, 2], NEAR, ['case', grown, 4, 2.3]],
            'circle-stroke-color': '#fff',
            'circle-stroke-width': ['case', grown, 1.3, 0.9],
            'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], FAR, ['case', grown, 1, 0], NEAR, 1],
        },
    });
    map.addLayer({
        id: 'places_visited',   // invisible larger dot: an easier hover / click target
        type: 'circle',
        source: 'places_source',
        paint: { 'circle-radius': 8, 'circle-opacity': 0 },
    });
    map.addLayer({
        id: 'places_lived',
        type: 'symbol',
        source: 'places_source',
        filter: ['==', ['get', 'Lived'], 1],
        layout: { 'text-field': '✦', 'text-size': 12 },
        paint: { 'text-color': '#fff', 'text-halo-color': '#000', 'text-halo-width': 0.5 },
    });
    map.addLayer({
        id: 'places_lived_hover',   // the star of the lived place under the pointer, drawn larger
        type: 'symbol',
        source: 'places_source',
        filter: NO_PLACE,
        layout: { 'text-field': '✦', 'text-size': 21, 'text-allow-overlap': true, 'text-ignore-placement': true },
        paint: { 'text-color': '#fff', 'text-halo-color': '#000', 'text-halo-width': 0.6 },
    });

    // the place that is open in the panel: its small brown dot becomes a dark one
    map.addSource('selected', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
        id: 'selected-dot',
        type: 'circle',
        source: 'selected',
        paint: {
            'circle-radius': 5,
            'circle-color': '#29292f',
            'circle-stroke-color': '#fff',
            'circle-stroke-width': 1.5,
        },
    });

    // close in, every place is named beside its dot; where names would run into each other, some wait until
    // they have room. A place with photos gets its name before one without.
    map.addLayer({
        id: 'places_names',
        type: 'symbol',
        source: 'places_source',
        minzoom: NAMES_ZOOM,
        layout: {
            'text-field': ['get', 'PlaceName'],
            'text-font': ['Open Sans Semibold', 'Arial Unicode MS Regular'],
            'text-size': 12,
            'text-variable-anchor': ['top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
            'text-radial-offset': 0.75,
            'text-justify': 'auto',
            'symbol-sort-key': ['-', 0, ['get', 'n']],
        },
        paint: {
            'text-color': '#29292f',
            'text-halo-color': 'rgba(255, 255, 255, 0.85)',
            'text-halo-width': 1.2,
            'text-opacity': ['interpolate', ['linear'], ['zoom'], NAMES_ZOOM, 0, NAMES_ZOOM + 0.5, 1],
        },
    }, 'places_lived');   // under the stars, so a name makes way for a star and never hides it

    // Names keep clear of each other by themselves but know nothing of the dots, which are circles. An empty
    // picture on every dot, placed before the names, keeps them off it.
    const DOT_BOX = 10;   // px
    map.addImage('dot-box', { width: DOT_BOX, height: DOT_BOX, data: new Uint8Array(DOT_BOX * DOT_BOX * 4) });
    map.addLayer({
        id: 'places_names_keepout',
        type: 'symbol',
        source: 'places_source',
        minzoom: NAMES_ZOOM,
        layout: { 'icon-image': 'dot-box', 'icon-allow-overlap': true, 'icon-padding': 0 },
    }, 'places_lived');

    // the places lived in, named while the "lived" count is hovered or pinned
    map.addSource('journey', { type: 'geojson', data: journeyData() });
    map.addLayer({
        id: 'journey-stops',   // "Waterloo"
        type: 'symbol',
        source: 'journey',
        layout: {
            visibility: 'none',
            'text-field': ['get', 'label'],
            'text-font': ['Open Sans Semibold', 'Arial Unicode MS Regular'],
            'text-size': 12,
            'text-anchor': 'top',
            'text-offset': [0, 0.8],
            'symbol-sort-key': ['get', 'order'],
        },
        paint: { 'text-color': '#29292f', 'text-halo-color': '#fff', 'text-halo-width': 1.2 },
    });

}

function mapReady() {
    showJourney(pinned === 'lived' || livedHovered());
}


// ---------- panel ----------

// The panel itself, and the map sliding aside for it, are map.js's: openPanel, closePanel, and
// cameraPadding, which says what the open panel covers of the map.

// Glide the camera to something. It takes as long, on the same curve, as the panel, the header, the
// footer and the map take to slide when the panel opens (--slide in map.css; Mapbox's default easing
// is CSS "ease"), so the glide and the slide read as one movement.
function moveTo(camera) {
    map.easeTo({ ...camera, duration: 1400 });
}

function select(place) {
    if (!isReady()) return;
    map.getSource('selected').setData({
        type: 'FeatureCollection',
        features: place ? [{ type: 'Feature', properties: { Lived: place.properties.Lived }, geometry: place.geometry }] : [],
    });
}

function flyTo(coordinates, minZoom) {
    moveTo({ center: coordinates, zoom: Math.max(map.getZoom(), minZoom) });
}

// The radius in px of Mapbox's globe at a zoom, for a view centred on a latitude (measured against the map
// itself). Up to zoom 3 the globe is one size wherever it is centred: the size a flat map has at 45 degrees.
// From zoom 5 it is the flat map's size at the centre's own latitude, and in between Mapbox blends the two.
// In a window under 1024 px the blend starts that much lower.
function globeRadius(zoom, lat) {
    const box = map.getContainer();
    const lower = Math.log2(Math.min(1024, Math.max(box.clientWidth, box.clientHeight)) / 1024);
    const t = Math.min(Math.max((zoom - 3 - lower) / 2, 0), 1);
    const at45 = Math.SQRT2;
    const here = 1 / Math.cos(lat * Math.PI / 180);
    return (512 * 2 ** zoom / (2 * Math.PI)) * (at45 + (here - at45) * t * t * (3 - 2 * t));
}

// The centre and zoom that show a set of points in the part of the map the padding leaves free. Worked
// out on the globe as Mapbox draws it, because fitBounds measures on the flat map and lets a wide country
// run under the panel: each point is placed where the camera sees it, from 1.5 window heights above the
// middle of the view, so the far side of a large country is drawn in a little, as on screen.
function frame(points, padding, maxZoom = 7) {
    const rad = Math.PI / 180;
    // longitudes counted from the points' mean direction, so a country across the date line stays in one piece
    const ref = Math.atan2(
        points.reduce((sum, p) => sum + Math.sin(p[0] * rad), 0),
        points.reduce((sum, p) => sum + Math.cos(p[0] * rad), 0),
    ) / rad;
    const lngs = points.map((p) => ref + ((p[0] - ref + 540) % 360) - 180);
    const lats = points.map((p) => p[1]);
    const lng0 = (Math.min(...lngs) + Math.max(...lngs)) / 2;
    const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;

    // each point on a globe of radius 1 seen from above the middle: to the side, up, and how far behind the middle
    const seen = points.map((p, k) => {
        const across = (lngs[k] - lng0) * rad;
        const lat = lats[k] * rad;
        return {
            x: Math.cos(lat) * Math.sin(across),
            y: Math.cos(lat0 * rad) * Math.sin(lat) - Math.sin(lat0 * rad) * Math.cos(lat) * Math.cos(across),
            behind: 1 - Math.sin(lat0 * rad) * Math.sin(lat) - Math.cos(lat0 * rad) * Math.cos(lat) * Math.cos(across),
        };
    });

    // the room the points get: what the padding leaves, less a margin clear of the header and the footer
    const box = map.getContainer();
    const marginX = narrow.matches ? 30 : 80;
    const marginY = narrow.matches ? 25 : 140;
    const width = Math.max(box.clientWidth - padding.left - padding.right - 2 * marginX, 60);
    const height = Math.max(box.clientHeight - padding.top - padding.bottom - 2 * marginY, 60);
    const eye = 1.5 * box.clientHeight;   // px from the camera to the middle of the view
    const fits = (zoom) => {
        const radius = globeRadius(zoom, lat0);
        return seen.every((p) => {
            const scale = radius * eye / (eye + radius * p.behind);
            return Math.abs(p.x) * scale <= width / 2 && Math.abs(p.y) * scale <= height / 2;
        });
    };

    // the closest zoom at which they all fit, between the widest view and maxZoom
    let low = 1.2;
    let high = maxZoom;
    if (fits(high)) low = high;
    else for (let step = 0; step < 20; step++) {
        const middle = (low + high) / 2;
        if (fits(middle)) low = middle; else high = middle;
    }
    return { center: [lng0, lat0], zoom: low };
}

// a photo as map.js's grid of thumbnails and its large viewer take it
function shot(photo) {
    return {
        src: `${photo.src}`,
        thumb: `${photo.thumb}`,
        title: photo.title,
        meta: monthYear(photo),
    };
}

function countryButton(name, label = name) {
    const button = el('button', { className: 'textlink', textContent: label });
    button.addEventListener('click', () => showCountry(name));
    return button;
}

function showCountry(name, clicked) {
    const photos = PHOTOS.filter((p) => p.country === name);
    const inCountry = places
        .filter((f) => T.placeCountry[f.id] === name)
        .sort((a, b) => a.properties.PlaceName.localeCompare(b.properties.PlaceName));

    const placeList = el('div', { className: 'place-list' });
    for (const f of inCountry) {
        const button = el('button', {
            className: 'textlink',
            textContent: f.properties.PlaceName + (f.properties.Lived === 1 ? ' ✦' : ''),
        });
        button.addEventListener('click', () => showPlace(f.id));
        placeList.append(button);
    }

    openPanel(
        el('h2', { className: 'panel-title', textContent: name }),
        el('p', { className: 'panel-meta', textContent: [
            plural(inCountry.length, 'place'),
            plural(photos.length, 'photo'),
        ].join(' · ') }),
        ...(photos.length ? [thumbGrid(photos.map(shot))] : []),
        ...(inCountry.length ? [el('h3', { textContent: 'places' }), placeList] : []),
    );
    select(null);

    // frame the whole country in what the panel leaves free: the points around it from the data (which leave
    // out a small far-off part, like Alaska) with everything known in it, so a place out there is in view
    // too. A country with no outline falls back to where the click landed.
    const points = [
        ...(T.outlines[name] || []),
        ...inCountry.map((f) => f.geometry.coordinates),
        ...photos.map((p) => [p.lng, p.lat]),
    ];
    if (points.length > 1) moveTo(frame(points, cameraPadding(true), map.getMaxZoom()));
    else if (points.length === 1 || clicked) flyTo(points[0] || clicked, 3.5);
}

function showPlace(id) {
    const place = places.find((f) => f.id === id);
    if (!place) return;
    const here = place.geometry.coordinates;
    const country = T.placeCountry[id];
    const nearby = PHOTOS.filter((p) => p.place === id);

    openPanel(
        el('p', { className: 'panel-kicker' }, country ? countryButton(country) : ''),
        el('h2', { className: 'panel-title', textContent: place.properties.PlaceName }),
        el('p', { className: 'panel-meta', textContent: [
            place.properties.Lived === 1 ? '✦ lived here' : '',
            nearby.length ? plural(nearby.length, 'photo') : 'no photos from here yet',
        ].filter(Boolean).join(' · ') }),
        ...(nearby.length ? [thumbGrid(nearby.map(shot))] : []),
    );
    select(place);
    flyTo(here, 4.5);
}

// ---------- clicking and hovering the map ----------

// How near the pointer has to be to a dot to count is map.js's reach(), more for a finger than for a
// mouse. The nearest dot within reach wins, so the reach can be generous without picking the wrong dot
// where they crowd. A place's name counts as its dot, unless the pointer is right on another dot.
const ON_DOT = 6;   // px

// what is under the pointer: the nearest place within reach or the one whose name it is on, or else the country
function topHit(point) {
    const within = reach();
    const box = [[point.x - within, point.y - within], [point.x + within, point.y + within]];
    let nearest = null;
    let distance = within;
    for (const f of map.queryRenderedFeatures(box, { layers: ['places_visited'] })) {
        const at = map.project(placeById.get(f.id).geometry.coordinates);
        const d = Math.hypot(at.x - point.x, at.y - point.y);
        if (d <= distance) { nearest = f; distance = d; }
    }
    if (!nearest || distance > ON_DOT) {
        const [named] = map.queryRenderedFeatures(point, { layers: ['places_names'] });
        if (named) return { id: named.id, layer: { id: 'places_visited' } };
    }
    return nearest || countryAt(point);
}

function mapClicked(e) {
    const hit = topHit(e.point);
    if (!hit) return closePanel();

    if (hit.layer.id === 'places_visited') {
        showPlace(hit.id);
    } else if (visitedCode(hit.properties.iso_3166_1)) {
        showCountry(VISITED[visitedCode(hit.properties.iso_3166_1)], e.lngLat.toArray());
    } else {
        closePanel();
    }
}

const PEEK = 4;   // photos shown when a place is hovered

// A small photo that is fetched only now that it is on show, and fades in once it has arrived. Nothing
// about the photos is downloaded with the page: a tile is about 8 kB (build_travel_data.py makes them).
function tileImage(i) {
    const img = el('img', { alt: '', decoding: 'async' });
    img.addEventListener('load', () => img.classList.add('in'), { once: true });
    img.src = `${PHOTOS[i].thumb}`;
    if (img.complete && img.naturalWidth) img.classList.add('in');   // seen before: no fade
    return img;
}

// what hovering a place shows: its name, a line about it and, if there are any, its first photos
function placePeek(place) {
    const { PlaceName, Country, Lived } = place.properties;
    const photos = photosOf.get(place.id) || [];
    const about = [Country, Lived === 1 ? '✦ lived here' : '', photos.length ? plural(photos.length, 'photo') : ''];
    const card = el('div', { className: 'peek' },
        el('span', { className: 'peek-name', textContent: PlaceName }),
        el('span', { className: 'peek-meta', textContent: about.filter(Boolean).join(' · ') }));
    if (!photos.length) return card;

    const row = el('div', { className: 'peek-photos' });
    photos.slice(0, PEEK).forEach((i, k) => {
        const tile = el('span', { className: 'peek-photo' }, tileImage(i));
        // the last one says how many more there are
        if (k === PEEK - 1 && photos.length > PEEK) {
            tile.append(el('span', { className: 'peek-more', textContent: `+${photos.length - PEEK}` }));
        }
        row.append(tile);
    });
    card.append(row);
    return card;
}

// A place I lived in answers the pointer: its star is larger while it is hovered.
const NO_PLACE = ['==', ['id'], -1];
let livedHover = null;   // id of the lived place whose star is enlarged

function setLivedHover(place) {
    const id = place && place.properties.Lived === 1 ? place.id : null;
    if (id === livedHover) return;
    livedHover = id;
    map.setFilter('places_lived_hover', id === null ? NO_PLACE : ['==', ['id'], id]);
}

// whatever the pointer lit has been put out (map.js has cleared the highlight and the card)
function hoverEnded() {
    setLivedHover(null);
}

// the pointer over the map: map.js calls this once per frame, however often the mouse reports a move
function hover(e) {
    const hit = topHit(e.point);
    // a hand only over what a click opens: a place, or a country that was visited
    const opens = hit && (hit.layer.id === 'places_visited' || visitedCode(hit.properties.iso_3166_1));
    map.getCanvas().style.cursor = opens ? 'pointer' : '';
    if (!hit) {
        clearHover();
    } else if (hit.layer.id === 'places_visited') {
        setHovered([{ source: 'places_source', id: hit.id }]);
        const place = placeById.get(hit.id);
        setLivedHover(place);
        // the card stays on the dot instead of following the pointer, and is built once per visit
        card(hit.id, place.geometry.coordinates, () => placePeek(place), 12);
    } else {
        setLivedHover(null);
        // a visited country lights up whole, with the parts that open it (China with Hong Kong and Macau)
        const code = visitedCode(hit.properties.iso_3166_1);
        setHovered((code ? shapesOf(code) : [hit.id]).map(countryFeature));
        // a country's name follows the pointer (China's over Hong Kong and Macau)
        label('map_label', VISITED[code] || hit.properties.name_en, e.lngLat, 12);
    }
}


// ---------- stats ----------

// where I have lived, each place once, in the order I first moved there (going back home to Mississauga
// or back to Waterloo between them is left out). Hovering the "lived" count spells it out and leaves only these places
// on the map, each with its name.
const JOURNEY = ['Toronto', 'Mississauga', 'Waterloo', 'Lausanne', 'Singapore', 'Zurich', 'Boston'];
const JOURNEY_DOTS = { Boston: 'Cambridge' };   // where a stop's dot goes by another name

// one labelled point per place
function journeyData() {
    const dot = (name) => places.find((f) => f.properties.Lived === 1 && f.properties.PlaceName === (JOURNEY_DOTS[name] || name));
    const features = [];
    JOURNEY.forEach((name, k) => {
        const place = dot(name);
        if (!place) return;
        features.push({
            type: 'Feature',
            properties: { order: k, label: name },
            geometry: { type: 'Point', coordinates: place.geometry.coordinates },
        });
    });
    return { type: 'FeatureCollection', features };
}

function showJourney(on) {
    if (!isReady()) return;
    const only = on ? ['==', ['get', 'Lived'], 1] : null;
    map.setFilter('places_point', only);
    map.setFilter('places_visited', only);
    map.setFilter('selected-dot', only);   // the open place's dot too, unless I lived there
    map.setLayoutProperty('journey-stops', 'visibility', on ? 'visible' : 'none');
    map.setLayoutProperty('places_names', 'visibility', on ? 'none' : 'visible');   // the journey has its own names
    map.setLayoutProperty('places_lived', 'text-allow-overlap', on);   // each ✦ stays, just above its label
}

// Two of the counts say more when hovered: "countries" lists them and "lived" spells out the journey.
// A click (or a tap, on a phone) keeps one of the two open until it is clicked again.
const s = T.stats;
const canHover = window.matchMedia('(hover: hover)');   // on a phone a tap leaves :hover behind
let pinned = null;   // 'countries', 'lived', or neither

function statWithTip(key, html, kicker, text) {
    const stat = el('span', { className: 'has-tip', tabIndex: 0, innerHTML: html });
    const tip = el('span', { className: 'tip', id: `tip-${key}` }, el('span', { className: 'tip-kicker', textContent: kicker }), text);
    tip.setAttribute('role', 'tooltip');
    stat.dataset.key = key;
    stat.setAttribute('role', 'button');
    stat.setAttribute('aria-pressed', 'false');
    stat.setAttribute('aria-describedby', tip.id);
    const toggle = () => pin(pinned === key ? null : key);
    stat.addEventListener('click', toggle);
    stat.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    // the two open in the same spot: hovering one closes the other
    stat.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && pinned && pinned !== key) pin(null); });
    return [stat, tip];
}

function pin(key) {
    pinned = key;
    for (const stat of document.querySelectorAll('#stats .has-tip')) stat.setAttribute('aria-pressed', String(stat.dataset.key === pinned));
    showJourney(pinned === 'lived' || livedHovered());
}

const nowrap = (name) => name.replace(/ /g, '\u00a0');
const [countriesStat, countriesTip] = statWithTip('countries', `<b>${s.countries}</b> countries`, 'countries visited',
    Object.values(VISITED).sort((a, b) => a.localeCompare(b)).map(nowrap).join('\u00a0· '));
const [lived, journey] = statWithTip('lived', `✦ <b>${s.lived}</b> lived`, 'my journey', JOURNEY.join('\u00a0→ '));
function livedHovered() { return canHover.matches && lived.matches(':hover'); }
lived.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') showJourney(true); });
lived.addEventListener('pointerleave', () => showJourney(pinned === 'lived'));

document.getElementById('stats').append(
    countriesStat,
    countriesTip,
    el('span', { innerHTML: ` · <b>${s.places}</b> places` }),
    el('span', { textContent: ' · ' }),
    lived,
    journey,
    el('span', { innerHTML: ` · <b>${s.photos}</b> photos` }),
);
