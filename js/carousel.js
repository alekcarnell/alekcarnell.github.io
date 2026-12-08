/* Achievements carousel: one list of cards, two layouts.

   Wide screens get the "squeeze" strip from Stripe's "What's happening"
   section. It's a row of image columns: the first is the active project and
   the ones after it get narrower, down to thin slivers. Each column is a
   window onto a full-size picture centred in it, so narrowing a column crops
   the picture rather than shrinking it. Going forward, the active column squeezes down to
   a sliver and slides off the left edge while the next one widens into its
   place. Hovering a column widens it a little; clicking one jumps to it. The
   text under the strip is the cards themselves, stacked in one spot with only
   the active one showing. It loops.

   Narrow screens (and browsers without JS) get a native scroll-snap track of
   whole cards, which is what Stripe shows on phones. Each card gets --p, its
   distance from the active slot (-1..1), and css/carousel.css scales, shifts
   and fades it from that. */
(() => {
    const root = document.querySelector('[data-carousel]');
    if (!root) return;

    const scroller = root.querySelector('[data-carousel-scroller]');
    const items = Array.from(root.querySelectorAll('[data-carousel-item]'));
    const prevBtn = root.querySelector('[data-carousel-prev]');
    const nextBtn = root.querySelector('[data-carousel-next]');
    const status = root.querySelector('[data-carousel-status]');
    if (!scroller || items.length === 0) return;

    const count = items.length;
    const wideScreen = window.matchMedia('(min-width: 769px)');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
    const wrap = i => ((i % count) + count) % count;
    const lerp = (a, b, t) => a + (b - a) * t;

    let mode = '';        // 'squeeze' or 'scroll'
    let active = 0;       // index of the active project
    let ready = false;    // don't announce the first slide on page load

    /* ---------- shared ---------- */

    function setActive(index) {
        const focusWasInSlide = items.some(item => item.contains(document.activeElement));
        active = index;
        items.forEach((item, i) => {
            const on = i === index;
            item.inert = !on;
            item.toggleAttribute('data-active', on);
        });

        const loops = mode === 'squeeze';
        setDisabled(prevBtn, count < 2 || (!loops && index === 0));
        setDisabled(nextBtn, count < 2 || (!loops && index === count - 1));

        const title = items[index].querySelector('h3');

        if (status && ready) {
            status.textContent = `${index + 1} of ${count}` +
                (title ? `: ${title.textContent.trim()}` : '');
        }

        // the slide that had focus just went inert; hand focus to the new one
        if (focusWasInSlide) {
            const link = items[index].querySelector('a');
            if (link) link.focus({ preventScroll: true });
        }
    }

    // aria-disabled rather than disabled, so keyboard focus isn't dropped
    // when a button reaches the end of the track
    function setDisabled(btn, disabled) {
        if (btn) btn.setAttribute('aria-disabled', String(disabled));
    }

    function go(direction, btn) {
        if (btn && btn.getAttribute('aria-disabled') === 'true') return;
        if (mode === 'squeeze') {
            if (direction > 0) squeezeNext(1); else squeezePrev(1);
        } else {
            scrollGo(direction);
        }
    }

    /* ---------- narrow screens: scroll-snap track ---------- */

    let goal = null;      // slide a button press is currently scrolling to
    let frame = 0;

    // distance between the start of one slide and the next
    const stepSize = () => {
        if (count < 2) return items[0].offsetWidth || 1;
        return items[1].offsetLeft - items[0].offsetLeft || 1;
    };

    function onScrollFrame() {
        frame = 0;
        if (mode !== 'scroll') return;
        const step = stepSize();
        const pos = scroller.scrollLeft / step;

        items.forEach((item, i) => {
            const p = clamp(i - pos, -1, 1);
            item.style.setProperty('--p', p.toFixed(3));
            item.style.setProperty('--ox', p > 0 ? '0%' : '100%');
        });

        if (goal !== null && Math.abs(scroller.scrollLeft - goal * step) < 2) goal = null;

        const index = clamp(Math.round(pos), 0, count - 1);
        if (index !== active) setActive(index);
    }

    function scrollGo(direction) {
        const from = goal !== null ? goal : active;
        const target = clamp(from + direction, 0, count - 1);
        if (target === from) return;
        goal = target;
        scroller.scrollTo({
            left: target * stepSize(),
            behavior: reduceMotion.matches ? 'auto' : 'smooth'
        });
    }

    scroller.addEventListener('scroll', () => {
        if (!frame) frame = requestAnimationFrame(onScrollFrame);
    }, { passive: true });

    // the user took over the scrolling; forget any button-driven target
    ['pointerdown', 'wheel', 'keydown'].forEach(type => {
        scroller.addEventListener(type, () => { goal = null; }, { passive: true });
    });

    /* ---------- wide screens: the squeeze strip ---------- */

    // Layout values, tuned to match Stripe's strip.
    const SLIVER = 8;              // width of the thin trailing columns
    const SLIVER_HOVER = 3;        // extra width for a hovered sliver
    // the columns are flush; each draws only its left border (carousel.css)
    const GAP = 0;                 // gap before each of the four main columns
    const SLIVER_GAP = 0;          // gap before each sliver
    const STEP = SLIVER + GAP;     // how far the row shifts per slide
    const DURATION = 1000;         // ms
    // How the width left over after column 0's 16:9 base is shared between
    // the four main columns, at rest / for the hovered one / for the rest
    // while one is hovered. Each set adds up to 1.
    const SHARE = [-0.06, 0.61, 0.30, 0.15];
    const SHARE_HOVERED = [0, 0.71, 0.40, 0.25];
    const SHARE_SQUEEZED = [-0.12, 0.59, 0.28, 0.13];
    const easeOutExpo = t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

    let strip = null;
    let cols = [];        // { item, el, x, w, gap, fromW, fromGap, toW, toGap }
    let first = 0;        // column number of cols[0]: 0, or below 0 while old columns slide out
    let offset = 0;       // x of cols[0]
    let hovered = -1;     // column number under the mouse, -1 for none
    let geo = null;       // { imageW, room, visible }
    let anim = 0;

    // Column numbers count from the active one: 0 is the big column, 1-3 the
    // medium ones, 4+ the slivers, and negatives are columns leaving on the left.

    function measure() {
        const width = strip.clientWidth;
        const height = strip.clientHeight;
        const slivers = clamp(count - 4, 1, 3);
        const imageW = height * 16 / 9;
        geo = {
            imageW,
            visible: 4 + slivers,
            room: Math.max(0, width - imageW - 3 * GAP - slivers * (SLIVER + SLIVER_GAP))
        };
        strip.style.setProperty('--image-w', `${imageW}px`); // the pictures (carousel.css)
    }

    function widthFor(n) {
        const hover = reduceMotion.matches ? -1 : hovered;
        const sliverBonus = hover > 3 ? SLIVER_HOVER : 0;
        if (n < 0 || n > 3) return SLIVER + (n === hover ? sliverBonus : 0);

        let share = SHARE;
        if (hover >= 0 && hover <= 3) share = n === hover ? SHARE_HOVERED : SHARE_SQUEEZED;
        return (n === 0 ? geo.imageW : 0) + (geo.room - sliverBonus) * share[n];
    }

    const gapFor = n => (n < 4 ? GAP : SLIVER_GAP);

    function makeColumn(item, w, gap) {
        const el = document.createElement('div');
        el.className = 'carousel__col';
        const source = items[item].querySelector('img');
        if (source) {
            const img = document.createElement('img');
            img.src = source.currentSrc || source.src;
            img.alt = '';
            img.draggable = false;
            el.append(img);
        }
        return { item, el, x: 0, w, gap };
    }

    // the big column is the active project; the others are shown in warm grey
    function markActiveColumn() {
        cols.forEach((col, i) => col.el.toggleAttribute('data-active', i === -first));
    }

    // Each column element is exactly the visible column, the full picture
    // centred in it and cropped by it. (Not a full-size element clipped down:
    // its frosted glass would then blur what lies around the column too.)
    function render() {
        let x = offset;
        cols.forEach((col, i) => {
            if (i > 0) x += col.gap;
            col.x = x;
            col.el.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
            col.el.style.width = `${col.w.toFixed(2)}px`;
            col.el.toggleAttribute('data-edge', x < 0.5); // its left line would double the one beside the strip
            x += col.w;
        });
    }

    // Tween every column from where it is now to where it belongs. Called for
    // slide changes and hover changes alike, so a new one can interrupt.
    function animate() {
        const offsetFrom = offset;
        const offsetTo = first * STEP;
        cols.forEach((col, i) => {
            col.fromW = col.w;
            col.fromGap = col.gap;
            col.toW = widthFor(first + i);
            col.toGap = gapFor(first + i);
        });

        const duration = reduceMotion.matches ? 0 : DURATION;
        const start = performance.now();
        cancelAnimationFrame(anim);

        const tick = now => {
            const t = duration ? Math.min(1, (now - start) / duration) : 1;
            const e = easeOutExpo(t);
            offset = lerp(offsetFrom, offsetTo, e);
            cols.forEach(col => {
                col.w = lerp(col.fromW, col.toW, e);
                col.gap = lerp(col.fromGap, col.toGap, e);
            });
            render();
            if (t < 1) {
                anim = requestAnimationFrame(tick);
            } else {
                anim = 0;
                settle();
            }
        };
        anim = requestAnimationFrame(tick);
    }

    // drop the columns that have slid out of view
    function settle() {
        cols = cols.filter((col, i) => {
            const n = first + i;
            const keep = n >= 0 && n < geo.visible;
            if (!keep) col.el.remove();
            return keep;
        });
        first = 0;
        offset = 0;
        render();
    }

    function squeezeNext(k) {
        for (let j = 0; j < k; j += 1) {
            const col = makeColumn(wrap(cols[cols.length - 1].item + 1), SLIVER, SLIVER_GAP);
            strip.append(col.el);
            cols.push(col);
        }
        first -= k;
        render();
        setActive(cols[-first].item);
        markActiveColumn();
        animate();
    }

    function squeezePrev(k) {
        for (let j = 0; j < k; j += 1) {
            const col = makeColumn(wrap(cols[0].item - 1), SLIVER, GAP);
            strip.prepend(col.el);
            cols.unshift(col);
            offset -= STEP; // start the new sliver just off the left edge
        }
        render();
        setActive(cols[-first].item);
        markActiveColumn();
        animate();
    }

    function columnAt(event) {
        const x = event.clientX - strip.getBoundingClientRect().left;
        const i = cols.findIndex(col => x >= col.x && x <= col.x + col.w);
        return i < 0 ? -1 : first + i;
    }

    function createStrip() {
        strip = document.createElement('div');
        strip.className = 'carousel__strip';
        strip.setAttribute('aria-hidden', 'true');
        scroller.before(strip);

        strip.addEventListener('pointermove', event => {
            if (event.pointerType !== 'mouse' || reduceMotion.matches) return;
            const n = columnAt(event);
            if (n < 0 || n === hovered) return; // over a gap: keep the last one
            hovered = n;
            strip.style.cursor = n > 0 ? 'pointer' : '';
            animate();
        });

        strip.addEventListener('pointerleave', () => {
            if (hovered < 0) return;
            hovered = -1;
            strip.style.cursor = '';
            animate();
        });

        strip.addEventListener('click', event => {
            const n = columnAt(event);
            if (n > 0) squeezeNext(n);
        });

        new ResizeObserver(() => {
            if (mode === 'squeeze') layoutNow();
        }).observe(strip);
    }

    function buildColumns() {
        if (!strip) createStrip();
        strip.hidden = false;
        cancelAnimationFrame(anim);
        anim = 0;
        cols.forEach(col => col.el.remove());
        cols = [];
        first = 0;
        offset = 0;
        hovered = -1;

        measure();
        for (let n = 0; n < geo.visible; n += 1) {
            const col = makeColumn(wrap(active + n), widthFor(n), gapFor(n));
            strip.append(col.el);
            cols.push(col);
        }
        markActiveColumn();
        render();
    }

    // after a resize, skip any running animation and lay out the end state
    function layoutNow() {
        cancelAnimationFrame(anim);
        anim = 0;
        measure();
        cols.forEach((col, i) => {
            col.w = widthFor(first + i);
            col.gap = gapFor(first + i);
        });
        offset = first * STEP;
        settle();
    }

    /* ---------- switching layouts ---------- */

    function applyMode() {
        const wanted = wideScreen.matches && count > 1 ? 'squeeze' : 'scroll';
        if (wanted === mode) return;
        mode = wanted;

        // switch layouts without the cards' fades and hover transitions
        // playing; they're for slide changes, not for this
        root.setAttribute('data-instant', '');
        requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-instant')));

        if (mode === 'squeeze') {
            root.dataset.mode = 'squeeze';
            scroller.removeAttribute('tabindex'); // nothing to scroll here
            buildColumns();
            setActive(active);
        } else {
            delete root.dataset.mode;
            scroller.setAttribute('tabindex', '0');
            if (strip) strip.hidden = true;
            cancelAnimationFrame(anim);
            anim = 0;
            goal = null;
            scroller.scrollLeft = active * stepSize();
            setActive(active);
            onScrollFrame();
        }
    }

    if (prevBtn) prevBtn.addEventListener('click', () => go(-1, prevBtn));
    if (nextBtn) nextBtn.addEventListener('click', () => go(1, nextBtn));

    // in the strip layout, the arrow keys step through slides from the
    // buttons or the active card's link
    root.addEventListener('keydown', event => {
        if (mode !== 'squeeze') return;
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        if (!event.target.closest('[data-carousel-item], .carousel__btn')) return;
        event.preventDefault();
        go(event.key === 'ArrowRight' ? 1 : -1);
    });

    wideScreen.addEventListener('change', applyMode);

    root.setAttribute('data-ready', '');
    applyMode();
    ready = true;
})();
