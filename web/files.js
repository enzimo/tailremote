import { api } from './api.js';

function formatBytes(n) {
  const num = Number(n) || 0;
  if (num < 1024) return `${num} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = num / 1024;
  let u = 0;
  while (val >= 1024 && u < units.length - 1) {
    val /= 1024;
    u++;
  }
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[u]}`;
}

function formatDate(ms) {
  if (!ms) return '';
  try {
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function svgIcon(paths, size = 15) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

const ICON_FOLDER = ['M2 4.5a1.5 1.5 0 0 1 1.5-1.5h2.7l1.3 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z'];
const ICON_FILE = ['M4 2.25h5.25L12.5 5.5v8.25a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1V3.25a1 1 0 0 1 1-1Z', 'M9.25 2.25V5.5h3.25'];
const ICON_DOWNLOAD = ['M8 2.5v7.5', 'M5 7.5 8 10.5 11 7.5', 'M2.75 13h10.5'];
const ICON_COPY = ['M5.5 5.5h7v8h-7z', 'M3.5 10.5h-1v-8h7v1'];
const ICON_STAR = ['M8 1.9l1.85 3.75 4.15.6-3 2.92.71 4.13L8 11.35 4.29 13.3 5 9.17 2 6.25l4.15-.6z'];
const ICON_HOME = ['M2.5 7.5 8 2.75 13.5 7.5', 'M4 6.75v6a.75.75 0 0 0 .75.75h6.5a.75.75 0 0 0 .75-.75v-6'];
const ICON_DESKTOP = ['M2.25 3.25h11.5a1 1 0 0 1 1 1v6.25a1 1 0 0 1-1 1H2.25a1 1 0 0 1-1-1V4.25a1 1 0 0 1 1-1z', 'M5.5 13.5h5', 'M8 11.5v2'];
const ICON_DRIVE = ['M2.5 5.5A1.5 1.5 0 0 1 4 4h8a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 12 12H4a1.5 1.5 0 0 1-1.5-1.5z', 'M2.5 9.25h11', 'M10.75 10.6h.5'];
const ICON_TERMINAL = ['M2.25 3.25h11.5a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H2.25a1 1 0 0 1-1-1v-7.5a1 1 0 0 1 1-1z', 'M4.5 6.25 6.75 8 4.5 9.75', 'M8.25 9.75h3'];
const BOOKMARKS_STORAGE_KEY = 'tailremote.fileBookmarks';

function splitBreadcrumbs(fullPath, sep) {
  if (!fullPath) return [];
  if (sep === '\\') {
    const unc = fullPath.match(/^(\\\\[^\\]+\\[^\\]+)(?:\\(.*))?$/);
    if (unc) {
      const root = unc[1] + '\\';
      const rest = (unc[2] || '').split('\\').filter(Boolean);
      const out = [{ label: unc[1], path: root }];
      let acc = root;
      for (const seg of rest) {
        acc = acc.endsWith('\\') ? acc + seg : acc + '\\' + seg;
        out.push({ label: seg, path: acc });
      }
      return out;
    }
    const m = fullPath.match(/^([A-Za-z]:\\)(.*)$/);
    if (m) {
      const root = m[1];
      const rest = m[2].split('\\').filter(Boolean);
      const out = [{ label: root, path: root }];
      let acc = root;
      for (const seg of rest) {
        acc = acc.endsWith('\\') ? acc + seg : acc + '\\' + seg;
        out.push({ label: seg, path: acc });
      }
      return out;
    }
    return [{ label: fullPath, path: fullPath }];
  }
  const parts = fullPath.split('/').filter(Boolean);
  const out = [{ label: '/', path: '/' }];
  let acc = '';
  for (const seg of parts) {
    acc += '/' + seg;
    out.push({ label: seg, path: acc });
  }
  return out;
}

function leafOf(path, sep) {
  if (!path) return 'folder';
  let trimmed = path;
  while (trimmed.length > 1 && trimmed.endsWith(sep)) {
    if (sep === '\\' && /^[A-Za-z]:\\$/.test(trimmed)) break;
    trimmed = trimmed.slice(0, -1);
  }
  const idx = trimmed.lastIndexOf(sep);
  return idx >= 0 ? trimmed.slice(idx + 1) || path : trimmed;
}

export function installFileBrowser({
  button,
  modal,
  stage,
  getHost,
  transfer,
  closeOtherPanels,
  onOpenChange,
}) {
  const titleEl = modal.querySelector('#filesTitle');
  const rootsEl = modal.querySelector('#filesRoots');
  const backBtn = modal.querySelector('#filesBack');
  const forwardBtn = modal.querySelector('#filesForward');
  const upBtn = modal.querySelector('#filesUp');
  const breadcrumbsEl = modal.querySelector('#filesBreadcrumbs');
  const pathForm = modal.querySelector('#filesPathForm');
  const pathInput = modal.querySelector('#filesPathInput');
  const bookmarkBtn = modal.querySelector('#filesBookmarkBtn');
  const editPathBtn = modal.querySelector('#filesEditPath');
  const refreshBtn = modal.querySelector('#filesRefresh');
  const hiddenToggle = modal.querySelector('#filesShowHidden');
  const closeBtn = modal.querySelector('#filesClose');
  const uploadFilesBtn = modal.querySelector('#filesUploadBtn');
  const uploadFolderBtn = modal.querySelector('#filesUploadFolderBtn');
  const uploadFilesInput = modal.querySelector('#filesUploadInput');
  const uploadFolderInput = modal.querySelector('#filesUploadFolderInput');
  const mkdirBtn = modal.querySelector('#filesMkdirBtn');
  const mkdirForm = modal.querySelector('#filesMkdirForm');
  const mkdirInput = modal.querySelector('#filesMkdirInput');
  const mkdirCancel = modal.querySelector('#filesMkdirCancel');
  const downloadSelBtn = modal.querySelector('#filesDownloadSelBtn');
  const downloadSelLabel = modal.querySelector('#filesDownloadSelLabel');
  const filterInput = modal.querySelector('#filesFilterInput');
  const selectAllInput = modal.querySelector('#filesSelectAll');
  const tbodyEl = modal.querySelector('#filesBody');
  const emptyEl = modal.querySelector('#filesEmpty');
  const statusEl = modal.querySelector('#filesStatus');
  const cancelDownloadBtn = modal.querySelector('#filesCancelDownloadBtn');
  const dropOverlay = modal.querySelector('#filesDropOverlay');
  const dropLabel = modal.querySelector('#filesDropLabel');

  const STREAM_TO_DISK_THRESHOLD = 128 * 1024 * 1024;
  const MAX_BLOB_FALLBACK_BYTES = 512 * 1024 * 1024;
  const WRITABLE_FLUSH_BYTES = 2 * 1024 * 1024;

  let open = false;
  let currentPath = '';
  let parentPath = '';
  let sep = '/';
  let writable = false;
  let truncated = false;
  let roots = [];
  let bookmarks = [];
  let entries = [];
  let selected = new Set();
  let showHidden = false;
  let filterText = '';
  let loading = false;
  let lastListedAt = 0;
  let listSeq = 0;
  let dragDepth = 0;
  let navHistory = [];
  let navIndex = -1;

  function isOpen() {
    return open;
  }

  function isAbortError(err) {
    return Boolean(err && (err.name === 'AbortError' || err.code === 20));
  }

  function setStatus(text, isError = false) {
    statusEl.textContent = text;
    statusEl.classList.toggle('is-error', isError);
  }

  function updateCancelDownloadButton(activeCount) {
    if (!cancelDownloadBtn) return;
    cancelDownloadBtn.hidden = activeCount === 0;
    cancelDownloadBtn.textContent = activeCount > 1
      ? `Cancel downloads (${activeCount})`
      : 'Cancel download';
  }

  transfer.onActiveDownloadsChange?.(updateCancelDownloadButton);
  if (cancelDownloadBtn) {
    cancelDownloadBtn.onclick = () => {
      transfer.cancelAllDownloads?.();
      setStatus('Download cancelled.');
    };
  }

  function updateNavButtons() {
    if (backBtn) backBtn.disabled = navIndex <= 0 || loading;
    if (forwardBtn) forwardBtn.disabled = navIndex < 0 || navIndex >= navHistory.length - 1 || loading;
    if (upBtn) upBtn.disabled = !parentPath || loading;
  }

  function updateSelectionControls() {
    const visible = visibleEntries();
    const visibleSelectedCount = visible.reduce((n, e) => n + (selected.has(e.path) ? 1 : 0), 0);
    selectAllInput.checked = visible.length > 0 && visibleSelectedCount === visible.length;
    selectAllInput.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < visible.length;
    const totalSel = selected.size;
    downloadSelBtn.disabled = totalSel === 0;
    const labelText = totalSel > 0 ? `Download (${totalSel})` : 'Download selected';
    if (downloadSelLabel) downloadSelLabel.textContent = labelText;
    else downloadSelBtn.textContent = labelText;
  }

  function visibleEntries() {
    const q = filterText.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.name.toLowerCase().includes(q));
  }

  function normalizePathKey(p) {
    if (!p) return '';
    let s = String(p).trim();
    if (sep === '\\') {
      s = s.replace(/\//g, '\\');
      const unc = s.match(/^(\\\\[^\\]+\\[^\\]+)(?:\\(.*))?$/);
      if (unc) {
        const root = unc[1] + '\\';
        const rest = (unc[2] || '').replace(/\\+$/, '');
        return (rest ? root + rest : root).toLowerCase();
      }
      while (s.length > 3 && s.endsWith('\\')) s = s.slice(0, -1);
      if (/^[A-Za-z]:$/.test(s)) s += '\\';
      return s.toLowerCase();
    }
    while (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
    return s;
  }

  function loadCachedBookmarks() {
    try {
      const raw = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((b) => b && typeof b.path === 'string' && b.path.trim());
    } catch {
      return [];
    }
  }

  function saveCachedBookmarks(list) {
    try {
      localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(list));
    } catch {}
  }

  function isBookmarked(targetPath) {
    const key = normalizePathKey(targetPath);
    if (!key) return false;
    return bookmarks.some((b) => normalizePathKey(b.path) === key);
  }

  function updateNavBookmarkButton() {
    if (!bookmarkBtn) return;
    const saved = Boolean(currentPath) && isBookmarked(currentPath);
    bookmarkBtn.disabled = !currentPath;
    bookmarkBtn.setAttribute('aria-pressed', String(saved));
    bookmarkBtn.title = saved ? 'Remove bookmark for this folder' : 'Bookmark this folder';
    bookmarkBtn.setAttribute('aria-label', bookmarkBtn.title);
  }

  async function refreshBookmarks() {
    if (bookmarks.length === 0) {
      const cached = loadCachedBookmarks();
      if (cached.length > 0) {
        bookmarks = cached;
        renderRoots();
        updateNavBookmarkButton();
      }
    }
    try {
      const data = await api('/api/files/bookmarks');
      if (Array.isArray(data?.bookmarks)) {
        bookmarks = data.bookmarks;
        saveCachedBookmarks(bookmarks);
        renderRoots();
        updateNavBookmarkButton();
        if (entries.length > 0) renderEntries();
      }
    } catch {}
  }

  async function toggleBookmark(targetPath, preferredName = '') {
    if (!targetPath) return;
    const label = preferredName || leafOf(targetPath, sep);
    const key = normalizePathKey(targetPath);
    const removing = isBookmarked(targetPath);
    try {
      if (removing) {
        const data = await api('/api/files/bookmarks', 'DELETE', { path: targetPath });
        if (Array.isArray(data?.bookmarks)) bookmarks = data.bookmarks;
        else bookmarks = bookmarks.filter((b) => normalizePathKey(b.path) !== key);
        saveCachedBookmarks(bookmarks);
        transfer.showToast(`Removed bookmark "${label}"`, 2000);
      } else {
        const data = await api('/api/files/bookmarks', 'POST', { path: targetPath, name: label });
        if (Array.isArray(data?.bookmarks)) bookmarks = data.bookmarks;
        else bookmarks = [...bookmarks.filter((b) => normalizePathKey(b.path) !== key), { name: label, path: targetPath }];
        saveCachedBookmarks(bookmarks);
        transfer.showToast(`Bookmarked "${label}"`, 2000);
      }
    } catch (err) {
      if (err?.status === 404) {
        // Fallback to per-origin localStorage on older hosts without /api/files/bookmarks.
        if (removing) {
          bookmarks = bookmarks.filter((b) => normalizePathKey(b.path) !== key);
          transfer.showToast(`Removed bookmark "${label}"`, 2000);
        } else {
          bookmarks = [...bookmarks.filter((b) => normalizePathKey(b.path) !== key), { name: label, path: targetPath }];
          transfer.showToast(`Bookmarked "${label}"`, 2000);
        }
        saveCachedBookmarks(bookmarks);
      } else {
        setStatus(err?.message || 'Could not update bookmark.', true);
        return;
      }
    }
    renderRoots();
    updateNavBookmarkButton();
    if (entries.length > 0) renderEntries();
  }

  function bookmarkDisplayLabel(bm, nameCounts) {
    const base = bm.name || leafOf(bm.path, sep);
    if ((nameCounts.get(base.toLowerCase()) || 0) <= 1) return base;
    const parts = bm.path.split(sep === '\\' ? '\\' : '/').filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
    }
    return bm.path;
  }

  function rootIconFor(kind) {
    if (kind === 'home') return ICON_HOME;
    if (kind === 'desktop') return ICON_DESKTOP;
    if (kind === 'downloads') return ICON_DOWNLOAD;
    if (kind === 'documents') return ICON_FOLDER;
    if (kind === 'wsl') return ICON_TERMINAL;
    return ICON_DRIVE;
  }

  function renderRoots() {
    const frag = document.createDocumentFragment();
    const curKey = normalizePathKey(currentPath);
    for (const r of roots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = r.kind === 'wsl' ? 'filesRootPill is-wsl' : 'filesRootPill';
      const active = curKey === normalizePathKey(r.path);
      btn.setAttribute('aria-pressed', String(active));
      btn.title = r.path;
      btn.append(svgIcon(rootIconFor(r.kind), 13));
      btn.append(el('span', r.name));
      btn.onclick = () => { void loadDirectory(r.path); };
      frag.append(btn);
    }

    if (bookmarks.length > 0) {
      if (roots.length > 0) {
        const divider = el('span', '', 'filesRootsDivider');
        divider.setAttribute('aria-hidden', 'true');
        frag.append(divider);
      }
      const nameCounts = new Map();
      for (const bm of bookmarks) {
        const base = (bm.name || leafOf(bm.path, sep)).toLowerCase();
        nameCounts.set(base, (nameCounts.get(base) || 0) + 1);
      }
      for (const bm of bookmarks) {
        const chip = el('span', '', 'filesBookmarkChip');
        const active = curKey === normalizePathKey(bm.path);
        chip.dataset.active = String(active);

        const goBtn = document.createElement('button');
        goBtn.type = 'button';
        goBtn.className = 'filesBookmarkGo';
        goBtn.title = bm.path;
        goBtn.append(svgIcon(ICON_STAR, 12));
        goBtn.append(el('span', bookmarkDisplayLabel(bm, nameCounts)));
        goBtn.onclick = () => { void loadDirectory(bm.path); };

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'filesBookmarkRemove';
        rmBtn.textContent = '×';
        rmBtn.title = `Remove bookmark "${bm.name || leafOf(bm.path, sep)}"`;
        rmBtn.setAttribute('aria-label', rmBtn.title);
        rmBtn.onclick = (e) => {
          e.stopPropagation();
          void toggleBookmark(bm.path, bm.name);
        };

        chip.append(goBtn, rmBtn);
        frag.append(chip);
      }
    }

    rootsEl.replaceChildren(frag);
  }

  function renderBreadcrumbs() {
    const crumbs = splitBreadcrumbs(currentPath, sep);
    const frag = document.createDocumentFragment();
    crumbs.forEach((c, idx) => {
      if (idx > 0) {
        frag.append(el('span', '›', 'filesCrumbSep'));
      }
      const btn = el('button', c.label, 'filesCrumb');
      btn.type = 'button';
      if (idx === crumbs.length - 1) btn.classList.add('current');
      btn.title = c.path;
      btn.onclick = () => { void loadDirectory(c.path); };
      frag.append(btn);
    });
    breadcrumbsEl.replaceChildren(frag);
    updateNavButtons();
    pathInput.value = currentPath;
    dropLabel.textContent = `Drop files or folders to upload to "${leafOf(currentPath, sep)}"`;
    uploadFilesBtn.disabled = !writable || !currentPath;
    uploadFolderBtn.disabled = !writable || !currentPath;
    mkdirBtn.disabled = !writable || !currentPath;
    updateNavBookmarkButton();
  }

  function renderEntries() {
    const list = visibleEntries();
    const frag = document.createDocumentFragment();
    for (const entry of list) {
      const tr = document.createElement('tr');
      tr.className = entry.isDir ? 'filesRow is-dir' : 'filesRow';
      if (selected.has(entry.path)) tr.classList.add('is-selected');

      const tdSel = document.createElement('td');
      tdSel.className = 'filesColCheck';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'filesCheck';
      cb.checked = selected.has(entry.path);
      cb.setAttribute('aria-label', `Select ${entry.name}`);
      cb.onchange = () => {
        if (cb.checked) selected.add(entry.path);
        else selected.delete(entry.path);
        tr.classList.toggle('is-selected', cb.checked);
        updateSelectionControls();
      };
      tdSel.append(cb);

      const tdName = document.createElement('td');
      tdName.className = 'filesColName';
      const nameBtn = document.createElement('button');
      nameBtn.type = 'button';
      nameBtn.className = 'filesNameBtn';
      nameBtn.title = entry.path;
      nameBtn.append(svgIcon(entry.isDir ? ICON_FOLDER : ICON_FILE, 15));
      nameBtn.append(el('span', entry.name, 'filesNameText'));
      nameBtn.onclick = () => {
        if (entry.isDir) {
          void loadDirectory(entry.path);
        } else {
          cb.checked = !cb.checked;
          if (cb.checked) selected.add(entry.path);
          else selected.delete(entry.path);
          tr.classList.toggle('is-selected', cb.checked);
          updateSelectionControls();
        }
      };
      tdName.append(nameBtn);

      const tdSize = el('td', entry.isDir ? '—' : formatBytes(entry.size), 'filesColSize');
      const tdMod = el('td', formatDate(entry.modifiedMs), 'filesColMod');

      const tdAct = document.createElement('td');
      tdAct.className = 'filesColActions';
      if (entry.isDir) {
        const saved = isBookmarked(entry.path);
        const bmBtn = document.createElement('button');
        bmBtn.type = 'button';
        bmBtn.className = saved ? 'filesRowBtn is-bookmarked' : 'filesRowBtn';
        bmBtn.title = saved ? `Remove bookmark "${entry.name}"` : `Bookmark folder "${entry.name}"`;
        bmBtn.setAttribute('aria-label', bmBtn.title);
        bmBtn.setAttribute('aria-pressed', String(saved));
        bmBtn.append(svgIcon(ICON_STAR, 14));
        bmBtn.onclick = () => { void toggleBookmark(entry.path, entry.name); };
        tdAct.append(bmBtn);
      }
      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'filesRowBtn';
      dlBtn.title = entry.isDir ? `Download folder "${entry.name}"` : `Download "${entry.name}"`;
      dlBtn.setAttribute('aria-label', dlBtn.title);
      dlBtn.append(svgIcon(ICON_DOWNLOAD, 14));
      dlBtn.onclick = () => {
        if (entry.isDir) {
          void downloadEntries([entry]);
        } else {
          void downloadSingleFile(entry);
        }
      };

      const cpBtn = document.createElement('button');
      cpBtn.type = 'button';
      cpBtn.className = 'filesRowBtn';
      cpBtn.title = 'Copy remote path';
      cpBtn.setAttribute('aria-label', `Copy path for ${entry.name}`);
      cpBtn.append(svgIcon(ICON_COPY, 14));
      cpBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(entry.path);
          transfer.showToast(`Copied path: ${entry.name}`, 2000);
        } catch {
          setStatus(entry.path);
        }
      };
      tdAct.append(dlBtn, cpBtn);

      tr.append(tdSel, tdName, tdSize, tdMod, tdAct);
      frag.append(tr);
    }
    tbodyEl.replaceChildren(frag);
    emptyEl.hidden = list.length > 0 || loading;
    emptyEl.textContent = filterText.trim()
      ? 'No files match this filter.'
      : 'This folder is empty.';
    updateSelectionControls();

    if (!loading) {
      const parts = [`${list.length} item${list.length === 1 ? '' : 's'}`];
      if (truncated) parts.push('showing first 5,000');
      if (!writable) parts.push('read-only folder');
      setStatus(parts.join(' · '));
    }
  }

  async function loadDirectory(targetPath = '', { historyMode = 'push' } = {}) {
    const seq = ++listSeq;
    loading = true;
    selected.clear();
    updateSelectionControls();
    updateNavButtons();
    setStatus('Loading…');
    try {
      const qs = new URLSearchParams();
      if (targetPath) qs.set('path', targetPath);
      if (showHidden) qs.set('showHidden', '1');
      const data = await api('/api/files/list' + (qs.toString() ? '?' + qs.toString() : ''));
      if (seq !== listSeq) return false;
      currentPath = data.path || '';
      parentPath = data.parent || '';
      sep = data.sep || '/';
      writable = Boolean(data.writable);
      truncated = Boolean(data.truncated);
      roots = Array.isArray(data.roots) ? data.roots : [];
      entries = Array.isArray(data.entries) ? data.entries : [];
      lastListedAt = Date.now();
      loading = false;
      if (currentPath) {
        const curKey = normalizePathKey(currentPath);
        if (historyMode === 'push') {
          const prevKey = navIndex >= 0 ? normalizePathKey(navHistory[navIndex]) : '';
          if (curKey !== prevKey) {
            navHistory = navHistory.slice(0, navIndex + 1);
            navHistory.push(currentPath);
            if (navHistory.length > 64) {
              navHistory.shift();
            }
            navIndex = navHistory.length - 1;
          }
        } else if (historyMode === 'replace') {
          if (navIndex >= 0) navHistory[navIndex] = currentPath;
          else {
            navHistory = [currentPath];
            navIndex = 0;
          }
        }
      }
      pathForm.hidden = true;
      breadcrumbsEl.hidden = false;
      renderRoots();
      renderBreadcrumbs();
      renderEntries();
      return true;
    } catch (err) {
      if (seq !== listSeq) return false;
      loading = false;
      updateNavButtons();
      setStatus(err?.message || 'Could not load folder.', true);
      return false;
    }
  }

  function goBack() {
    if (navIndex <= 0) return;
    navIndex -= 1;
    updateNavButtons();
    void loadDirectory(navHistory[navIndex], { historyMode: 'none' });
  }

  function goForward() {
    if (navIndex < 0 || navIndex >= navHistory.length - 1) return;
    navIndex += 1;
    updateNavButtons();
    void loadDirectory(navHistory[navIndex], { historyMode: 'none' });
  }

  async function ensureFreshFolderLease() {
    if (!currentPath) return false;
    if (Date.now() - lastListedAt < 8 * 60 * 1000) return true;
    return loadDirectory(currentPath);
  }

  function triggerBrowserDownload(token, name) {
    const a = document.createElement('a');
    a.href = '/api/files/download?token=' + encodeURIComponent(token) + '&fast=1';
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
  }

  function saveBlobAsFile(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function mergeChunks(chunks, totalLength) {
    if (chunks.length === 1) return chunks[0];
    const out = new Uint8Array(totalLength);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  }

  async function streamResponseToWritable(resp, writableStream, signal, onChunkBytes) {
    if (!resp.body) {
      if (signal.aborted) {
        try { await writableStream.abort(); } catch {}
        throw new DOMException('Download cancelled', 'AbortError');
      }
      const blob = await resp.blob();
      if (signal.aborted) {
        try { await writableStream.abort(); } catch {}
        throw new DOMException('Download cancelled', 'AbortError');
      }
      onChunkBytes(blob.size);
      await writableStream.write(blob);
      await writableStream.close();
      return;
    }

    const reader = resp.body.getReader();
    const pending = [];
    let pendingBytes = 0;

    try {
      while (true) {
        if (signal.aborted) {
          throw new DOMException('Download cancelled', 'AbortError');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (signal.aborted) {
          throw new DOMException('Download cancelled', 'AbortError');
        }
        if (value && value.byteLength > 0) {
          onChunkBytes(value.byteLength);
          pending.push(value);
          pendingBytes += value.byteLength;
          if (pendingBytes >= WRITABLE_FLUSH_BYTES) {
            const batch = mergeChunks(pending, pendingBytes);
            pending.length = 0;
            pendingBytes = 0;
            await writableStream.write(batch);
          }
        }
      }
      if (signal.aborted) {
        throw new DOMException('Download cancelled', 'AbortError');
      }
      if (pendingBytes > 0) {
        const batch = mergeChunks(pending, pendingBytes);
        pending.length = 0;
        pendingBytes = 0;
        await writableStream.write(batch);
      }
      await writableStream.close();
    } catch (err) {
      pending.length = 0;
      try { await reader.cancel(); } catch {}
      try { await writableStream.abort(); } catch {}
      throw err;
    }
  }

  async function streamResponseToBlob(resp, signal, onChunkBytes) {
    if (!resp.body) {
      const blob = await resp.blob();
      if (signal.aborted) throw new DOMException('Download cancelled', 'AbortError');
      onChunkBytes(blob.size);
      return blob;
    }
    const reader = resp.body.getReader();
    const chunks = [];
    try {
      while (true) {
        if (signal.aborted) throw new DOMException('Download cancelled', 'AbortError');
        const { done, value } = await reader.read();
        if (done) break;
        if (signal.aborted) throw new DOMException('Download cancelled', 'AbortError');
        if (value && value.byteLength > 0) {
          chunks.push(value);
          onChunkBytes(value.byteLength);
        }
      }
      if (signal.aborted) throw new DOMException('Download cancelled', 'AbortError');
      return new Blob(chunks);
    } catch (err) {
      chunks.length = 0;
      try { await reader.cancel(); } catch {}
      throw err;
    }
  }

  async function pickSaveFileHandle(suggestedName) {
    if (typeof window.showSaveFilePicker !== 'function') return { handle: null, cancelled: false };
    try {
      const handle = await window.showSaveFilePicker({ suggestedName, startIn: 'downloads' });
      return { handle, cancelled: false };
    } catch (err) {
      if (isAbortError(err)) return { handle: null, cancelled: true };
      try {
        const handle = await window.showSaveFilePicker({ suggestedName });
        return { handle, cancelled: false };
      } catch (err2) {
        if (isAbortError(err2)) return { handle: null, cancelled: true };
        return { handle: null, cancelled: false };
      }
    }
  }

  async function pickDirectoryHandle() {
    if (typeof window.showDirectoryPicker !== 'function') return { handle: null, cancelled: false };
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite', startIn: 'downloads' });
      return { handle, cancelled: false };
    } catch (err) {
      if (isAbortError(err)) return { handle: null, cancelled: true };
      try {
        const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
        return { handle, cancelled: false };
      } catch (err2) {
        if (isAbortError(err2)) return { handle: null, cancelled: true };
        return { handle: null, cancelled: false };
      }
    }
  }

  async function downloadSingleFile(entry) {
    let fileHandle = null;
    if ((entry.size || 0) > STREAM_TO_DISK_THRESHOLD && typeof window.showSaveFilePicker === 'function') {
      const picked = await pickSaveFileHandle(entry.name);
      if (picked.cancelled) {
        setStatus('Download cancelled.');
        return;
      }
      fileHandle = picked.handle;
    }

    const controller = new AbortController();
    const dlJob = transfer.createDownloadJob({
      title: entry.name,
      totalBytes: entry.size || 0,
      totalFiles: 1,
      statusText: 'Preparing…',
      onCancel: () => controller.abort(),
    });

    try {
      const prep = await api('/api/files/prepare-download', 'POST', { path: entry.path }, { signal: controller.signal });
      const fileName = prep.name || entry.name;
      const totalSize = Number(prep.size) || entry.size || 0;
      dlJob.setTotals(totalSize, 1);

      if (!fileHandle && totalSize > MAX_BLOB_FALLBACK_BYTES) {
        triggerBrowserDownload(prep.token, fileName);
        dlJob.finish('Started in browser');
        transfer.showToast(`Downloading ${fileName} (${formatBytes(totalSize)})`, 2500);
        return;
      }

      const resp = await fetch('/api/files/download?token=' + encodeURIComponent(prep.token) + '&fast=1', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!resp.ok) throw new Error(`Failed to download ${fileName} (HTTP ${resp.status})`);

      let loaded = 0;
      const onBytes = (delta) => {
        loaded += delta;
        dlJob.setProgress(loaded, 0, fileName);
      };

      if (fileHandle) {
        const writableStream = await fileHandle.createWritable();
        await streamResponseToWritable(resp, writableStream, controller.signal, onBytes);
        dlJob.finish('Saved');
      } else {
        const blob = await streamResponseToBlob(resp, controller.signal, onBytes);
        saveBlobAsFile(blob, fileName);
        dlJob.finish('Saved to Downloads');
      }
    } catch (err) {
      if (isAbortError(err) || dlJob.isCancelled()) {
        dlJob.cancel();
        setStatus('Download cancelled.');
      } else {
        dlJob.fail(err?.message || 'Download failed.');
        setStatus(err?.message || 'Download failed.', true);
      }
    }
  }

  async function collectRemoteTree(targetEntries, signal) {
    const files = [];
    const dirs = [];
    const MAX_FILES = 2000;
    const MAX_DEPTH = 16;

    async function walk(dirPath, relPrefix, depth) {
      if (signal?.aborted) throw new DOMException('Download cancelled', 'AbortError');
      if (depth > MAX_DEPTH || files.length >= MAX_FILES) return;
      const qs = new URLSearchParams({ path: dirPath });
      if (showHidden) qs.set('showHidden', '1');
      const data = await api('/api/files/list?' + qs.toString(), 'GET', undefined, { signal });
      const list = Array.isArray(data.entries) ? data.entries : [];
      for (const item of list) {
        if (signal?.aborted) throw new DOMException('Download cancelled', 'AbortError');
        if (files.length >= MAX_FILES) break;
        const rel = relPrefix ? `${relPrefix}/${item.name}` : item.name;
        if (item.isDir) {
          dirs.push(rel);
          await walk(item.path, rel, depth + 1);
        } else {
          files.push({ path: item.path, name: item.name, relPath: rel, size: item.size || 0 });
        }
      }
    }

    for (const e of targetEntries) {
      if (signal?.aborted) throw new DOMException('Download cancelled', 'AbortError');
      if (e.isDir) {
        dirs.push(e.name);
        await walk(e.path, e.name, 1);
      } else {
        files.push({ path: e.path, name: e.name, relPath: e.name, size: e.size || 0 });
      }
    }
    return { files, dirs };
  }

  async function ensureSubdirHandle(rootHandle, segments) {
    let dir = rootHandle;
    for (const seg of segments) {
      if (!seg) continue;
      dir = await dir.getDirectoryHandle(seg, { create: true });
    }
    return dir;
  }

  async function downloadEntries(targetEntries) {
    if (!targetEntries.length) return;
    if (targetEntries.length === 1 && !targetEntries[0].isDir) {
      await downloadSingleFile(targetEntries[0]);
      return;
    }

    const hasFolder = targetEntries.some((e) => e.isDir);
    const picked = await pickDirectoryHandle();
    if (picked.cancelled) {
      setStatus('Download cancelled.');
      return;
    }
    const dirHandle = picked.handle;

    const controller = new AbortController();
    const batchTitle = targetEntries.length === 1
      ? `${targetEntries[0].name}/`
      : `${targetEntries.length} items`;
    const dlJob = transfer.createDownloadJob({
      title: batchTitle,
      totalBytes: 0,
      totalFiles: targetEntries.length,
      statusText: hasFolder ? 'Scanning remote folders…' : 'Preparing files…',
      onCancel: () => controller.abort(),
    });

    try {
      const { files, dirs } = await collectRemoteTree(targetEntries, controller.signal);
      if (files.length === 0 && dirs.length === 0) {
        dlJob.finish('Empty folder');
        setStatus('Nothing to download (empty folder).');
        return;
      }

      const totalBytes = files.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
      dlJob.setTotals(totalBytes, Math.max(1, files.length));

      if (dirHandle) {
        for (const d of dirs) {
          if (controller.signal.aborted) throw new DOMException('Download cancelled', 'AbortError');
          await ensureSubdirHandle(dirHandle, d.split('/'));
        }
        let totalDoneBytes = 0;
        for (let i = 0; i < files.length; i++) {
          if (controller.signal.aborted) throw new DOMException('Download cancelled', 'AbortError');
          const f = files[i];
          dlJob.setProgress(totalDoneBytes, i, f.name);
          const prep = await api('/api/files/prepare-download', 'POST', { path: f.path }, { signal: controller.signal });
          const resp = await fetch('/api/files/download?token=' + encodeURIComponent(prep.token) + '&fast=1', {
            credentials: 'same-origin',
            cache: 'no-store',
            signal: controller.signal,
          });
          if (!resp.ok) throw new Error(`Failed to download ${f.name} (HTTP ${resp.status})`);
          const segs = f.relPath.split('/');
          const leaf = segs.pop();
          const parentDir = await ensureSubdirHandle(dirHandle, segs);
          const fh = await parentDir.getFileHandle(leaf, { create: true });
          const writableStream = await fh.createWritable();
          await streamResponseToWritable(resp, writableStream, controller.signal, (delta) => {
            totalDoneBytes += delta;
            dlJob.setProgress(totalDoneBytes, i, f.name);
          });
          dlJob.setProgress(totalDoneBytes, i + 1, f.name);
        }
        dlJob.finish(`Saved to ${dirHandle.name}`);
        setStatus(`Saved ${files.length} file${files.length === 1 ? '' : 's'} to ${dirHandle.name}.`);
      } else {
        let totalDoneBytes = 0;
        for (let i = 0; i < files.length; i++) {
          if (controller.signal.aborted) throw new DOMException('Download cancelled', 'AbortError');
          const f = files[i];
          dlJob.setProgress(totalDoneBytes, i, f.name);
          const prep = await api('/api/files/prepare-download', 'POST', { path: f.path }, { signal: controller.signal });
          const fileName = prep.name || f.name;
          if ((prep.size || f.size || 0) > MAX_BLOB_FALLBACK_BYTES) {
            triggerBrowserDownload(prep.token, fileName);
            totalDoneBytes += Number(prep.size) || f.size || 0;
            dlJob.setProgress(totalDoneBytes, i + 1, fileName);
            continue;
          }
          const resp = await fetch('/api/files/download?token=' + encodeURIComponent(prep.token) + '&fast=1', {
            credentials: 'same-origin',
            cache: 'no-store',
            signal: controller.signal,
          });
          if (!resp.ok) throw new Error(`Failed to download ${fileName} (HTTP ${resp.status})`);
          const blob = await streamResponseToBlob(resp, controller.signal, (delta) => {
            totalDoneBytes += delta;
            dlJob.setProgress(totalDoneBytes, i, fileName);
          });
          saveBlobAsFile(blob, fileName);
          dlJob.setProgress(totalDoneBytes, i + 1, fileName);
        }
        dlJob.finish('Saved to Downloads');
      }
    } catch (err) {
      if (isAbortError(err) || dlJob.isCancelled()) {
        dlJob.cancel();
        setStatus('Download cancelled.');
      } else {
        dlJob.fail(err?.message || 'Download failed.');
        setStatus(err?.message || 'Download failed.', true);
      }
    }
  }

  async function startUploadFromFileList(fileList, isFolderPicker) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    if (!writable || !currentPath) {
      setStatus('This folder is not writable.', true);
      return;
    }
    const ok = await ensureFreshFolderLease();
    if (!ok) return;

    const topSet = new Set();
    const items = files.map((file) => {
      const rel = isFolderPicker && file.webkitRelativePath
        ? file.webkitRelativePath.replace(/\\/g, '/').replace(/^\/+/, '')
        : '';
      topSet.add(rel ? rel.split('/')[0] : file.name);
      return {
        file,
        isDir: false,
        name: file.name,
        relPath: rel,
        size: file.size || 0,
        status: 'pending',
        uploadedBytes: 0,
      };
    });
    const dest = currentPath;
    transfer.uploadToFolder(items, Array.from(topSet), dest, leafOf(dest, sep), (succeeded) => {
      if (succeeded && open && currentPath === dest) {
        void loadDirectory(currentPath);
      }
    });
  }

  function openBrowser() {
    if (open) return;
    closeOtherPanels?.();
    open = true;
    modal.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    const hostName = getHost()?.name || 'Host';
    titleEl.textContent = `${hostName} · Files`;
    onOpenChange?.(true);
    void refreshBookmarks();
    if (!currentPath) {
      void loadDirectory('');
    } else {
      void loadDirectory(currentPath, { historyMode: 'replace' });
    }
  }

  function closeBrowser() {
    if (!open) return;
    open = false;
    modal.hidden = true;
    mkdirForm.hidden = true;
    pathForm.hidden = true;
    breadcrumbsEl.hidden = false;
    dropOverlay.hidden = true;
    dragDepth = 0;
    button.setAttribute('aria-expanded', 'false');
    onOpenChange?.(false);
    stage.focus({ preventScroll: true });
  }

  button.onclick = () => {
    if (open) closeBrowser();
    else openBrowser();
  };
  closeBtn.onclick = closeBrowser;
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeBrowser();
  });
  window.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!mkdirForm.hidden) {
        mkdirForm.hidden = true;
      } else if (!pathForm.hidden) {
        pathForm.hidden = true;
        breadcrumbsEl.hidden = false;
      } else {
        closeBrowser();
      }
      return;
    }
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if ((e.altKey && e.key === 'ArrowLeft') || (e.metaKey && e.key === '[')) {
      e.preventDefault();
      e.stopPropagation();
      goBack();
    } else if ((e.altKey && e.key === 'ArrowRight') || (e.metaKey && e.key === ']')) {
      e.preventDefault();
      e.stopPropagation();
      goForward();
    } else if (e.altKey && e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (parentPath) void loadDirectory(parentPath);
    }
  });

  modal.addEventListener('mouseup', (e) => {
    if (!open) return;
    if (e.button === 3) {
      e.preventDefault();
      goBack();
    } else if (e.button === 4) {
      e.preventDefault();
      goForward();
    }
  });

  if (backBtn) backBtn.onclick = goBack;
  if (forwardBtn) forwardBtn.onclick = goForward;
  upBtn.onclick = () => {
    if (parentPath) void loadDirectory(parentPath);
  };
  refreshBtn.onclick = () => { void loadDirectory(currentPath, { historyMode: 'replace' }); };
  hiddenToggle.onchange = () => {
    showHidden = hiddenToggle.checked;
    void loadDirectory(currentPath, { historyMode: 'replace' });
  };
  if (bookmarkBtn) {
    bookmarkBtn.onclick = () => {
      if (currentPath) void toggleBookmark(currentPath, leafOf(currentPath, sep));
    };
  }
  editPathBtn.onclick = () => {
    const showForm = pathForm.hidden;
    pathForm.hidden = !showForm;
    breadcrumbsEl.hidden = showForm;
    if (showForm) {
      pathInput.value = currentPath;
      pathInput.focus();
      pathInput.select();
    }
  };
  pathForm.onsubmit = (e) => {
    e.preventDefault();
    const next = pathInput.value.trim();
    if (next) void loadDirectory(next);
  };

  uploadFilesBtn.onclick = () => {
    uploadFilesInput.value = '';
    uploadFilesInput.click();
  };
  uploadFilesInput.onchange = () => { void startUploadFromFileList(uploadFilesInput.files, false); };

  uploadFolderBtn.onclick = () => {
    uploadFolderInput.value = '';
    uploadFolderInput.click();
  };
  uploadFolderInput.onchange = () => { void startUploadFromFileList(uploadFolderInput.files, true); };

  mkdirBtn.onclick = () => {
    mkdirForm.hidden = !mkdirForm.hidden;
    if (!mkdirForm.hidden) {
      mkdirInput.value = '';
      mkdirInput.focus();
    }
  };
  mkdirCancel.onclick = () => { mkdirForm.hidden = true; };
  mkdirForm.onsubmit = async (e) => {
    e.preventDefault();
    const name = mkdirInput.value.trim();
    if (!name || !currentPath) return;
    try {
      await api('/api/files/mkdir', 'POST', { path: currentPath, name });
      mkdirForm.hidden = true;
      mkdirInput.value = '';
      transfer.showToast(`Created folder "${name}"`, 2000);
      await loadDirectory(currentPath);
    } catch (err) {
      setStatus(err?.message || 'Could not create folder.', true);
    }
  };

  downloadSelBtn.onclick = () => {
    const chosen = entries.filter((e) => selected.has(e.path));
    void downloadEntries(chosen);
  };
  filterInput.oninput = () => {
    filterText = filterInput.value;
    renderEntries();
  };
  selectAllInput.onchange = () => {
    const visible = visibleEntries();
    if (selectAllInput.checked) {
      for (const e of visible) selected.add(e.path);
    } else {
      for (const e of visible) selected.delete(e.path);
    }
    renderEntries();
  };

  // Drag & drop directly onto the Files modal uploads straight into currentPath.
  const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
  modal.addEventListener('dragenter', (e) => {
    if (!open || !hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepth++;
    if (writable) dropOverlay.hidden = false;
  });
  modal.addEventListener('dragover', (e) => {
    if (!open || !hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = writable ? 'copy' : 'none';
  });
  modal.addEventListener('dragleave', (e) => {
    if (!open || !hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.hidden = true;
  });
  modal.addEventListener('drop', async (e) => {
    if (!open || !hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepth = 0;
    dropOverlay.hidden = true;
    if (!writable || !currentPath) {
      setStatus('This folder is read-only.', true);
      return;
    }
    const entriesList = [];
    for (const item of Array.from(e.dataTransfer?.items || [])) {
      const entry = item.webkitGetAsEntry?.();
      if (entry) entriesList.push(entry);
    }
    const fallbackFiles = Array.from(e.dataTransfer?.files || []);
    const ok = await ensureFreshFolderLease();
    if (!ok) return;
    const { items, topLevelNames } = await transfer.collectDroppedItems(entriesList, fallbackFiles);
    if (!items.length) return;
    const dest = currentPath;
    transfer.uploadToFolder(items, topLevelNames, dest, leafOf(dest, sep), (succeeded) => {
      if (succeeded && open && currentPath === dest) {
        void loadDirectory(currentPath);
      }
    });
  });

  return {
    open: openBrowser,
    close: closeBrowser,
    isOpen,
  };
}
