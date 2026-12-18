// What the travel map and the hiking map share (map.css is the stylesheet that goes with it):
//   - the globe itself: the base map cut down to its land and water, the countries coloured in, the fog
//   - the side panel (a bottom sheet on a phone), and the map sliding aside to make room for it
//   - a photo opened large, with the others of its set to step through
//   - hovering: which pointer it is, one look-up per frame, the highlighted features, the label or card
//   - the zoom buttons, the spin, and the opening quarter-turn
//   - the header, stats and buttons turning dark where the globe is behind them
// Each page calls createMap() with its own settings and layers and keeps everything else to itself:
// travel.js the places and their photos, hiking.js the routes, the elevation profile and the 3D ground.
//
// This file is loaded before Mapbox's own script (see the pages' <head>), so the request for the base
// map's style below is on its way while that script is still downloading. Nothing at the top level may
// use mapboxgl; createMap() does, and by the time a page calls it everything is there.

const MAPBOX_TOKEN = 'pk.eyJ1IjoiYW5kd29vIiwiYSI6ImNrMjlnYnNkdTEwMHozaG5wamJvZHJyangifQ.6M4eeri_Ubmo7NedQT7NuQ';
const BASE_STYLE = 'andwoo/clfyuy060000701p957fa8iwz';
const BASE_LAYERS = ['land', 'water'];   // all these maps draw of the base style, which is a full street map

// The style, with every layer but those two taken out before the map ever sees it: no tile spends time
// on roads, land use or labels nobody sees, and their icons and fonts are never fetched. If that fails
// for any reason the map loads the style the usual way and createMap() hides the layers instead.
const baseStyle = fetch(`https://api.mapbox.com/styles/v1/${BASE_STYLE}?access_token=${MAPBOX_TOKEN}`)
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(response.status))))
    .then((style) => {
        style.layers = style.layers.filter((layer) => BASE_LAYERS.includes(layer.id));
        if (style.layers.length !== BASE_LAYERS.length) throw new Error('the base style has changed');
        delete style.sprite;   // icons: none of what is left uses any
        return style;
    })
    .catch(() => `mapbox://styles/${BASE_STYLE}`);

const narrow = window.matchMedia('(max-width: 700px)');   // a phone: the panel is a bottom sheet

// Two fingers zoom the map, never the page: map.css says so with touch-action. Safari also asks before it
// zooms a page, and is told no here as well, for the versions that do not go by touch-action.
document.addEventListener('gesturestart', (e) => e.preventDefault());


// ---------- small helpers ----------

function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;


// ---------- the map ----------

// settings:
//   center, maxZoom       where the globe starts, and how close it goes
//   maxPitch              how far the map can be tilted (0: never; left out: Mapbox's own limit)
//   land                  ISO codes of the countries to colour in
//   floating              selector of everything that floats over the map and turns dark over the globe
//   popupMaxWidth         of the hover label ('none': as wide as what is in it)
//   layers(map)           add the page's own sources and layers (may be async); the map is ready after it
//   ready()               called once it is
//   click(e), hover(e)    a click on the map; the pointer over it (at most once a frame, never for a finger)
//   hoverEnded()          whatever hover() lit has been put out
//   panelFilled()         the panel has its new content, and is about to open or already open
//   panelClosed()         the panel has closed
//   togglePlay()          what the play button does, if not spin the globe
//   playState()           { on, label } of the play button when it is not the globe's, or null
//   layFoot()             lay the footer out again: it has changed size
// It returns the map and the functions below that the pages use.
function createMap(settings) {
    const PANEL_WIDTH = 400;
    const FILLS_WINDOW = 5;     // from this zoom the globe covers the whole window (when not tilted)
    const HAZE = 15;            // px of pale sky just above the horizon of a tilted map
    const REACH = { mouse: 14, touch: 22 };   // px from a dot or a line that still count as on it
    const BASE_ZOOM = 5;        // below this zoom nothing of the base map is drawn, so none of it is downloaded
    const BASE_FADE = 0.5;      // zoom levels over which the base map's water and borders then come in

    mapboxgl.accessToken = MAPBOX_TOKEN;

    const map = new mapboxgl.Map({
        container: 'map',
        center: settings.center,
        zoom: narrow.matches ? 1.1 : 2,
        attributionControl: false,
        maxZoom: settings.maxZoom,
        minZoom: 0,
        ...(settings.maxPitch === undefined ? {} : { maxPitch: settings.maxPitch }),
        // Tiles that leave the screen are kept, more of them than Mapbox keeps by default: zooming back
        // out, or back to somewhere already seen, draws at once instead of fetching and preparing the
        // same tiles again. (A phone has less memory to spare and keeps Mapbox's own number.)
        ...(narrow.matches ? {} : { minTileCacheSize: 160 }),
    });
    baseStyle.then((style) => map.setStyle(style));

    // two fingers zoom the map; they tilt and turn it only where the page lets them (explore.js: the
    // hiking map does, the travel map keeps north up)
    map.touchPitch.disable();
    map.touchZoomRotate.disableRotation();

    let ready = false;

    map.on('style.load', async () => {
        map.setFog({
            color: 'rgb(186, 210, 235)',
            'high-color': '#29292f',
            'horizon-blend': 0.02,
            'space-color': '#29292f',
            'star-intensity': 0,
        });
        // (only when the style came whole: see baseStyle)
        for (const layer of map.getStyle().layers) {
            if (!BASE_LAYERS.includes(layer.id)) map.setLayoutProperty(layer.id, 'visibility', 'none');
        }

        // Countries, coloured where the page says. They come from Mapbox's own boundary tiles and sit
        // under the style's water, so from BASE_ZOOM coasts and lakes are the base map's exact ones, on
        // 3D ground too.
        // Disputed borders come in several versions, each listing the countries whose view it is ("CN,IN"...):
        // take the ones everybody shares plus the US view, which is what the base map draws too.
        const worldview = ['match', ['get', 'worldview'], ['all', 'US'], true, false];
        const sharedOrUS = ['any', ['==', ['get', 'worldview'], 'all'], ['in', 'US', ['get', 'worldview']]];
        const BORDER_WIDTH = ['interpolate', ['linear'], ['zoom'], 3, 0.5, 10, 0.8, 15, 1.2];
        map.addSource('countries_source', { type: 'vector', url: 'mapbox://mapbox.country-boundaries-v1', promoteId: 'iso_3166_1' });
        map.addLayer({
            id: 'countries-fill',
            type: 'fill',
            source: 'countries_source',
            'source-layer': 'country_boundaries',
            filter: sharedOrUS,
            paint: {
                'fill-color': ['match', ['get', 'iso_3166_1'], settings.land, '#d6c8ae', '#e6e6e6'],
                'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.6, 1],
            },
        }, 'water');
        map.addLayer({
            id: 'countries-border',   // land borders only: the coast is the edge of the water
            type: 'line',
            source: 'composite',
            'source-layer': 'admin',
            filter: ['all', ['==', ['get', 'admin_level'], 0], ['==', ['get', 'maritime'], 'false'], worldview],
            paint: { 'line-color': '#FFFFFF', 'line-width': BORDER_WIDTH },
        });

        // Zoomed out, nothing of the base map is drawn. Its tiles are a whole street map, of which the
        // water is a few percent, and at world scale they were most of what a view downloaded. Below
        // BASE_ZOOM the sea is the background and the land is the countries' own shapes, outlined (so the
        // coast gets the borders' white line); no layer of the base map's source is in its zoom range
        // there, so Mapbox does not ask for its tiles. From BASE_ZOOM the base map's water and borders
        // fade in over BASE_FADE, and with them the lakes and rivers too small to be cut out of the
        // countries' shapes.
        // The background is the sea at every zoom, not only below BASE_ZOOM: zooming in, the base map's
        // tiles take a moment to arrive, and until they do the ocean must not show as land. (The style's
        // own background is the colour of land; all it showed was land outside every country, which is
        // Antarctica's ice shelves.)
        const sea = map.getPaintProperty('water', 'fill-color');
        if (typeof sea === 'string') {
            const comingIn = (from, to) => ['interpolate', ['linear'], ['zoom'], BASE_ZOOM, from, BASE_ZOOM + BASE_FADE, to];
            map.setPaintProperty('land', 'background-color', sea);
            map.setPaintProperty('water', 'fill-opacity', comingIn(0, 1));
            map.setPaintProperty('countries-border', 'line-opacity', comingIn(0, 1));
            map.setLayerZoomRange('water', BASE_ZOOM, 24);
            map.setLayerZoomRange('countries-border', BASE_ZOOM, 24);
            map.addLayer({
                id: 'countries-outline',
                type: 'line',
                source: 'countries_source',
                'source-layer': 'country_boundaries',
                maxzoom: BASE_ZOOM + BASE_FADE,
                // not Antarctica: its shape ends in a straight edge at the bottom of the map, and a line
                // along that edge is what Mapbox would stretch over the pole, as a white disc
                filter: ['all', sharedOrUS, ['!=', ['get', 'iso_3166_1'], 'AQ']],
                // thinner than the base map's borders: here the coasts are outlined too, and a border
                // between two countries is drawn twice, once for each
                paint: {
                    'line-color': '#FFFFFF',
                    'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.3, BASE_ZOOM + BASE_FADE, 0.4],
                    'line-opacity': comingIn(1, 0),
                },
            }, 'countries-border');
        }

        await settings.layers(map);
        ready = true;
        if (settings.ready) settings.ready();
    });

    // a country as a feature whose state can be set (see setHovered)
    const countryFeature = (id) => ({ source: 'countries_source', sourceLayer: 'country_boundaries', id });
    // Closer in than COUNTRY_ZOOM a country fills the window and the places in it are what one is looking
    // at: countries stop answering the pointer there, on both maps (a page may pass its own countryZoom).
    const COUNTRY_ZOOM = settings.countryZoom === undefined ? 7 : settings.countryZoom;
    const countryAt = (point) => (map.getZoom() >= COUNTRY_ZOOM
        ? null
        : map.queryRenderedFeatures(point, { layers: ['countries-fill'] })[0] || null);
    // a click can fly the map closer while the pointer stays put: drop the country it was over
    map.on('zoom', () => {
        if (map.getZoom() >= COUNTRY_ZOOM && hovered.some((f) => f.source === 'countries_source')) clearHover();
    });


    // ---------- panel ----------

    const panel = document.getElementById('panel');
    const panelBody = document.getElementById('panel-body');
    const header = document.querySelector('.site-header');
    let panelWidth = PANEL_WIDTH;
    const panelOpen = () => panel.classList.contains('open');

    // What the open panel covers of the map. On a phone the panel is a bottom sheet: the map keeps clear
    // of it, as tall as it really is, and of the header. Held sideways there may not be room for both:
    // then only the sheet counts, and never so much that no map is left.
    function cameraPadding(open = panelOpen()) {
        if (!open) return { top: 0, right: 0, bottom: 0, left: 0 };
        if (!narrow.matches) return { top: 0, right: Math.min(panelWidth, window.innerWidth), bottom: 0, left: 0 };
        const room = window.innerHeight;
        let top = header.offsetHeight;
        const bottom = Math.min(panel.offsetHeight, room - 120);
        if (top + bottom > room - 120) top = 0;
        return { top, right: 0, bottom: Math.max(bottom, 0), left: 0 };
    }

    // While the panel is open the whole map is slid aside by half of what the panel covers, so the middle
    // of the map is the middle of what is still visible. It is a CSS transform on #map (map.css) with the
    // timing of the panel, the header and the footer, so the four move as one piece; the strip it bares
    // is under the panel. The camera itself never carries padding for the panel.
    // (A finger sliding the bottom sheet down, see below, takes the map along: `pull` is how far down it is.)
    let pull = null;
    function shiftMap() {
        const covered = cameraPadding();
        const box = map.getContainer();
        const up = pull && pull.taken ? Math.max(1 - pull.down / panel.offsetHeight, 0) : 1;   // the share of the sheet still up
        box.style.setProperty('--shift-x', `${(covered.left - covered.right) / 2}px`);
        box.style.setProperty('--shift-y', `${up * (covered.top - covered.bottom) / 2}px`);
    }
    window.addEventListener('resize', shiftMap);
    new ResizeObserver(shiftMap).observe(panel);   // a bottom sheet that changes height

    // map.css sizes the panel, and the gap the header and the footer leave for it, from this
    function setPanelWidth(width) {
        panelWidth = width;
        document.body.style.setProperty('--panel-w', `${width}px`);
        shiftMap();
    }

    // body.panel-open slides the header and the footer out from under the panel (map.css)
    function openPanel(...content) {
        if (panelWidth !== PANEL_WIDTH) setPanelWidth(PANEL_WIDTH);   // a page widens it after opening it
        // open from here on: what follows may measure the page, and the slide starts from how it is then
        panel.classList.add('open');
        document.body.classList.add('panel-open');
        panelBody.replaceChildren(...content);
        if (settings.panelFilled) settings.panelFilled();   // before the map is shifted: it keeps clear of the sheet as tall as it now is
        panel.scrollTop = 0;
        shiftMap();
        setSpin(false);
    }

    function closePanel() {
        if (!panelOpen()) return;
        panel.classList.remove('open');
        document.body.classList.remove('panel-open');
        shiftMap();
        if (settings.panelClosed) settings.panelClosed();
    }

    document.getElementById('panel-close').addEventListener('click', closePanel);

    // A phone: the bottom sheet also closes by sliding it down with a finger. The slide is the sheet's
    // when it starts where there is nothing above to scroll back to and goes down; from anywhere else
    // the finger scrolls what is in the sheet, as ever. The sheet then follows the finger, and the map
    // with it (shiftMap). Let go, it closes if it was slid far enough down or flicked, and goes back up
    // if not. (map.css: body.sheet-pull stops the slides' own timing, body.sheet-drop makes the rest quick.)
    const PULL_CLOSES = 0.3;   // slid down by this share of its height, the sheet closes
    const FLICK = 0.45;        // px per ms: flicked down this fast it closes from less far
    let dropped = 0;

    panel.addEventListener('touchstart', (e) => {
        if (pull && pull.taken) return;   // a second finger: the first one has the sheet
        pull = null;
        if (!narrow.matches || !panelOpen() || e.touches.length !== 1) return;
        // not from something scrolled down, nor from what follows the finger itself (the elevation profile)
        for (let node = e.target; node instanceof Element; node = node.parentNode) {
            if (node.scrollTop > 0 || getComputedStyle(node).touchAction === 'none') return;
            if (node === panel) break;
        }
        const touch = e.touches[0];
        pull = { id: touch.identifier, x: touch.clientX, y: touch.clientY, taken: false, down: 0, track: [] };
    }, { passive: true });

    panel.addEventListener('touchmove', (e) => {
        const touch = pull && [...e.touches].find((t) => t.identifier === pull.id);
        if (!touch) return;
        if (!pull.taken) {
            // the first move says whose the finger is: down is the sheet's, anything else scrolls
            const dx = touch.clientX - pull.x;
            const dy = touch.clientY - pull.y;
            if (dy <= 0 || dy < Math.abs(dx) || !e.cancelable) { pull = null; return; }
            pull.taken = true;
            pull.y = touch.clientY;   // the sheet starts from where it is, without a jump
            clearTimeout(dropped);
            document.body.classList.remove('sheet-drop');
            document.body.classList.add('sheet-pull');
        }
        e.preventDefault();   // the sheet moves: nothing scrolls
        pull.down = Math.max(touch.clientY - pull.y, 0);
        pull.track.push([e.timeStamp, pull.down]);
        if (pull.track.length > 6) pull.track.shift();
        panel.style.transform = `translateY(${pull.down}px)`;
        shiftMap();
    }, { passive: false });

    function letGo(e) {
        if (!pull || [...e.touches].some((t) => t.identifier === pull.id)) return;   // (another finger lifted)
        const { taken, down, track } = pull;
        pull = null;
        if (!taken) return;
        // how fast the sheet was going over its last moves (a finger that stopped first is not a flick)
        const from = track.find(([time]) => e.timeStamp - time < 120) || [e.timeStamp, down];
        const speed = (down - from[1]) / Math.max(e.timeStamp - from[0], 1);
        const closes = e.type === 'touchend' && (down > panel.offsetHeight * PULL_CLOSES || (speed > FLICK && down > 16));
        document.body.classList.remove('sheet-pull');
        document.body.classList.add('sheet-drop');
        dropped = setTimeout(() => document.body.classList.remove('sheet-drop'), 400);
        panel.style.transform = '';
        if (closes) closePanel(); else shiftMap();
    }
    panel.addEventListener('touchend', letGo);
    panel.addEventListener('touchcancel', letGo);
    // Escape closes the large photo first (the browser does that), then the panel
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !viewer.open) closePanel(); });


    // ---------- a photo, large ----------

    // It covers the page until it is closed: the × button, Escape, or a click beside the photo. The
    // arrows, the arrow keys and a swipe go to the other photos of the set it was opened from, round and
    // round. A photo is { src, thumb, title, alt, meta, caption, hint }: what is under it large (its
    // title, then meta, then a caption of its own) and what its small version says (alt, and hint or
    // title on hover).
    const viewer = document.getElementById('viewer');
    const viewerImg = document.getElementById('viewer-img');
    let viewing = { photos: [], at: 0 };

    function openViewer(photos, at) {
        viewing = { photos, at };
        viewer.classList.toggle('single', photos.length < 2);
        showViewed();
        if (!viewer.open) viewer.showModal();
    }

    function showViewed() {
        const { photos, at } = viewing;
        const photo = photos[at];
        Object.assign(viewerImg, { src: photo.src, alt: photo.alt || photo.title });
        document.getElementById('viewer-title').textContent = photo.title;
        document.getElementById('viewer-date').textContent =
            [photo.meta, photos.length > 1 ? `${at + 1} / ${photos.length}` : ''].filter(Boolean).join(' · ');
        document.getElementById('viewer-caption').innerHTML = photo.caption || '';
        viewer.classList.toggle('captioned', Boolean(photo.caption));
        // the one after it is fetched ahead
        if (photos.length > 1) new Image().src = photos[(at + 1) % photos.length].src;
    }

    function stepViewer(by) {
        const count = viewing.photos.length;
        if (count < 2) return;
        viewing.at = (viewing.at + by + count) % count;
        showViewed();
    }

    // the browser keeps showing the old photo until a new one has loaded, so a closed viewer is emptied:
    // otherwise the next photo opened starts with a flash of the last one
    viewer.addEventListener('close', () => viewerImg.removeAttribute('src'));
    document.getElementById('viewer-close').addEventListener('click', () => viewer.close());
    document.getElementById('viewer-prev').addEventListener('click', () => stepViewer(-1));
    document.getElementById('viewer-next').addEventListener('click', () => stepViewer(1));
    viewer.addEventListener('click', (e) => { if (!e.target.closest('img, figcaption, button')) viewer.close(); });
    viewer.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft') stepViewer(-1);
        if (e.key === 'ArrowRight') stepViewer(1);
    });

    // a sideways swipe with one finger
    let swipeFrom = null;
    viewer.addEventListener('touchstart', (e) => { swipeFrom = e.touches.length === 1 ? e.touches[0] : null; }, { passive: true });
    viewer.addEventListener('touchend', (e) => {
        if (!swipeFrom) return;
        const dx = e.changedTouches[0].clientX - swipeFrom.clientX;
        const dy = e.changedTouches[0].clientY - swipeFrom.clientY;
        swipeFrom = null;
        if (Math.abs(dx) > 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) stepViewer(dx < 0 ? 1 : -1);
    });

    // a grid of small photos for the panel: clicking one opens it large, with the rest of the grid to
    // step through. Each small photo is fetched when the grid scrolls it into view.
    function thumbGrid(photos) {
        const grid = el('div', { className: 'thumbs' });
        photos.forEach((photo, k) => {
            const button = el('button', { title: photo.hint || photo.title },
                el('img', { src: photo.thumb, alt: photo.alt || photo.title, loading: 'lazy', decoding: 'async' }));
            button.addEventListener('click', () => openViewer(photos, k));
            grid.append(button);
        });
        return grid;
    }


    // ---------- clicking and hovering the map ----------

    // whether the last pointer was a finger: a finger has no hover, and needs the wider reach
    let finger = false;
    for (const type of ['pointerdown', 'pointermove']) {
        window.addEventListener(type, (e) => {
            const touch = e.pointerType === 'touch';
            if (touch && !finger) clearHover();   // nothing a mouse left highlighted stays behind
            finger = touch;
        }, true);
    }
    const reach = () => (finger ? REACH.touch : REACH.mouse);

    map.on('click', (e) => { if (ready) settings.click(e); });

    // the features that are highlighted: [{ source, id }], their 'hover' state set
    let hovered = [];
    function setHovered(next) {
        // the same ones as a frame ago, as nearly always: nothing for the map to redraw
        if (next.length === hovered.length && next.every((f, k) => f.source === hovered[k].source && f.id === hovered[k].id)) return;
        for (const feature of hovered) map.setFeatureState(feature, { hover: false });
        hovered = next;
        for (const feature of hovered) map.setFeatureState(feature, { hover: true });
    }

    // One popup says what is under the pointer: a line of text that follows the pointer (label), or
    // something built once that stays where it is put (card).
    const popup = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, ...(settings.popupMaxWidth ? { maxWidth: settings.popupMaxWidth } : {}) });
    let labelText = null;   // what the label says while it is up
    let cardKey = null;     // which card is up

    function label(className, text, lngLat, offset) {
        popup.setLngLat(lngLat);
        if (text === labelText) return;   // following the pointer: only the position changes
        labelText = text;
        cardKey = null;
        popup.setOffset(offset).setDOMContent(el('span', { className, textContent: text })).addTo(map);
    }

    function card(key, lngLat, build, offset) {
        if (key === cardKey) return;
        cardKey = key;
        labelText = null;
        popup.setOffset(offset).setLngLat(lngLat).setDOMContent(build()).addTo(map);
    }

    function hideLabel() {
        popup.remove();
        labelText = null;
        cardKey = null;
    }

    function clearHover() {
        pointerMove = null;
        setHovered([]);
        hideLabel();
        if (settings.hoverEnded) settings.hoverEnded();
    }

    // the pointer can report several moves between two frames: answer the last one, once a frame
    let pointerMove = null;
    map.on('mousemove', (e) => {
        if (finger) return;   // the mouse moves a browser makes up after a tap: a finger does not hover
        const waiting = pointerMove;
        pointerMove = e;
        if (!waiting) {
            requestAnimationFrame(() => {
                const last = pointerMove;
                pointerMove = null;
                if (last && ready) settings.hover(last);
            });
        }
    });
    map.on('mouseout', clearHover);


    // ---------- zoom, play and spin ----------

    const secondsPerRevolution = 60;
    const maxSpinZoom = 5;
    const slowSpinZoom = 2;
    let spinEnabled = false;
    let userInteracting = false;

    function spinGlobe() {
        const zoom = map.getZoom();
        if (spinEnabled && !userInteracting && zoom < maxSpinZoom) {
            let distancePerSecond = 360 / secondsPerRevolution;
            if (zoom > slowSpinZoom) distancePerSecond *= ((maxSpinZoom - zoom) / (maxSpinZoom - slowSpinZoom)) * 0.8;
            const center = map.getCenter();
            center.lng -= distancePerSecond;
            map.easeTo({ center, duration: 1000, easing: (n) => n });
        }
    }

    function setSpin(on) {
        spinEnabled = on;
        drawPlayButton();
        if (on) spinGlobe();
    }

    // The play / pause button spins the globe, unless the page has something else for it to play.
    const playButton = document.getElementById('spin');
    function drawPlayButton() {
        const own = settings.playState ? settings.playState() : null;
        const { on, label: says } = own || { on: spinEnabled, label: spinEnabled ? 'Pause the globe' : 'Spin the globe' };
        playButton.setAttribute('aria-pressed', String(on));
        playButton.setAttribute('aria-label', says);
        playButton.title = says;   // the hover text says what a press does, on either map
        document.getElementById('spin-icon').setAttribute('d', on ? 'M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z' : 'M4 2.5v11l9-5.5z');
    }

    function togglePlay() {
        if (settings.togglePlay) settings.togglePlay();
        else setSpin(!spinEnabled);
    }

    // the opening quarter-turn that eases to a stop
    function spinIntro(duration = 5000) {
        const start = performance.now();
        const startLng = map.getCenter().lng;
        let lastLng = startLng;
        function animate(now) {
            const t = Math.min((now - start) / duration, 1);
            const newLng = startLng - (1 - Math.pow(2, -10 * t)) * 90;
            if (Math.abs(newLng - lastLng) < 0.1 || t >= 1 || userInteracting || panelOpen()) return;
            lastLng = newLng;
            map.jumpTo({ center: { lng: newLng, lat: map.getCenter().lat } });
            requestAnimationFrame(animate);
        }
        requestAnimationFrame(animate);
    }

    document.getElementById('zoom-in').addEventListener('click', () => map.zoomIn());
    document.getElementById('zoom-out').addEventListener('click', () => map.zoomOut());
    playButton.addEventListener('click', togglePlay);
    document.addEventListener('keyup', (e) => {
        if (e.code === 'Space' && !e.target.closest('button, a, input, [role="button"]')) togglePlay();
    });

    map.on('mousedown', () => { userInteracting = true; });
    map.on('touchstart', () => { userInteracting = true; });
    map.on('wheel', () => { userInteracting = true; setTimeout(() => { userInteracting = false; spinGlobe(); }, 200); });
    for (const event of ['mouseup', 'touchend', 'dragend', 'pitchend', 'rotateend']) {
        map.on(event, () => { userInteracting = false; spinGlobe(); });
    }
    map.on('moveend', spinGlobe);

    spinIntro();


    // ---------- floating header and controls ----------

    // The map fills the window and the header, stats and buttons float over it. Each one is light over
    // the dark space around the globe and turns dark (.over-map) once the globe is behind it.

    // Is a screen point over the globe (or the pale haze along its edge) rather than the dark space around it?
    function overGlobe(x, y) {
        const tilted = map.getPitch() > 1;
        // tilted far enough, dark sky shows above the horizon (Mapbox keeps the line's height on its
        // transform; it is not in the documented API, hence the check)
        if (map.getZoom() >= FILLS_WINDOW && typeof map.transform.horizonLineFromTop === 'function') {
            return y > map.transform.horizonLineFromTop(false) - HAZE;
        }
        // otherwise: a point is on the globe if turning it into a coordinate and back lands on the same
        // point (near enough, once tilted: over 3D terrain the round trip is only good to a few pixels)
        const back = map.project(map.unproject([x, y]));
        return Math.hypot(back.x - x, back.y - y) < (tilted ? 30 : 1.5);
    }

    // This runs on every frame the map moves, so it does as little as it can.
    let tintQueued = false;
    function tintFloating() {
        if (tintQueued) return;
        tintQueued = true;
        requestAnimationFrame(() => {
            tintQueued = false;
            const nodes = document.querySelectorAll(settings.floating);
            // close in and looking straight down, the map fills the window: nothing to measure
            if (map.getZoom() >= FILLS_WINDOW && map.getPitch() <= 1) {
                for (const node of nodes) node.classList.add('over-map');
                return;
            }
            const box = map.getContainer().getBoundingClientRect();
            const rects = [...nodes].map((node) => node.getBoundingClientRect());   // read them all, then write
            nodes.forEach((node, k) => {
                const r = rects[k];
                // left end, middle and right end: dark when most of it is over the globe
                const y = r.top + r.height / 2 - box.top;
                const hits = [r.left, r.left + r.width / 2, r.right].filter((x) => overGlobe(x - box.left, y)).length;
                node.classList.toggle('over-map', hits >= 2);
            });
        });
    }

    for (const event of ['load', 'move', 'resize']) map.on(event, tintFloating);

    const foot = document.querySelector('.map-foot');
    new ResizeObserver(() => {
        if (settings.layFoot) settings.layFoot();
        // the Mapbox logo sits just above the stats, however many rows they take
        document.body.style.setProperty('--foot', foot.offsetHeight + 'px');
        tintFloating();
    }).observe(foot);
    // the header and footer slide when the panel opens or closes: check again where they end up
    header.addEventListener('transitionend', tintFloating);


    return {
        map,
        isReady: () => ready,
        countryFeature, countryAt,
        panel, panelBody, panelOpen, cameraPadding, shiftMap, setPanelWidth, openPanel, closePanel,
        openViewer, thumbGrid,
        reach, setHovered, hoveredFeatures: () => hovered, label, card, hideLabel, clearHover,
        setSpin, spinning: () => spinEnabled, drawPlayButton,
        tintFloating,
    };
}
