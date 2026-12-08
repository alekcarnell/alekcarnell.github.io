/* Projects grid canvas: while a square is hovered or focused, the rest of the
   grid becomes one large canvas showing that project's image (data-image on
   the square). The image layer (.project-canvas) sits behind the grid; the
   other squares turn clear so it shows through, and the gridlines stay on top.
   Styles: css/project-grid.css. */
(() => {
    const board = document.querySelector('.project-board');
    if (!board) return;
    const canvas = board.querySelector('.project-canvas');
    const grid = board.querySelector('.project-grid');
    const squares = [...grid.querySelectorAll('.project-square[data-image]')];

    // one image per square, made once and kept, so going back to a project is instant
    const images = new Map();
    function imageFor(square) {
        let img = images.get(square);
        if (!img) {
            img = document.createElement('img');
            img.src = square.dataset.image;
            img.alt = '';
            img.decoding = 'async';
            img.draggable = false;
            canvas.append(img);
            images.set(square, img);
        }
        return img;
    }

    let active = null;

    function show(square) {
        if (square === active) return;
        if (active) {
            active.classList.remove('is-active');
            imageFor(active).classList.remove('is-shown');
        }
        active = square;
        if (!square) {
            board.classList.remove('is-showing');
            return;
        }
        const img = imageFor(square);
        square.classList.add('is-active');
        board.classList.add('is-showing');
        // let a just-created image start at opacity 0 so it fades in
        requestAnimationFrame(() => {
            if (active === square) img.classList.add('is-shown');
        });
    }

    // Mouse and pen only: a tap goes straight to the project page. Over the
    // blank square (pointer-events: none) the target is the grid, so the
    // canvas clears.
    grid.addEventListener('pointerover', e => {
        if (e.pointerType === 'touch') return;
        show(e.target.closest('.project-square[data-image]'));
    });
    grid.addEventListener('pointerleave', () => {
        if (!grid.contains(document.activeElement)) show(null);
    });

    // keyboard: the same as hovering the focused square
    grid.addEventListener('focusin', e => {
        const square = e.target.closest('.project-square[data-image]');
        if (square && square.matches(':focus-visible')) show(square);
    });
    grid.addEventListener('focusout', e => {
        if (!grid.contains(e.relatedTarget)) show(null);
    });

    // fetch the images once the grid is close to the screen, so the first
    // hover doesn't wait on the network
    const warm = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        warm.disconnect();
        squares.forEach(imageFor);
    }, { rootMargin: '400px 0px' });
    warm.observe(grid);
})();
