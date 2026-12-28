/* =========================================================
   阅视界 · TV Novel Reader
   零依赖：TXT 编码识别 / EPUB ZIP 解压 / 多列分页 / 遥控器导航
   ========================================================= */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => 'b_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  function hexToRgb(hex) {
    let h = String(hex || '#121316').replace('#', '').trim();
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    if (isNaN(n)) return [18, 19, 22];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  async function compressImageFile(file) {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name || '')) {
      throw new Error('仅支持 JPG / PNG 图片');
    }
    const rawDataUrl = await new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = () => rej(new Error('无法读取该图片'));
      fr.readAsDataURL(file);
    });
    const img = await new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('图片格式无效'));
      im.src = rawDataUrl;
    });
    const maxSide = 2560;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    c.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const ctx = c.getContext('2d');
    const [r, g, b] = hexToRgb(state.settings.bgColor);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.88);
  }

  /* ---------- 预设与默认设置 ---------- */
  const BG_PRESETS = [
    { id: 'ink', name: '深夜墨黑', bg: '#121316', fg: '#DDE1E6' },
    { id: 'nightblue', name: '静谧夜蓝', bg: '#16202A', fg: '#D8E2EC' },
    { id: 'charcoal', name: '石墨深灰', bg: '#1F1F1F', fg: '#E2E2E2' },
    { id: 'paper', name: '纸张白', bg: '#FAF9F6', fg: '#242424' },
    { id: 'cream', name: '羊皮米黄', bg: '#F4ECD8', fg: '#4A3B28' },
    { id: 'green', name: '护眼浅绿', bg: '#DCE8D5', fg: '#2C3A2B' },
    { id: 'mist', name: '雾灰', bg: '#E8EAED', fg: '#2B2B2B' },
  ];
  const FONT_FAMILIES = {
    sans: '"Roboto", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
    serif: '"Noto Serif SC", "Songti SC", "SimSun", "STSong", Georgia, serif',
    kai: '"Kaiti SC", "STKaiti", "KaiTi", "楷体", serif',
    hei: '"Noto Sans SC", "Heiti SC", "SimHei", "黑体", sans-serif',
  };
  const FONT_WEIGHT_LABEL = { 300: '细体', 400: '常规', 500: '中等', 700: '加粗' };
  const DEFAULT_SETTINGS = {
    fontSize: 26, lineHeight: 1.8, letterSpacing: 0, paraSpacing: 0.65,
    indent: 2, fontWeight: 400, fontFamily: 'sans',
    bgColor: '#121316', textColor: '#DDE1E6', bgPreset: 'ink', brightness: 100,
    bgFit: 'cover', bgOverlay: 45,
    marginX: 72, marginY: 28, contentWidth: 1600,
    pageMode: 'paged', keyMap: 'horizontal', autoHide: true, animation: true,
  };
  const SETTING_KEY = 'tv_novel_settings_v1';
  const UI_THEME_KEY = 'tv_novel_ui_theme_v1';

  const state = {
    books: [],
    book: null,
    chapterIndex: 0,
    pageIndex: 0,
    totalPages: 1,
    pageW: 0,
    pageGap: 0,
    pageH: 0,
    settings: { ...DEFAULT_SETTINGS },
    bgImage: '',
    uiTheme: 'dark',
    sortBy: 'recent',
    tocTab: 'chapters',
    tocPage: 0,
    tocPages: 1,
    activeDialog: null,
    confirmAction: null,
    toastTimer: null,
    hideTimer: null,
    toolbarNav: false,
    sliderAdjust: null,
    lastToolbarFocus: null,
  };

  /* =========================================================
     本地存储（IndexedDB 主，localStorage 兜底）
     ========================================================= */
  let dbPromise = null;
  let idbAvailable = true;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('no indexedDB'));
      try {
        const req = indexedDB.open('tv_novel_reader_db', 3);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'key' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('db blocked'));
      } catch (e) { reject(e); }
    });
    return dbPromise;
  }

  async function loadAllBooks() {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('books', 'readonly');
        const req = tx.objectStore('books').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      idbAvailable = false;
      try { return JSON.parse(localStorage.getItem('tv_novel_books_fallback') || '[]'); }
      catch (_) { return []; }
    }
  }
  async function saveBook(book) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('books', 'readwrite');
        tx.objectStore('books').put(book);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      idbAvailable = false;
      const all = state.books.filter((b) => b.id !== book.id).concat(book);
      try { localStorage.setItem('tv_novel_books_fallback', JSON.stringify(all)); }
      catch (_) { toast('浏览器存储空间不足，无法保存此书'); }
    }
  }
  async function removeBookFromDB(id) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['books', 'assets'], 'readwrite');
        tx.objectStore('books').delete(id);
        tx.objectStore('assets').delete('book:' + id);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      const all = state.books.filter((b) => b.id !== id);
      try { localStorage.setItem('tv_novel_books_fallback', JSON.stringify(all)); } catch (_) {}
    }
  }
  async function saveBookAsset(id, value) {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('assets', 'readwrite');
      tx.objectStore('assets').put({ key: 'book:' + id, value });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }
  async function loadBookAsset(id) {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('assets', 'readonly');
      const req = tx.objectStore('assets').get('book:' + id);
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
      req.onerror = () => reject(req.error);
    });
  }
  async function loadBgImage() {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('assets', 'readonly');
        const req = tx.objectStore('assets').get('bgImage');
        req.onsuccess = () => resolve((req.result && req.result.value) || '');
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      idbAvailable = false;
      try { return localStorage.getItem('tv_novel_bg_image') || ''; } catch (_) { return ''; }
    }
  }
  async function saveBgImage(dataUrl) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('assets', 'readwrite');
        tx.objectStore('assets').put({ key: 'bgImage', value: dataUrl });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      idbAvailable = false;
      try { localStorage.setItem('tv_novel_bg_image', dataUrl); }
      catch (_) { toast('背景图片过大，无法保存'); }
    }
  }
  async function deleteBgImage() {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('assets', 'readwrite');
        tx.objectStore('assets').delete('bgImage');
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      try { localStorage.removeItem('tv_novel_bg_image'); } catch (_) {}
    }
  }
  function loadPrefs() {
    try { Object.assign(state.settings, JSON.parse(localStorage.getItem(SETTING_KEY) || '{}')); } catch (_) {}
    try { state.uiTheme = localStorage.getItem(UI_THEME_KEY) || 'dark'; } catch (_) {}
    document.documentElement.setAttribute('data-ui-theme', state.uiTheme);
  }
  function saveSettings() {
    try { localStorage.setItem(SETTING_KEY, JSON.stringify(state.settings)); } catch (_) {}
  }
  function saveUiTheme() {
    try { localStorage.setItem(UI_THEME_KEY, state.uiTheme); } catch (_) {}
  }

  /* =========================================================
     工具：Toast / 日期 / 进度
     ========================================================= */
  function toast(msg, ms = 2600) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }
  function formatDate(ts) {
    if (!ts) return '未读过';
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) return `今天 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  // 兼容老书（chapters 内含完整 html）与新书（轻量 toc + 原始文件按需加载）
  function chapterList(book) { return (book && (book.toc || book.chapters)) || []; }
  // 懒加载书按章节等权计算进度，避免逐章字数回填造成权重漂移
  function chapterWeight(book, c) { return book.lazy ? 1 : (c.chars || (c.html ? c.html.length : 0) || 1); }
  let offsetsCache = null;
  function chapterOffsets(book) {
    const list = chapterList(book);
    // 几千章的书每翻一页都要重算 offsets 会造成明显 GC 压力，按书对象 + 章节数缓存
    if (offsetsCache && offsetsCache.book === book && offsetsCache.length === list.length) return offsetsCache.value;
    const total = list.reduce((s, c) => s + chapterWeight(book, c), 0) || 1;
    let acc = 0;
    const offsets = list.map((c) => {
      const start = acc / total;
      const w = chapterWeight(book, c);
      acc += w;
      return { start, end: acc / total, chars: w };
    });
    offsetsCache = { book, length: list.length, value: { offsets, total } };
    return offsetsCache.value;
  }
  function getProgress() {
    const b = state.book;
    if (!b || !chapterList(b).length) return 0;
    const { offsets } = chapterOffsets(b);
    const o = offsets[state.chapterIndex] || { start: 0, end: 1 };
    const within = state.settings.pageMode === 'scroll'
      ? scrollFraction()
      : (state.totalPages > 1 ? state.pageIndex / (state.totalPages - 1) : 0.5);
    return clamp(o.start + (o.end - o.start) * within, 0, 1);
  }
  function scrollFraction() {
    const vp = $('reader-viewport');
    const max = vp.scrollHeight - vp.clientHeight;
    return max > 0 ? clamp(vp.scrollTop / max, 0, 1) : 0.5;
  }

  /* =========================================================
     零依赖 ZIP 解压（EPUB 2 / 3）
     ========================================================= */
  const MIME_BY_EXT = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
    svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp', xhtml: 'application/xhtml+xml',
    html: 'text/html', css: 'text/css', xml: 'application/xml', ncx: 'application/x-dtbncx+xml',
  };
  function mimeOf(path) {
    const ext = (path.split('.').pop() || '').toLowerCase();
    return MIME_BY_EXT[ext] || 'application/octet-stream';
  }
  function normalizeZipPath(base, rel) {
    if (!rel) return '';
    rel = decodeURIComponent(rel.split('#')[0].split('?')[0]);
    if (rel.startsWith('/')) return rel.slice(1);
    const baseStr = base || '';
    const parts = baseStr.split('/').filter(Boolean);
    // base 以 / 结尾表示目录，否则视为文件路径（去掉文件名）
    if (!baseStr.endsWith('/')) parts.pop();
    for (const seg of rel.split('/')) {
      if (seg === '' || seg === '.') continue;
      if (seg === '..') parts.pop();
      else parts.push(seg);
    }
    return parts.join('/');
  }
  // 零依赖 raw DEFLATE（RFC 1951）解压：12 位 Huffman 查表 + 批量拷贝，供不支持 DecompressionStream('deflate-raw') 的电视 WebView 回退
  const LBASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  const LEXTRA = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  const DBASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  const DEXTRA = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  const CLORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
  const TBL_BITS = 12, TBL_SIZE = 1 << TBL_BITS;
  function inflateRawJS(src) {
    let pos = 0, bitBuf = 0, bitCnt = 0;
    function bits(n) {
      if (n === 0) return 0;
      while (bitCnt < n) {
        if (pos >= src.length) throw new Error('EPUB 压缩数据不完整');
        bitBuf |= src[pos++] << bitCnt;
        bitCnt += 8;
      }
      const v = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n; bitCnt -= n;
      return v;
    }
    function peekBits(n) {
      while (bitCnt < n && pos < src.length) {
        bitBuf |= src[pos++] << bitCnt;
        bitCnt += 8;
      }
      return bitBuf;
    }
    function alignByte() {
      pos -= (bitCnt / 8) | 0;
      bitBuf = 0; bitCnt = 0;
    }
    function newTable() {
      return { gen: 0, genTab: new Int32Array(TBL_SIZE), symTab: new Int16Array(TBL_SIZE), lenTab: new Uint8Array(TBL_SIZE), root: null };
    }
    const tblLit = newTable(), tblDist = newTable(), tblCL = newTable();
    function buildTable(t, lengths) {
      const maxBits = Math.max(0, ...lengths);
      t.gen++;
      if (maxBits === 0) { t.root = null; return; }
      const count = new Int32Array(maxBits + 1);
      for (const l of lengths) if (l) count[l]++;
      const next = new Int32Array(maxBits + 1);
      let code = 0;
      for (let b = 1; b <= maxBits; b++) {
        code = (code + count[b - 1]) << 1;
        next[b] = code;
      }
      const root = {};
      for (let sym = 0; sym < lengths.length; sym++) {
        const len = lengths[sym];
        if (!len) continue;
        const c = next[len]++;
        let node = root;
        for (let b = len - 1; b >= 0; b--) {
          const bit = (c >>> b) & 1;
          if (!node[bit]) node[bit] = {};
          node = node[bit];
        }
        node.sym = sym;
        if (len <= TBL_BITS) {
          let rc = 0;
          for (let b = 0; b < len; b++) rc = (rc << 1) | ((c >>> b) & 1);
          for (let p = rc; p < TBL_SIZE; p += 1 << len) {
            t.genTab[p] = t.gen; t.symTab[p] = sym; t.lenTab[p] = len;
          }
        }
      }
      t.root = root;
    }
    function decode(t) {
      const peek = peekBits(TBL_BITS) & (TBL_SIZE - 1);
      if (t.genTab[peek] === t.gen) {
        const len = t.lenTab[peek];
        bitBuf >>>= len; bitCnt -= len;
        return t.symTab[peek];
      }
      if (!t.root) throw new Error('EPUB 压缩数据损坏（无效的霍夫曼表）');
      let node = t.root;
      for (let i = 0; i < 16; i++) {
        node = node[bits(1)];
        if (!node) throw new Error('EPUB 压缩数据损坏（无效的压缩编码）');
        if (node.sym !== undefined) return node.sym;
      }
      throw new Error('EPUB 压缩数据损坏（压缩编码超长）');
    }
    let cap = Math.max(65536, src.length * 4), outLen = 0;
    let out = new Uint8Array(cap);
    function ensure(n) {
      if (outLen + n <= cap) return;
      while (outLen + n > cap) cap *= 2;
      const nb = new Uint8Array(cap);
      nb.set(out.subarray(0, outLen));
      out = nb;
    }
    let final = 0;
    while (!final) {
      final = bits(1);
      const type = bits(2);
      if (type === 0) {
        alignByte();
        const len = bits(16), nlen = bits(16);
        if ((len ^ 0xffff) !== nlen) throw new Error('EPUB 压缩数据损坏（块长度校验失败）');
        if (pos + len > src.length) throw new Error('EPUB 压缩数据不完整');
        ensure(len);
        out.set(src.subarray(pos, pos + len), outLen);
        pos += len; outLen += len;
        continue;
      }
      if (type === 1) {
        const lit = new Array(288);
        for (let i = 0; i < 288; i++) lit[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
        buildTable(tblLit, lit);
        buildTable(tblDist, new Array(32).fill(5));
      } else if (type === 2) {
        const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        const clLen = new Array(19).fill(0);
        for (let i = 0; i < hclen; i++) clLen[CLORDER[i]] = bits(3);
        buildTable(tblCL, clLen);
        const lens = [];
        while (lens.length < hlit + hdist) {
          const sym = decode(tblCL);
          if (sym < 16) lens.push(sym);
          else if (sym === 16) {
            if (!lens.length) throw new Error('EPUB 压缩数据损坏');
            const prev = lens[lens.length - 1], r = bits(2) + 3;
            for (let i = 0; i < r; i++) lens.push(prev);
          } else {
            const r = sym === 17 ? bits(3) + 3 : bits(7) + 11;
            for (let i = 0; i < r; i++) lens.push(0);
          }
        }
        buildTable(tblLit, lens.slice(0, hlit));
        buildTable(tblDist, lens.slice(hlit, hlit + hdist));
      } else {
        throw new Error('EPUB 压缩数据损坏（无效的块类型）');
      }
      for (;;) {
        const sym = decode(tblLit);
        if (sym < 256) {
          ensure(1);
          out[outLen++] = sym;
        } else if (sym === 256) break;
        else {
          const li = sym - 257;
          if (li >= LBASE.length) throw new Error('EPUB 压缩数据损坏（无效的长度码）');
          const length = LBASE[li] + bits(LEXTRA[li]);
          const di = decode(tblDist);
          if (di >= DBASE.length) throw new Error('EPUB 压缩数据损坏（无效的距离码）');
          const dist = DBASE[di] + bits(DEXTRA[di]);
          if (dist > outLen) throw new Error('EPUB 压缩数据损坏（拷贝距离越界）');
          ensure(length);
          if (dist >= length) {
            out.copyWithin(outLen, outLen - dist, outLen - dist + length);
          } else {
            for (let i = 0; i < length; i++) out[outLen + i] = out[outLen + i - dist];
          }
          outLen += length;
        }
      }
    }
    return out.subarray(0, outLen);
  }
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream !== 'undefined') {
      try {
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([bytes]).stream().pipeThrough(ds);
        return new Uint8Array(await new Response(stream).arrayBuffer());
      } catch (_) {
        // 电视 WebView 不支持 'deflate-raw'，回退查表加速的纯 JS 解压
      }
    }
    return inflateRawJS(bytes);
  }
  class ZipFile {
    constructor(buffer) {
      this.buf = buffer;
      this.view = new DataView(buffer);
      this.bytes = new Uint8Array(buffer);
      this.entries = new Map();
      this._readCentralDirectory();
    }
    _readCentralDirectory() {
      const v = this.view, b = this.bytes;
      let eocd = -1;
      for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
        if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
      }
      if (eocd < 0) throw new Error('不是有效的 EPUB/ZIP 文件');
      const count = v.getUint16(eocd + 10, true);
      let ptr = v.getUint32(eocd + 16, true);
      const td = new TextDecoder('utf-8');
      for (let i = 0; i < count; i++) {
        if (v.getUint32(ptr, true) !== 0x02014b50) break;
        const method = v.getUint16(ptr + 10, true);
        const compSize = v.getUint32(ptr + 20, true);
        const nameLen = v.getUint16(ptr + 28, true);
        const extraLen = v.getUint16(ptr + 30, true);
        const commentLen = v.getUint16(ptr + 32, true);
        const localOffset = v.getUint32(ptr + 42, true);
        const name = td.decode(b.subarray(ptr + 46, ptr + 46 + nameLen));
        this.entries.set(name, { name, method, compSize, localOffset });
        ptr += 46 + nameLen + extraLen + commentLen;
      }
    }
    async read(name) {
      const e = this.entries.get(name);
      if (!e) return null;
      const v = this.view, b = this.bytes;
      if (v.getUint32(e.localOffset, true) !== 0x04034b50) throw new Error('ZIP 条目损坏: ' + name);
      const nameLen = v.getUint16(e.localOffset + 26, true);
      const extraLen = v.getUint16(e.localOffset + 28, true);
      const start = e.localOffset + 30 + nameLen + extraLen;
      const raw = b.subarray(start, start + e.compSize);
      if (e.method === 0) return raw;
      if (e.method === 8) return await inflateRaw(raw);
      throw new Error('不支持的压缩方式: ' + e.method);
    }
    async readText(name) {
      const data = await this.read(name);
      return data ? new TextDecoder('utf-8').decode(data) : null;
    }
    async readDataURI(name) {
      const data = await this.read(name);
      if (!data) return null;
      let bin = '';
      const step = 0x8000;
      for (let i = 0; i < data.length; i += step) {
        bin += String.fromCharCode.apply(null, data.subarray(i, i + step));
      }
      return `data:${mimeOf(name)};base64,${btoa(bin)}`;
    }
  }

  /* =========================================================
     EPUB 解析
     ========================================================= */
  function xmlDoc(text) {
    return new DOMParser().parseFromString(text, 'application/xml');
  }
  function localName(el) { return (el.localName || el.tagName || '').toLowerCase(); }
  function byLocal(root, name) {
    const want = String(name).toLowerCase();
    return Array.from(root.getElementsByTagName('*')).filter((el) => localName(el) === want);
  }

  async function parseEPUB(arrayBuffer, fileName) {
    const zip = new ZipFile(arrayBuffer);
    const containerText = await zip.readText('META-INF/container.xml');
    if (!containerText) throw new Error('缺少 META-INF/container.xml，不是标准 EPUB');
    const containerDoc = xmlDoc(containerText);
    const rootfile = containerDoc.querySelector('rootfile');
    const rootPath = rootfile ? rootfile.getAttribute('full-path')
      : (containerText.match(/full-path\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!rootPath) throw new Error('无法确定 EPUB 的 OPF 位置');
    const opfBase = rootPath.includes('/') ? rootPath.slice(0, rootPath.lastIndexOf('/') + 1) : '';
    const opfXml = xmlDoc(await zip.readText(rootPath));
    if (opfXml.querySelector('parsererror')) throw new Error('OPF 文件解析失败');

    // 元数据（按 localName 匹配，兼容 opf: 等命名空间前缀）
    const meta = {};
    const metadata = byLocal(opfXml, 'metadata')[0];
    if (metadata) {
      for (const el of Array.from(metadata.children)) {
        const ln = localName(el);
        if (['title', 'creator', 'language', 'description', 'publisher'].includes(ln)) {
          if (!meta[ln]) meta[ln] = el.textContent.trim();
        }
        if (ln === 'meta' && (el.getAttribute('name') || '').toLowerCase() === 'cover') {
          meta.coverId = el.getAttribute('content');
        }
      }
    }
    const manifest = new Map();
    for (const item of byLocal(opfXml, 'item')) {
      const id = item.getAttribute('id');
      const href = item.getAttribute('href');
      if (id && href) manifest.set(id, {
        id, href: normalizeZipPath(opfBase, href), media: item.getAttribute('media-type') || '',
        properties: item.getAttribute('properties') || '',
      });
    }
    const spine = [];
    const spineEl = byLocal(opfXml, 'spine')[0];
    if (spineEl) {
      for (const ref of byLocal(spineEl, 'itemref')) {
        const item = manifest.get(ref.getAttribute('idref'));
        if (item && ref.getAttribute('linear') !== 'no') spine.push(item);
      }
    }
    if (!spine.length) throw new Error('EPUB 目录结构为空');

    // 导航：优先 EPUB3 nav，回退 NCX
    const navMap = new Map();
    const navItem = Array.from(manifest.values()).find((m) => (m.properties || '').split(/\s+/).includes('nav'));
    if (navItem) {
      const navText = await zip.readText(navItem.href);
      if (navText) {
        const navHtml = new DOMParser().parseFromString(navText, 'text/html');
        for (const a of Array.from(navHtml.querySelectorAll('nav a[href]'))) {
          const target = normalizeZipPath(navItem.href, a.getAttribute('href'));
          navMap.set(target, a.textContent.trim());
        }
      }
    }
    const ncxItem = Array.from(manifest.values()).find((m) => /dtbncx\+xml/i.test(m.media) || m.href.toLowerCase().endsWith('.ncx'));
    if (!navMap.size && ncxItem) {
      const ncxText = await zip.readText(ncxItem.href);
      if (ncxText) {
        const ncx = xmlDoc(ncxText);
        for (const np of byLocal(ncx, 'navPoint')) {
          const label = byLocal(np, 'text')[0];
          const content = byLocal(np, 'content')[0];
          if (label && content) {
            const target = normalizeZipPath(ncxItem.href, content.getAttribute('src'));
            navMap.set(target, label.textContent.trim());
          }
        }
      }
    }

    // 轻量目录索引：导入阶段不逐章解压正文，阅读时按需渲染
    const toc = [];
    for (let i = 0; i < spine.length; i++) {
      const item = spine[i];
      let title = navMap.get(item.href) || navMap.get(item.href.split('#')[0]) || '';
      if ((!title || title.length > 80) && !navMap.size) {
        const txt = await zip.readText(item.href);
        const m = txt && txt.match(/<(?:h1|h2|h3|title)[^>]*>([\s\S]*?)<\/(?:h1|h2|h3|title)>/i);
        if (m) title = m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      }
      if (!title || title.length > 80) title = `第 ${toc.length + 1} 节`;
      toc.push({ title, href: item.href, chars: 0 });
    }
    if (!toc.length) throw new Error('未能提取到 EPUB 正文');

    const coverItem = meta.coverId && manifest.get(meta.coverId)
      || Array.from(manifest.values()).find((m) => (m.properties || '').split(/\s+/).includes('cover-image'));
    const cover = coverItem ? await zip.readDataURI(coverItem.href) : '';
    return {
      title: meta.title || fileName.replace(/\.epub$/i, ''),
      author: meta.creator || '未知作者',
      format: 'EPUB',
      cover,
      toc,
      lazy: 'epub',
      _buf: arrayBuffer,
    };
  }

  // 按需解析单章 EPUB XHTML（含样式清理与插图内联）
  async function renderEPUBChapter(zip, item, imageCache) {
    const text = await zip.readText(item.href);
    if (text == null) return { html: '<p>（此章内容缺失）</p>', chars: 0 };
    const doc = new DOMParser().parseFromString(text, 'text/html');
    for (const bad of Array.from(doc.querySelectorAll('script, style, link, noscript, iframe, nav')))
      bad.remove();
    for (const el of Array.from(doc.querySelectorAll('[style]'))) {
      const st = el.getAttribute('style') || '';
      const cleaned = st.replace(/(position|font-size|font-family|line-height|color|background|width|height|left|top|right|bottom|z-index)\s*:[^;]+;?/gi, '');
      if (cleaned.trim()) el.setAttribute('style', cleaned.trim());
      else el.removeAttribute('style');
    }
    for (const img of Array.from(doc.querySelectorAll('img'))) {
      const src = img.getAttribute('src');
      if (!src || /^data:/i.test(src) || /^(https?:)?\/\//i.test(src)) continue;
      const path = normalizeZipPath(item.href, src);
      if (!imageCache.has(path)) imageCache.set(path, await zip.readDataURI(path));
      const uri = imageCache.get(path);
      if (uri) img.setAttribute('src', uri);
      else img.remove();
    }
    for (const svg of Array.from(doc.querySelectorAll('svg image'))) {
      const href = svg.getAttribute('href') || svg.getAttribute('xlink:href');
      if (href && !/^data:/i.test(href)) {
        const path = normalizeZipPath(item.href, href);
        if (!imageCache.has(path)) imageCache.set(path, await zip.readDataURI(path));
        if (imageCache.get(path)) svg.setAttribute('href', imageCache.get(path));
      }
    }
    const bodyHtml = doc.body.innerHTML;
    const chars = bodyHtml.replace(/<[^>]+>/g, '').replace(/\s+/g, '').trim().length;
    return { html: bodyHtml || '<p>（此章暂无内容）</p>', chars };
  }

  /* =========================================================
     TXT 解析（编码识别 + 章节切分）
     ========================================================= */
  function decodeTXT(buffer) {
    for (const enc of ['utf-8', 'gb18030', 'big5']) {
      try {
        const text = new TextDecoder(enc, { fatal: true }).decode(buffer);
        if (text.replace(/\uFFFD/g, '').length > text.length * 0.99) return text;
      } catch (_) {}
    }
    return new TextDecoder('utf-8').decode(buffer);
  }
  const CHAPTER_RE = /^(?:第[零〇一二三四五六七八九十百千万两0-9]+[章节回卷集部篇折话幕]|序章|楔子|引子|前言|序言|自序|后记|尾声|终章|番外(?:[一二三四五六七八九十0-9]+)?|[Cc]hapter\s*[0-9IVX]+|[Pp][Aa][Rr][Tt]\s*[0-9IVX]+)(?:[\s:：、.．\-—《（(].*)?$/;
  function linesToHtml(lines) {
    const out = [];
    for (const raw of lines) {
      const line = raw.replace(/[\t\u3000 ]+$/, '').trimEnd();
      if (!line.trim()) continue;
      out.push(`<p>${esc(line.replace(/^[\t\u3000 ]+/, ''))}</p>`);
    }
    return out.join('');
  }
  function parseTXT(buffer, fileName) {
    const text = decodeTXT(buffer).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const lines = text.split('\n');
    const lineStarts = new Int32Array(lines.length + 1);
    let p = 0;
    for (let i = 0; i < lines.length; i++) { lineStarts[i] = p; p += lines[i].length + 1; }
    lineStarts[lines.length] = p;
    const marks = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.length > 0 && line.length < 48 && CHAPTER_RE.test(line)) marks.push({ i, title: line });
    }
    const toc = [];
    function addChapter(title, s, e, filterMeta) {
      const start = lineStarts[s] || 0;
      const end = lineStarts[Math.min(e, lines.length)] || text.length;
      const chars = text.slice(start, end).replace(/\s+/g, '').length;
      toc.push({ title, start, end, chars, ...(filterMeta ? { filterMeta: true } : {}) });
    }
    if (marks.length >= 2) {
      for (let k = 0; k < marks.length; k++) {
        addChapter(marks[k].title, marks[k].i + 1, k + 1 < marks.length ? marks[k + 1].i : lines.length);
      }
      if (marks[0].i > 0) {
        const preLines = lines.slice(0, marks[0].i)
          .filter((l) => !/^\s*(?:书名|作者|首发|出处|来源|整理|字数)[：:]/i.test(l));
        if (preLines.join('').replace(/\s+/g, '').trim()) {
          toc.unshift({ title: '开篇', start: 0, end: lineStarts[marks[0].i], chars: preLines.join('').replace(/\s+/g, '').length, filterMeta: true });
        }
      }
    } else {
      let count = 0, idx = 1, s = 0;
      for (let i = 0; i < lines.length; i++) {
        const len = lines[i].trim().length;
        if (count > 4000 && len < 30 && len) {
          addChapter(`第 ${idx++} 节`, s, i);
          s = i; count = 0;
        }
        count += len;
      }
      if (s < lines.length) addChapter(`第 ${idx} 节`, s, lines.length);
    }
    const cleanName = fileName.replace(/\.(txt|text)$/i, '');
    let title = cleanName, author = '未知作者';
    const head = lines.slice(0, 6).map((l) => l.trim()).filter(Boolean);
    if (head.length && head[0].length <= 40 && /书名|《.+》/.test(head[0])) {
      const m = head[0].match(/《([^》]+)》/);
      if (m) title = m[1];
    }
    for (const l of head) {
      const m = l.match(/作者[：:\s]*([^\s，,。]{2,20})/);
      if (m) { author = m[1]; break; }
    }
    return { title, author, format: 'TXT', cover: '', toc, lazy: 'txt', _text: text };
  }
  function renderTXTChapter(text, item) {
    let seg = text.slice(item.start, item.end);
    if (item.filterMeta) {
      seg = seg.split('\n').filter((l) => !/^\s*(?:书名|作者|首发|出处|来源|整理|字数)[：:]/i.test(l)).join('\n');
    }
    return { html: linesToHtml(seg.split('\n')) || '<p>（此章暂无内容）</p>', chars: item.chars || 0 };
  }

  /* =========================================================
     示例书籍（开箱体验）
     ========================================================= */
  function demoBook() {
    const chapters = [
      {
        title: '第一章 · 黄昏的灯',
        html: `<p>傍晚六点，城市的霓虹一盏接一盏亮起来。老街尽头那间「星河旧书店」却只点了一盏暖黄的吊灯，像一枚被时光遗忘的琥珀，安静地悬在渐暗的空气里。</p>
<p>推门进去时，门楣上的铜铃轻轻响了一声。书架从地面一直码到天花板，空气里混着旧纸、松木与一点点雨后的潮气。柜台后没有人，只有一台老式收音机低低地放着听不清的曲子。</p>
<p>林序把湿漉漉的伞靠在门边，随手抽出一本没有书名的蓝皮本子。翻开第一页，上面只用钢笔写了一行字：「所有被读过的故事，都会在某个夜里回来找你。」</p>
<p>他愣了片刻。字迹竟与三年前寄给他的那封退信一模一样。</p>
<p>窗外的雨开始落得密了。柜台上的座钟敲了六下，收音机里的杂音忽然凝成一句清晰的人声：「欢迎回来，下一位读者。」</p>
<p>林序抬头，才发现书店深处多了一道未曾见过的门。门缝里透出的光不是灯色，而像很远的星河，缓慢地、温柔地漫过脚背。</p>
<p>门楣上的铜铃又轻轻响了一下，可明明没有风。林序往回看，门口的伞还靠在原地，雨水顺着伞骨一滴一滴落进黄昏里，仿佛刚才那阵催促只来自书店内部。</p>
<p>他沿着书架慢慢走过去。每一排书脊上都贴着小小的手写标签，日期从二十年前一直排到今天，墨色由深转浅，像有人在这里安静地记了许多年的天气。</p>
<p>走到第三排时，他停住了。左起第七本书没有书名，蓝皮，边角磨得发亮，与他手里这本一模一样。</p>`,
      },
      {
        title: '第二章 · 借书证',
        html: `<p>那道门没有门把手，只在齐眉高的地方镶着一枚小小的铜牌，刻着一行几乎磨平的数字：0001。</p>
<p>林序伸手碰了碰，铜牌竟微微发烫。他 memory 里闪过某个冬天的下午——邮差把一封薄薄的信塞进信箱，信封里夹着一张借书证，有效期一栏空白，签发人一栏只画了一颗歪歪扭扭的星星。</p>
<p>「原来不是退信。」他低声说。</p>
<p>门无声地开了。里面不是房间，而是一条望不到尽头的长廊。两侧书架上每一本书的书脊都亮着微光，像沉睡的萤火。长廊尽头有人背对着他，正把一本厚厚的册子放回高处。</p>
<p>「你来得比我预计的早了三年。」那人转过身，穿着洗得发白的围裙，眉眼却一点也没变老，「我是这间店的第一位读者，也是最后一位守夜人。」</p>
<p>「这本书写的是什么？」林序问。</p>
<p>「写的是你还没有读过的那一页。」守夜人笑了笑，把借书证递还给他，「按规定，每次只能借走一个章节。读完，要记得回来还。」</p>`,
      },
      {
        title: '第三章 · 星河目录',
        html: `<p>长廊的尽头悬着一块巨大的木牌，上面不是店规，而是一份手写的目录。目录没有页码，只有一串串日期，从很久以前一直排到明天。</p>
<p>林序顺着日期往下看，忽然在「今天」那一栏停住了。那一栏只写了四个字：归还借书证。</p>
<p>「每一本书都有它该被翻开的时间。」守夜人把一盏纸灯笼递给他，「太早读到，看不懂；太晚读到，来不及。我们做的不过是把灯留着，等该来的人推门。」</p>
<p>灯笼里的火苗轻轻晃了一下。林序看见纸罩上浮出细密的字迹，一行一行，正是他小时候在旧居墙角涂写过的句子。有些他已经忘了，有些他一直以为只有自己记得。</p>
<p>「那我该借哪一章？」</p>
<p>「从你最不敢翻开的那页开始。」</p>
<p>雨声渐渐远了。座钟又敲了一声，这一次只有一下。林序低头，发现手里的蓝皮本子不知何时已经翻到了最后一页，空白处慢慢浮出一行新墨：「下一章，请到书架第三排，左起第七本。」</p>
<p>他抬起头，长廊两侧的萤火同时亮了一瞬，像整片银河在纸页间轻轻翻了个身。</p>`,
      },
    ];
    chapters.forEach((c) => { c.chars = c.html.replace(/<[^>]+>/g, '').replace(/\s+/g, '').length; });
    return {
      id: 'demo_starlight_bookstore',
      title: '星河旧书店',
      author: '阅视界 · 示例',
      format: 'TXT',
      cover: '',
      isDemo: true,
      chapters,
      progress: 0,
      chapterIndex: 0,
      pageIndex: 0,
      bookmarks: [],
      addedAt: Date.now(),
      lastReadAt: 0,
    };
  }

  /* =========================================================
     书架渲染与导入
     ========================================================= */
  // 封面配色：墨光色板 [渐变起色, 渐变终色, 文字色]，避免 color-mix（老 WebView 不支持）
  const COVER_COLORS = [
    ['#243b5e', '#0f1b30', '#f6ead2'],
    ['#5e2a3a', '#2a0f19', '#fbe3d2'],
    ['#1e4a44', '#0b2421', '#e3f0e4'],
    ['#7a3d1e', '#2e1509', '#fcebd3'],
    ['#3d2e6b', '#191136', '#efe6ff'],
    ['#6b1f2b', '#2b0a0f', '#ffe2da'],
    ['#2f4858', '#0e1a22', '#e6f1f5'],
    ['#4a3b2a', '#1b140c', '#f7ecd9'],
  ];
  function coverStyle(book) {
    if (book.cover) return `background-image:url('${book.cover}');background-size:cover;background-position:center;color:#fff;`;
    const idx = Math.abs([...book.title].reduce((a, c) => a + c.charCodeAt(0), 0)) % COVER_COLORS.length;
    const [c1, c2, fg] = COVER_COLORS[idx];
    return `background:linear-gradient(150deg,${c1} 0%,${c2} 100%);color:${fg};`;
  }
  function renderShelf() {
    const grid = $('book-grid');
    const empty = $('empty-state');
    const contCard = $('continue-card');
    $('book-count').textContent = `${state.books.length} 本`;

    let list = [...state.books];
    if (state.sortBy === 'title') list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    else if (state.sortBy === 'added') list.sort((a, b) => b.addedAt - a.addedAt);
    else list.sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0));

    const recent = [...state.books].filter((b) => b.progress > 0 && b.progress < 1)
      .sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0))[0];
    if (recent) {
      contCard.hidden = false;
      $('continue-title').textContent = recent.title;
      $('continue-sub').textContent = `${chapterList(recent)[recent.chapterIndex]?.title || '开始阅读'} · ${Math.round(recent.progress * 100)}% · ${formatDate(recent.lastReadAt)}`;
      $('continue-progress').style.width = `${Math.round(recent.progress * 100)}%`;
      $('continue-cover').setAttribute('style', coverStyle(recent));
      $('continue-cover').textContent = recent.cover ? '' : recent.title.slice(0, 2);
      $('btn-continue').dataset.bookId = recent.id;
    } else contCard.hidden = true;

    grid.innerHTML = list.map((b) => `
      <div class="book-card" data-book-id="${b.id}" tabindex="0" role="button" aria-label="打开《${esc(b.title)}》">
        <div class="book-cover" style="${coverStyle(b)}">
          <div class="cover-inner">
            <span class="format-badge">${b.format}</span>
            <div class="book-cover-title">${esc(b.title)}</div>
            <div class="book-cover-author">${esc(b.author)}</div>
          </div>
        </div>
        <button class="book-delete" data-delete-id="${b.id}" title="删除此书" tabindex="-1" aria-label="删除《${esc(b.title)}》">
          <svg class="icon"><use href="#i-delete"/></svg>
        </button>
        <div class="book-info">
          <div class="book-name">${esc(b.title)}</div>
          <div class="book-meta"><span>${chapterList(b).length} 章</span><span>${Math.round((b.progress || 0) * 100)}%</span></div>
          <div class="book-meta"><span>${formatDate(b.lastReadAt)}</span><span>${b.format}</span></div>
          <div class="book-mini-progress"><div style="width:${Math.round((b.progress || 0) * 100)}%"></div></div>
        </div>
      </div>`).join('');
    empty.hidden = list.length > 0;
  }

  async function importFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    let ok = 0;
    for (const file of files) {
      const ext = file.name.split('.').pop().toLowerCase();
      if (!['txt', 'epub', 'text'].includes(ext)) {
        toast(`不支持的文件格式：${file.name}`);
        continue;
      }
      try {
        toast(`正在解析《${file.name}》…`, 8000);
        const buf = await file.arrayBuffer();
        const parsed = ext === 'epub' ? await parseEPUB(buf, file.name) : parseTXT(buf, file.name);
        const { _buf, _text, ...meta } = parsed;
        const book = {
          id: uid(), ...meta,
          progress: 0, chapterIndex: 0, pageIndex: 0, bookmarks: [],
          addedAt: Date.now(), lastReadAt: 0,
        };
        if (_buf != null) await saveBookAsset(book.id, _buf);
        else if (_text != null) await saveBookAsset(book.id, _text);
        await saveBook(book);
        state.books.unshift(book);
        ok++;
      } catch (e) {
        console.error(e);
        toast(`导入失败：${file.name}（${e.message || '文件损坏'}）`, 4000);
      }
    }
    renderShelf();
    if (ok) toast(`成功导入 ${ok} 本书，点击封面开始阅读`);
  }

  /* =========================================================
     阅读器核心：分页 / 跳章 / 进度 / 书签
     ========================================================= */
  function applySettings() {
    const s = state.settings, root = document.documentElement.style;
    root.setProperty('--read-bg', s.bgColor);
    root.setProperty('--read-fg', s.textColor);
    root.setProperty('--read-font-size', s.fontSize + 'px');
    root.setProperty('--read-line-height', s.lineHeight);
    root.setProperty('--read-letter-spacing', s.letterSpacing + 'px');
    root.setProperty('--read-para-spacing', s.paraSpacing + 'em');
    root.setProperty('--read-indent', s.indent + 'em');
    root.setProperty('--read-font-weight', s.fontWeight);
    root.setProperty('--read-font-family', FONT_FAMILIES[s.fontFamily] || FONT_FAMILIES.sans);
    root.setProperty('--read-margin-x', s.marginX + 'px');
    root.setProperty('--read-margin-y', s.marginY + 'px');
    root.setProperty('--read-content-width', s.contentWidth + 'px');
    root.setProperty('--brightness-alpha', ((100 - s.brightness) / 100 * 0.72).toFixed(3));
    $('reader-stage').classList.toggle('bars-hidden', false);
    $('reader-track').classList.toggle('no-anim', !s.animation);
    $('reader-viewport').classList.toggle('scroll-mode', s.pageMode === 'scroll');
    const rv = $('reader-view');
    if (state.bgImage) {
      const a = clamp(s.bgOverlay / 100, 0, 0.85).toFixed(2);
      const [r, g, b] = hexToRgb(s.bgColor);
      const mask = `linear-gradient(rgba(${r},${g},${b},${a}), rgba(${r},${g},${b},${a}))`;
      const size = s.bgFit === 'repeat' ? 'auto' : s.bgFit;
      const repeat = s.bgFit === 'repeat' ? 'repeat' : 'no-repeat';
      rv.style.backgroundImage = `${mask}, url("${state.bgImage}")`;
      rv.style.backgroundSize = `${size}, ${size}`;
      rv.style.backgroundRepeat = `no-repeat, ${repeat}`;
      rv.style.backgroundPosition = 'center, center';
    } else {
      rv.style.backgroundImage = '';
      rv.style.backgroundSize = '';
      rv.style.backgroundRepeat = '';
      rv.style.backgroundPosition = '';
    }
  }

  function layoutGeometry() {
    const vp = $('reader-viewport');
    const w = vp.clientWidth, h = vp.clientHeight;
    const marginX = Math.max(state.settings.marginX, Math.floor((w - state.settings.contentWidth) / 2));
    const pageW = Math.max(240, Math.floor(w - marginX * 2));
    // 列间距 = 左右留白之和，使翻页步长 = 视口宽度，绝不露出下一列
    const gap = marginX * 2;
    const pageH = Math.max(180, Math.floor(h - state.settings.marginY * 2));
    return { marginX, marginY: state.settings.marginY, pageW, pageH, gap };
  }

  /* 懒加载章节：原始文件只存一份，按需解压/生成正文并保留最近若干章缓存 */
  const chapterRuntime = { bookId: null, asset: null, zip: null, images: null, htmls: new Map() };
  const CHAPTER_CACHE_MAX = 12;
  async function ensureChapterRuntime(book) {
    if (chapterRuntime.bookId === book.id) return chapterRuntime;
    const asset = await loadBookAsset(book.id);
    if (asset == null) throw new Error('书籍正文缺失，请重新导入此书');
    chapterRuntime.bookId = book.id;
    chapterRuntime.asset = asset;
    chapterRuntime.zip = book.lazy === 'epub' ? new ZipFile(asset) : null;
    chapterRuntime.images = new Map();
    chapterRuntime.htmls = new Map();
    return chapterRuntime;
  }
  async function getChapterHtml(book, index) {
    const item = chapterList(book)[index];
    if (!item) return '<p>（此章暂无内容）</p>';
    if (!book.lazy) return item.html || '<p>（此章暂无内容）</p>';
    const rt = await ensureChapterRuntime(book);
    if (rt.htmls.has(index)) return rt.htmls.get(index);
    const res = book.lazy === 'epub'
      ? await renderEPUBChapter(rt.zip, item, rt.images)
      : renderTXTChapter(rt.asset, item);
    const html = res.html || '<p>（此章暂无内容）</p>';
    if (rt.htmls.size >= CHAPTER_CACHE_MAX) rt.htmls.delete(rt.htmls.keys().next().value);
    rt.htmls.set(index, html);
    return html;
  }
  function prefetchChapter(book, index) {
    if (!book || !book.lazy || index < 0 || index >= chapterList(book).length) return;
    setTimeout(() => { getChapterHtml(book, index).catch(() => {}); }, 0);
  }

  let renderSeq = 0;
  async function renderChapter(resetPage = true) {
    const seq = ++renderSeq;
    const b = state.book;
    if (!b) return;
    const list = chapterList(b);
    state.chapterIndex = clamp(state.chapterIndex, 0, list.length - 1);
    let bodyHtml = '';
    try {
      bodyHtml = await getChapterHtml(b, state.chapterIndex);
    } catch (e) {
      console.error(e);
      bodyHtml = `<p>（本章加载失败：${esc(e.message || '未知错误')}）</p>`;
    }
    if (seq !== renderSeq || state.book !== b) return;
    const html = `<div class="reader-content">${bodyHtml}</div>`;
    const track = $('reader-track');
    const measure = $('reader-measure');
    const vp = $('reader-viewport');

    if (state.settings.pageMode === 'scroll') {
      track.classList.add('no-anim');
      track.style.transform = 'none';
      track.style.top = '0px';
      track.style.height = 'auto';
      track.style.columnWidth = '';
      track.style.left = '0px';
      track.style.width = '100%';
      track.innerHTML = `<div style="padding:${state.settings.marginY}px max(${state.settings.marginX}px, calc((100% - ${state.settings.contentWidth}px) / 2))">${html}</div>`;
      measure.innerHTML = '';
      state.totalPages = 1;
      state.pageW = 0;
      state.pageH = vp.clientHeight;
      vp.scrollTop = 0;
      if (resetPage) state.pageIndex = 0;
    } else {
      const g = layoutGeometry();
      state.pageW = g.pageW;
      state.pageGap = g.gap;
      state.pageH = g.pageH;
      // 精确测量页数：容器宽度 = N*页宽 + (N-1)*页间距，确保每列严格等宽
      const step = g.pageW + g.gap;
      const measureCols = Math.ceil(60000 / step);
      measure.style.top = g.marginY + 'px';
      measure.style.left = g.marginX + 'px';
      measure.style.height = g.pageH + 'px';
      measure.style.columnWidth = g.pageW + 'px';
      measure.style.columnGap = g.gap + 'px';
      measure.style.width = (measureCols * g.pageW + (measureCols - 1) * g.gap) + 'px';
      measure.innerHTML = `${html}<span class="measure-end" id="measure-end"></span>`;
      const mRect = measure.getBoundingClientRect();
      const endEl = $('measure-end');
      const endRect = endEl.getBoundingClientRect();
      const delta = Math.max(0, endRect.left - mRect.left);
      const colIndex = Math.floor((delta + 2) / step);
      // 哨兵位于列首说明该列无正文（正文恰好填满上一列），不计为空页
      const pages = clamp(endRect.top - mRect.top <= 3 ? colIndex : colIndex + 1, 1, 400);
      measure.innerHTML = '';

      track.style.left = g.marginX + 'px';
      track.style.top = g.marginY + 'px';
      track.style.width = (pages * g.pageW + (pages - 1) * g.gap) + 'px';
      track.style.height = g.pageH + 'px';
      track.style.columnWidth = g.pageW + 'px';
      track.style.columnGap = g.gap + 'px';
      track.innerHTML = html;
      state.totalPages = pages;
      if (resetPage) state.pageIndex = 0;
      else state.pageIndex = clamp(state.pageIndex, 0, pages - 1);
      goToPage(state.pageIndex, false);
    }
    updateReaderChrome();
    saveReadingPosition();
    prefetchChapter(b, state.chapterIndex + 1);
  }

  function goToPage(index, save = true) {
    const track = $('reader-track');
    if (state.settings.pageMode === 'scroll') {
      const vp = $('reader-viewport');
      const max = vp.scrollHeight - vp.clientHeight;
      vp.scrollTop = clamp(index, 0, 1) * max;
      state.pageIndex = 0;
    } else {
      state.pageIndex = clamp(index, 0, state.totalPages - 1);
      track.style.transform = `translate3d(${-state.pageIndex * (state.pageW + state.pageGap)}px, 0, 0)`;
    }
    updateReaderChrome();
    if (save) saveReadingPosition();
  }
  async function turnPage(dir) {
    if (state.settings.pageMode === 'scroll') {
      const vp = $('reader-viewport');
      vp.scrollBy({ top: dir * Math.max(240, vp.clientHeight * 0.82), behavior: state.settings.animation ? 'smooth' : 'auto' });
      setTimeout(updateReaderChrome, 260);
      return;
    }
    const next = state.pageIndex + dir;
    if (next < 0) {
      if (state.chapterIndex > 0) {
        state.chapterIndex--;
        await renderChapter(false);
        state.pageIndex = state.totalPages - 1;
        goToPage(state.pageIndex);
        showReaderHint('上一章');
      } else showReaderHint('已经是第一页');
    } else if (next >= state.totalPages) {
      if (state.chapterIndex < chapterList(state.book).length - 1) {
        state.chapterIndex++;
        await renderChapter(true);
        showReaderHint('下一章');
      } else showReaderHint('全书已读完');
    } else {
      goToPage(next);
    }
  }
  function showReaderHint(text) {
    const el = $('reader-hint');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 1600);
  }
  function updateReaderChrome() {
    const b = state.book;
    if (!b) return;
    const list = chapterList(b);
    const ch = list[state.chapterIndex] || { title: '' };
    $('reader-book-title').textContent = b.title;
    $('reader-chapter-title').textContent = ch.title;
    $('progress-chapter').textContent = `${state.chapterIndex + 1} / ${list.length} · ${ch.title}`;
    const pct = Math.round(getProgress() * 100);
    $('progress-percent').textContent = pct + '%';
    $('progress-slider').value = Math.round(getProgress() * 1000);
    $('page-indicator').textContent = state.settings.pageMode === 'scroll'
      ? `${Math.round(scrollFraction() * 100)}%`
      : `${state.pageIndex + 1} / ${state.totalPages}`;
    const isBm = (b.bookmarks || []).some((m) => m.chapter === state.chapterIndex && m.page === state.pageIndex);
    $('btn-toggle-bookmark').innerHTML = `<svg class="icon"><use href="#i-${isBm ? 'bookmark' : 'bookmark_border'}"/></svg>`;
    $$('.toc-item', $('toc-list')).forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.chapter) === state.chapterIndex);
    });
  }
  let posSaveTimer = 0;
  function saveReadingPosition() {
    const b = state.book;
    if (!b) return;
    b.chapterIndex = state.chapterIndex;
    b.pageIndex = state.pageIndex;
    b.progress = getProgress();
    b.lastReadAt = Date.now();
    const idx = state.books.findIndex((x) => x.id === b.id);
    if (idx >= 0) state.books[idx] = b;
    clearTimeout(posSaveTimer);
    posSaveTimer = setTimeout(() => saveBook(b), 350);
  }
  function openBook(book, resume = true) {
    state.book = book;
    state.chapterIndex = resume ? clamp(book.chapterIndex || 0, 0, chapterList(book).length - 1) : 0;
    state.pageIndex = resume ? (book.pageIndex || 0) : 0;
    switchView('reader');
    renderChapter(false);
    // 工具栏只由 OK 唤出，进入阅读页时保持隐藏
    $('reader-stage').classList.add('bars-hidden');
    if (state.settings.autoHide) scheduleAutoHide();
    showReaderHint('方向键翻页 · OK 唤出菜单选择按钮');
  }
  async function jumpToProgress(p, silent = false) {
    const b = state.book;
    const list = chapterList(b);
    if (!b || !list.length) return;
    const { offsets } = chapterOffsets(b);
    let ci = offsets.findIndex((o) => p < o.end);
    if (ci < 0) ci = list.length - 1;
    const o = offsets[ci];
    const within = clamp((p - o.start) / Math.max(1e-6, o.end - o.start), 0, 1);
    state.chapterIndex = ci;
    await renderChapter(true);
    if (state.settings.pageMode === 'paged') {
      goToPage(Math.round(within * (state.totalPages - 1)));
    } else {
      const vp = $('reader-viewport');
      vp.scrollTop = within * (vp.scrollHeight - vp.clientHeight);
      updateReaderChrome();
    }
    if (!silent) toast(`已跳转至 ${Math.round(p * 100)}%`);
  }

  async function toggleBookmark() {
    const b = state.book;
    if (!b) return;
    b.bookmarks = b.bookmarks || [];
    const i = b.bookmarks.findIndex((m) => m.chapter === state.chapterIndex && m.page === state.pageIndex);
    if (i >= 0) {
      b.bookmarks.splice(i, 1);
      toast('已移除此处书签');
    } else {
      const list = chapterList(b);
      const ch = list[state.chapterIndex] || { title: '' };
      const html = await getChapterHtml(b, state.chapterIndex);
      const content = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const perPage = Math.max(1, Math.floor(content.length / Math.max(1, state.totalPages)));
      const snippet = content.slice(state.pageIndex * perPage, state.pageIndex * perPage + 60);
      b.bookmarks.push({ chapter: state.chapterIndex, page: state.pageIndex, title: ch.title, snippet, at: Date.now() });
      toast('已添加书签');
    }
    saveBook(b);
    updateReaderChrome();
    if (state.tocTab === 'bookmarks') renderToc();
  }

  /* =========================================================
     目录抽屉 —— 分页渲染（几千章的书不能一次性建全部 DOM）
     ========================================================= */
  const TOC_PAGE_SIZE = 40;
  const TOC_SEARCH_LIMIT = 60;
  function tocQuery() {
    const raw = $('toc-search').value.trim();
    const digits = raw.replace(/[第章节回\s、.．,，]/g, '');
    return { q: raw.toLowerCase(), no: /^\d+$/.test(digits) ? Number(digits) : 0 };
  }
  function renderToc() {
    const b = state.book;
    const list = $('toc-list');
    const pager = $('toc-pager');
    if (!b) return;
    if (state.tocTab === 'bookmarks') {
      const bms = [...(b.bookmarks || [])].sort((a, c) => a.chapter - c.chapter || a.page - c.page);
      list.innerHTML = bms.length ? bms.map((m) => `
        <button class="toc-item bookmark-item" data-bm-chapter="${m.chapter}" data-bm-page="${m.page}" tabindex="0">
          <svg class="icon icon-sm" style="color:var(--md-primary)"><use href="#i-bookmark"/></svg>
          <div style="flex:1;min-width:0">
            <div class="toc-text">${esc(m.title || '书签')}</div>
            <div class="bookmark-snippet">${esc(m.snippet || '')}…</div>
          </div>
          <span class="toc-page">${m.page + 1} 页</span>
        </button>`).join('')
        : `<div class="toc-empty">还没有书签<br>阅读时按 <kbd>B</kbd> 或点击顶部书签按钮即可添加</div>`;
      if (pager) pager.hidden = true;
      return;
    }
    const all = chapterList(b);
    const { q, no } = tocQuery();
    const exact = no >= 1 && no <= all.length ? no - 1 : -1;
    let idxs = null, total = all.length, note = '', forcePage = -1;
    if (exact >= 0) {
      // 章节号直达：显示目标章所在的整页，不受搜索结果上限影响
      forcePage = Math.floor(exact / TOC_PAGE_SIZE);
      note = `已定位第 ${no} 章（共 ${all.length} 章）· 方向键选中后按 OK 打开`;
    } else if (no > all.length) {
      idxs = []; total = 0;
      note = `全书共 ${all.length} 章，没有第 ${no} 章`;
    } else if (q) {
      idxs = [];
      for (let i = 0; i < all.length; i++) if (all[i].title.toLowerCase().includes(q)) idxs.push(i);
      total = idxs.length;
      if (total > TOC_SEARCH_LIMIT) {
        note = `共 ${total} 章匹配，仅显示前 ${TOC_SEARCH_LIMIT} 章；输入章节号可直达`;
        idxs.length = TOC_SEARCH_LIMIT;
        total = TOC_SEARCH_LIMIT;
      }
    }
    const pages = Math.max(1, Math.ceil(total / TOC_PAGE_SIZE));
    if (forcePage >= 0) state.tocPage = forcePage;
    state.tocPage = clamp(state.tocPage, 0, pages - 1);
    state.tocPages = pages;
    const start = state.tocPage * TOC_PAGE_SIZE;
    const end = Math.min(start + TOC_PAGE_SIZE, total);
    const rows = [];
    for (let i = start; i < end; i++) {
      const ci = idxs ? idxs[i] : i;
      const c = all[ci] || { title: '' };
      rows.push(`<button class="toc-item ${ci === state.chapterIndex ? 'active' : ''} ${ci === exact ? 'toc-target' : ''}" data-chapter="${ci}" tabindex="0">
        <span class="toc-index">${String(ci + 1).padStart(2, '0')}</span>
        <span class="toc-text">${esc(c.title)}</span>
        ${ci === state.chapterIndex ? '<span class="toc-page">阅读中</span>' : ''}
      </button>`);
    }
    list.innerHTML = (note ? `<div class="toc-limit">${esc(note)}</div>` : '')
      + (rows.length ? rows.join('') : `<div class="toc-empty">没有找到包含「${esc(q)}」的章节</div>`);
    if (pager) {
      pager.hidden = pages <= 1;
      const info = $('toc-page-info');
      if (info) info.textContent = `第 ${state.tocPage + 1} / ${pages} 页 · 共 ${total} 章`;
      $('btn-toc-prev').hidden = state.tocPage <= 0;
      $('btn-toc-next').hidden = state.tocPage >= pages - 1;
    }
    const jump = list.querySelector('.toc-item.toc-target');
    if (jump) setTimeout(() => jump.scrollIntoView({ block: 'center' }), 60);
    else {
      const active = list.querySelector('.toc-item.active');
      if (active && !q) setTimeout(() => active.scrollIntoView({ block: 'center' }), 60);
    }
  }
  function openToc() {
    closeAllOverlays(false);
    state.activeDialog = 'toc';
    $('toc-search').value = '';
    $('btn-clear-search').hidden = true;
    state.tocPage = Math.floor(state.chapterIndex / TOC_PAGE_SIZE);
    $('toc-drawer').classList.add('open');
    $('toc-drawer').setAttribute('aria-hidden', 'false');
    $('scrim').hidden = false;
    requestAnimationFrame(() => $('scrim').classList.add('show'));
    renderToc();
    focusFirst($('toc-drawer'));
  }
  function closeToc() {
    $('toc-drawer').classList.remove('open');
    $('toc-drawer').setAttribute('aria-hidden', 'true');
    $('scrim').classList.remove('show');
    setTimeout(() => { if (state.activeDialog !== 'toc') $('scrim').hidden = true; }, 260);
    if (state.activeDialog === 'toc') state.activeDialog = null;
    if (state.settings.autoHide && state.book) scheduleAutoHide();
  }

  /* =========================================================
     设置弹窗绑定
     ========================================================= */
  function syncSettingsUI() {
    const s = state.settings;
    const setVal = (id, v) => { const el = $(id); if (el) el.value = v; };
    const out = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    setVal('set-fontSize', s.fontSize); out('out-fontSize', s.fontSize + ' px');
    setVal('set-lineHeight', s.lineHeight); out('out-lineHeight', Number(s.lineHeight).toFixed(2));
    setVal('set-letterSpacing', s.letterSpacing); out('out-letterSpacing', s.letterSpacing + ' px');
    setVal('set-paraSpacing', s.paraSpacing); out('out-paraSpacing', Number(s.paraSpacing).toFixed(2) + ' em');
    setVal('set-marginX', s.marginX); out('out-marginX', s.marginX + ' px');
    setVal('set-marginY', s.marginY); out('out-marginY', s.marginY + ' px');
    setVal('set-contentWidth', s.contentWidth); out('out-contentWidth', s.contentWidth >= 1600 ? '自适应' : s.contentWidth + ' px');
    setVal('set-brightness', s.brightness); out('out-brightness', s.brightness + '%');
    setVal('set-bgColor', s.bgColor); out('out-bgColor', s.bgColor.toUpperCase());
    setVal('set-textColor', s.textColor); out('out-textColor', s.textColor.toUpperCase());
    out('out-fontWeight', FONT_WEIGHT_LABEL[s.fontWeight] || '常规');
    out('out-indent', s.indent + ' 字符');
    out('out-pageMode', s.pageMode === 'paged' ? '翻页模式' : '上下滚动');
    out('out-keyMap', s.keyMap === 'horizontal' ? '左右键翻页' : '上下键翻页');
    out('out-autoHide', s.autoHide ? '开启' : '关闭');
    out('out-animation', s.animation ? '开启' : '关闭');
    const preset = BG_PRESETS.find((p) => p.id === s.bgPreset);
    out('out-bgPreset', preset ? preset.name : '自定义');
    const fam = { sans: '系统无衬线', serif: '宋体 / 衬线', kai: '楷体', hei: '黑体' };
    out('out-fontFamily', fam[s.fontFamily] || '系统无衬线');
    const fitNames = { cover: '铺满裁切', contain: '完整适应', repeat: '平铺重复' };
    out('out-bgFit', fitNames[s.bgFit] || '铺满裁切');
    out('out-bgOverlay', s.bgOverlay + '%');
    setVal('set-bgOverlay', s.bgOverlay);
    const preview = $('bg-image-preview');
    if (state.bgImage) {
      preview.style.backgroundImage = `url("${state.bgImage}")`;
      preview.textContent = '';
      out('out-bgImage', '已应用');
      $('btn-clear-bg').hidden = false;
      $('bg-image-options').hidden = false;
      $('bg-overlay-row').hidden = false;
    } else {
      preview.style.backgroundImage = '';
      preview.textContent = '无图片';
      out('out-bgImage', '未设置');
      $('btn-clear-bg').hidden = true;
      $('bg-image-options').hidden = true;
      $('bg-overlay-row').hidden = true;
    }

    $$('[data-set]').forEach((el) => {
      const [key, raw] = el.dataset.set.split(':');
      const val = raw === 'true' ? true : raw === 'false' ? false : isNaN(Number(raw)) ? raw : Number(raw);
      el.classList.toggle('active', s[key] === val);
    });
    $('bg-swatches').innerHTML = BG_PRESETS.map((p) => `
      <button class="swatch ${s.bgPreset === p.id ? 'active' : ''}" data-preset="${p.id}" tabindex="0">
        <span class="swatch-dot" style="background:${p.bg};color:${p.fg}">
          ${s.bgPreset === p.id ? '<svg class="icon"><use href="#i-check"/></svg>' : ''}
        </span>
        <span class="swatch-name">${p.name}</span>
      </button>`).join('');
  }
  function updateSetting(key, value, rerender = true) {
    state.settings[key] = value;
    if (key === 'bgColor' || key === 'textColor') state.settings.bgPreset = 'custom';
    saveSettings();
    applySettings();
    syncSettingsUI();
    if (state.book && rerender) {
      const p = getProgress();
      renderChapter(false);
      // 保持大致阅读位置
      if (state.settings.pageMode === 'paged' && p > 0) jumpToProgress(p, true);
      else if (state.settings.pageMode === 'scroll') {
        const vp = $('reader-viewport');
        vp.scrollTop = p * (vp.scrollHeight - vp.clientHeight);
        updateReaderChrome();
      }
    }
  }
  function openSettings() {
    closeAllOverlays(false);
    state.activeDialog = 'settings';
    $('settings-dialog').hidden = false;
    $('settings-dialog').setAttribute('aria-hidden', 'false');
    syncSettingsUI();
    focusFirst($('settings-dialog'));
  }
  function closeSettings() {
    $('settings-dialog').hidden = true;
    $('settings-dialog').setAttribute('aria-hidden', 'true');
    state.activeDialog = null;
    if (state.settings.autoHide && state.book) scheduleAutoHide();
  }
  function openDialog(id) {
    closeAllOverlays(false);
    state.activeDialog = id;
    $(id).hidden = false;
    $(id).setAttribute('aria-hidden', 'false');
    focusFirst($(id));
  }
  function closeSimpleDialog(id) {
    $(id).hidden = true;
    $(id).setAttribute('aria-hidden', 'true');
    state.activeDialog = null;
  }
  function closeAllOverlays(hideBars = true) {
    $('toc-drawer').classList.remove('open');
    $('toc-drawer').setAttribute('aria-hidden', 'true');
    $('scrim').classList.remove('show');
    $('scrim').hidden = true;
    ['settings-dialog', 'help-dialog', 'confirm-dialog'].forEach((id) => {
      $(id).hidden = true; $(id).setAttribute('aria-hidden', 'true');
    });
    state.activeDialog = null;
    state.toolbarNav = false;
    clearSliderAdjustUI();
  }
  function focusFirst(container) {
    setTimeout(() => {
      const el = container.querySelector('[tabindex="0"], button:not([disabled]), input:not([disabled])');
      if (el) setFocus(el);
    }, 30);
  }

  /* =========================================================
     视图切换 / 自动隐藏工具栏 / 全屏
     ========================================================= */
  function switchView(name) {
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === name + '-view'));
    closeAllOverlays();
    if (name === 'shelf') renderShelf();
    if (name === 'reader') setTimeout(() => renderChapter(false), 30);
  }
  const TOOLBAR_FOCUS_SEL = '#reader-topbar button[tabindex="0"], #reader-bottombar button[tabindex="0"]';
  function toolbarFocusables() {
    return $$(TOOLBAR_FOCUS_SEL, $('reader-stage')).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
  }
  /* 设置滑块：遥控器两段式调节（OK 选中 → 左右键改值 → OK 完成） */
  function clearSliderAdjustUI() {
    if (state.sliderAdjust) state.sliderAdjust.classList.remove('slider-adjusting');
    state.sliderAdjust = null;
    const tip = $('slider-tip');
    if (tip) tip.hidden = true;
  }
  function applySliderValue(el, key, val) {
    el.value = String(val);
    state.settings[key] = val;
    saveSettings(); applySettings(); syncSettingsUI();
    if (state.book && !['brightness', 'bgOverlay'].includes(key)) renderChapter(false);
  }
  function commitSliderValue(key) {
    if (state.book && !['brightness', 'bgOverlay'].includes(key)) jumpToProgress(getProgress(), true);
  }
  function enterSliderAdjust(el) {
    state.sliderAdjust = el;
    el.classList.add('slider-adjusting');
    const tip = $('slider-tip');
    if (tip) tip.hidden = false;
  }
  function exitSliderAdjust() {
    const el = state.sliderAdjust;
    clearSliderAdjustUI();
    if (el && el.dataset.sliderKey) commitSliderValue(el.dataset.sliderKey);
  }
  function showToolbarNav() {
    clearTimeout(state.hideTimer);
    $('reader-stage').classList.remove('bars-hidden');
    state.toolbarNav = true;
    const nodes = toolbarFocusables();
    const preferred = (state.lastToolbarFocus && nodes.includes(state.lastToolbarFocus))
      ? state.lastToolbarFocus : $('btn-open-toc');
    const target = preferred && nodes.includes(preferred) ? preferred : nodes[0];
    if (target) setFocus(target);
    showReaderHint('方向键选择 · OK 打开 · 选「继续阅读」返回翻页');
  }
  function exitToolbarNav() {
    state.toolbarNav = false;
    clearTimeout(state.hideTimer);
    $$('.tv-focused').forEach((x) => x.classList.remove('tv-focused'));
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    $('reader-stage').classList.add('bars-hidden');
    if (state.settings.autoHide && state.book) scheduleAutoHide();
  }
  function scheduleAutoHide() {
    clearTimeout(state.hideTimer);
    state.hideTimer = setTimeout(() => {
      if (!state.activeDialog && !state.toolbarNav && state.book && $('reader-view').classList.contains('active')) {
        $('reader-stage').classList.add('bars-hidden');
      }
    }, 5000);
  }
  function toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  }

  /* =========================================================
     遥控器 / 键盘焦点导航
     ========================================================= */
  function setFocus(el) {
    if (!el) return;
    $$('.tv-focused').forEach((x) => x.classList.remove('tv-focused'));
    el.classList.add('tv-focused');
    el.focus({ preventScroll: true });
  }
  function spatialMove(dir, container, selector) {
    const nodes = $$(selector || '[tabindex="0"], button:not([disabled]), input:not([disabled])', container)
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      });
    if (!nodes.length) return;
    // 老 WebView 下 range 等元素不接收 DOM 焦点，以自维护的 .tv-focused 标记为准
    const marked = container.querySelector('.tv-focused');
    const cur = (marked && nodes.includes(marked)) ? marked : document.activeElement;
    if (!cur || !nodes.includes(cur)) { setFocus(nodes[0]); return; }
    const cr = cur.getBoundingClientRect();
    const cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;
    let best = null, bestScore = Infinity;
    for (const el of nodes) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const dx = x - cx, dy = y - cy;
      let primary, secondary;
      if (dir === 'left') { primary = -dx; secondary = Math.abs(dy); }
      else if (dir === 'right') { primary = dx; secondary = Math.abs(dy); }
      else if (dir === 'up') { primary = -dy; secondary = Math.abs(dx); }
      else { primary = dy; secondary = Math.abs(dx); }
      if (primary < 6) continue;
      const score = primary + secondary * 2.4;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) { setFocus(best); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }

  function activeOverlayContainer() {
    if (state.activeDialog === 'toc') return $('toc-drawer');
    if (state.activeDialog === 'settings') return $('settings-dialog');
    if (state.activeDialog === 'help') return $('help-dialog');
    if (state.activeDialog === 'confirm') return $('confirm-dialog');
    return null;
  }

  document.addEventListener('keydown', (e) => {
    const k = e.key;
    const tag = (document.activeElement || {}).tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA';
    const readerActive = $('reader-view').classList.contains('active');
    const overlay = activeOverlayContainer();

    // Esc / Android Back
    if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack') {
      e.preventDefault();
      if (state.activeDialog === 'confirm') { $('btn-confirm-cancel').click(); return; }
      if (state.sliderAdjust) { exitSliderAdjust(); return; }
      if (overlay) { closeAllOverlays(); return; }
      if (readerActive) { switchView('shelf'); return; }
      if (window.AndroidBridge && window.AndroidBridge.finishApp) window.AndroidBridge.finishApp();
      return;
    }
    // 弹窗内导航
    if (overlay) {
      // 滑块调节模式：左右键按步长改值，OK / 上下键退出后恢复导航
      if (state.sliderAdjust) {
        const el = state.sliderAdjust;
        const key = el.dataset.sliderKey;
        if (k === 'ArrowLeft' || k === 'ArrowRight') {
          e.preventDefault();
          const step = Number(el.step) || 1;
          const cur = Number(el.value);
          const next = Number(clamp(cur + (k === 'ArrowRight' ? step : -step), Number(el.min), Number(el.max)).toFixed(4));
          if (key && next !== cur) applySliderValue(el, key, next);
          return;
        }
        if (k === 'ArrowUp' || k === 'ArrowDown') {
          e.preventDefault();
          exitSliderAdjust();
          spatialMove(k.replace('Arrow', '').toLowerCase(), overlay);
          return;
        }
        if (k === 'Enter' || k === ' ' || k === 'Accept') { e.preventDefault(); exitSliderAdjust(); return; }
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) {
        e.preventDefault();
        spatialMove(k.replace('Arrow', '').toLowerCase(), overlay);
      } else if (k === 'Enter' || k === ' ' || k === 'Accept') {
        const marked = overlay.querySelector('.tv-focused');
        const ae = (marked && marked.dataset && marked.dataset.sliderKey) ? marked : document.activeElement;
        if (ae && ae.dataset && ae.dataset.sliderKey && ae.type === 'range') {
          e.preventDefault();
          enterSliderAdjust(ae);
          return;
        }
        if (typing && k === ' ') return;
        if (ae && ae !== document.body && !['INPUT'].includes(tag)) {
          e.preventDefault();
          ae.click();
        }
      }
      return;
    }
    // 阅读页快捷键
    if (readerActive) {
      // 工具栏选项模式：方向键在顶/底栏按钮间移动，选中放大，OK 打开
      if (state.toolbarNav) {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) {
          e.preventDefault();
          spatialMove(k.replace('Arrow', '').toLowerCase(), $('reader-stage'), TOOLBAR_FOCUS_SEL);
          const cur = document.activeElement;
          if (cur && cur.closest('.reader-topbar, .reader-bottombar')) state.lastToolbarFocus = cur;
          return;
        }
        if (k === 'Enter' || k === 'Accept' || k === ' ') {
          e.preventDefault();
          const cur = document.activeElement;
          if (cur && cur.closest('.reader-topbar, .reader-bottombar')) {
            state.lastToolbarFocus = cur;
            cur.click();
          } else showToolbarNav();
          return;
        }
      }
      const low = k.toLowerCase();
      if (low === 'd' || low === 'm' || k === 'ContextMenu') { e.preventDefault(); openToc(); return; }
      if (low === 's') { e.preventDefault(); openSettings(); return; }
      if (low === 'b') { e.preventDefault(); toggleBookmark(); return; }
      if (low === 'f') { e.preventDefault(); toggleFullscreen(); return; }
      if (k === '+' || k === '=' || k === '-' || k === '_') {
        e.preventDefault();
        const delta = (k === '+' || k === '=') ? 2 : -2;
        updateSetting('fontSize', clamp(state.settings.fontSize + delta, 16, 52), false);
        showReaderHint(`字号 ${state.settings.fontSize} px`);
        return;
      }
      if (k === 'Enter' || k === 'Accept' || k === ' ') {
        if (!state.toolbarNav) showToolbarNav();
        e.preventDefault(); return;
      }
      const isHoriz = state.settings.keyMap === 'horizontal';
      const prevKey = isHoriz ? 'ArrowLeft' : 'ArrowUp';
      const nextKey = isHoriz ? 'ArrowRight' : 'ArrowDown';
      const altPrev = isHoriz ? 'ArrowUp' : 'ArrowLeft';
      const altNext = isHoriz ? 'ArrowDown' : 'ArrowRight';
      if (k === prevKey || k === altPrev) { e.preventDefault(); turnPage(-1); return; }
      if (k === nextKey || k === altNext) { e.preventDefault(); turnPage(1); return; }
      if (k === 'Tab') { e.preventDefault(); showToolbarNav(); return; }
      return;
    }
    // 书架页导航
    if (k === 'ContextMenu') { e.preventDefault(); $('file-input').click(); return; }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) {
      e.preventDefault();
      spatialMove(k.replace('Arrow', '').toLowerCase(), $('shelf-view'));
    } else if (k === 'Enter' || k === 'Accept') {
      if (document.activeElement && document.activeElement !== document.body) {
        e.preventDefault(); document.activeElement.click();
      }
    }
  });

  /* =========================================================
     事件绑定
     ========================================================= */
  function bindEvents() {
    document.addEventListener('pointerdown', () => {
      $$('.tv-focused').forEach((x) => x.classList.remove('tv-focused'));
    });
    // 导入
    ['btn-import', 'btn-import-2', 'btn-import-3'].forEach((id) =>
      $(id).addEventListener('click', () => $('file-input').click()));
    $('file-input').addEventListener('change', (e) => { importFiles(e.target.files); e.target.value = ''; });
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('drop-overlay').hidden = false; });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('dragleave', (e) => { e.preventDefault(); if (--dragDepth <= 0) { dragDepth = 0; $('drop-overlay').hidden = true; } });
    window.addEventListener('drop', (e) => {
      e.preventDefault(); dragDepth = 0; $('drop-overlay').hidden = true;
      importFiles(e.dataTransfer.files);
    });

    // 书架交互（事件委托）
    $('book-grid').addEventListener('click', (e) => {
      const del = e.target.closest('[data-delete-id]');
      if (del) {
        e.stopPropagation();
        const id = del.dataset.deleteId;
        const book = state.books.find((b) => b.id === id);
        askConfirm(`删除《${book?.title || '这本书'}》？`, '删除后阅读进度与书签将一并移除，无法撤销。', () => {
          removeBookFromDB(id);
          state.books = state.books.filter((b) => b.id !== id);
          renderShelf();
          toast('已删除书籍');
        });
        return;
      }
      const card = e.target.closest('[data-book-id]');
      if (card) {
        const book = state.books.find((b) => b.id === card.dataset.bookId);
        if (book) openBook(book, true);
      }
    });
    $('book-grid').addEventListener('keydown', (e) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const card = e.target.closest('[data-book-id]');
        if (card) card.querySelector('.book-delete')?.click();
      }
    });
    $('btn-continue').addEventListener('click', () => {
      const book = state.books.find((b) => b.id === $('btn-continue').dataset.bookId);
      if (book) openBook(book, true);
    });
    $('btn-sort').addEventListener('click', () => {
      const order = ['recent', 'added', 'title'];
      state.sortBy = order[(order.indexOf(state.sortBy) + 1) % order.length];
      $('sort-label').textContent = { recent: '最近阅读', added: '导入时间', title: '书名排序' }[state.sortBy];
      renderShelf();
    });
    ['btn-ui-theme', 'btn-ui-theme-2'].forEach((id) =>
      $(id).addEventListener('click', () => {
        state.uiTheme = state.uiTheme === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-ui-theme', state.uiTheme);
        saveUiTheme();
        toast(state.uiTheme === 'dark' ? '已切换深色界面' : '已切换浅色界面');
      }));
    $('btn-help').addEventListener('click', () => openDialog('help-dialog'));
    $('btn-close-help').addEventListener('click', () => closeSimpleDialog('help-dialog'));
    $('help-scrim').addEventListener('click', () => closeSimpleDialog('help-dialog'));

    // 阅读页
    $('btn-back-shelf').addEventListener('click', () => switchView('shelf'));
    $('btn-open-toc').addEventListener('click', openToc);
    $('btn-close-toc').addEventListener('click', closeToc);
    $('scrim').addEventListener('click', closeToc);
    $('btn-open-settings').addEventListener('click', openSettings);
    $('btn-close-settings').addEventListener('click', closeSettings);
    $('settings-scrim').addEventListener('click', closeSettings);
    $('btn-toggle-bookmark').addEventListener('click', toggleBookmark);
    $('btn-fullscreen').addEventListener('click', toggleFullscreen);
    $('btn-prev-page').addEventListener('click', () => turnPage(-1));
    $('btn-next-page').addEventListener('click', () => turnPage(1));
    $('btn-resume-reading').addEventListener('click', exitToolbarNav);
    $('zone-prev').addEventListener('click', () => turnPage(-1));
    $('zone-next').addEventListener('click', () => turnPage(1));
    $('progress-slider').addEventListener('input', (e) => {
      const p = Number(e.target.value) / 1000;
      $('progress-percent').textContent = Math.round(p * 100) + '%';
    });
    $('progress-slider').addEventListener('change', (e) => jumpToProgress(Number(e.target.value) / 1000));
    $('reader-viewport').addEventListener('scroll', () => {
      if (state.settings.pageMode === 'scroll') updateReaderChrome();
    }, { passive: true });
    // 工具栏只由 OK 唤出；点击正文仅保留触摸翻页与退出选项模式
    $('reader-stage').addEventListener('click', (e) => {
      const onBar = e.target && e.target.closest && e.target.closest('.reader-topbar, .reader-bottombar');
      if (state.toolbarNav && !onBar) {
        exitToolbarNav();
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    // 目录 tabs / 搜索 / 跳转
    $$('[data-toc-tab]').forEach((btn) => btn.addEventListener('click', () => {
      state.tocTab = btn.dataset.tocTab;
      $$('[data-toc-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      $('toc-search').hidden = state.tocTab !== 'chapters';
      state.tocPage = 0;
      renderToc();
    }));
    $('toc-search').addEventListener('input', () => {
      $('btn-clear-search').hidden = !$('toc-search').value;
      state.tocPage = 0;
      renderToc();
    });
    $('btn-clear-search').addEventListener('click', () => {
      $('toc-search').value = ''; $('btn-clear-search').hidden = true;
      state.tocPage = 0; renderToc();
    });
    $('toc-pager').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-toc-page]');
      if (!btn) return;
      // 翻页即退出「章节号直达」，否则页码会被搜索框里的数字重新拉回目标页
      $('toc-search').value = ''; $('btn-clear-search').hidden = true;
      state.tocPage = clamp(state.tocPage + Number(btn.dataset.tocPage), 0, state.tocPages - 1);
      renderToc();
      const first = $('toc-list').querySelector('.toc-item');
      if (first) setFocus(first);
    });
    $('toc-list').addEventListener('click', (e) => {
      const chBtn = e.target.closest('[data-chapter]');
      if (chBtn) {
        state.chapterIndex = Number(chBtn.dataset.chapter);
        renderChapter(true);
        closeToc();
        return;
      }
      const bmBtn = e.target.closest('[data-bm-chapter]');
      if (bmBtn) {
        state.chapterIndex = Number(bmBtn.dataset.bmChapter);
        renderChapter(false);
        goToPage(Number(bmBtn.dataset.bmPage));
        closeToc();
      }
    });
    $('jump-chips').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-jump]');
      if (chip) { jumpToProgress(Number(chip.dataset.jump)); closeToc(); }
    });

    // 设置面板 tabs
    $$('[data-stab]').forEach((btn) => btn.addEventListener('click', () => {
      const tab = btn.dataset.stab;
      $$('[data-stab]').forEach((b) => b.classList.toggle('active', b === btn));
      $$('[data-spanel]').forEach((p) => p.classList.toggle('active', p.dataset.spanel === tab));
    }));
    const sliderKeys = ['fontSize', 'lineHeight', 'letterSpacing', 'paraSpacing', 'marginX', 'marginY', 'contentWidth', 'brightness', 'bgOverlay'];
    sliderKeys.forEach((key) => {
      const el = $('set-' + key);
      el.dataset.sliderKey = key;
      el.addEventListener('input', (e) => applySliderValue(e.target, key, Number(e.target.value)));
      el.addEventListener('change', () => commitSliderValue(key));
    });
    $$('[data-step]').forEach((btn) => btn.addEventListener('click', () => {
      const [key, d] = btn.dataset.step.split(':');
      updateSetting(key, clamp(state.settings[key] + Number(d), 16, 52), false);
    }));
    $$('[data-set]').forEach((btn) => btn.addEventListener('click', () => {
      const [key, raw] = btn.dataset.set.split(':');
      const val = raw === 'true' ? true : raw === 'false' ? false : isNaN(Number(raw)) ? raw : Number(raw);
      updateSetting(key, val, !['bgFit', 'bgOverlay'].includes(key));
    }));
    $('btn-upload-bg').addEventListener('click', () => $('bg-image-input').click());
    $('bg-image-input').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        toast('正在处理背景图片…', 4000);
        const dataUrl = await compressImageFile(file);
        state.bgImage = dataUrl;
        await saveBgImage(dataUrl);
        applySettings(); syncSettingsUI();
        toast('自定义背景图片已应用');
      } catch (err) {
        console.error(err);
        toast('背景图片处理失败：' + (err.message || '格式不支持'), 3500);
      }
    });
    $('btn-clear-bg').addEventListener('click', async () => {
      state.bgImage = '';
      await deleteBgImage();
      applySettings(); syncSettingsUI();
      toast('已移除背景图片');
    });
    $('set-bgColor').addEventListener('input', (e) => updateSetting('bgColor', e.target.value));
    $('set-textColor').addEventListener('input', (e) => updateSetting('textColor', e.target.value));
    $('bg-swatches').addEventListener('click', (e) => {
      const sw = e.target.closest('[data-preset]');
      if (!sw) return;
      const p = BG_PRESETS.find((x) => x.id === sw.dataset.preset);
      if (!p) return;
      state.settings.bgPreset = p.id;
      state.settings.bgColor = p.bg;
      state.settings.textColor = p.fg;
      saveSettings(); applySettings(); syncSettingsUI();
      if (state.book) jumpToProgress(getProgress(), true);
    });
    $('btn-reset-settings').addEventListener('click', () => {
      state.settings = { ...DEFAULT_SETTINGS };
      saveSettings(); applySettings(); syncSettingsUI();
      if (state.book) renderChapter(false);
      toast('阅读设置已恢复默认');
    });

    // 确认弹窗
    $('btn-confirm-cancel').addEventListener('click', () => closeSimpleDialog('confirm-dialog'));
    $('confirm-scrim').addEventListener('click', () => closeSimpleDialog('confirm-dialog'));
    $('btn-confirm-ok').addEventListener('click', () => {
      const fn = state.confirmAction;
      closeSimpleDialog('confirm-dialog');
      if (fn) fn();
    });

    // 窗口尺寸变化重新分页
    let resizeTimer;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.book && $('reader-view').classList.contains('active') && !state.activeDialog) {
          jumpToProgress(getProgress(), true);
        }
      }, 180);
    });
  }
  function askConfirm(title, text, action) {
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    state.confirmAction = action;
    openDialog('confirm-dialog');
  }

  /* =========================================================
     初始化
     ========================================================= */
  async function init() {
    loadPrefs();
    state.bgImage = await loadBgImage();
    applySettings();
    bindEvents();
    state.books = await loadAllBooks();
    if (!state.books.length) {
      const demo = demoBook();
      await saveBook(demo);
      state.books = [demo];
    }
    renderShelf();
    syncSettingsUI();
  }
  init();
})();
