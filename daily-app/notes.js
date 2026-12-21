/* מודול פתקים: קבוצות, תגיות, הצמדה, צבעים, ארכיון וסל מחזור, טקסט עשיר, רשימות סימון,
   תמונות (כולל עריכה: סיבוב, היפוך, חיתוך, בהירות/ניגודיות, שחור־לבן וציור על התמונה), לוח ציור,
   קבצים מצורפים, הקלטות קול והכתבה. המדיה נשמרת בנפרד מהטקסט (ראו mediaStore). */
window.NotesModule = function (ctx) {
  'use strict';
  const { $, esc, uid, toast, view } = ctx;
  const S = () => ctx.state();
  const save = () => ctx.save();
  const rerender = () => ctx.render();
  const ask = (m, o) => ctx.ask(m, o);

  const NOTE_COLORS = [['', 'ברירת מחדל'], ['#fef3c7', 'צהוב'], ['#fee2e2', 'אדום'], ['#ffedd5', 'כתום'], ['#dcfce7', 'ירוק'], ['#dbeafe', 'כחול'], ['#ede9fe', 'סגול'], ['#fce7f3', 'ורוד'], ['#e5e7eb', 'אפור']];
  const GROUP_COLORS = ['#6366f1', '#0ea5e9', '#16a34a', '#f97316', '#ec4899', '#eab308', '#14b8a6', '#64748b'];
  const GROUP_EMOJIS = ['📁', '🏠', '💼', '💡', '📚', '✈️', '🛒', '❤️', '🎓', '🍳', '💰', '🎨', '🎵', '🧠', '⭐', '🌱'];
  const INK = ['#111827', '#ef4444', '#f97316', '#eab308', '#16a34a', '#0ea5e9', '#6366f1', '#ec4899', '#ffffff'];
  const pref = (k, d) => { try { return localStorage.getItem('notes-' + k) || d; } catch (e) { return d; } };
  const setPref = (k, v) => { try { localStorage.setItem('notes-' + k, v); } catch (e) { /* ignore */ } };

  let filter = 'all'; // all | pinned | archive | trash | g:<id>
  let labelFilter = '';
  let q = '';
  let layout = pref('layout', 'grid');
  let sortBy = pref('sort', 'updated');
  let ed = null; // העורך הפתוח: { id }
  const sheet = ctx.makeSheet('noteSheet', onAction, () => { closeEditorCleanup(); });
  const tool = ctx.makeSheet('noteTool', onAction, () => { toolState = null; });
  let toolState = null;

  // ---------- model ----------
  function notes() { const st = S(); if (!Array.isArray(st.notes)) st.notes = []; return st.notes; }
  function groups() { const st = S(); if (!Array.isArray(st.noteGroups)) st.noteGroups = []; return st.noteGroups; }
  const find = (id) => notes().find((n) => n.id === id);
  const groupOf = (id) => groups().find((g) => g.id === id);
  function norm(n) {
    n.title = n.title || ''; n.html = n.html || ''; n.items = n.items || []; n.files = n.files || []; n.labels = n.labels || [];
    n.color = n.color || ''; n.groupId = n.groupId || ''; n.createdAt = n.createdAt || Date.now(); n.updatedAt = n.updatedAt || n.createdAt;
    return n;
  }
  const allLabels = () => [...new Set(notes().filter((n) => !n.trashedAt).flatMap((n) => n.labels || []))].sort((a, b) => a.localeCompare(b, 'he'));
  const touch = (n) => { n.updatedAt = Date.now(); save(); };
  // טקסט פשוט מה־HTML, עם מעבר שורה בין פסקאות/שורות
  const textOf = (html) => { const d = document.createElement('div'); d.innerHTML = String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<(div|p|li|h[1-6]|blockquote)[\s>]/gi, '\n$&'); return (d.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim(); };
  const fmtWhen = (ts) => new Date(ts).toLocaleString('he-IL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

  // ---------- HTML sanitizer (רק תגיות ועיצובים בטוחים) ----------
  const OK_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'H1', 'H2', 'H3', 'P', 'DIV', 'BR', 'UL', 'OL', 'LI', 'SPAN', 'MARK', 'A', 'FONT', 'BLOCKQUOTE', 'SUB', 'SUP', 'HR']);
  const OK_STYLE = /^(color|background-color|text-align|font-weight|font-style|text-decoration|font-size)$/;
  function sanitize(html) {
    const doc = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html');
    const walk = (node) => {
      [...node.childNodes].forEach((c) => {
        if (c.nodeType === 3) return;
        if (c.nodeType !== 1 || !OK_TAGS.has(c.tagName)) {
          if (c.nodeType === 1 && !['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED'].includes(c.tagName)) { walk(c); c.replaceWith(...c.childNodes); } else c.remove();
          return;
        }
        [...c.attributes].forEach((a) => {
          const n = a.name.toLowerCase();
          if (n === 'style') {
            const kept = a.value.split(';').map((x) => x.trim()).filter((x) => { const [k, v] = x.split(':'); return k && v && OK_STYLE.test(k.trim().toLowerCase()) && !/url|expression|javascript/i.test(v); }).join(';');
            if (kept) c.setAttribute('style', kept); else c.removeAttribute('style');
          } else if (n === 'href' && c.tagName === 'A') {
            if (!/^(https?:|mailto:|tel:)/i.test(a.value.trim())) c.removeAttribute('href');
            else { c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener noreferrer'); }
          } else if (!(n === 'color' && c.tagName === 'FONT') && !(c.tagName === 'A' && (n === 'target' || n === 'rel'))) c.removeAttribute(a.name);
        });
        walk(c);
      });
    };
    const root = doc.body.firstChild;
    walk(root);
    return root.innerHTML;
  }

  // ---------- media store: תמונות, ציורים, קבצים והקלטות ----------
  // בתוך claude.ai: אחסון הקבצים של האפליקציה (assets). אחרת: בדפדפן (IndexedDB), ועם חשבון באתר העצמאי — גם בענן (קבצים קטנים).
  const IDB = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('notes-media', 1); r.onupgradeneeded = () => r.result.createObjectStore('m'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
    const tx = (mode, fn) => open().then((db) => new Promise((res, rej) => { const t = db.transaction('m', mode); const out = fn(t.objectStore('m')); t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error); }));
    return { put: (k, v) => tx('readwrite', (s) => s.put(v, k)), get: (k) => tx('readonly', (s) => s.get(k)), del: (k) => tx('readwrite', (s) => s.delete(k)) };
  })();
  const urlCache = {};
  const media = {
    async put(blob) {
      const id = 'm' + uid();
      if (ctx.assets) {
        const a = await ctx.assets.upload(blob);
        return { asset: a.id, url: a.url, mime: blob.type, size: blob.size };
      }
      await IDB.put(id, blob).catch(() => {});
      const ref = { local: id, mime: blob.type, size: blob.size };
      if (ctx.fbMedia && blob.size <= 700 * 1024) { try { await ctx.fbMedia.put(id, blob); ref.cloud = true; } catch (e) { /* stays local */ } }
      return ref;
    },
    async url(ref) {
      if (!ref) return '';
      if (ref.url) return ref.url;
      const key = ref.local;
      if (urlCache[key]) return urlCache[key];
      let blob = await IDB.get(key).catch(() => null);
      if (!blob && ref.cloud && ctx.fbMedia) { blob = await ctx.fbMedia.get(key).catch(() => null); if (blob) IDB.put(key, blob).catch(() => {}); }
      if (!blob) return '';
      return (urlCache[key] = URL.createObjectURL(blob));
    },
    async blob(ref) {
      if (ref.local) { const u = await media.url(ref); if (!u) return null; return (await fetch(u)).blob(); }
      return (await fetch(ref.url)).blob();
    },
    async del(ref) {
      if (!ref) return;
      if (ref.asset && ctx.assets) await ctx.assets.delete(ref.asset).catch(() => {});
      if (ref.local) { IDB.del(ref.local).catch(() => {}); if (ref.cloud && ctx.fbMedia) ctx.fbMedia.del(ref.local).catch(() => {}); if (urlCache[ref.local]) { URL.revokeObjectURL(urlCache[ref.local]); delete urlCache[ref.local]; } }
    },
  };
  // ממלא כתובות של מדיה ב־<img data-ref> / <audio data-ref> אחרי ציור המסך
  function hydrate(root) {
    (root || document).querySelectorAll('[data-mref]').forEach(async (el) => {
      const ref = JSON.parse(el.dataset.mref);
      const u = await media.url(ref);
      if (!u) { el.classList.add('missing'); el.setAttribute('title', 'הקובץ לא נמצא במכשיר הזה'); return; }
      if (el.tagName === 'A') el.href = u; else el.src = u;
    });
  }
  const mref = (r) => esc(JSON.stringify(r || {}));
  async function compressImage(file, max = 1800) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) return file;
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 900 * 1024) return file;
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob((b) => res(b || file), 'image/jpeg', 0.86));
  }

  // ---------- public ----------
  function homeSummary() {
    const live = notes().filter((n) => !n.trashedAt && !n.archived);
    if (!live.length) return 'עוד אין פתקים';
    const pinned = live.filter((n) => n.pinned).length;
    return `${live.length} פתקים${pinned ? ` · 📌 ${pinned} מוצמדים` : ''}${groups().length ? ` · ${groups().length} קבוצות` : ''}`;
  }

  // ---------- list ----------
  function visible() {
    const nq = q.trim().toLowerCase();
    let list = notes().map(norm).filter((n) => {
      if (filter === 'trash') return !!n.trashedAt;
      if (n.trashedAt) return false;
      if (filter === 'archive') return !!n.archived;
      if (n.archived) return false;
      if (filter === 'pinned') return !!n.pinned;
      if (filter.startsWith('g:')) return n.groupId === filter.slice(2);
      return true;
    });
    if (labelFilter) list = list.filter((n) => n.labels.includes(labelFilter));
    if (nq) list = list.filter((n) => (n.title + ' ' + textOf(n.html) + ' ' + n.items.map((i) => i.text).join(' ') + ' ' + n.labels.join(' ') + ' ' + n.files.map((f) => f.name || '').join(' ')).toLowerCase().includes(nq));
    const S2 = { updated: (a, b) => b.updatedAt - a.updatedAt, created: (a, b) => b.createdAt - a.createdAt, title: (a, b) => (a.title || textOf(a.html)).localeCompare(b.title || textOf(b.html), 'he') };
    return list.sort(S2[sortBy] || S2.updated);
  }
  function card(n) {
    const txt = textOf(n.html);
    const img = n.files.find((f) => f.kind === 'image' || f.kind === 'drawing');
    const counts = { image: 0, drawing: 0, audio: 0, file: 0 };
    n.files.forEach((f) => { counts[f.kind] = (counts[f.kind] || 0) + 1; });
    const g = groupOf(n.groupId);
    const done = n.items.filter((i) => i.done).length;
    return `<button class="note-card" data-nact="open" data-id="${n.id}" style="${n.color ? `--nc:${n.color}` : ''}">
      ${img ? `<img class="nc-img" data-mref="${mref(img.ref)}" alt="">` : ''}
      ${n.pinned ? '<span class="nc-pin" title="מוצמד">📌</span>' : ''}
      ${n.title ? `<span class="nc-title">${esc(n.title)}</span>` : ''}
      ${txt ? `<span class="nc-text">${esc(txt.slice(0, 220))}</span>` : ''}
      ${n.items.length ? `<span class="nc-items">${n.items.slice(0, 5).map((i) => `<span class="${i.done ? 'done' : ''}">${i.done ? '☑' : '☐'} ${esc(i.text)}</span>`).join('')}${n.items.length > 5 ? `<span class="muted">+${n.items.length - 5}</span>` : ''}</span>` : ''}
      ${!n.title && !txt && !n.items.length && !img ? '<span class="nc-text muted">פתק ריק</span>' : ''}
      <span class="nc-meta">
        ${g ? `<span class="nc-group" style="--gc:${g.color}">${esc(g.emoji)} ${esc(g.name)}</span>` : ''}
        ${n.labels.map((l) => `<span class="nc-label">#${esc(l)}</span>`).join('')}
        ${n.items.length ? `<span>☑️ ${done}/${n.items.length}</span>` : ''}
        ${counts.image ? `<span>🖼️ ${counts.image}</span>` : ''}${counts.drawing ? `<span>🎨 ${counts.drawing}</span>` : ''}${counts.audio ? `<span>🎤 ${counts.audio}</span>` : ''}${counts.file ? `<span>📎 ${counts.file}</span>` : ''}
      </span>
    </button>`;
  }
  function render() {
    const list = visible();
    const live = notes().filter((n) => !n.trashedAt);
    const cnt = (f) => (f === 'pinned' ? live.filter((n) => n.pinned && !n.archived).length : f === 'archive' ? live.filter((n) => n.archived).length : f === 'trash' ? notes().filter((n) => n.trashedAt).length : live.filter((n) => !n.archived).length);
    const pinned = filter === 'all' ? list.filter((n) => n.pinned) : [];
    const rest = filter === 'all' ? list.filter((n) => !n.pinned) : list;
    const labels = allLabels();
    const curGroup = filter.startsWith('g:') ? groupOf(filter.slice(2)) : null;
    view.innerHTML = `
      <div class="notes-top">
        <input type="search" id="notesSearch" placeholder="🔍 חיפוש בפתקים" value="${esc(q)}" autocomplete="off">
        <button class="icon-btn" data-nact="layout" aria-label="שינוי תצוגה" title="תצוגה">${layout === 'grid' ? '☰' : '▦'}</button>
      </div>
      <div class="chips-scroll n-filters">
        <button class="chip ${filter === 'all' ? 'on' : ''}" data-nact="filter" data-f="all">🗒️ הכל · ${cnt('all')}</button>
        <button class="chip ${filter === 'pinned' ? 'on' : ''}" data-nact="filter" data-f="pinned">📌 מוצמדים${cnt('pinned') ? ' · ' + cnt('pinned') : ''}</button>
        ${groups().map((g) => `<button class="chip n-gchip ${filter === 'g:' + g.id ? 'on' : ''}" style="--gc:${g.color}" data-nact="filter" data-f="g:${g.id}">${esc(g.emoji)} ${esc(g.name)} · ${live.filter((n) => n.groupId === g.id && !n.archived).length}</button>`).join('')}
        <button class="chip" data-nact="group-new">＋ קבוצה</button>
        <span class="k-sep"></span>
        <button class="chip ${filter === 'archive' ? 'on' : ''}" data-nact="filter" data-f="archive">🗄️ ארכיון${cnt('archive') ? ' · ' + cnt('archive') : ''}</button>
        <button class="chip ${filter === 'trash' ? 'on' : ''}" data-nact="filter" data-f="trash">🗑️ סל${cnt('trash') ? ' · ' + cnt('trash') : ''}</button>
      </div>
      ${labels.length ? `<div class="chips-scroll n-labels">${labels.map((l) => `<button class="chip small ${labelFilter === l ? 'on' : ''}" data-nact="label-filter" data-l="${esc(l)}">#${esc(l)}</button>`).join('')}</div>` : ''}
      ${curGroup ? `<div class="n-group-head" style="--gc:${curGroup.color}"><strong>${esc(curGroup.emoji)} ${esc(curGroup.name)}</strong><button class="btn ghost small" data-nact="group-edit" data-id="${curGroup.id}">✏️ עריכת קבוצה</button></div>` : ''}
      ${filter === 'trash' ? `<div class="n-trash-bar"><span class="muted tiny">פתקים בסל נמחקים לצמיתות אחרי 30 יום.</span>${list.length ? '<button class="btn ghost small danger" data-nact="trash-empty">ריקון הסל</button>' : ''}</div>` : `
      <div class="n-new">
        <button class="btn" data-nact="new" data-t="text">📝 פתק</button>
        <button class="btn ghost" data-nact="new" data-t="list">☑️ רשימה</button>
        <button class="btn ghost" data-nact="new" data-t="draw">🎨 ציור</button>
        <button class="btn ghost" data-nact="new" data-t="voice">🎤 קול</button>
        <button class="btn ghost" data-nact="new" data-t="photo">📷 תמונה</button>
      </div>`}
      <div class="n-tools"><label class="t-sort"><span>מיון</span><select id="nSort">
        <option value="updated" ${sortBy === 'updated' ? 'selected' : ''}>עודכן לאחרונה</option>
        <option value="created" ${sortBy === 'created' ? 'selected' : ''}>נוצר לאחרונה</option>
        <option value="title" ${sortBy === 'title' ? 'selected' : ''}>לפי שם (א–ת)</option></select></label></div>
      ${!list.length ? `<p class="empty">${q || labelFilter ? 'לא נמצאו פתקים' : filter === 'trash' ? 'הסל ריק' : filter === 'archive' ? 'אין פתקים בארכיון' : 'עוד אין פתקים — בואו נכתוב את הראשון ✍️'}</p>` : ''}
      ${pinned.length ? `<div class="section-label">📌 מוצמדים</div><div class="notes-${layout}">${pinned.map(card).join('')}</div>${rest.length ? '<div class="section-label">אחרים</div>' : ''}` : ''}
      ${rest.length ? `<div class="notes-${layout}">${rest.map(card).join('')}</div>` : ''}`;
    const s = $('#notesSearch');
    s.addEventListener('input', () => { q = s.value; const pos = s.selectionStart; render(); const s2 = $('#notesSearch'); s2.focus(); s2.setSelectionRange(pos, pos); });
    $('#nSort').addEventListener('change', (e) => { sortBy = e.target.value; setPref('sort', sortBy); render(); });
    hydrate(view);
    purgeTrash();
  }
  function purgeTrash() {
    const old = notes().filter((n) => n.trashedAt && Date.now() - n.trashedAt > 30 * 864e5);
    if (!old.length) return;
    old.forEach((n) => n.files.forEach((f) => { media.del(f.ref); if (f.strokesRef) media.del(f.strokesRef); }));
    S().notes = notes().filter((n) => !old.includes(n)); save();
  }

  // ---------- editor ----------
  function newNote(type) {
    const n = norm({ id: uid(), createdAt: Date.now(), groupId: filter.startsWith('g:') ? filter.slice(2) : '', labels: labelFilter ? [labelFilter] : [] });
    if (type === 'list') n.items = [{ id: uid(), text: '', done: false }];
    notes().unshift(n); save();
    openEditor(n.id, { focus: type === 'list' ? 'item' : 'body' });
    if (type === 'draw') openDraw(n.id, null);
    if (type === 'voice') startRecording();
    if (type === 'photo') setTimeout(() => { const f = $('#nePhoto'); if (f) f.click(); }, 50);
  }
  function openEditor(id, opts = {}) {
    ed = { id };
    sheet.open();
    $('#noteSheet').classList.add('full');
    drawEditor();
    if (opts.focus === 'body') setTimeout(() => { const b = $('#neBody'); if (b && !find(id).html) b.focus(); }, 60);
    if (opts.focus === 'item') setTimeout(() => { const i = document.querySelector('.ne-item input'); if (i) i.focus(); }, 60);
  }
  function closeEditorCleanup() {
    stopRecording(true);
    stopDictation();
    if (ed) {
      const n = find(ed.id);
      // פתק חדש שנשאר ריק — לא שומרים
      if (n && !n.title.trim() && !textOf(n.html) && !n.items.some((i) => i.text.trim()) && !n.files.length) { S().notes = notes().filter((x) => x !== n); save(); }
    }
    ed = null;
    rerender();
  }
  function fileItem(f, i) {
    if (f.kind === 'image' || f.kind === 'drawing') return `<div class="ne-file media" data-i="${i}">
      <button class="ne-thumb" data-nact="${f.kind === 'drawing' ? 'draw-edit' : 'img-edit'}" data-i="${i}" title="${f.kind === 'drawing' ? 'עריכת הציור' : 'עריכת התמונה'}"><img data-mref="${mref(f.ref)}" alt="${esc(f.name || '')}"></button>
      ${f.caption ? `<span class="ne-cap">${esc(f.caption)}</span>` : ''}
      <div class="ne-file-act"><button class="mini" data-nact="${f.kind === 'drawing' ? 'draw-edit' : 'img-edit'}" data-i="${i}">✏️</button><a class="mini" data-mref="${mref(f.ref)}" download="${esc(f.name || 'image.png')}" target="_blank" rel="noopener">⬇️</a><button class="mini" data-nact="file-del" data-i="${i}">🗑️</button></div>
    </div>`;
    if (f.kind === 'audio') return `<div class="ne-file audio" data-i="${i}">
      <div class="ne-audio-head"><span>🎤</span><input class="ne-fname" data-i="${i}" value="${esc(f.name || 'הקלטה')}" maxlength="60" aria-label="שם ההקלטה"><span class="muted tiny">${f.dur ? Math.round(f.dur) + ' שנ׳' : ''}</span><button class="mini" data-nact="file-del" data-i="${i}">🗑️</button></div>
      <audio controls preload="metadata" data-mref="${mref(f.ref)}"></audio>
    </div>`;
    return `<div class="ne-file doc" data-i="${i}"><span class="ne-ficon">📎</span><span class="grow"><span class="title">${esc(f.name || 'קובץ')}</span><span class="sub">${fmtSize(f.ref && f.ref.size || 0)}${f.ref && f.ref.local && !f.ref.cloud && !f.ref.url ? ' · שמור רק במכשיר הזה' : ''}</span></span>
      <a class="mini" data-mref="${mref(f.ref)}" download="${esc(f.name || 'file')}" target="_blank" rel="noopener" title="פתיחה / הורדה">⬇️</a><button class="mini" data-nact="file-del" data-i="${i}">🗑️</button></div>`;
  }
  function drawEditor() {
    const n = find(ed && ed.id);
    if (!n) { sheet.close(); return; }
    norm(n);
    const box = sheet.box();
    const g = groupOf(n.groupId);
    const trashed = !!n.trashedAt;
    box.innerHTML = `
      <div class="sheet-head ne-head">
        <button class="icon-btn" data-nact="close" aria-label="סגירה">→</button>
        <span class="grow muted tiny">${trashed ? '🗑️ בסל המחזור' : `נערך ${fmtWhen(n.updatedAt)}`}</span>
        ${trashed ? '' : `<button class="icon-btn ${n.pinned ? 'on' : ''}" data-nact="pin" title="${n.pinned ? 'ביטול הצמדה' : 'הצמדה'}">📌</button>
        <button class="icon-btn" data-nact="menu" title="עוד">⋯</button>`}
      </div>
      <div class="sheet-body ne-body" style="${n.color ? `--nc:${n.color}` : ''}">
        ${trashed ? `<div class="n-trash-note">הפתק בסל. <button class="btn small" data-nact="restore">↺ שחזור</button> <button class="btn ghost small danger" data-nact="delete-forever">מחיקה לצמיתות</button></div>` : ''}
        <input id="neTitle" class="ne-title" placeholder="כותרת" value="${esc(n.title)}" maxlength="120" ${trashed ? 'disabled' : ''}>
        ${trashed ? '' : `<div class="ne-toolbar" role="toolbar" aria-label="עיצוב טקסט">
          <button data-cmd="bold" title="מודגש"><b>B</b></button><button data-cmd="italic" title="נטוי"><i>I</i></button><button data-cmd="underline" title="קו תחתון"><u>U</u></button><button data-cmd="strikeThrough" title="קו חוצה"><s>S</s></button>
          <span class="sep"></span>
          <button data-cmd="formatBlock" data-v="H1" title="כותרת גדולה">H1</button><button data-cmd="formatBlock" data-v="H2" title="כותרת">H2</button><button data-cmd="formatBlock" data-v="P" title="טקסט רגיל">¶</button><button data-cmd="formatBlock" data-v="BLOCKQUOTE" title="ציטוט">❝</button>
          <span class="sep"></span>
          <button data-cmd="insertUnorderedList" title="רשימת תבליטים">•</button><button data-cmd="insertOrderedList" title="רשימה ממוספרת">1.</button>
          <span class="sep"></span>
          <label class="tb-color" title="צבע טקסט">A<input type="color" data-cmd="foreColor" value="#ef4444"></label>
          <label class="tb-color hl" title="הדגשה">🖍<input type="color" data-cmd="hiliteColor" value="#fde047"></label>
          <button data-cmd="justifyRight" title="יישור לימין">⇥</button><button data-cmd="justifyCenter" title="מרכז">≡</button><button data-cmd="justifyLeft" title="יישור לשמאל">⇤</button>
          <button data-cmd="link" title="קישור">🔗</button><button data-cmd="insertHorizontalRule" title="קו מפריד">―</button>
          <button data-cmd="removeFormat" title="ניקוי עיצוב">⌫</button>
          <span class="sep"></span>
          <button data-cmd="undo" title="ביטול">↶</button><button data-cmd="redo" title="חזרה">↷</button>
        </div>`}
        <div id="neBody" class="ne-text" contenteditable="${trashed ? 'false' : 'true'}" data-ph="כתבו כאן…">${sanitize(n.html)}</div>
        ${n.items.length || ed.showList ? `<div class="ne-list">
          <div class="ne-list-head"><span class="section-label" style="margin:0">☑️ רשימה ${n.items.length ? `(${n.items.filter((i) => i.done).length}/${n.items.length})` : ''}</span>
            ${trashed ? '' : `<span><button class="mini" data-nact="items-sort" title="העברת המסומנים לסוף">⇅</button><button class="mini" data-nact="items-uncheck" title="ביטול כל הסימונים">↺</button></span>`}</div>
          ${n.items.map((it, i) => `<div class="ne-item ${it.done ? 'done' : ''}">
            <button class="t-check small" data-nact="item-toggle" data-i="${i}" ${trashed ? 'disabled' : ''}>${it.done ? '✓' : ''}</button>
            <input data-i="${i}" value="${esc(it.text)}" maxlength="300" placeholder="פריט" ${trashed ? 'disabled' : ''}>
            ${trashed ? '' : `<button class="mini" data-nact="item-up" data-i="${i}" title="למעלה">↑</button><button class="mini" data-nact="item-del" data-i="${i}" title="מחיקה">✕</button>`}
          </div>`).join('')}
          ${trashed ? '' : '<button class="link-btn" data-nact="item-add">＋ פריט</button>'}
        </div>` : ''}
        ${ed.recording ? `<div class="ne-rec"><span class="rec-dot"></span> מקליט… <b id="recTime">0:00</b><button class="btn small danger-solid" data-nact="rec-stop">⏹ עצירה ושמירה</button><button class="btn ghost small" data-nact="rec-cancel">ביטול</button></div>` : ''}
        ${ed.dictating ? `<div class="ne-rec dict"><span class="rec-dot"></span> מכתיב… <span id="dictPartial" class="muted"></span><button class="btn small" data-nact="dict-stop">סיום</button></div>` : ''}
        ${ed.busy ? `<p class="ai-wait">${esc(ed.busy)}</p>` : ''}
        ${n.files.length ? `<div class="ne-files">${n.files.map(fileItem).join('')}</div>` : ''}
        <div class="ne-tags">
          ${g ? `<span class="nc-group" style="--gc:${g.color}">${esc(g.emoji)} ${esc(g.name)}</span>` : ''}
          ${n.labels.map((l) => `<span class="nc-label">#${esc(l)}${trashed ? '' : ` <button class="x" data-nact="label-del" data-l="${esc(l)}" aria-label="הסרת תגית">✕</button>`}</span>`).join('')}
        </div>
      </div>
      ${trashed ? '' : `<div class="sheet-foot ne-actions">
        <label class="ne-act" title="תמונה">📷<input type="file" id="nePhoto" accept="image/*" multiple hidden></label>
        <button class="ne-act" data-nact="draw-new" title="ציור">🎨</button>
        <button class="ne-act" data-nact="list-toggle" title="רשימה">☑️</button>
        <button class="ne-act" data-nact="rec-start" title="הקלטת קול">🎤</button>
        <button class="ne-act" data-nact="dictate" title="הכתבה (דיבור לטקסט)">🗣️</button>
        <label class="ne-act" title="צירוף קובץ">📎<input type="file" id="neFile" multiple hidden></label>
        <button class="ne-act" data-nact="color" title="צבע הפתק">🎨<span class="dot" style="background:${n.color || 'var(--card)'}"></span></button>
      </div>`}`;
    hydrate(box);
    if (trashed) return;
    const title = $('#neTitle');
    title.addEventListener('input', () => { n.title = title.value; touch(n); });
    const body = $('#neBody');
    let bt = null;
    body.addEventListener('input', () => { clearTimeout(bt); bt = setTimeout(() => { n.html = sanitize(body.innerHTML); touch(n); }, 400); });
    body.addEventListener('blur', () => { clearTimeout(bt); n.html = sanitize(body.innerHTML); touch(n); });
    body.addEventListener('paste', (e) => {
      const files = [...(e.clipboardData && e.clipboardData.files || [])];
      if (files.length) { e.preventDefault(); addFiles(files); return; }
      const html = e.clipboardData && e.clipboardData.getData('text/html');
      if (html) { e.preventDefault(); document.execCommand('insertHTML', false, sanitize(html)); }
    });
    box.querySelectorAll('.ne-toolbar [data-cmd]').forEach((b) => {
      const run = (val) => {
        body.focus();
        const cmd = b.dataset.cmd;
        if (cmd === 'link') { linkPrompt(); return; }
        if (cmd === 'hiliteColor') { if (!document.execCommand('hiliteColor', false, val)) document.execCommand('backColor', false, val); }
        else document.execCommand(cmd, false, val || b.dataset.v || null);
        n.html = sanitize(body.innerHTML); touch(n);
      };
      if (b.tagName === 'INPUT') b.addEventListener('input', () => run(b.value));
      else b.addEventListener('mousedown', (e) => { e.preventDefault(); run(); });
    });
    box.querySelectorAll('.ne-item input').forEach((inp) => {
      inp.addEventListener('input', () => { n.items[+inp.dataset.i].text = inp.value; touch(n); });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); n.items.splice(+inp.dataset.i + 1, 0, { id: uid(), text: '', done: false }); touch(n); drawEditor(); const next = box.querySelectorAll('.ne-item input')[+inp.dataset.i + 1]; if (next) next.focus(); }
        if (e.key === 'Backspace' && !inp.value && n.items.length > 1) { e.preventDefault(); n.items.splice(+inp.dataset.i, 1); touch(n); drawEditor(); const prev = box.querySelectorAll('.ne-item input')[Math.max(0, +inp.dataset.i - 1)]; if (prev) prev.focus(); }
      });
    });
    box.querySelectorAll('.ne-fname').forEach((inp) => inp.addEventListener('input', () => { n.files[+inp.dataset.i].name = inp.value; touch(n); }));
    $('#nePhoto').addEventListener('change', (e) => addFiles([...e.target.files], 'image'));
    $('#neFile').addEventListener('change', (e) => addFiles([...e.target.files]));
  }
  async function linkPrompt() {
    const sel = window.getSelection();
    const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    const url = await askText('כתובת הקישור:', 'https://');
    if (!url || !/^(https?:\/\/|mailto:|tel:)/i.test(url)) return;
    const body = $('#neBody'); body.focus();
    if (range) { sel.removeAllRanges(); sel.addRange(range); }
    if (range && !range.collapsed) document.execCommand('createLink', false, url);
    else document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(url)}</a>`);
    const n = find(ed.id); n.html = sanitize(body.innerHTML); touch(n);
  }
  // חלון קטן לקלט טקסט (prompt() חסום בתוך claude.ai)
  function askText(label, value = '') {
    return new Promise((resolve) => {
      const w = document.createElement('div'); w.className = 'ask-wrap open';
      w.innerHTML = `<form class="ask"><p class="ask-msg"></p><input class="ask-input" dir="auto"><div class="ask-btns"><button type="button" class="btn ghost" data-v="0">ביטול</button><button class="btn">אישור</button></div></form>`;
      w.querySelector('.ask-msg').textContent = label;
      const inp = w.querySelector('input'); inp.value = value;
      document.body.appendChild(w); inp.focus(); inp.select();
      const done = (v) => { w.remove(); resolve(v); };
      w.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); done(inp.value.trim()); });
      w.querySelector('[data-v="0"]').addEventListener('click', () => done(null));
    });
  }
  async function addFiles(files, forceKind) {
    const n = find(ed && ed.id);
    if (!n || !files.length) return;
    ed.busy = `מעלה ${files.length > 1 ? files.length + ' קבצים' : 'קובץ'}…`; drawEditor();
    let ok = 0;
    for (const f of files) {
      try {
        if (f.size > 20 * 1024 * 1024) { toast(`"${f.name}" גדול מ־20MB`); continue; }
        const isImg = /^image\//.test(f.type) && f.type !== 'image/svg+xml';
        const blob = isImg ? await compressImage(f) : f;
        const ref = await media.put(blob);
        n.files.push({ id: uid(), kind: forceKind || (isImg ? 'image' : /^audio\//.test(f.type) ? 'audio' : 'file'), name: f.name || (isImg ? 'תמונה' : 'קובץ'), ref, addedAt: Date.now() });
        ok++;
      } catch (e) { toast(`לא הצלחנו לשמור את "${f.name}"`); }
    }
    ed.busy = null; touch(n); drawEditor();
    if (ok) toast(ok > 1 ? `נוספו ${ok} קבצים` : 'נוסף לפתק');
  }

  // ---------- voice recording ----------
  let rec = null, recChunks = [], recStart = 0, recTimer = null, recStream = null;
  async function startRecording() {
    if (!ed) return;
    if (!(navigator.mediaDevices && window.MediaRecorder)) { recordFallback(); return; }
    try {
      recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) { recordFallback(); return; }
    recChunks = [];
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
    rec = new MediaRecorder(recStream, mime ? { mimeType: mime } : undefined);
    rec.ondataavailable = (e) => { if (e.data && e.data.size) recChunks.push(e.data); };
    rec.start(1000);
    recStart = Date.now();
    ed.recording = true; drawEditor();
    recTimer = setInterval(() => { const s = Math.floor((Date.now() - recStart) / 1000); const el = $('#recTime'); if (el) el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if (s >= 600) stopRecording(false); }, 500);
  }
  function stopRecording(cancel) {
    clearInterval(recTimer); recTimer = null;
    if (!rec) return;
    const r = rec; rec = null;
    const dur = (Date.now() - recStart) / 1000;
    const id = ed && ed.id;
    r.onstop = async () => {
      if (recStream) { recStream.getTracks().forEach((t) => t.stop()); recStream = null; }
      if (cancel || !recChunks.length) { if (ed) { ed.recording = false; drawEditor(); } return; }
      const blob = new Blob(recChunks, { type: r.mimeType || 'audio/webm' });
      const n = find(id);
      if (!n) return;
      try {
        const ref = await media.put(blob);
        n.files.push({ id: uid(), kind: 'audio', name: `הקלטה ${new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`, dur, ref, addedAt: Date.now() });
        touch(n); toast('🎤 ההקלטה נשמרה');
      } catch (e) { toast('שמירת ההקלטה נכשלה'); }
      if (ed && ed.id === id) { ed.recording = false; drawEditor(); }
    };
    try { r.stop(); } catch (e) { r.onstop(); }
  }
  // כשאין גישה למיקרופון (למשל בתוך claude.ai) — הקלטה עם אפליקציית ההקלטה של הטלפון
  function recordFallback() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'audio/*'; inp.setAttribute('capture', '');
    inp.addEventListener('change', () => addFiles([...inp.files], 'audio'));
    toast('אין גישה ישירה למיקרופון כאן — בחרו או הקליטו קובץ קול');
    inp.click();
  }

  // ---------- dictation (speech to text) ----------
  let dict = null;
  async function startDictation() {
    if (!$('#neBody') || !ed) return;
    // תמיד כותבים לתיבת הטקסט הנוכחית (המסך מצויר מחדש בזמן ההכתבה)
    const insert = (txt) => {
      const body = $('#neBody'); const n = ed && find(ed.id);
      if (!body || !n || !txt) return;
      body.focus(); placeCaretEnd(body);
      document.execCommand('insertText', false, (body.textContent.trim() ? ' ' : '') + txt);
      n.html = sanitize(body.innerHTML); touch(n);
    };
    if (ctx.dictation) {
      const d = ctx.dictation;
      try {
        ed.dictating = true; drawEditor();
        d.onPartial(({ text }) => { const p = $('#dictPartial'); if (p) p.textContent = text; });
        d.onFinal(({ text }) => { if (text) insert(text); const p = $('#dictPartial'); if (p) p.textContent = ''; });
        d.onState(({ state }) => { if (state === 'idle' && ed) { ed.dictating = false; drawEditor(); } });
        dict = { stop: () => d.stop() };
        await d.start();
      } catch (e) { if (ed) { ed.dictating = false; drawEditor(); } toast(e && e.code === 'not_granted' ? 'ההכתבה לא אושרה' : 'ההכתבה לא זמינה כאן'); }
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast('הכתבה לא נתמכת בדפדפן הזה — נסו Chrome'); return; }
    const r = new SR();
    r.lang = 'he-IL'; r.continuous = true; r.interimResults = true;
    r.onresult = (e) => {
      let partial = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const res = e.results[i]; if (res.isFinal) insert(res[0].transcript.trim()); else partial += res[0].transcript; }
      const p = $('#dictPartial'); if (p) p.textContent = partial;
    };
    r.onerror = (e) => { if (e.error === 'not-allowed') toast('אין הרשאה למיקרופון'); };
    r.onend = () => { dict = null; if (ed) { ed.dictating = false; drawEditor(); } };
    dict = { stop: () => r.stop() };
    ed.dictating = true; drawEditor();
    try { r.start(); } catch (e) { dict = null; ed.dictating = false; drawEditor(); }
  }
  function stopDictation() { if (dict) { try { dict.stop(); } catch (e) { /* ignore */ } dict = null; } }
  function placeCaretEnd(el) { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }

  // ---------- drawing board (גם לציור על תמונה) ----------
  function openDraw(noteId, fileIdx, bgRef) {
    const n = find(noteId);
    const f = fileIdx != null ? n.files[fileIdx] : null;
    toolState = { kind: 'draw', noteId, fileIdx, strokes: [], redo: [], color: INK[0], size: 4, mode: 'pen', bg: (f && f.bg) || (bgRef ? 'image' : 'plain'), bgRef: bgRef || (f && f.bgRef) || null, bgImg: null };
    tool.open();
    $('#noteTool').classList.add('full');
    drawTool();
    // קווי הציור נשמרים כקובץ נפרד (strokesRef) כדי לאפשר עריכה בלי להכביד על הנתונים הראשיים
    if (f && f.strokesRef) {
      const t = toolState;
      media.blob(f.strokesRef).then((bl) => bl && bl.text()).then((txt) => { if (txt && toolState === t) { t.strokes = JSON.parse(txt); redraw(); } }).catch(() => {});
    }
  }
  function drawTool() {
    const t = toolState;
    if (!t) return;
    const box = tool.box();
    if (t.kind === 'image') { drawImageTool(box); return; }
    box.innerHTML = `
      <div class="sheet-head"><button class="icon-btn" data-nact="tool-close" aria-label="סגירה">✕</button><strong class="grow">${t.bgRef ? '✏️ ציור על התמונה' : '🎨 ציור'}</strong>
        <button class="icon-btn" data-nact="d-undo" title="ביטול">↶</button><button class="icon-btn" data-nact="d-redo" title="חזרה">↷</button>
        <button class="btn small" data-nact="d-save">שמירה</button></div>
      <div class="draw-wrap"><canvas id="drawCanvas"></canvas></div>
      <div class="draw-tools">
        <div class="seg"><button class="${t.mode === 'pen' ? 'on' : ''}" data-nact="d-mode" data-m="pen">🖊️ עט</button><button class="${t.mode === 'marker' ? 'on' : ''}" data-nact="d-mode" data-m="marker">🖍️ מרקר</button><button class="${t.mode === 'eraser' ? 'on' : ''}" data-nact="d-mode" data-m="eraser">🧽 מחק</button></div>
        <div class="draw-colors">${INK.map((c) => `<button class="${t.color === c ? 'on' : ''}" style="--c:${c}" data-nact="d-color" data-c="${c}" aria-label="צבע"></button>`).join('')}<label class="custom" title="צבע אחר"><input type="color" id="dCustom" value="${t.color}"></label></div>
        <div class="draw-row">
          <span class="muted tiny">עובי</span>${[2, 4, 8, 16].map((s) => `<button class="d-size ${t.size === s ? 'on' : ''}" data-nact="d-size" data-s="${s}"><i style="width:${Math.min(s, 14) + 2}px;height:${Math.min(s, 14) + 2}px"></i></button>`).join('')}
          ${t.bgRef ? '' : `<select id="dBg" aria-label="רקע"><option value="plain" ${t.bg === 'plain' ? 'selected' : ''}>רקע לבן</option><option value="grid" ${t.bg === 'grid' ? 'selected' : ''}>משבצות</option><option value="lines" ${t.bg === 'lines' ? 'selected' : ''}>שורות</option><option value="dots" ${t.bg === 'dots' ? 'selected' : ''}>נקודות</option></select>`}
          <button class="btn ghost small danger" data-nact="d-clear">ניקוי</button>
        </div>
      </div>`;
    const c = $('#drawCanvas');
    const wrap = c.parentElement;
    const setup = (w, h) => {
      const dpr = window.devicePixelRatio || 1;
      c.style.width = w + 'px'; c.style.height = h + 'px';
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      t.w = w; t.h = h; t.dpr = dpr;
      redraw();
    };
    const fit = () => {
      const W = wrap.clientWidth || 360, Hmax = Math.max(260, window.innerHeight - 290);
      if (t.bgImg) { const r = Math.min(W / t.bgImg.width, Hmax / t.bgImg.height); setup(Math.round(t.bgImg.width * r), Math.round(t.bgImg.height * r)); }
      else setup(W, Math.min(Hmax, Math.round(W * 1.25)));
    };
    if (t.bgRef && !t.bgImg) {
      media.url(t.bgRef).then((u) => { const im = new Image(); im.onload = () => { t.bgImg = im; fit(); }; im.src = u; });
      setup(wrap.clientWidth || 360, 300);
    } else fit();
    // הקואורדינטות של הקווים נשמרות יחסית (0..1) כדי שהציור יתאים לכל גודל מסך
    let cur = null;
    const pt = (e) => { const r = c.getBoundingClientRect(); return [Math.round(((e.clientX - r.left) / r.width) * 10000) / 10000, Math.round(((e.clientY - r.top) / r.height) * 10000) / 10000]; };
    c.addEventListener('pointerdown', (e) => { e.preventDefault(); c.setPointerCapture(e.pointerId); cur = { m: t.mode, c: t.color, s: t.size, p: [pt(e)] }; t.strokes.push(cur); t.redo = []; redraw(); });
    c.addEventListener('pointermove', (e) => { if (!cur) return; const p = pt(e); const l = cur.p[cur.p.length - 1]; if (Math.abs(p[0] - l[0]) + Math.abs(p[1] - l[1]) > 0.002) { cur.p.push(p); redraw(); } });
    const end = () => { cur = null; };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    const bg = $('#dBg'); if (bg) bg.addEventListener('change', () => { t.bg = bg.value; redraw(); });
    $('#dCustom').addEventListener('input', (e) => { t.color = e.target.value; if (t.mode === 'eraser') t.mode = 'pen'; });
  }
  function paintStrokes(g, t, W, H, scale) {
    if (t.bgImg) g.drawImage(t.bgImg, 0, 0, W, H);
    else {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
      g.strokeStyle = '#dbe3f0'; g.fillStyle = '#c7d2e3'; g.lineWidth = 1 * scale;
      const step = 24 * scale;
      if (t.bg === 'grid' || t.bg === 'lines') { for (let y = step; y < H; y += step) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); } }
      if (t.bg === 'grid') { for (let x = step; x < W; x += step) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } }
      if (t.bg === 'dots') { for (let y = step; y < H; y += step) for (let x = step; x < W; x += step) { g.beginPath(); g.arc(x, y, 1.3 * scale, 0, Math.PI * 2); g.fill(); } }
    }
    // שכבת ציור נפרדת כדי שהמחק ימחק רק קווים ולא את הרקע
    const layer = document.createElement('canvas'); layer.width = W; layer.height = H;
    const l = layer.getContext('2d');
    l.lineCap = 'round'; l.lineJoin = 'round';
    t.strokes.forEach((s) => {
      l.globalCompositeOperation = s.m === 'eraser' ? 'destination-out' : 'source-over';
      l.globalAlpha = s.m === 'marker' ? 0.35 : 1;
      l.strokeStyle = s.c; l.fillStyle = s.c;
      l.lineWidth = (s.m === 'marker' ? s.s * 3 : s.m === 'eraser' ? s.s * 3 : s.s) * scale;
      const P = s.p.map(([x, y]) => [x * W, y * H]);
      if (P.length === 1) { l.beginPath(); l.arc(P[0][0], P[0][1], l.lineWidth / 2, 0, Math.PI * 2); l.fill(); return; }
      l.beginPath(); l.moveTo(P[0][0], P[0][1]);
      for (let i = 1; i < P.length - 1; i++) { const mx = (P[i][0] + P[i + 1][0]) / 2, my = (P[i][1] + P[i + 1][1]) / 2; l.quadraticCurveTo(P[i][0], P[i][1], mx, my); }
      l.lineTo(P[P.length - 1][0], P[P.length - 1][1]); l.stroke();
    });
    g.drawImage(layer, 0, 0);
  }
  function redraw() {
    const t = toolState; const c = $('#drawCanvas');
    if (!t || !c) return;
    paintStrokes(c.getContext('2d'), t, c.width, c.height, t.dpr || 1);
  }
  async function saveDrawing() {
    const t = toolState;
    const n = find(t.noteId);
    if (!n) return;
    // ייצוא ברזולוציה טובה
    const W = t.bgImg ? Math.min(2000, t.bgImg.width) : 1200;
    const H = t.bgImg ? Math.round(W * (t.bgImg.height / t.bgImg.width)) : Math.round(1200 * (t.h / t.w));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    paintStrokes(c.getContext('2d'), t, W, H, W / t.w);
    const blob = await new Promise((res) => c.toBlob(res, t.bgImg ? 'image/jpeg' : 'image/png', 0.9));
    try {
      const ref = await media.put(blob);
      const prev = t.fileIdx != null ? n.files[t.fileIdx] : null;
      const strokes = t.strokes.filter((s) => s.p.length).map((s) => ({ m: s.m, c: s.c, s: s.s, p: s.p }));
      const strokesRef = await media.put(new Blob([JSON.stringify(strokes)], { type: 'application/json' })).catch(() => null);
      const entry = { id: prev ? prev.id : uid(), kind: 'drawing', name: (prev && prev.name) || (t.bgRef ? 'תמונה עם ציור.jpg' : 'ציור.png'), ref, strokesRef, bg: t.bg, bgRef: t.bgRef, addedAt: Date.now() };
      if (prev) { if (prev.ref) media.del(prev.ref); if (prev.strokesRef) media.del(prev.strokesRef); n.files[t.fileIdx] = entry; } else n.files.push(entry);
      touch(n);
      tool.close(); toast('🎨 הציור נשמר');
      if (ed) drawEditor();
    } catch (e) { toast('שמירת הציור נכשלה'); }
  }

  // ---------- image editor: סיבוב, היפוך, חיתוך, בהירות, ניגודיות, שחור־לבן ----------
  function openImageEditor(noteId, idx) {
    const n = find(noteId); const f = n.files[idx];
    toolState = { kind: 'image', noteId, fileIdx: idx, rot: 0, flip: false, bright: 100, contrast: 100, gray: false, crop: null, cropMode: false, img: null, caption: f.caption || '' };
    tool.open();
    $('#noteTool').classList.add('full');
    media.url(f.ref).then((u) => { const im = new Image(); im.onload = () => { if (toolState && toolState.kind === 'image') { toolState.img = im; drawTool(); } }; im.src = u; });
    drawTool();
  }
  function renderImage(t, maxW, maxH) {
    const im = t.img;
    const rot = ((t.rot % 360) + 360) % 360;
    const sw = rot % 180 ? im.height : im.width, sh = rot % 180 ? im.width : im.height;
    const full = document.createElement('canvas'); full.width = sw; full.height = sh;
    const g = full.getContext('2d');
    g.filter = `brightness(${t.bright}%) contrast(${t.contrast}%)${t.gray ? ' grayscale(1)' : ''}`;
    g.translate(sw / 2, sh / 2); g.rotate((rot * Math.PI) / 180); if (t.flip) g.scale(-1, 1);
    g.drawImage(im, -im.width / 2, -im.height / 2);
    let src = full;
    if (t.crop) {
      const [x, y, w, h] = t.crop.map((v, i) => Math.round(v * (i % 2 ? sh : sw)));
      if (w > 4 && h > 4) { const cc = document.createElement('canvas'); cc.width = w; cc.height = h; cc.getContext('2d').drawImage(full, x, y, w, h, 0, 0, w, h); src = cc; }
    }
    if (!maxW) return src;
    const r = Math.min(1, maxW / src.width, maxH / src.height);
    const out = document.createElement('canvas'); out.width = Math.round(src.width * r); out.height = Math.round(src.height * r);
    out.getContext('2d').drawImage(src, 0, 0, out.width, out.height);
    return out;
  }
  function drawImageTool(box) {
    const t = toolState;
    box.innerHTML = `
      <div class="sheet-head"><button class="icon-btn" data-nact="tool-close" aria-label="סגירה">✕</button><strong class="grow">🖼️ עריכת תמונה</strong><button class="btn small" data-nact="img-save" ${t.img ? '' : 'disabled'}>שמירה</button></div>
      <div class="img-stage" id="imgStage">${t.img ? '<canvas id="imgCanvas"></canvas><div id="cropBox" class="crop-box" hidden></div>' : '<p class="ai-wait">טוען תמונה…</p>'}</div>
      <div class="draw-tools">
        <div class="img-btns">
          <button class="btn ghost small" data-nact="img-rot" data-d="-90">⟲ סיבוב</button><button class="btn ghost small" data-nact="img-rot" data-d="90">⟳ סיבוב</button>
          <button class="btn ghost small" data-nact="img-flip">⇋ היפוך</button>
          <button class="btn ${t.cropMode ? '' : 'ghost'} small" data-nact="img-crop">✂️ ${t.cropMode ? 'גררו לבחירת אזור' : 'חיתוך'}</button>
          ${t.crop ? '<button class="btn ghost small" data-nact="img-uncrop">ביטול חיתוך</button>' : ''}
          <button class="btn ${t.gray ? '' : 'ghost'} small" data-nact="img-gray">⚫ שחור־לבן</button>
          <button class="btn ghost small" data-nact="img-annotate">✏️ ציור על התמונה</button>
        </div>
        <label class="img-slider"><span>☀️ בהירות</span><input type="range" min="40" max="180" value="${t.bright}" id="imgBright"></label>
        <label class="img-slider"><span>◐ ניגודיות</span><input type="range" min="40" max="180" value="${t.contrast}" id="imgContrast"></label>
        <label class="field"><span>כיתוב</span><input id="imgCaption" maxlength="120" value="${esc(t.caption)}" placeholder="תיאור התמונה (לא חובה)"></label>
      </div>`;
    if (!t.img) return;
    const stage = $('#imgStage');
    const paint = () => { const c = $('#imgCanvas'); if (!c) return; const r = renderImage(Object.assign({}, t, { crop: t.cropMode ? null : t.crop }), stage.clientWidth || 360, Math.max(240, window.innerHeight - 380)); c.width = r.width; c.height = r.height; c.getContext('2d').drawImage(r, 0, 0); };
    paint();
    $('#imgBright').addEventListener('input', (e) => { t.bright = +e.target.value; paint(); });
    $('#imgContrast').addEventListener('input', (e) => { t.contrast = +e.target.value; paint(); });
    $('#imgCaption').addEventListener('input', (e) => { t.caption = e.target.value; });
    if (t.cropMode) {
      const c = $('#imgCanvas'), cb = $('#cropBox');
      let start = null;
      const rel = (e) => { const r = c.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
      const show = (a, b) => { const r = c.getBoundingClientRect(), sr = stage.getBoundingClientRect(); const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.abs(a[0] - b[0]), h = Math.abs(a[1] - b[1]); Object.assign(cb.style, { left: r.left - sr.left + x * r.width + 'px', top: r.top - sr.top + y * r.height + 'px', width: w * r.width + 'px', height: h * r.height + 'px' }); cb.hidden = false; return [x, y, w, h]; };
      c.style.touchAction = 'none';
      c.addEventListener('pointerdown', (e) => { e.preventDefault(); c.setPointerCapture(e.pointerId); start = rel(e); });
      c.addEventListener('pointermove', (e) => { if (start) show(start, rel(e)); });
      c.addEventListener('pointerup', (e) => { if (!start) return; const box2 = show(start, rel(e)); start = null; if (box2[2] > 0.03 && box2[3] > 0.03) { t.crop = box2; t.cropMode = false; drawTool(); } });
    }
  }
  async function saveImage() {
    const t = toolState;
    const n = find(t.noteId);
    const f = n && n.files[t.fileIdx];
    if (!f || !t.img) return;
    const edited = t.rot || t.flip || t.crop || t.gray || t.bright !== 100 || t.contrast !== 100;
    try {
      if (edited) {
        const out = renderImage(t);
        const blob = await new Promise((res) => out.toBlob(res, 'image/jpeg', 0.9));
        const ref = await media.put(blob);
        media.del(f.ref);
        f.ref = ref;
      }
      f.caption = t.caption.trim();
      touch(n); tool.close(); toast('התמונה נשמרה');
      if (ed) drawEditor();
    } catch (e) { toast('שמירת התמונה נכשלה'); }
  }

  // ---------- groups ----------
  let gDraft = null;
  function openGroup(id) {
    const g = id ? groupOf(id) : null;
    gDraft = { id: id || null, name: g ? g.name : '', emoji: g ? g.emoji : '📁', color: g ? g.color : GROUP_COLORS[groups().length % GROUP_COLORS.length] };
    toolState = { kind: 'group' };
    tool.open(); $('#noteTool').classList.remove('full');
    drawGroup();
  }
  function drawGroup() {
    const d = gDraft;
    const n = d.id ? notes().filter((x) => x.groupId === d.id && !x.trashedAt).length : 0;
    tool.box().innerHTML = `
      <div class="sheet-head"><strong class="grow">${d.id ? 'עריכת קבוצה' : '📁 קבוצה חדשה'}</strong><button class="icon-btn" data-nact="tool-close" aria-label="סגירה">✕</button></div>
      <form id="gForm" class="sheet-body">
        <label class="field"><span>שם הקבוצה</span><input name="name" required maxlength="30" value="${esc(d.name)}" placeholder="למשל: מתכונים, רעיונות, לימודים"></label>
        <div class="section-label">אייקון</div>
        <div class="emoji-grid">${GROUP_EMOJIS.map((e) => `<button type="button" class="${d.emoji === e ? 'on' : ''}" data-nact="g-emoji" data-e="${e}">${e}</button>`).join('')}</div>
        <div class="section-label">צבע</div>
        <div class="swatches">${GROUP_COLORS.map((c) => `<button type="button" class="${d.color === c ? 'on' : ''}" style="--c:${c}" data-nact="g-color" data-c="${c}" aria-label="צבע"></button>`).join('')}</div>
        ${d.id ? `<details class="danger-zone"><summary>מחיקת הקבוצה</summary><p class="muted tiny">${n ? `${n} הפתקים שבה יישארו, בלי קבוצה.` : 'הקבוצה ריקה.'}</p><button type="button" class="btn ghost danger small" data-nact="g-delete">🗑️ מחיקת הקבוצה</button></details>` : ''}
      </form>
      <div class="sheet-foot row"><button class="btn" data-nact="g-save">${d.id ? 'שמירה' : 'יצירת קבוצה'}</button></div>`;
    $('#gForm').addEventListener('input', (e) => { if (e.target.name === 'name') d.name = e.target.value; });
    $('#gForm').addEventListener('submit', (e) => { e.preventDefault(); saveGroup(); });
  }
  function saveGroup() {
    const d = gDraft;
    d.name = d.name.trim();
    if (!d.name) { toast('נא לתת שם לקבוצה'); return; }
    if (d.id) Object.assign(groupOf(d.id), { name: d.name, emoji: d.emoji, color: d.color });
    else { const id = 'g' + uid(); groups().push({ id, name: d.name, emoji: d.emoji, color: d.color }); filter = 'g:' + id; }
    save(); tool.close(); rerender(); toast(d.id ? 'הקבוצה עודכנה' : 'הקבוצה נוצרה');
  }

  // ---------- note menu (קבוצה, תגיות, צבע, ארכיון, שכפול, ייצוא, מחיקה) ----------
  function openMenu(section) {
    const n = find(ed.id);
    toolState = { kind: 'menu', section };
    tool.open(); $('#noteTool').classList.remove('full');
    tool.box().innerHTML = `
      <div class="sheet-head"><strong class="grow">${section === 'color' ? '🎨 צבע הפתק' : 'אפשרויות פתק'}</strong><button class="icon-btn" data-nact="tool-close" aria-label="סגירה">✕</button></div>
      <div class="sheet-body">
        <div class="section-label" style="margin-top:0">צבע</div>
        <div class="note-colors">${NOTE_COLORS.map(([c, nm]) => `<button class="${n.color === c ? 'on' : ''}" style="--c:${c || 'var(--card)'}" data-nact="set-color" data-c="${c}" title="${nm}" aria-label="${nm}">${c ? '' : '⊘'}</button>`).join('')}</div>
        ${section === 'color' ? '' : `
        <div class="section-label">קבוצה</div>
        <div class="chips-scroll"><button class="chip ${!n.groupId ? 'on' : ''}" data-nact="set-group" data-g="">ללא</button>${groups().map((g) => `<button class="chip n-gchip ${n.groupId === g.id ? 'on' : ''}" style="--gc:${g.color}" data-nact="set-group" data-g="${g.id}">${esc(g.emoji)} ${esc(g.name)}</button>`).join('')}<button class="chip" data-nact="group-new">＋ קבוצה</button></div>
        <div class="section-label">תגיות</div>
        <form id="labelForm" class="row"><input name="l" maxlength="24" placeholder="תגית חדשה, למשל: חשוב" list="labelsList"><datalist id="labelsList">${allLabels().map((l) => `<option value="${esc(l)}">`).join('')}</datalist><button class="btn ghost" style="flex:0 0 auto">הוספה</button></form>
        <div class="ne-tags">${n.labels.map((l) => `<span class="nc-label">#${esc(l)} <button class="x" data-nact="label-del" data-l="${esc(l)}">✕</button></span>`).join('')}</div>
        <div class="menu-list">
          <button data-nact="archive">${n.archived ? '📤 החזרה מהארכיון' : '🗄️ העברה לארכיון'}</button>
          <button data-nact="duplicate">⧉ שכפול הפתק</button>
          <button data-nact="copy-text">📋 העתקת הטקסט</button>
          <button data-nact="export">⬇️ הורדה כקובץ טקסט</button>
          <button class="danger" data-nact="trash">🗑️ העברה לסל</button>
        </div>
        <p class="muted tiny">נוצר ${fmtWhen(n.createdAt)} · נערך ${fmtWhen(n.updatedAt)}</p>`}
      </div>`;
    const lf = $('#labelForm');
    if (lf) lf.addEventListener('submit', (e) => { e.preventDefault(); const l = lf.l.value.trim().replace(/^#/, ''); if (l && !n.labels.includes(l)) { n.labels.push(l); touch(n); } openMenu(); drawEditor(); });
  }
  function plainText(n) {
    return [n.title, textOf(n.html), ...n.items.map((i) => `${i.done ? '☑' : '☐'} ${i.text}`)].filter(Boolean).join('\n');
  }
  async function exportNote(n) {
    const text = plainText(n);
    const name = (n.title || 'פתק').replace(/[\\/:*?"<>|]/g, '').slice(0, 40) + '.txt';
    const blob = new Blob([text], { type: 'text/plain' });
    if (ctx.downloads) { try { await ctx.downloads.save({ filename: name, data: blob }); return; } catch (e) { if (e && e.code === 'declined') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- actions ----------
  async function onAction(e) {
    const b = e.target.closest('[data-nact]');
    if (!b) return;
    const act = b.dataset.nact;
    const n = ed ? find(ed.id) : null;
    switch (act) {
      case 'filter': filter = b.dataset.f; labelFilter = ''; rerender(); break;
      case 'label-filter': labelFilter = labelFilter === b.dataset.l ? '' : b.dataset.l; rerender(); break;
      case 'layout': layout = layout === 'grid' ? 'list' : 'grid'; setPref('layout', layout); rerender(); break;
      case 'new': newNote(b.dataset.t); break;
      case 'open': openEditor(b.dataset.id); break;
      case 'close': sheet.close(); break;
      case 'pin': n.pinned = !n.pinned; touch(n); drawEditor(); break;
      case 'menu': openMenu(); break;
      case 'color': openMenu('color'); break;
      case 'set-color': n.color = b.dataset.c; touch(n); drawEditor(); openMenu(toolState && toolState.section); break;
      case 'set-group': n.groupId = b.dataset.g; touch(n); drawEditor(); openMenu(); break;
      case 'label-del': { const l = b.dataset.l; const target = n || null; if (target) { target.labels = target.labels.filter((x) => x !== l); touch(target); drawEditor(); if (toolState && toolState.kind === 'menu') openMenu(); } break; }
      case 'archive': n.archived = !n.archived; n.pinned = n.archived ? false : n.pinned; touch(n); tool.close(); sheet.close(); toast(n.archived ? '🗄️ הועבר לארכיון' : 'הוחזר מהארכיון'); break;
      case 'duplicate': {
        const copy = norm(JSON.parse(JSON.stringify(n)));
        copy.id = uid(); copy.title = (n.title || 'פתק') + ' (עותק)'; copy.createdAt = copy.updatedAt = Date.now(); copy.pinned = false;
        // הקבצים מועתקים כקבצים חדשים כדי שמחיקה של אחד לא תפגע בשני
        for (const f of copy.files) {
          try { const blob = await media.blob(f.ref); if (blob) f.ref = await media.put(blob); } catch (err) { /* keep reference */ }
          if (f.strokesRef) { try { const sb = await media.blob(f.strokesRef); f.strokesRef = sb ? await media.put(sb) : null; } catch (err) { f.strokesRef = null; } }
          f.id = uid();
        }
        copy.items.forEach((i) => { i.id = uid(); });
        notes().unshift(copy); save(); tool.close(); sheet.close(); setTimeout(() => openEditor(copy.id), 50); toast('⧉ הפתק שוכפל');
        break;
      }
      case 'copy-text': try { await navigator.clipboard.writeText(plainText(n)); toast('📋 הטקסט הועתק'); } catch (err) { await ask('העתיקו את הטקסט:', { code: plainText(n).slice(0, 2000), ok: 'סגירה' }); } break;
      case 'export': exportNote(n); break;
      case 'trash': n.trashedAt = Date.now(); n.pinned = false; touch(n); tool.close(); sheet.close(); toast('🗑️ הועבר לסל — אפשר לשחזר 30 יום'); break;
      case 'restore': delete n.trashedAt; touch(n); drawEditor(); toast('↺ הפתק שוחזר'); break;
      case 'delete-forever':
        if (await ask('למחוק את הפתק לצמיתות, כולל התמונות, ההקלטות והקבצים שבו?', { ok: 'מחיקה', danger: true })) {
          n.files.forEach((f) => { media.del(f.ref); if (f.strokesRef) media.del(f.strokesRef); });
          S().notes = notes().filter((x) => x !== n); save(); ed = null; sheet.close(); toast('נמחק לצמיתות');
        }
        break;
      case 'trash-empty': {
        const t = notes().filter((x) => x.trashedAt);
        if (await ask(`למחוק לצמיתות ${t.length} פתקים מהסל?`, { ok: 'מחיקה', danger: true })) { t.forEach((x) => x.files.forEach((f) => { media.del(f.ref); if (f.strokesRef) media.del(f.strokesRef); })); S().notes = notes().filter((x) => !x.trashedAt); save(); rerender(); }
        break;
      }
      // רשימה
      case 'list-toggle': if (!n.items.length) { n.items.push({ id: uid(), text: '', done: false }); touch(n); } ed.showList = true; drawEditor(); { const ins = document.querySelectorAll('.ne-item input'); if (ins.length) ins[ins.length - 1].focus(); } break;
      case 'item-add': n.items.push({ id: uid(), text: '', done: false }); touch(n); drawEditor(); { const ins = document.querySelectorAll('.ne-item input'); ins[ins.length - 1].focus(); } break;
      case 'item-toggle': { const it = n.items[+b.dataset.i]; it.done = !it.done; touch(n); drawEditor(); break; }
      case 'item-del': n.items.splice(+b.dataset.i, 1); touch(n); drawEditor(); break;
      case 'item-up': { const i = +b.dataset.i; if (i > 0) { [n.items[i - 1], n.items[i]] = [n.items[i], n.items[i - 1]]; touch(n); drawEditor(); } break; }
      case 'items-sort': n.items.sort((a, c) => a.done - c.done); touch(n); drawEditor(); break;
      case 'items-uncheck': n.items.forEach((i) => { i.done = false; }); touch(n); drawEditor(); break;
      // קבצים
      case 'file-del':
        if (await ask('למחוק את הפריט מהפתק?', { ok: 'מחיקה', danger: true })) { const [f] = n.files.splice(+b.dataset.i, 1); media.del(f.ref); if (f.strokesRef) media.del(f.strokesRef); touch(n); drawEditor(); }
        break;
      case 'img-edit': openImageEditor(n.id, +b.dataset.i); break;
      case 'draw-new': openDraw(n.id, null); break;
      case 'draw-edit': openDraw(n.id, +b.dataset.i); break;
      // הקלטה והכתבה
      case 'rec-start': if (!ed.recording) startRecording(); break;
      case 'rec-stop': stopRecording(false); break;
      case 'rec-cancel': stopRecording(true); break;
      case 'dictate': if (ed.dictating) stopDictation(); else startDictation(); break;
      case 'dict-stop': stopDictation(); if (ctx.dictation) { ed.dictating = false; drawEditor(); } break;
      // כלי ציור / תמונה
      case 'tool-close': tool.close(); break;
      case 'd-mode': toolState.mode = b.dataset.m; drawTool(); break;
      case 'd-color': toolState.color = b.dataset.c; if (toolState.mode === 'eraser') toolState.mode = 'pen'; drawTool(); break;
      case 'd-size': toolState.size = +b.dataset.s; drawTool(); break;
      case 'd-undo': if (toolState.strokes.length) { toolState.redo.push(toolState.strokes.pop()); redraw(); } break;
      case 'd-redo': if (toolState.redo.length) { toolState.strokes.push(toolState.redo.pop()); redraw(); } break;
      case 'd-clear': if (toolState.strokes.length && await ask('לנקות את כל הציור?', { ok: 'ניקוי', danger: true })) { toolState.redo = toolState.strokes.splice(0).reverse(); redraw(); } break;
      case 'd-save': saveDrawing(); break;
      case 'img-rot': toolState.rot += +b.dataset.d; toolState.crop = null; drawTool(); break;
      case 'img-flip': toolState.flip = !toolState.flip; toolState.crop = null; drawTool(); break;
      case 'img-crop': toolState.cropMode = !toolState.cropMode; drawTool(); break;
      case 'img-uncrop': toolState.crop = null; drawTool(); break;
      case 'img-gray': toolState.gray = !toolState.gray; drawTool(); break;
      case 'img-save': saveImage(); break;
      case 'img-annotate': { const t = toolState; const f = find(t.noteId).files[t.fileIdx]; tool.close(); setTimeout(() => openDraw(t.noteId, null, f.ref), 30); break; }
      // קבוצות
      case 'group-new': openGroup(null); break;
      case 'group-edit': openGroup(b.dataset.id); break;
      case 'g-emoji': gDraft.emoji = b.dataset.e; drawGroup(); break;
      case 'g-color': gDraft.color = b.dataset.c; drawGroup(); break;
      case 'g-save': saveGroup(); break;
      case 'g-delete':
        if (await ask('למחוק את הקבוצה? הפתקים שבה יישארו.', { ok: 'מחיקה', danger: true })) {
          notes().forEach((x) => { if (x.groupId === gDraft.id) x.groupId = ''; });
          S().noteGroups = groups().filter((g) => g.id !== gDraft.id); filter = 'all'; save(); tool.close(); rerender();
        }
        break;
      default: return;
    }
  }
  view.addEventListener('click', onAction);

  return { render, homeSummary, close: () => { tool.close(); sheet.close(); } };
};
