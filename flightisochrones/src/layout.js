// How the page is laid out on a phone, shared by the components

// On a phone the sidebar is a sheet along the bottom of the screen instead of a column on the left
export const phone = window.matchMedia('(max-width: 700px)');

// A finger instead of a mouse: it is less exact, and it does not hover
export const finger = window.matchMedia('(pointer: coarse)');

// Height in pixels of the strip of the sheet that stays in view when it is put away (its title and its button)
export const sheetPeek = 52;

// What the sidebar covers of the map, as Mapbox padding: the globe then sits in the middle of what is left.
// On a phone the map is not padded for the sheet: with that much padding at the bottom Mapbox leaves a ring
// around the globe unpainted. The whole map is slid up by half of what the sheet covers instead (see
// sheetCover, and --sheet in Map.vue), which puts its middle in the middle of what is left as well.
export function sidebarPadding({ visible = true, table = false } = {}) {
    if (phone.matches) {
        return { top: 0, right: 0, bottom: 0, left: 0 };
    }

    // Sidebar closed, only the sidebar open, or the wider sidebar with the table in it
    const width = !visible ? 0 : table ? 500 : 300;
    return { top: 0, right: 0, bottom: 0, left: width };
}

// Height in pixels of what the sheet covers of the bottom of the screen on a phone (nothing on a computer)
export function sheetCover({ visible = true } = {}) {
    if (!phone.matches) {
        return 0;
    }
    const sheet = document.getElementById('sidebar');
    return visible && sheet ? sheet.offsetHeight : sheetPeek;
}

// The zoom at which the whole globe fits a phone screen above the sheet when the page opens: at zoom 0.9
// the globe is about 370 pixels across, and the sheet with the introduction takes 46% of the height
export function phoneStartZoom() {
    const room = Math.min(window.innerWidth, window.innerHeight * 0.54);
    return Math.max(0.5, Math.min(0.9, 0.9 + Math.log2(room * 0.95 / 370)));
}
