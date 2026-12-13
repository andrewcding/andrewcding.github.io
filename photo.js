// Photo album. A grid of thumbnails; opening one shows it large above its row of the grid.
// Photos, captions and their order come from jsons/photos.js (window.PHOTOS).

(() => {
    const photos = window.PHOTOS;
    const N = photos.length;
    const IMG = 'imgs/photo/';
    const THUMB = 'imgs/photo/thumbnails/';

    const $ = (id) => document.getElementById(id);
    const album = $('album');
    const stage = $('stage');
    const track = $('track');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const saveData = navigator.connection && navigator.connection.saveData;

    // a photo's address is its file name: photo.html#IMG_8665
    const ids = photos.map((p) => p.img.replace(/\.[^.]+$/, ''));
    const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

    let mode = 'grid';      // 'grid' | 'photo'
    let zoomed = false;     // the whole photo over the page
    let cur = -1;           // photo on show
    let cols = 6;           // thumbnails per row, read from the stylesheet
    let shownRow = -1;
    let leftGridAt = null;  // where the grid was scrolled to when a photo was opened


    // ---------- build: thumbnails and captions ----------

    const buttons = photos.map((p, i) => {
        const li = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.i = i;
        button.setAttribute('aria-label', plain(p.credit));

        const img = document.createElement('img');
        img.alt = '';
        img.width = img.height = 500;
        img.decoding = 'async';
        if (i >= 24) img.loading = 'lazy';
        const shown = () => img.classList.add('in');
        img.addEventListener('load', shown);
        img.addEventListener('error', shown);
        img.src = THUMB + p.thumb;
        if (img.complete) shown();

        button.append(img);
        li.append(button);
        $('thumbs').append(li);
        return button;
    });

    const captions = photos.map((p) => {
        const cap = document.createElement('div');
        cap.className = p.long ? 'cap long' : 'cap';
        cap.innerHTML = p.caption + '<span class="credit">' + p.credit + '</span>';
        cap.setAttribute('aria-hidden', 'true');
        $('captions').append(cap);
        return cap;
    });


    // ---------- the photo on show ----------

    // Each photo has a place on the track, one photo-width after the last; the track is moved so the
    // current one is in the frame. Only the current photo and its neighbours are in the page.
    const panes = new Map();
    const loaded = new Set();
    let wanted = -1;        // a photo that was clicked and is being got ready: not to be cleared away
    let tidyTimer;
    let flung = false;      // the next slide follows a drag: it keeps the speed of the hand

    function mount(i) {
        if (i < 0 || i >= N) return;
        if (panes.has(i)) {
            if (!panes.get(i).light) return;
            panes.get(i).remove();
            panes.delete(i);
        }
        const pane = document.createElement('div');
        pane.className = loaded.has(i) ? 'pane cached' : 'pane';
        pane.style.transform = `translateX(calc(${i} * (100% + var(--pane-gap))))`;

        const ph = document.createElement('img');
        ph.className = 'ph';
        ph.alt = '';
        ph.draggable = false;
        ph.src = THUMB + photos[i].thumb;

        const full = document.createElement('img');
        full.className = 'full';
        full.alt = plain(photos[i].caption);
        full.draggable = false;
        full.decoding = 'async';
        full.src = IMG + photos[i].img;
        // decoded ahead of being shown, so the work is not done in the middle of an animation
        const ready = () => { loaded.add(i); pane.classList.add('ready'); };
        pane.decoded = full.decode().then(ready, () => {
            if (full.complete && full.naturalWidth) ready();
            else full.addEventListener('load', ready, { once: true });
        });

        pane.append(ph, full);
        track.append(pane);
        panes.set(i, pane);
    }

    // A photo the strip only passes on its way along the row: its thumbnail stands in for it, which is
    // already in the page and costs nothing to draw.
    function mountLight(i) {
        if (i < 0 || i >= N || panes.has(i)) return;
        const pane = document.createElement('div');
        pane.className = 'pane light';
        pane.light = true;
        pane.style.transform = `translateX(calc(${i} * (100% + var(--pane-gap))))`;
        const ph = document.createElement('img');
        ph.className = 'ph';
        ph.alt = '';
        ph.draggable = false;
        ph.src = THUMB + photos[i].thumb;
        pane.append(ph);
        track.append(pane);
        panes.set(i, pane);
    }

    // Once a move has come to rest: drop the photos left behind and the stand-ins, bring in the
    // neighbours, and fetch the ones above and below. None of it happens while the strip is moving.
    function tidy() {
        clearTimeout(tidyTimer);
        if (cur < 0) return;
        panes.forEach((pane, i) => {
            if (pane.light || (Math.abs(i - cur) > 1 && i !== wanted)) { pane.remove(); panes.delete(i); }
        });
        [cur - 1, cur + 1].forEach(mount);
        if (!saveData && cols > 3) [cur - cols, cur + cols].forEach(fetchAhead);
    }
    track.addEventListener('transitionend', (e) => { if (e.target === track) tidy(); });

    // the full photo of a thumbnail the pointer rests on, or a finger lands on, is fetched before the click
    const fetched = new Set();
    function fetchAhead(i) {
        if (i < 0 || i >= N || fetched.has(i) || loaded.has(i)) return;
        fetched.add(i);
        new Image().src = IMG + photos[i].img;
    }

    function place(dx = 0, dy = 0) {
        track.style.transform = `translate3d(calc(${-cur} * (100% + var(--pane-gap)) + ${dx}px), ${dy}px, 0)`;
    }

    // run a change with the sliding switched off, so things are simply in their new place
    let stillDepth = 0;
    function still(change) {
        stillDepth++;
        album.classList.add('still');
        change();
        void album.offsetWidth;
        if (--stillDepth === 0) album.classList.remove('still');
    }

    // the photo being left stays on top for a moment and fades away over the new one
    function ghost(pane) {
        const copy = pane.cloneNode(true);
        copy.classList.remove('cur');
        copy.classList.add('ghost');
        copy.style.transform = '';
        stage.append(copy);
        const fade = copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: 'ease-out' });
        fade.onfinish = fade.oncancel = () => copy.remove();
    }

    // how: 'slide' (the strip glides there, past any photos in between), 'fade' (cross-fade), 'none'.
    // Within a row the strip slides; to another row the photo fades, as the rows do not scroll either.
    function show(i, how) {
        i = Math.max(0, Math.min(N - 1, i));
        if (i === cur) { place(); return; }
        const from = cur;
        if (!how) how = from >= 0 && (Math.abs(i - from) === 1 || rowOf(i) === rowOf(from)) ? 'slide' : 'fade';
        if (reduce.matches) how = 'none';

        mount(i);
        if (how === 'fade' && panes.has(from)) ghost(panes.get(from));

        // a longer way along the row takes a little longer, and the photos passed are stood in for
        const far = how === 'slide' ? Math.abs(i - from) - 1 : 0;
        for (let k = Math.min(i, from) + 1; far > 0 && k < Math.max(i, from); k++) mountLight(k);
        const time = 500 + far * 110;
        track.style.setProperty('--slide-time', time + 'ms');

        cur = i;
        panes.forEach((pane, k) => pane.classList.toggle('cur', k === i));
        track.classList.toggle('flung', flung);
        flung = false;
        if (how === 'slide') place(); else still(place);
        clearTimeout(tidyTimer);
        tidyTimer = setTimeout(tidy, how === 'slide' ? time + 150 : 450);

        // thumbnail frame, caption, counters
        const hadFocus = buttons.includes(document.activeElement);
        if (from >= 0) {
            buttons[from].removeAttribute('aria-current');
            captions[from].classList.remove('on');
            captions[from].setAttribute('aria-hidden', 'true');
        }
        buttons[i].setAttribute('aria-current', 'true');
        captions[i].classList.add('on');
        captions[i].removeAttribute('aria-hidden');
        $('prev').disabled = i === 0;
        $('next').disabled = i === N - 1;
        $('zoom-count').textContent = `${i + 1} / ${N}`;
        showRow(false, how !== 'none' && from >= 0 ? rowOf(from) : null);
        if (hadFocus) buttons[i].focus({ preventScroll: true });
        if (mode === 'photo') stamp();
    }


    // ---------- rows ----------

    const rowOf = (i) => Math.floor(i / cols);
    const rowCount = () => Math.ceil(N / cols);

    const thumbs = $('thumbs');
    const SLIDE = { duration: 450, easing: 'cubic-bezier(0.22, 0.8, 0.24, 1)' };

    // The row slides in from the one before it. From a row further away it still moves one row only:
    // a copy of the row being left goes out ahead of it, and the rows in between are never seen.
    function slideRow(from, to) {
        const step = (thumbs.offsetHeight + parseFloat(getComputedStyle(thumbs).rowGap)) / rowCount();
        const end = -to * step;
        const running = thumbs.getAnimations().length > 0;
        // a slide still under way carries on from where it has got to
        const now = new DOMMatrixReadOnly(getComputedStyle(thumbs).transform).m42;
        settleRow();

        let start = running ? now : -from * step;
        if (Math.abs(to - from) > 1) {
            const dir = Math.sign(to - from);
            start = end + dir * step;
            const leaving = document.createElement('ul');
            leaving.className = 'thumbs leaving';
            leaving.setAttribute('aria-hidden', 'true');
            buttons.slice(from * cols, (from + 1) * cols).forEach((button) => {
                const li = button.parentNode.cloneNode(true);
                li.inert = true;
                li.querySelector('img').loading = 'eager';
                leaving.append(li);
            });
            thumbs.after(leaving);
            const out = leaving.animate({ transform: ['translateY(0)', `translateY(${-dir * step}px)`] }, SLIDE);
            out.onfinish = out.oncancel = () => leaving.remove();
        }
        thumbs.animate({ transform: [`translateY(${start}px)`, `translateY(${end}px)`] }, SLIDE);
    }

    function settleRow() {
        thumbs.getAnimations().forEach((a) => a.cancel());
        document.querySelectorAll('.thumbs.leaving').forEach((ul) => ul.getAnimations().forEach((a) => a.cancel()));
    }

    // from: the row to slide in from; without it the new row is simply there
    function showRow(force, from = null) {
        const row = rowOf(Math.max(cur, 0));
        if (row === shownRow && !force) return;
        shownRow = row;
        if (mode === 'photo' && from !== null && from !== row && !reduce.matches) slideRow(from, row);
        else settleRow();
        album.style.setProperty('--row', row);
        album.style.setProperty('--rows', rowCount());
        $('row-now').textContent = row + 1;
        $('row-total').textContent = rowCount();
        $('row-up').disabled = row === 0;
        $('row-down').disabled = row === rowCount() - 1;

        buttons.forEach((button, k) => {
            const away = Math.abs(rowOf(k) - row);
            // rows that are out of sight are out of reach of the Tab key too
            button.parentNode.inert = mode === 'photo' && away > 0;
            // the rows next to this one load now, so they are there when they slide in
            if (mode === 'photo' && away <= 1) button.firstChild.loading = 'eager';
        });
    }

    // up or down a row, staying in the same column (the last row may be short)
    function moveRow(d) {
        const row = rowOf(cur) + d;
        if (row < 0 || row >= rowCount()) return;
        show(Math.min(cur + d * cols, N - 1), 'fade');
    }

    function readCols() {
        cols = parseInt(getComputedStyle(album).getPropertyValue('--cols'), 10) || 6;
        leftGridAt = null;
        still(() => showRow(true));
    }
    matchMedia('(max-width: 767px)').addEventListener('change', readCols);


    // ---------- grid <-> photo <-> whole photo ----------

    // Where the browser can, the change is a view transition: the picture named 'photo' before the change
    // grows or shrinks into the one named 'photo' after it. (.pane.cur carries the name by itself.)
    // kind: a class the page carries for the length of the transition, for the stylesheet to style it by.
    let lastTransition = null;
    function change(animate, update, { heroBefore, heroAfter, kind } = {}) {
        if (!animate || reduce.matches || !document.startViewTransition) { still(update); return; }
        const root = document.documentElement;
        if (heroBefore) heroBefore.style.viewTransitionName = 'photo';
        root.classList.remove('zooming-in', 'zooming-out');
        root.classList.add('vt');
        if (kind) root.classList.add(kind);
        const transition = document.startViewTransition(() => {
            if (heroBefore) heroBefore.style.viewTransitionName = '';
            still(update);
            if (heroAfter) heroAfter.style.viewTransitionName = 'photo';
        });
        transition.finished.finally(() => {
            if (heroAfter) heroAfter.style.viewTransitionName = '';
            // a newer transition may have taken over: the classes stay until the last one is done
            if (transition !== lastTransition) return;
            root.classList.remove('vt', 'zooming-in', 'zooming-out');
        });
        lastTransition = transition;
    }

    function toPhoto(i, animate) {
        if (mode === 'photo') { show(i); return; }
        leftGridAt = { y: scrollY, row: rowOf(i) };
        const lastRow = cur >= 0 && animate ? rowOf(cur) : null;
        change(animate, () => {
            mode = album.dataset.mode = 'photo';
            show(i, 'none');
            showRow(true, lastRow);
            // top of the page; on a screen too short to hold the header as well, the photo goes to the top
            const box = album.firstElementChild.getBoundingClientRect();
            const top = box.top + scrollY;
            scrollTo({ top: top + box.height <= innerHeight ? 0 : top - 12, behavior: 'instant' });
        }, { heroBefore: buttons[i].firstChild });
    }

    function toGrid(animate) {
        if (mode === 'grid') return;
        const wasZoomed = zoomed;
        change(animate, () => {
            if (wasZoomed) setZoomed(false);
            mode = album.dataset.mode = 'grid';
            showRow(true);
            // back to where the grid was left, or to the row of the photo last looked at
            if (leftGridAt && leftGridAt.row === rowOf(cur)) scrollTo({ top: leftGridAt.y, behavior: 'instant' });
            else buttons[cur].scrollIntoView({ block: 'center', behavior: 'instant' });
        }, { heroAfter: buttons[cur].firstChild });
    }

    function setZoomed(on) {
        zoomed = on;
        document.body.classList.toggle('zoomed', on);
        place();
    }

    function zoom(on, animate) {
        if (on !== zoomed) change(animate, () => setZoomed(on), { kind: on ? 'zooming-in' : 'zooming-out' });
    }


    // ---------- history: the back button leaves the whole photo, then the photo ----------

    const stamp = () => history.replaceState(history.state, '', '#' + ids[cur]);
    const hashPhoto = () => ids.indexOf(decodeURIComponent(location.hash.slice(1)));

    function sync(animate) {
        const i = hashPhoto();
        const state = history.state || {};
        if (i < 0) { toGrid(animate); return; }
        if (mode === 'photo' && zoomed && !state.zoom) {
            // out of the whole-photo view: stay on the photo it had got to
            zoom(false, animate);
            stamp();
            return;
        }
        toPhoto(i, animate);
        zoom(!!state.zoom, animate && mode === 'photo');
    }
    addEventListener('popstate', () => sync(true));

    // From the grid the photo is decoded first, so it grows out of its thumbnail already sharp and the
    // decoding does not land in the middle of the animation. A slow one is not waited for.
    // The same for another thumbnail of the row. The thumbnail is framed at once; the last click wins.
    let ticket = 0;
    async function open(i) {
        const mine = ++ticket;
        const from = mode;
        buttons.forEach((button, k) => button.classList.toggle('picked', k === i));
        if (!panes.has(i) || !panes.get(i).classList.contains('ready')) {
            wanted = i;
            mount(i);
            await Promise.race([panes.get(i).decoded, new Promise((done) => setTimeout(done, 200))]);
        }
        if (mine !== ticket) return;
        wanted = -1;
        buttons[i].classList.remove('picked');
        if (mode !== from) return;
        if (mode === 'photo') { show(i); return; }
        history.pushState({ album: true }, '', '#' + ids[i]);
        toPhoto(i, true);
    }

    function zoomIn() {
        history.pushState(Object.assign({}, history.state, { zoom: true }), '', location.hash);
        zoom(true, true);
    }

    function zoomOut() {
        if (history.state && history.state.zoom) history.back();
        else zoom(false, true);
    }

    function backToGrid() {
        if (zoomed) { zoomOut(); return; }
        if (history.state && history.state.album) { history.back(); return; }
        // the photo was opened from a link: there is no grid to go back to, so make this entry the grid
        history.replaceState(null, '', location.pathname + location.search);
        toGrid(true);
    }


    // ---------- buttons ----------

    $('thumbs').addEventListener('click', (e) => {
        const button = e.target.closest('button');
        if (button) open(+button.dataset.i);
    });
    let hoverTimer;
    $('thumbs').addEventListener('pointerover', (e) => {
        const button = e.target.closest('button');
        clearTimeout(hoverTimer);
        if (button && e.pointerType === 'mouse') hoverTimer = setTimeout(fetchAhead, 70, +button.dataset.i);
    });
    $('thumbs').addEventListener('pointerdown', (e) => {
        const button = e.target.closest('button');
        if (button) fetchAhead(+button.dataset.i);
    });
    $('prev').addEventListener('click', () => show(cur - 1));
    $('next').addEventListener('click', () => show(cur + 1));
    $('row-up').addEventListener('click', () => moveRow(-1));
    $('row-down').addEventListener('click', () => moveRow(1));
    $('to-grid').addEventListener('click', backToGrid);
    $('zoom-in').addEventListener('click', zoomIn);
    $('zoom-out').addEventListener('click', zoomOut);


    // ---------- keys ----------

    let lastKey = 0;
    addEventListener('keydown', (e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];

        if (mode === 'grid') {
            // in the grid the arrows walk the focus from thumbnail to thumbnail
            const at = buttons.indexOf(document.activeElement);
            if (!arrow || at < 0) return;
            const to = at + arrow[0] + arrow[1] * cols;
            if (to >= 0 && to < N) buttons[to].focus();
            e.preventDefault();
            return;
        }

        if (arrow) {
            e.preventDefault();
            // a held key steps at a steady pace instead of racing ahead of the pictures
            if (e.repeat && e.timeStamp - lastKey < 140) return;
            lastKey = e.timeStamp;
            if (arrow[0]) show(cur + arrow[0]);
            else if (!zoomed) moveRow(arrow[1]);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            backToGrid();
        } else if (e.key === 'Home') {
            e.preventDefault();
            show(0);
        } else if (e.key === 'End') {
            e.preventDefault();
            show(N - 1);
        } else if (e.key === 'f' || e.key === 'F') {
            if (zoomed) zoomOut(); else zoomIn();
        }
    });


    // ---------- dragging the photo: mouse or finger ----------

    let drag = null;
    let dragged = false;

    stage.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button')) return;
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, axis: null, trail: [] };
    });

    stage.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;

        if (!drag.axis) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            if (Math.abs(dx) >= Math.abs(dy)) drag.axis = 'x';
            // pulling the whole photo down with a finger puts it away
            else if (zoomed && e.pointerType === 'touch' && dy > 0) drag.axis = 'y';
            else { drag = null; return; }
            dragged = true;
            stage.setPointerCapture(e.pointerId);
            track.classList.add('dragging');
        }

        if (drag.axis === 'x') {
            // past the first or last photo the strip resists
            const edge = (cur === 0 && dx > 0) || (cur === N - 1 && dx < 0);
            drag.dx = edge ? dx * 0.3 : dx;
            place(drag.dx);
        } else {
            drag.dy = Math.max(0, dy);
            place(0, drag.dy);
            stage.style.opacity = Math.max(0.5, 1 - drag.dy / 500);
        }
        drag.trail.push({ t: e.timeStamp, x: e.clientX });
        if (drag.trail.length > 5) drag.trail.shift();
    });

    function endDrag(e) {
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag;
        drag = null;
        if (!d.axis) return;
        track.classList.remove('dragging');
        stage.style.opacity = '';
        setTimeout(() => { dragged = false; }, 60);

        flung = true;
        if (d.axis === 'y') {
            if (d.dy > 90 && e.type === 'pointerup') zoomOut();
            snapBack();
            return;
        }
        // a long enough pull, or a quick flick, moves on; anything less springs back
        const first = d.trail[0];
        const last = d.trail[d.trail.length - 1];
        const speed = last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;   // px per ms
        const far = Math.abs(d.dx) > stage.clientWidth * 0.2;
        const flick = Math.abs(speed) > 0.35 && Math.sign(speed) === Math.sign(d.dx);
        if (e.type === 'pointerup' && (far || flick) && cur - Math.sign(d.dx) >= 0 && cur - Math.sign(d.dx) < N) show(cur - Math.sign(d.dx), 'slide');
        else snapBack();
    }

    function snapBack() {
        track.classList.add('flung');
        flung = false;
        place();
    }
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);

    // a click on the photo (not the end of a drag) opens the whole photo, or closes it
    stage.addEventListener('click', (e) => {
        if (dragged || e.target.closest('button')) return;
        if (zoomed) zoomOut(); else zoomIn();
    });

    // two fingers sideways on a trackpad: one photo per swipe
    let wheelSum = 0;
    let wheelUsed = false;
    let wheelTimer;
    stage.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
        e.preventDefault();
        clearTimeout(wheelTimer);
        wheelTimer = setTimeout(() => { wheelSum = 0; wheelUsed = false; }, 160);
        if (wheelUsed) return;
        wheelSum += e.deltaX;
        if (Math.abs(wheelSum) > 50) {
            wheelUsed = true;
            show(cur + Math.sign(wheelSum));
        }
    }, { passive: false });


    // ---------- start ----------

    readCols();
    sync(false);
})();
