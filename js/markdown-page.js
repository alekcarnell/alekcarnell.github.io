/* Markdown project pages (project.html?p=<name>)

   Renders projects/<name>/<name>.md into the article half of
   project.html, with
   the Obsidian flavours of Markdown on top of GitHub's (tables, task lists,
   ~~strikethrough~~, which marked handles itself):

   - YAML frontmatter ("properties"):
       title: Shown large on the left. Falls back to the note's first
              "# heading" (which then isn't repeated in the article), then
              to the file name.
       link / link_label: one external link under the title.
       links: a list of more, each "[Label](https://...)" or a bare URL.
       description: the page's <meta name="description">.
       year: shown at the bottom of the left half.
       credits: a small line at the end of the article.
       band: the picture behind a [!band] callout (below).
   - Pictures: ![alt](path "caption") or ![alt|220](path) (220px wide). A
     picture on a line of its own becomes a figure, its "title" the
     caption; pictures on consecutive lines become a row of them.
   - ![[picture.png]], ![[picture.png|400]] (width) and ![[x.png|alt text]]
   - [[Other note]] and [[Other note|shown text]], which open
     project.html?p=Other note
   - ==highlights==, #tags and %%comments%% (left out of the page)
   - > [!note] Title callouts, foldable with [!note]- (closed) or + (open)
   - two of this site's own: > [!pull] sets a line large between rules,
     > [!band] sets one on the band picture from the "band" property

   Each project is a folder in projects/ holding its note and the pictures
   the note uses (e.g. projects/lancaster/images/), so projects/ opens as
   an Obsidian vault with every picture showing. Paths in the note are
   relative to its folder; ![[logo.webp]] with no folder looks next to the
   note, then in its images/ folder.
   The notes are your own writing, so the HTML they produce is trusted. */

(() => {
    const article = document.querySelector('[data-md-article]');
    const titleEl = document.querySelector('[data-md-title]');
    const linksEl = document.querySelector('[data-md-links]');
    const yearEl = document.querySelector('[data-md-year]');
    if (!article || !window.marked) return;

    const name = new URLSearchParams(location.search).get('p') || '';

    // a folder name in projects/, never a path out of it
    if (!name || /[\\/]/.test(name) || name.startsWith('.')) {
        fail('There is no project here.');
        return;
    }

    // the project's colours (css/project-colours.css), before the note loads
    document.body.dataset.project = name;

    // the project's folder, which the note's paths are relative to
    const NOTES = 'projects/' + encodeURIComponent(name) + '/';

    fetch(NOTES + encodeURIComponent(name) + '.md')
        .then(response => {
            if (!response.ok) throw new Error(response.status);
            return response.text();
        })
        .then(render)
        .catch(() => fail(location.protocol === 'file:'
            ? 'Markdown pages need the site to be served (e.g. python3 -m http.server), not opened as a file.'
            : 'This project could not be found.'));

    function fail(message) {
        titleEl.textContent = 'Not found';
        article.innerHTML = '';
        const p = document.createElement('p');
        p.className = 'md-status';
        p.textContent = message;
        article.append(p);
    }

    /* ---------- frontmatter ---------- */

    function splitFrontmatter(text) {
        const match = text.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
        if (!match) return { props: {}, body: text };
        return { props: parseYaml(match[1]), body: text.slice(match[0].length) };
    }

    // enough YAML for Obsidian properties: "key: value", "key: [a, b]" and
    // "key:" followed by "  - item" lines
    function parseYaml(yaml) {
        const props = {};
        let listKey = null;
        yaml.split(/\r?\n/).forEach(line => {
            const item = line.match(/^\s+-\s+(.*)$/);
            if (item && listKey) {
                props[listKey].push(unquote(item[1]));
                return;
            }
            const pair = line.match(/^([\w-]+):\s*(.*)$/);
            if (!pair) return;
            const [, key, value] = pair;
            if (value === '') {
                props[key] = [];
                listKey = key;
            } else if (/^\[.*\]$/.test(value) && !/^\[[^\]]*\]\(/.test(value)) {
                props[key] = value.slice(1, -1).split(',').map(v => unquote(v.trim())).filter(Boolean);
                listKey = null;
            } else {
                props[key] = unquote(value);
                listKey = null;
            }
        });
        return props;
    }

    function unquote(value) {
        const v = value.trim();
        return /^(["']).*\1$/.test(v) ? v.slice(1, -1) : v;
    }

    /* ---------- Obsidian syntax for marked ---------- */

    const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i;

    // a path in the note, made relative to the page instead
    function notePath(path) {
        if (/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(path)) return path;
        return NOTES + path.split('/').map(encodeURIComponent).join('/');
    }

    function notePage(note, heading) {
        const page = 'project.html?p=' + encodeURIComponent(note.replace(/\.md$/i, ''));
        return heading ? page + '#' + slugify(heading) : page;
    }

    function slugify(text) {
        return text.toLowerCase().trim()
            .replace(/[^\p{L}\p{N}\s-]/gu, '')
            .replace(/\s+/g, '-');
    }

    const escapeHtml = text => text.replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);

    const embed = {
        name: 'wikiEmbed',
        level: 'inline',
        start: src => src.indexOf('![['),
        tokenizer(src) {
            const m = src.match(/^!\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]/);
            if (m) return { type: 'wikiEmbed', raw: m[0], target: m[1].trim(), option: (m[2] || '').trim() };
        },
        renderer({ target, option }) {
            const file = target.split('#')[0];
            if (!IMAGE.test(file)) {
                return `<a href="${escapeHtml(notePage(file))}">${escapeHtml(option || file)}</a>`;
            }
            const size = option.match(/^(\d+)(?:x(\d+))?$/);
            const alt = size ? '' : option;
            const width = size ? ` width="${size[1]}"` : '';
            const height = size && size[2] ? ` height="${size[2]}"` : '';
            // a bare file name, as Obsidian writes it: next to the note, else in images/
            const fallback = file.includes('/') ? '' : ` data-fallback="${escapeHtml(notePath('images/' + file))}"`;
            return `<img src="${escapeHtml(notePath(file))}" alt="${escapeHtml(alt)}"${width}${height}${fallback} loading="lazy">`;
        }
    };

    const wikiLink = {
        name: 'wikiLink',
        level: 'inline',
        start: src => src.indexOf('[['),
        tokenizer(src) {
            const m = src.match(/^\[\[([^\]|#]*)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/);
            if (m) return { type: 'wikiLink', raw: m[0], note: m[1].trim(), heading: (m[2] || '').trim(), alias: (m[3] || '').trim() };
        },
        renderer({ note, heading, alias }) {
            const href = note ? notePage(note, heading) : '#' + slugify(heading);
            const text = alias || [note, heading].filter(Boolean).join(' › ');
            return `<a class="internal-link" href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;
        }
    };

    const highlight = {
        name: 'highlight',
        level: 'inline',
        start: src => src.indexOf('=='),
        tokenizer(src) {
            const m = src.match(/^==(?=\S)([\s\S]*?\S)==/);
            if (m) return { type: 'highlight', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) };
        },
        renderer(token) {
            return `<mark>${this.parser.parseInline(token.tokens)}</mark>`;
        }
    };

    const tag = {
        name: 'tag',
        level: 'inline',
        start(src) {
            const m = src.match(/(^|\s)#[\p{L}_][\p{L}\p{N}_/-]*/u);
            return m ? m.index + m[1].length : undefined;
        },
        tokenizer(src) {
            const m = src.match(/^#([\p{L}_][\p{L}\p{N}_/-]*)/u);
            if (m) return { type: 'tag', raw: m[0], name: m[1] };
        },
        renderer: ({ name }) => `<span class="tag">#${escapeHtml(name)}</span>`
    };

    marked.use({
        gfm: true,
        extensions: [embed, wikiLink, highlight, tag],
        renderer: {
            image({ href, title, text, width, height }) {
                return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}"` +
                    (title ? ` title="${escapeHtml(title)}"` : '') +
                    (width ? ` width="${width}"` : '') +
                    (height ? ` height="${height}"` : '') +
                    ' loading="lazy" decoding="async">';
            }
        },
        walkTokens(token) {
            if (token.type === 'image') {
                token.href = notePath(token.href);
                // Obsidian's ![alt|300](path) and ![alt|300x200](path)
                const size = token.text.match(/^(.*?)\|(\d+)(?:x(\d+))?$/);
                if (size) {
                    token.text = size[1].trim();
                    token.width = size[2];
                    token.height = size[3];
                }
            }
            if (token.type === 'link' && /^[^:#?]+\.md(#.*)?$/i.test(token.href)) {
                const [file, heading] = decodeURI(token.href).split('#');
                token.href = notePage(file, heading);
            }
        }
    });

    /* ---------- callouts ---------- */

    const CALLOUT_COLOURS = [
        ['note info todo', '138, 160, 255'],
        ['abstract summary tldr tip hint important', '83, 223, 221'],
        ['success check done', '68, 207, 110'],
        ['question help faq warning caution attention', '233, 151, 63'],
        ['failure fail missing danger error bug', '251, 70, 76'],
        ['example', '168, 130, 255'],
        ['quote cite', '158, 158, 158']
    ];

    function calloutColour(type) {
        const row = CALLOUT_COLOURS.find(([types]) => types.split(' ').includes(type));
        return row ? row[1] : CALLOUT_COLOURS[0][1];
    }

    function buildCallouts(root, props) {
        root.querySelectorAll('blockquote').forEach(quote => {
            const first = quote.firstElementChild;
            const text = first && first.tagName === 'P' ? first.firstChild : null;
            if (!text || text.nodeType !== Node.TEXT_NODE) return;
            const m = text.data.match(/^\[!([\w-]+)\]([+-]?)[ \t]*([^\n]*)\n?/);
            if (!m) return;

            const type = m[1].toLowerCase();
            const fold = m[2];
            text.data = text.data.slice(m[0].length);
            if (!first.textContent.trim() && !first.querySelector('img')) first.remove();

            // this site's own two (project-page.css)
            if (type === 'pull' || type === 'band') {
                const el = document.createElement(type === 'pull' ? 'blockquote' : 'div');
                el.className = type;
                if (type === 'band' && props.band) {
                    el.style.backgroundImage = `url("${new URL(notePath(props.band), location.href).href}")`;
                }
                el.append(...quote.childNodes);
                quote.replaceWith(el);
                return;
            }

            const box = document.createElement(fold ? 'details' : 'div');
            box.className = 'callout';
            box.dataset.callout = type;
            box.style.setProperty('--callout', calloutColour(type));
            if (fold === '+') box.open = true;

            const title = document.createElement(fold ? 'summary' : 'div');
            title.className = 'callout-title';
            title.textContent = m[3].trim() || type.charAt(0).toUpperCase() + type.slice(1);

            const content = document.createElement('div');
            content.className = 'callout-content';
            content.append(...quote.childNodes);

            box.append(title);
            if (content.textContent.trim() || content.querySelector('img')) box.append(content);
            quote.replaceWith(box);
        });
    }

    /* ---------- figures ---------- */

    // a paragraph of nothing but pictures becomes a figure: one picture, or
    // a row of them; the pictures' titles become the caption
    function buildFigures(root) {
        root.querySelectorAll('img[data-fallback]').forEach(img => {
            img.addEventListener('error', () => {
                const next = img.dataset.fallback;
                img.removeAttribute('data-fallback');
                if (next) img.src = next;
            }, { once: true });
        });

        root.querySelectorAll('img[width]').forEach(img => {
            img.style.width = img.getAttribute('width') + 'px';
        });

        root.querySelectorAll('p').forEach(p => {
            const imgs = [...p.children].filter(el => el.tagName === 'IMG');
            const onlyPictures = imgs.length > 0 && [...p.childNodes].every(node =>
                node.nodeName === 'IMG' || node.nodeName === 'BR' ||
                (node.nodeType === Node.TEXT_NODE && !node.data.trim()));
            if (!onlyPictures) return;

            const caption = imgs.map(img => img.title).filter(Boolean).join(' ');
            imgs.forEach(img => img.removeAttribute('title'));

            const figure = document.createElement('figure');
            if (imgs.length === 1) {
                figure.append(imgs[0]);
            } else {
                const row = document.createElement('div');
                row.className = 'row';
                const n = imgs.length;
                row.style.setProperty('--cols', n <= 4 ? n : (n % 3 === 0 ? 3 : 4));
                row.append(...imgs);
                figure.append(row);
            }
            if (caption) {
                const cap = document.createElement('figcaption');
                cap.textContent = caption;
                figure.append(cap);
            }
            p.replaceWith(figure);
        });
    }

    /* ---------- the page ---------- */

    function render(text) {
        const { props, body } = splitFrontmatter(text);
        const source = body.replace(/%%[\s\S]*?%%/g, '');

        const holder = document.createElement('div');
        holder.innerHTML = marked.parse(source);
        buildCallouts(holder, props);
        buildFigures(holder);
        if (props.credits) {
            const credits = document.createElement('p');
            credits.className = 'credits';
            credits.textContent = props.credits;
            holder.append(credits);
        }

        // the title: properties, else the note's first # heading, else its name
        let title = props.title;
        const firstH1 = holder.querySelector('h1');
        if (!title && firstH1 && firstH1 === holder.firstElementChild) {
            title = firstH1.textContent.trim();
            firstH1.remove();
        }
        title = title || name;

        holder.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach(h => {
            if (!h.id) h.id = slugify(h.textContent);
        });
        holder.querySelectorAll('table').forEach(table => {
            const wrap = document.createElement('div');
            wrap.className = 'md-table';
            table.replaceWith(wrap);
            wrap.append(table);
        });
        holder.querySelectorAll('a[href^="http"]').forEach(a => {
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
        });

        titleEl.textContent = title;
        document.title = `${title} | Alek Carnell`;
        if (props.description) {
            const meta = document.querySelector('meta[name="description"]');
            if (meta) meta.content = props.description;
        }
        renderLinks(props);
        if (yearEl && props.year) yearEl.textContent = props.year;

        article.replaceChildren(...holder.childNodes);

        // a #heading in the address, now that the headings exist
        if (location.hash) {
            const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
            if (target) target.scrollIntoView();
        }
    }

    function renderLinks(props) {
        const links = [];
        if (props.link) links.push({ label: props.link_label || 'Visit', href: props.link });
        [].concat(props.links || []).forEach(entry => {
            const md = String(entry).match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
            if (md) links.push({ label: md[1], href: md[2] });
            else if (entry) links.push({ label: String(entry).replace(/^https?:\/\/(www\.)?/, ''), href: String(entry) });
        });

        linksEl.replaceChildren(...links.map(({ label, href }) => {
            const li = document.createElement('li');
            const a = document.createElement('a');
            a.href = notePath(href);
            if (/^https?:/i.test(href)) {
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
            }
            a.textContent = label + ' ';
            a.insertAdjacentHTML('beforeend', '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 17L17 7M8 7h9v9" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="square"/></svg>');
            li.append(a);
            return li;
        }));
        linksEl.hidden = links.length === 0;
    }
})();
