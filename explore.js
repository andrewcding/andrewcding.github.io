// The travel map and the hiking map as two modes of one map. travel.html and hiking.html are the same page,
// each opening on its own map; "travel" and "hiking" in the menu swap between the two, the camera staying
// where it is, and the address follows.
//
// travel.js and hiking.js know nothing of each other or of this. Each asks createMap() for a map and gets
// this page's one map; what that map then reports (a click, a hover, the panel closing...) goes to whichever
// of the two is showing. Swapping hides one's layers and footer and shows the other's. The page loads its
// own map's data and script; the other's follow once it is up, so that opening the page costs no more than
// one map. (They load as modules, so that what they both define, like showCountry(), does not collide.)

const NAMES = ['travel', 'hiking'];
const NORTH_UP_ZOOM = 9;                       // zoomed out past this, the map turns north-up and flat: see "north up again"

const modes = {};                              // name -> the settings its script gave createMap()
const layersOf = { travel: [], hiking: [] };   // name -> [{ id, visibility }], as it was when last showing
const first = document.body.dataset.mode;      // the map the page opens on, and whose script it loads itself
const second = NAMES.find((name) => name !== first);
const inPlace = {};                            // name -> its layers are on the map
let showing = first;
let view = null;                               // the hiking map's zoom, tilt and heading when it was left...
let turning = false;                           // ...while the map is on its way to or from there
let rest = null;                               // where the travel map came to rest after a swap
let wanted = null;                             // the mode asked for while the map was still loading

// which map the address asks for: /travel or /hiking
function modeInAddress() {
    const page = location.pathname.split('/').pop().replace(/\.html$/, '');
    return NAMES.find((name) => name === page) || null;
}

const now = () => modes[showing] || {};       // ({}: its script has not run yet)
// the countries a map colours in: as its script gives them (travel's adds Hong Kong and Macau to China),
// or, before its script has run, the ones in its data
const land = (name) => (modes[name] ? modes[name].land : Object.keys((name === 'travel' ? window.TRAVEL : window.HIKING).countries));


// ---------- the one map ----------

// by then the page's own map script has run (scripts that wait for the page all run before this event)
const pageLoaded = new Promise((done) => document.addEventListener('DOMContentLoaded', done, { once: true }));

const settings = {
    center: showing === 'travel' ? [0, 20] : [100, 45],   // where each starts on its own page
    maxZoom: 15,
    maxPitch: 75,
    land: land(showing),
    popupMaxWidth: 'none',
    layers: addLayers,
    ready() {
        // Travel's own zoom limit applies only once the first frame is drawn. Mapbox decides how fine the
        // 3D ground can ever be drawn in that frame, from the zoom limit the map has then, and keeps it:
        // drawn with travel's 9, the hiking map's 3D mountains would stay as coarse as at zoom 9.
        map.once('render', limitZoom);
        drawCountries();   // as the page's map script has them, now that it has run
        if (modes[first].ready) modes[first].ready();
        // the other map once this one is drawn with all its tiles, or after a moment if that takes long
        const drawn = () => { if (map.loaded()) { map.off('render', drawn); loadSecond(); } };
        map.on('render', drawn);
        setTimeout(() => { map.off('render', drawn); loadSecond(); }, 3000);
        if (wanted) swapTo(wanted);
    },
    get floating() { return now().floating || '.wordmark'; },
};
// the rest is the showing script's own, looked up each time: what it did not give is not there either
for (const name of ['click', 'hover', 'hoverEnded', 'panelFilled', 'panelClosed', 'layFoot', 'playState', 'togglePlay']) {
    Object.defineProperty(settings, name, { get: () => now()[name] });
}
const shared = createMap(settings);
const { map } = shared;

// travel.js frames a country no closer than its own map goes, which is not as close as this one does
map.getMaxZoom = () => now().maxZoom;

// what each map script gets from createMap(): the one map, which is ready for it once its own layers are on it
let loading = first;   // the script about to ask
window.createMap = (settings) => {
    const name = loading;
    modes[name] = settings;
    if (name === first) {
        mountFoot(name);   // the script is about to fill in its own footer
    } else {
        // it fills in its footer as it runs, while the other map's footer stays up: its own goes, out of
        // sight, where it finds it first
        footHolder.append(...footOf[name]);
        document.body.prepend(footHolder);
    }
    return { ...shared, isReady: () => shared.isReady() && Boolean(inPlace[name]) };
};
const footHolder = el('div', { hidden: true });

// the page's own map's layers, as the map is being made
async function addLayers() {
    await pageLoaded;
    await placeLayers(first);
}

async function placeLayers(name) {
    const before = new Set(map.getStyle().layers.map((layer) => layer.id));
    await modes[name].layers(map);
    layersOf[name] = map.getStyle().layers
        .filter((layer) => !before.has(layer.id))
        .map(({ id }) => ({ id, visibility: 'visible' }));
    inPlace[name] = true;
}

// The other map: its data, then its script, then its layers, hidden. Both scripts add all their layers at
// once (travel.js after its places have arrived), so none of them is ever drawn before it is hidden.
let secondLoading = null;
function loadSecond() {
    if (!secondLoading) {
        secondLoading = (async () => {
            await new Promise((done, failed) => {
                document.head.append(el('script', { src: `${second}-data.js`, onload: done, onerror: failed }));
            });
            loading = second;
            await import(`./${second}.js`);
            footHolder.remove();
            await placeLayers(second);
            if (modes[second].ready) modes[second].ready();
            hideLayers(second);
            if (wanted) swapTo(wanted);
        })().catch((error) => {
            secondLoading = null;   // asked for again by the next swap
            console.error(error);
        });
    }
    return secondLoading;
}


// ---------- swapping ----------

// a script shows and hides some of its layers itself, so each layer comes back as it was left
function hideLayers(name) {
    for (const layer of layersOf[name]) {
        layer.visibility = map.getLayoutProperty(layer.id, 'visibility') || 'visible';
        map.setLayoutProperty(layer.id, 'visibility', 'none');
    }
}

function showLayers(name) {
    for (const { id, visibility } of layersOf[name]) map.setLayoutProperty(id, 'visibility', visibility);
}

function drawCountries() {
    const color = map.getPaintProperty('countries-fill', 'fill-color');   // ['match', iso, [countries], visited, other]
    map.setPaintProperty('countries-fill', 'fill-color', color.map((part, k) => (k === 2 ? land(showing) : part)));
}

function swapTo(name) {
    wanted = null;
    if (name === showing) return;
    // a map not there yet shows as soon as it is
    if (!shared.isReady() || !inPlace[name]) {
        wanted = name;
        if (shared.isReady()) loadSecond();
        return;
    }
    // swapped again before it got there, the hiking map still has the view it was going back to
    if (name === 'travel' && !turning) view = { zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
    const unmoved = turning || (rest && isAt(rest));
    turning = false;
    map.stop();   // a flight to something in the mode that is being left
    shared.closePanel();
    shared.clearHover();
    hideLayers(showing);

    showing = name;
    showLayers(name);
    drawCountries();
    mountFoot(name);
    drawMenu();
    shared.drawPlayButton();
    shared.tintFloating();

    // The travel map is always seen from straight above and north-up, and goes no closer than on its own
    // page: the hiking map's view is laid flat, turned back and zoomed out to that for it. Back on the
    // hiking map, that view returns if the travel map was left where the swap put it.
    allowTurning(name === 'hiking');
    if (name === 'travel') {
        turnTo({ zoom: Math.min(map.getZoom(), modes.travel.maxZoom), pitch: 0, bearing: 0 });
    } else {
        map.setMaxPitch(modes.hiking.maxPitch);
        limitZoom();
        if (view && unmoved) turnTo(view);
    }
}

const isAt = (place) => Math.abs(map.getZoom() - place.zoom) < 0.01 && map.getCenter().distanceTo(place.center) < 1;

// each mode goes as close as on its own page
function limitZoom() {
    if (!shared.isReady()) return;
    const max = modes[showing].maxZoom;
    if (map.transform.maxZoom !== max) map.setMaxZoom(max);
}

function turnTo(to) {
    const landed = () => {
        turning = false;
        if (showing !== 'travel') return;
        map.setMaxPitch(0);   // and there it stays...
        limitZoom();          // ...and no closer than this
        rest = { center: map.getCenter(), zoom: map.getZoom() };
    };
    const there = Math.abs(map.getPitch() - to.pitch) < 0.5 && Math.abs(map.getBearing() - to.bearing) < 0.5
        && Math.abs(map.getZoom() - to.zoom) < 0.01;
    if (there) return landed();
    map.easeTo({ ...to, duration: 700 });
    turning = true;
    map.once('moveend', () => { if (turning) landed(); });
}

// The travel map cannot be turned or tilted at all: neither by a right-drag (or Ctrl-drag), nor by Shift
// and the arrow keys, nor by two fingers. On the hiking map two fingers do both, as a right-drag does:
// moved up or down together they tilt the map (which raises the 3D ground: hiking.js), twisted they turn it.
function allowTurning(on) {
    map.dragRotate[on ? 'enable' : 'disable']();
    map.keyboard[on ? 'enableRotation' : 'disableRotation']();
    map.touchPitch[on ? 'enable' : 'disable']();
    map.touchZoomRotate[on ? 'enableRotation' : 'disableRotation']();
}


// ---------- north up again ----------

// Turned or tilted to look at some mountains, the map would stay that way when zoomed back out to find
// the next hike. So once it has been zoomed out past NORTH_UP_ZOOM, as far as the travel map goes in, it
// turns back to north-up and seen from above. It waits for the zooming to end (turning the map in the
// middle would stop it), and for the next pause if it is interrupted. A map that is turned or tilted
// out there on purpose is left alone. (Not so the twist two fingers give the map while they pinch it
// out past NORTH_UP_ZOOM: that is part of the zooming out, and the map still turns back.)
let close = false;       // the map has been closer than NORTH_UP_ZOOM...
let righting = false;    // ...and is now further out, and still to be turned back
let zoomedOut = false;   // ...by the movement that is still going on
let pause = 0;

map.on('movestart', () => { zoomedOut = false; });
map.on('zoom', () => {
    const was = close;
    close = map.getZoom() >= NORTH_UP_ZOOM;
    if (close) righting = false;
    else if (was) righting = zoomedOut = true;
});
for (const event of ['rotatestart', 'pitchstart']) {
    map.on(event, (e) => { if (e.originalEvent && !zoomedOut) righting = false; });
}
map.on('moveend', () => {
    clearTimeout(pause);
    if (righting) pause = setTimeout(northUp, 100);
});

function northUp() {
    if (!righting || map.isMoving()) return;   // moving again: its end comes back here
    if (Math.abs(map.getBearing()) < 0.1 && map.getPitch() < 0.1) righting = false;
    else map.easeTo({ bearing: 0, pitch: 0, duration: 900 });
}


// ---------- the footer and the menu ----------

// each mode has its own stats, and the hiking map its year chips; the buttons are shared
const foot = document.querySelector('.map-foot');
const years = el('div', { className: 'years', id: 'years' });
years.setAttribute('role', 'group');
years.setAttribute('aria-label', 'Show hikes from');
const footOf = {
    travel: [el('p', { className: 'stats', id: 'stats' })],
    hiking: [el('p', { className: 'stats', id: 'stats' }), years],
};

function mountFoot(name) {
    for (const part of NAMES.flatMap((n) => footOf[n])) part.remove();
    foot.prepend(...footOf[name]);
    document.body.dataset.mode = name;   // travel.css and hiking.css go by this
    foot.classList.remove('stacked', 'wrapped');
    if (modes[name].layFoot && shared.isReady()) modes[name].layFoot();
}

// "travel" and "hiking" in the menu swap here, instead of leaving the page
const links = document.querySelectorAll('.site-nav [data-to]');

function drawMenu() {
    for (const link of links) {
        if (link.dataset.to === showing) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    }
    document.title = `${showing === 'travel' ? 'Travel' : 'Hiking'} map · Andrew Ding`;
}

for (const link of links) {
    link.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;   // asked for in a new tab or window
        e.preventDefault();
        if (link.dataset.to !== showing) history.pushState(null, '', link.getAttribute('href'));
        swapTo(link.dataset.to);
        if (e.detail) link.blur();   // clicked, not typed: the space bar is the play button's again
    });
}
// Back and Forward swap too, as they would go from one page to the other
window.addEventListener('popstate', () => swapTo(modeInAddress() || 'travel'));
drawMenu();
allowTurning(showing === 'hiking');
pageLoaded.then(() => { if (showing === 'travel') turnTo({ zoom: map.getZoom(), pitch: 0, bearing: 0 }); });
