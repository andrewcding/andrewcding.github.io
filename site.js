// Builds the map cards from maps-data.js, on the home page (featured) and the maps page (all).

function mapCard(map, index, lead = false) {
    const card = document.createElement('a');
    card.className = 'card rise';
    card.href = map.href;
    card.dataset.group = map.group;
    card.style.setProperty('--i', index);
    if (map.newTab) {
        card.target = '_blank';
        card.rel = 'noopener';
    }

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    if (map.thumb) {
        const img = document.createElement('img');
        img.src = (lead && map.lead) || map.thumb;
        img.alt = '';
        img.loading = 'lazy';
        if (map.focus) img.style.objectPosition = map.focus;
        thumb.append(img);
    } else {
        thumb.classList.add('empty');
        thumb.textContent = 'screenshot to add';
    }

    const text = document.createElement('div');
    const title = document.createElement('h3');
    const arrow = map.newTab ? '\u00a0↗' : '';   // opens in a new tab
    title.textContent = map.title + arrow;
    if (map.mark) {
        // the logo stays on the same line as the last word before it
        const [first, second] = map.title.split('\n');
        const words = first.split(' ');
        const end = document.createElement('span');
        end.className = 'mark-end';
        end.textContent = words.pop();
        const mark = document.createElement('img');
        mark.className = 'mark';
        mark.src = map.mark;
        mark.alt = '';
        mark.height = 19;
        end.append(mark);
        title.textContent = words.join(' ') + ' ';
        title.append(end);
        if (second) title.append(document.createElement('br'), second + arrow);
        else end.append(arrow);
    }
    const meta = document.createElement('p');
    meta.className = 'meta';
    meta.textContent = `${map.year} · ${map.kind}${map.pdf ? ' · PDF' : ''}`;
    const blurb = document.createElement('p');
    blurb.className = 'blurb';
    blurb.textContent = map.blurb;
    text.append(title, meta, blurb);

    card.append(thumb, text);
    return card;
}

// home page: the three featured maps, in order
const featured = document.querySelector('[data-maps="featured"]');
if (featured) {
    MAPS.filter((m) => m.featured)
        .sort((a, b) => a.featured - b.featured)
        .forEach((m, i) => featured.append(mapCard(m, i + 2, i === 0)));
    const count = document.querySelector('[data-map-count]');
    if (count) count.textContent = MAPS.length;
}

// maps page: every map in one grid, newest first, with a filter
const all = document.querySelector('[data-maps="all"]');
if (all) {
    MAPS.forEach((m, i) => all.append(mapCard(m, Math.min(i, 8) + 2)));

    const chips = document.querySelectorAll('.chip');
    chips.forEach((chip) => {
        const group = chip.dataset.filter;
        const n = group === 'all' ? MAPS.length : MAPS.filter((m) => m.group === group).length;
        chip.textContent = `${chip.textContent} ${n}`;
        chip.addEventListener('click', () => {
            chips.forEach((c) => c.setAttribute('aria-pressed', c === chip));
            all.querySelectorAll('.card').forEach((card) => {
                card.classList.remove('rise');   // the entrance is for page load; without this it replays on every filter
                card.hidden = group !== 'all' && card.dataset.group !== group;
            });
        });
    });
}
