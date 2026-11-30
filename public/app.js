'use strict';

// ---------- helpers ----------
const $ = (sel) => document.querySelector(sel);

function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

async function api(path, options = {}) {
    const init = { ...options };
    if (init.body && typeof init.body !== 'string') {
        init.body = JSON.stringify(init.body);
        init.headers = { 'Content-Type': 'application/json', ...(init.headers || {}) };
    }
    const res = await fetch(path, init);
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON body */ }
    if (!res.ok) throw new Error((data && data.error) || `${res.status} ${res.statusText}`);
    return data;
}

let toastTimer;
function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

async function withBusy(button, fn) {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Working…';
    try { return await fn(); }
    catch (err) { toast(err.message); }
    finally { button.disabled = false; button.textContent = label; }
}

function fmtDate(s) {
    if (!s) return '';
    const d = new Date(s.replace(' ', 'T') + 'Z');
    return isNaN(d) ? s : d.toLocaleDateString();
}

function storyMeta(s) {
    return [
        s.author ? `by ${s.author}` : null,
        s.domain,
        s.word_count ? `${Number(s.word_count).toLocaleString()} words` : null,
        s.scraped_at ? `saved ${fmtDate(s.scraped_at)}` : null
    ].filter(Boolean).join(' · ');
}

// ---------- state ----------
const state = {
    stories: [],
    collections: [],
    collectionStoryIds: null, // Set of ids when a collection filter is active
    filtered: [],
    shown: 0,
    current: null,
    lastView: 'library'
};
const PAGE = 50;

// ---------- navigation ----------
function showView(name) {
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
    if (name !== 'reader') state.lastView = name;
    window.scrollTo(0, 0);
    if (name === 'collections') renderCollections();
    if (name === 'rss') loadRSS();
}

document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => showView(tab.dataset.view));
});

// ---------- library ----------
async function loadStories() {
    $('#lib-count').textContent = 'Loading stories…';
    try {
        state.stories = await api('/stories');
    } catch (err) {
        $('#lib-count').textContent = `Could not load stories: ${err.message}`;
        return;
    }
    const domains = [...new Set(state.stories.map((s) => s.domain).filter(Boolean))].sort();
    const domainSel = $('#lib-domain');
    const current = domainSel.value;
    domainSel.innerHTML = '<option value="">All sites</option>' +
        domains.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    domainSel.value = current;
    applyFilters();
}

async function loadCollections() {
    try {
        state.collections = await api('/collections');
    } catch (err) {
        toast(`Could not load collections: ${err.message}`);
        state.collections = [];
    }
    const opts = state.collections.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    const libSel = $('#lib-collection');
    const current = libSel.value;
    libSel.innerHTML = '<option value="">All collections</option>' + opts;
    libSel.value = current;
    $('#reader-add-collection').innerHTML = '<option value="">Add to collection…</option>' + opts;
}

function applyFilters() {
    const q = $('#lib-search').value.trim().toLowerCase();
    const domain = $('#lib-domain').value;
    const sort = $('#lib-sort').value;
    const ids = state.collectionStoryIds;

    let list = state.stories.filter((s) => {
        if (ids && !ids.has(s.id)) return false;
        if (domain && s.domain !== domain) return false;
        if (!q) return true;
        return (s.title || '').toLowerCase().includes(q) ||
            (s.author || '').toLowerCase().includes(q) ||
            (s.content || '').toLowerCase().includes(q);
    });

    const by = {
        newest: (a, b) => (b.scraped_at || '').localeCompare(a.scraped_at || ''),
        oldest: (a, b) => (a.scraped_at || '').localeCompare(b.scraped_at || ''),
        title: (a, b) => (a.title || '').localeCompare(b.title || ''),
        longest: (a, b) => (b.word_count || 0) - (a.word_count || 0),
        shortest: (a, b) => (a.word_count || 0) - (b.word_count || 0),
        unread: (a, b) => (a.read_count || 0) - (b.read_count || 0)
    };
    list = list.slice().sort(by[sort] || by.newest);

    state.filtered = list;
    state.shown = 0;
    $('#story-list').innerHTML = '';
    $('#lib-count').textContent = `${list.length.toLocaleString()} of ${state.stories.length.toLocaleString()} stories`;
    renderMore();
}

function renderMore() {
    const next = state.filtered.slice(state.shown, state.shown + PAGE);
    $('#story-list').insertAdjacentHTML('beforeend', next.map((s) => `
        <li class="story-item" data-id="${s.id}">
            <h3>${esc(s.title || 'Untitled')}${s.read_count ? '<span class="badge read">read</span>' : ''}</h3>
            <div class="muted small">${esc(storyMeta(s))}</div>
            <p class="excerpt">${esc((s.content || '').slice(0, 300))}</p>
        </li>`).join(''));
    state.shown += next.length;
    $('#lib-more').hidden = state.shown >= state.filtered.length;
}

let searchTimer;
$('#lib-search').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyFilters, 200);
});
$('#lib-domain').addEventListener('change', applyFilters);
$('#lib-sort').addEventListener('change', applyFilters);
$('#lib-collection').addEventListener('change', async (e) => {
    const id = e.target.value;
    if (!id) {
        state.collectionStoryIds = null;
    } else {
        try {
            const stories = await api(`/collections/${id}/stories`);
            state.collectionStoryIds = new Set(stories.map((s) => s.id));
        } catch (err) {
            toast(err.message);
            return;
        }
    }
    applyFilters();
});
$('#lib-more').addEventListener('click', renderMore);
$('#story-list').addEventListener('click', (e) => {
    const item = e.target.closest('.story-item');
    if (item) openStory(item.dataset.id);
});

// ---------- reader ----------
function renderContent(text) {
    const raw = String(text || '').replace(/\r\n/g, '\n').trim();
    let paras = raw.split(/\n\s*\n/);
    if (paras.length < 3) paras = raw.split(/\n/);
    return paras.map((p) => p.trim()).filter(Boolean)
        .map((p) => `<p>${esc(p)}</p>`).join('') || '<p class="muted">No content.</p>';
}

async function openStory(id) {
    let story;
    try {
        story = await api(`/story/${id}`);
    } catch (err) {
        toast(err.message);
        return;
    }
    state.current = story;
    $('#reader-title').textContent = story.title || 'Untitled';
    $('#reader-meta').textContent = storyMeta(story);
    $('#reader-content').innerHTML = renderContent(story.content);
    const src = $('#reader-source');
    if (story.url) { src.href = story.url; src.hidden = false; } else { src.hidden = true; }
    $('#reader-add-collection').value = '';
    showView('reader');

    api(`/story/${id}/read`, { method: 'POST' }).then(() => {
        const local = state.stories.find((s) => String(s.id) === String(id));
        if (local) local.read_count = (local.read_count || 0) + 1;
    }).catch(() => {});

    const list = $('#similar-list');
    list.innerHTML = '<li class="muted">Loading…</li>';
    try {
        const similar = await api(`/story/${id}/similar?limit=8`);
        list.innerHTML = similar.length
            ? similar.map((s) => `<li><a data-id="${s.id}">${esc(s.title || 'Untitled')}</a></li>`).join('')
            : '<li class="muted">None found.</li>';
    } catch {
        list.innerHTML = '<li class="muted">Unavailable.</li>';
    }
}

$('#similar-list').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-id]');
    if (a) openStory(a.dataset.id);
});
$('#reader-back').addEventListener('click', () => {
    showView(state.lastView);
    if (state.lastView === 'library') applyFilters();
});
$('#reader-add-collection').addEventListener('change', async (e) => {
    const colId = e.target.value;
    if (!colId || !state.current) return;
    try {
        const r = await api(`/collections/${colId}/stories/${state.current.id}`, { method: 'POST' });
        const name = state.collections.find((c) => String(c.id) === colId)?.name || 'collection';
        toast(r.success ? `Added to ${name}` : `Already in ${name}`);
    } catch (err) {
        toast(err.message);
    }
    e.target.value = '';
});
$('#reader-delete').addEventListener('click', async () => {
    const s = state.current;
    if (!s || !confirm(`Delete "${s.title}"? This cannot be undone.`)) return;
    try {
        await api(`/story/${s.id}`, { method: 'DELETE' });
        state.stories = state.stories.filter((x) => x.id !== s.id);
        toast('Story deleted');
        showView('library');
        applyFilters();
    } catch (err) {
        toast(err.message);
    }
});

// ---------- scrape ----------
function scrapeStatusHtml(r, url) {
    if (r.error) return `<span class="status-err">Failed:</span> ${esc(r.error)}`;
    const story = r.story || {};
    const title = esc(story.title || url);
    const link = story.id ? `<a data-id="${story.id}">${title}</a>` : title;
    if (r.skipped) return `<span class="status-skip">Skipped (${esc(r.reason || 'exists')}):</span> ${link}`;
    return `<span class="status-ok">Saved:</span> ${link}`;
}

async function scrapeOne(url) {
    try {
        return await api('/scrape', { method: 'POST', body: { url } });
    } catch (err) {
        return { error: err.message };
    }
}

$('#scrape-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const url = $('#scrape-url').value.trim();
    const button = e.submitter || e.target.querySelector('button');
    withBusy(button, async () => {
        const r = await scrapeOne(url);
        $('#scrape-result').innerHTML = `<p class="result link-list">${scrapeStatusHtml(r, url)}</p>`;
        if (!r.error && !r.skipped) await loadStories();
    });
});

$('#links-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const button = e.submitter || e.target.querySelector('button');
    const keywords = $('#links-keywords').value.split(',').map((k) => k.trim()).filter(Boolean);
    const options = {
        maxLinks: Number($('#links-max').value) || 25,
        sameDomain: $('#links-same').checked,
        keywords
    };
    withBusy(button, async () => {
        const r = await api('/scrape-links', { method: 'POST', body: { url: $('#links-url').value.trim(), options } });
        const links = r.linksToScrape || [];
        if (!links.length) {
            $('#links-result').innerHTML = '<p class="result muted">No links found.</p>';
            return;
        }
        $('#links-result').innerHTML = `
            <p class="result muted">Found ${r.totalFound} links (${r.uniqueLinks} unique). Showing ${links.length}.</p>
            <div class="row small">
                <button type="button" class="btn secondary small" id="links-all">Select all</button>
                <button type="button" class="btn secondary small" id="links-none">Select none</button>
                <button type="button" class="btn small" id="links-go">Scrape selected</button>
            </div>
            <div id="links-picks">
                ${links.map((l, i) => `
                <label class="link-pick">
                    <input type="checkbox" value="${esc(l.url)}" checked>
                    <span><strong>${esc(l.text || 'Untitled')}</strong><br>
                    <span class="muted small">${esc(l.url)}</span>
                    <span class="link-list" id="pick-status-${i}"></span></span>
                </label>`).join('')}
            </div>`;
    });
});

$('#links-result').addEventListener('click', async (e) => {
    const boxes = [...document.querySelectorAll('#links-picks input[type="checkbox"]')];
    if (e.target.id === 'links-all') boxes.forEach((b) => { b.checked = true; });
    if (e.target.id === 'links-none') boxes.forEach((b) => { b.checked = false; });
    if (e.target.id === 'links-go') {
        const button = e.target;
        await withBusy(button, async () => {
            let saved = 0;
            for (let i = 0; i < boxes.length; i++) {
                if (!boxes[i].checked) continue;
                const status = document.getElementById(`pick-status-${i}`);
                status.innerHTML = '<br><span class="muted">Scraping…</span>';
                const r = await scrapeOne(boxes[i].value);
                if (!r.error && !r.skipped) saved++;
                status.innerHTML = '<br>' + scrapeStatusHtml(r, boxes[i].value);
                boxes[i].checked = false;
            }
            toast(`Done. ${saved} new ${saved === 1 ? 'story' : 'stories'} saved.`);
            if (saved) await loadStories();
        });
    }
    const a = e.target.closest('a[data-id]');
    if (a) { e.preventDefault(); openStory(a.dataset.id); }
});

$('#scrape-result').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-id]');
    if (a) openStory(a.dataset.id);
});

// ---------- collections ----------
function renderCollections() {
    const list = $('#collection-list');
    if (!state.collections.length) {
        list.innerHTML = '<li class="muted">No collections yet.</li>';
        return;
    }
    list.innerHTML = state.collections.map((c) => `
        <li class="collection-item" style="--swatch:${esc(c.color || '')}">
            <div>
                <h3>${esc(c.name)}</h3>
                <p class="muted small">${esc(c.description || '')} ${c.description ? '·' : ''} ${c.story_count || 0} stories</p>
            </div>
            <div class="row">
                <button class="btn secondary small" data-action="view" data-id="${c.id}">View</button>
                <button class="btn danger small" data-action="delete" data-id="${c.id}">Delete</button>
            </div>
        </li>`).join('');
}

$('#collection-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    if (btn.dataset.action === 'view') {
        $('#lib-collection').value = id;
        $('#lib-collection').dispatchEvent(new Event('change'));
        showView('library');
    } else if (btn.dataset.action === 'delete') {
        const c = state.collections.find((x) => String(x.id) === id);
        if (!confirm(`Delete collection "${c?.name}"? Stories are kept.`)) return;
        try {
            await api(`/collections/${id}`, { method: 'DELETE' });
            await loadCollections();
            renderCollections();
        } catch (err) {
            toast(err.message);
        }
    }
});

$('#collection-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        await api('/collections', {
            method: 'POST',
            body: { name: $('#col-name').value.trim(), description: $('#col-desc').value.trim(), color: $('#col-color').value }
        });
        e.target.reset();
        await loadCollections();
        renderCollections();
        toast('Collection created');
    } catch (err) {
        toast(err.message);
    }
});

// ---------- RSS ----------
async function loadRSS() {
    try {
        const feeds = await api('/rss-feeds');
        $('#rss-list').innerHTML = feeds.length ? feeds.map((f) => `
            <li class="feed-item">
                <div>
                    <h3>${esc(f.title || f.url)}</h3>
                    <p class="muted small">${esc(f.url)}${f.last_checked ? ` · checked ${esc(fmtDate(f.last_checked))}` : ''}</p>
                </div>
                <div class="row">
                    <button class="btn secondary small" data-action="check" data-id="${f.id}">Check now</button>
                    <button class="btn danger small" data-action="delete" data-id="${f.id}">Delete</button>
                </div>
            </li>`).join('') : '<li class="muted">No feeds yet.</li>';
    } catch (err) {
        $('#rss-list').innerHTML = `<li class="status-err">${esc(err.message)}</li>`;
    }
    loadRSSItems();
}

async function loadRSSItems() {
    try {
        const items = await api('/rss-items/unscraped?limit=50');
        $('#rss-items').innerHTML = items.length
            ? items.map((i) => `<li><a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.title || i.url)}</a></li>`).join('')
            : '<li class="muted">Nothing waiting.</li>';
    } catch (err) {
        $('#rss-items').innerHTML = `<li class="status-err">${esc(err.message)}</li>`;
    }
}

$('#rss-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        await api('/rss-feeds', { method: 'POST', body: { url: $('#rss-url').value.trim(), title: $('#rss-title').value.trim() } });
        e.target.reset();
        toast('Feed added');
        loadRSS();
    } catch (err) {
        toast(err.message);
    }
});

$('#rss-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    if (btn.dataset.action === 'check') {
        await withBusy(btn, async () => {
            const r = await api(`/rss-feeds/${id}/check`, { method: 'POST' });
            toast(`${r.newItems ?? 0} new of ${r.totalItems ?? 0} items`);
            loadRSS();
        });
    } else if (btn.dataset.action === 'delete') {
        if (!confirm('Delete this feed?')) return;
        try {
            await api(`/rss-feeds/${id}`, { method: 'DELETE' });
            loadRSS();
        } catch (err) {
            toast(err.message);
        }
    }
});

$('#rss-refresh-items').addEventListener('click', loadRSSItems);
$('#rss-scrape').addEventListener('click', (e) => withBusy(e.target, async () => {
    const limit = Number($('#rss-scrape-limit').value) || 5;
    const results = await api('/rss-items/scrape', { method: 'POST', body: { limit } });
    const ok = results.filter((r) => r.success).length;
    $('#rss-scrape-result').innerHTML = `<p class="result">${ok} of ${results.length} items scraped.</p>` +
        results.filter((r) => !r.success)
            .map((r) => `<p class="status-err small">${esc(r.item?.title || r.item?.url)}: ${esc(r.error)}</p>`).join('');
    loadRSSItems();
    if (ok) loadStories();
}));

// ---------- export ----------
$('#export-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const button = e.submitter || e.target.querySelector('button');
    const format = $('#export-format').value;
    withBusy(button, async () => {
        const r = await api(`/export?format=${encodeURIComponent(format)}`);
        $('#export-result').innerHTML = `
            <p class="result">Exported ${r.count} stories as ${esc(r.format)}.
            <a class="btn small" href="/download/${encodeURIComponent(r.filename)}">Download ${esc(r.filename)}</a></p>`;
    });
});

// ---------- init ----------
loadCollections();
loadStories();
