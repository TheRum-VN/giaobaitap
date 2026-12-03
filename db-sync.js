/**
 * db-sync.js
 * - TimeVN: Chuẩn hóa ngày/giờ theo múi giờ Hà Nội (Asia/Ho_Chi_Minh, GMT+7)
 * - LocalDB: Lưu trữ cục bộ IndexedDB (Local-First)
 * - SheetSync: Đồng bộ hai chiều tự động với Google Sheets (qua Apps Script Web App)
 * - LinkCodec: Tạo & giải mã link bài tập rút gọn
 * - SmartHomeworkHelper: Sinh nhanh câu hỏi Tiểu học & đọc file Word/PDF/TXT
 */

const TimeVN = {
  TZ: 'Asia/Ho_Chi_Minh',

  format(ts, includeSeconds = true) {
    if (!ts) return '-';
    const d = ts instanceof Date ? ts : new Date(Number(ts));
    if (isNaN(d.getTime())) return '-';
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: this.TZ,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: includeSeconds ? '2-digit' : undefined,
      hour12: false
    }).formatToParts(d);
    const get = (t) => (parts.find((p) => p.type === t) || {}).value || '00';
    const base = `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
    return includeSeconds ? `${base}:${get('second')}` : base;
  },

  formatTimeOnly(ts) {
    if (!ts) return '-';
    const d = ts instanceof Date ? ts : new Date(Number(ts));
    if (isNaN(d.getTime())) return '-';
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: this.TZ,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(d);
  },

  formatDateOnly(ts) {
    if (!ts) return '-';
    const d = ts instanceof Date ? ts : new Date(Number(ts));
    if (isNaN(d.getTime())) return '-';
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: this.TZ,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(d);
  }
};

const LocalDB = {
  dbName: 'BaiTapTieuHoc_DB',
  version: 2,
  db: null,
  stores: ['teachers', 'classes', 'students', 'assignments', 'submissions', 'sync_queue', 'settings'],

  open() {
    return new Promise((resolve, reject) => {
      if (this.db) return resolve(this.db);
      const req = indexedDB.open(this.dbName, this.version);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        this.stores.forEach((s) => {
          if (!db.objectStoreNames.contains(s)) {
            db.createObjectStore(s, { keyPath: 'id' });
          }
        });
      };
      req.onsuccess = (e) => {
        this.db = e.target.result;
        resolve(this.db);
      };
      req.onerror = (e) => reject(e.target.error);
    });
  },

  async put(storeName, item) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(item);
      tx.oncomplete = () => resolve(item);
      tx.onerror = (e) => reject(e.target.error);
    });
  },

  async putMany(storeName, items) {
    if (!items || items.length === 0) return;
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      items.forEach((item) => store.put(item));
      tx.oncomplete = () => resolve(items.length);
      tx.onerror = (e) => reject(e.target.error);
    });
  },

  async getAll(storeName) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = (e) => reject(e.target.error);
    });
  },

  async getById(storeName, id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = (e) => reject(e.target.error);
    });
  },

  async delete(storeName, id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  },

  async clearStore(storeName) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }
};

// ============================================================================
// LINK CODEC: TẠO LINK SIÊU GỌN (?b=...) VÀ LINK ĐỘC LẬP NÉN GỌN (#d=...)
// ============================================================================
const LinkCodec = {
  CACHE_KEY: 'edukids_short_links_v1',

  generateShortId(existingIds = []) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const taken = new Set((existingIds || []).map((id) => String(id).toUpperCase()));
    for (let attempt = 0; attempt < 30; attempt++) {
      let code = 'BT';
      for (let i = 0; i < 4; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
      }
      if (!taken.has(code)) return code;
    }
    return 'BT' + Date.now().toString(36).slice(-5).toUpperCase();
  },

  extractScriptId(apiUrl = '') {
    const m = String(apiUrl || '').trim().match(/^https:\/\/script\.google\.com\/macros\/s\/([^/?#]+)\/exec\/?$/i);
    return m ? m[1] : '';
  },

  expandScriptId(scriptIdOrUrl = '') {
    const val = String(scriptIdOrUrl || '').trim();
    if (!val) return '';
    if (/^https?:\/\//i.test(val)) return val;
    return `https://script.google.com/macros/s/${val}/exec`;
  },

  encodeJSON(obj) {
    const json = JSON.stringify(obj);
    if (window.LZString) {
      return window.LZString.compressToEncodedURIComponent(json);
    }
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },

  decodeJSON(str) {
    if (!str) return null;
    try {
      if (window.LZString) {
        const res = window.LZString.decompressFromEncodedURIComponent(str);
        if (res) return JSON.parse(res);
      }
    } catch (_) {}
    try {
      let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (_) {
      return null;
    }
  },

  getBaseUrl() {
    return window.location.href.split('?')[0].split('#')[0];
  },

  buildCloudLink(examId, sheetApiUrl = '') {
    const base = this.getBaseUrl();
    const params = new URLSearchParams();
    params.set('b', examId);
    if (sheetApiUrl) {
      const sid = this.extractScriptId(sheetApiUrl);
      if (sid) params.set('s', sid);
      else params.set('api', sheetApiUrl);
    }
    return `${base}?${params.toString()}`;
  },

  buildStandaloneLink(exam, rosterNames = [], sheetApiUrl = '', includeRoster = true) {
    const base = this.getBaseUrl();
    const sid = this.extractScriptId(sheetApiUrl);
    const packedQuestions = (exam.questions || []).map((q) => {
      const exp = (q.explanation || '').trim();
      if (q.type === 'tf') {
        const arr = [1, q.text, q.correctBool ? 1 : 0];
        if (exp) arr.push(exp);
        return arr;
      }
      if (q.type === 'fill') {
        const arr = [2, q.text, q.acceptedAnswers || ''];
        if (exp) arr.push(exp);
        return arr;
      }
      const arr = [0, q.text, q.options || [], Number(q.correctIndex) || 0];
      if (exp) arr.push(exp);
      return arr;
    });

    const compact = {
      i: exam.id,
      t: exam.title,
      u: exam.subject,
      g: exam.grade || 3,
      q: packedQuestions
    };
    if (exam.teacherId) compact.ti = exam.teacherId;
    if (exam.classNames && exam.classNames.length) compact.c = exam.classNames;
    if (exam.dueDate) compact.d = exam.dueDate;
    if (exam.timeLimitMinutes > 0) compact.m = exam.timeLimitMinutes;
    if (exam.maxAttempts > 0) compact.a = exam.maxAttempts;
    if (exam.shuffleQuestions) compact.sh = 1;
    if (exam.showAnswersAfterSubmit === false) compact.sa = 0;
    if (exam.isOpen === false) compact.op = 0;
    if (sid) compact.s = sid;
    else if (sheetApiUrl) compact.api = sheetApiUrl;

    if (includeRoster && rosterNames && rosterNames.length) {
      const grouped = {};
      rosterNames.slice(0, 100).forEach((entry) => {
        const [name, cls] = String(entry).split('|');
        const key = cls || '';
        if (!grouped[key]) grouped[key] = [];
        if (name) grouped[key].push(name);
      });
      compact.r = grouped;
    }
    return `${base}#d=${this.encodeJSON(compact)}`;
  },

  decodeStandalone(hashStr) {
    if (!hashStr) return null;
    if (hashStr.startsWith('#share=')) {
      const legacy = this.decodeJSON(hashStr.slice('#share='.length));
      if (!legacy || !legacy.e) return null;
      return {
        exam: legacy.e,
        apiUrl: legacy.api || '',
        roster: (legacy.r || []).map((item, idx) => {
          if (typeof item === 'string') {
            const [n, c] = item.split('|');
            return { id: 'r-' + idx, name: n, className: c || (legacy.e.classNames?.[0] || '') };
          }
          return item;
        })
      };
    }

    if (hashStr.startsWith('#d=')) {
      const c = this.decodeJSON(hashStr.slice('#d='.length));
      if (!c || !c.t) return null;
      const questions = (c.q || []).map((row, idx) => {
        const kind = row[0];
        if (kind === 1) {
          return { id: 'q-' + idx, type: 'tf', text: row[1], correctBool: !!row[2], explanation: row[3] || '', points: 1 };
        }
        if (kind === 2) {
          return { id: 'q-' + idx, type: 'fill', text: row[1], acceptedAnswers: row[2] || '', explanation: row[3] || '', points: 1 };
        }
        return { id: 'q-' + idx, type: 'mcq', text: row[1], options: row[2] || [], correctIndex: Number(row[3]) || 0, explanation: row[4] || '', points: 1 };
      });
      const roster = [];
      if (c.r && typeof c.r === 'object') {
        Object.entries(c.r).forEach(([clsName, names]) => {
          (names || []).forEach((name, idx) => {
            roster.push({ id: `r-${clsName}-${idx}`, name, className: clsName || (c.c?.[0] || '') });
          });
        });
      }
      return {
        exam: {
          id: c.i,
          teacherId: c.ti || '',
          title: c.t,
          subject: c.u || 'Toán',
          grade: c.g || 3,
          classNames: c.c || [],
          dueDate: c.d || '',
          timeLimitMinutes: c.m || 0,
          maxAttempts: c.a || 0,
          shuffleQuestions: !!c.sh,
          showAnswersAfterSubmit: c.sa !== 0,
          isOpen: c.op !== 0,
          questions
        },
        apiUrl: c.s ? this.expandScriptId(c.s) : (c.api || ''),
        roster
      };
    }
    return null;
  },

  getCachedShortUrl(longUrl) {
    try {
      const cache = JSON.parse(localStorage.getItem(this.CACHE_KEY) || '{}');
      return cache[longUrl] || '';
    } catch {
      return '';
    }
  },

  setCachedShortUrl(longUrl, shortUrl) {
    try {
      const cache = JSON.parse(localStorage.getItem(this.CACHE_KEY) || '{}');
      cache[longUrl] = shortUrl;
      localStorage.setItem(this.CACHE_KEY, JSON.stringify(cache));
    } catch (_) {}
  },

  shortenWithIsGdJsonp(longUrl) {
    return new Promise((resolve, reject) => {
      const cbName = '_isgd_cb_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
      const script = document.createElement('script');
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('Hết thời gian kết nối dịch vụ rút gọn link.'));
      }, 9000);
      const cleanup = () => {
        clearTimeout(timer);
        delete window[cbName];
        if (script.parentNode) script.parentNode.removeChild(script);
      };
      window[cbName] = (data) => {
        cleanup();
        if (data && data.shorturl) resolve(data.shorturl);
        else reject(new Error(data?.errormessage || 'Không rút gọn được link này.'));
      };
      script.onerror = () => {
        cleanup();
        reject(new Error('Không thể kết nối tới dịch vụ rút gọn link is.gd.'));
      };
      script.src = `https://is.gd/create.php?format=json&callback=${cbName}&url=${encodeURIComponent(longUrl)}`;
      document.head.appendChild(script);
    });
  },

  async shortenUrl(longUrl, sheetApiUrl = '') {
    const cached = this.getCachedShortUrl(longUrl);
    if (cached) return { shortUrl: cached, cached: true };

    if (!/^https?:\/\//i.test(longUrl)) {
      throw new Error('Link hiện đang chạy trên máy cục bộ (file://). Hãy đưa ứng dụng lên web (GitHub Pages / Netlify / Vercel) để tạo link rút gọn http(s) gửi phụ huynh.');
    }

    // 1. Ưu tiên rút gọn qua Google Apps Script (TinyURL / is.gd, không bị CORS)
    if (sheetApiUrl) {
      try {
        const res = await SheetSync.apiGet(sheetApiUrl, { action: 'shorten', url: longUrl });
        if (res && res.shortUrl) {
          this.setCachedShortUrl(longUrl, res.shortUrl);
          return { shortUrl: res.shortUrl, provider: res.provider || 'tinyurl' };
        }
      } catch (_) {}
    }

    // 2. Dự phòng qua is.gd JSONP trực tiếp từ trình duyệt
    const shortUrl = await this.shortenWithIsGdJsonp(longUrl);
    this.setCachedShortUrl(longUrl, shortUrl);
    return { shortUrl, provider: 'is.gd' };
  }
};

// ============================================================================
// GOOGLE SHEETS SYNC ENGINE (ĐỒNG BỘ TỰ ĐỘNG HAI CHIỀU)
// ============================================================================
const SheetSync = {
  KEY_URL: 'edukids_sheet_api_url',
  KEY_AUTO: 'edukids_auto_sync',
  KEY_INTERVAL: 'edukids_auto_sync_sec',
  KEY_LAST_SYNC: 'edukids_last_sync_at',
  KEY_SHEET_URL: 'edukids_spreadsheet_url',
  KEY_SHEET_NAME: 'edukids_spreadsheet_name',
  KEY_LOGS: 'edukids_sync_logs',

  isSyncing: false,
  timerId: null,
  status: 'offline', // 'synced' | 'syncing' | 'pending' | 'error' | 'offline'
  onStatusChange: null,
  onDataUpdated: null,

  getApiUrl() {
    return (localStorage.getItem(this.KEY_URL) || '').trim();
  },
  setApiUrl(url) {
    localStorage.setItem(this.KEY_URL, (url || '').trim());
  },
  isAutoSync() {
    const v = localStorage.getItem(this.KEY_AUTO);
    return v === null ? true : v === 'true';
  },
  setAutoSync(flag) {
    localStorage.setItem(this.KEY_AUTO, flag ? 'true' : 'false');
  },
  getIntervalSec() {
    return parseInt(localStorage.getItem(this.KEY_INTERVAL) || '30', 10) || 30;
  },
  setIntervalSec(sec) {
    localStorage.setItem(this.KEY_INTERVAL, String(sec));
  },
  getLastSyncAt() {
    return Number(localStorage.getItem(this.KEY_LAST_SYNC) || 0);
  },
  getSpreadsheetMeta() {
    return {
      url: localStorage.getItem(this.KEY_SHEET_URL) || '',
      name: localStorage.getItem(this.KEY_SHEET_NAME) || ''
    };
  },
  getLogs() {
    try { return JSON.parse(localStorage.getItem(this.KEY_LOGS) || '[]'); }
    catch { return []; }
  },
  addLog(message, type = 'info') {
    const logs = this.getLogs();
    logs.unshift({ time: Date.now(), message, type });
    localStorage.setItem(this.KEY_LOGS, JSON.stringify(logs.slice(0, 30)));
  },

  setStatus(newStatus, detail = '') {
    this.status = newStatus;
    if (typeof this.onStatusChange === 'function') {
      this.onStatusChange(newStatus, detail);
    }
  },

  async queueMutation(storeName, op, recordOrId) {
    const id = typeof recordOrId === 'string' ? recordOrId : recordOrId.id;
    await LocalDB.put('sync_queue', {
      id: `${storeName}:${id}`,
      storeName,
      op, // 'upsert' | 'delete'
      targetId: id,
      payload: op === 'upsert' ? recordOrId : null,
      createdAt: Date.now()
    });
    if (this.getApiUrl()) {
      this.setStatus('pending');
      if (this.isAutoSync() && navigator.onLine) {
        clearTimeout(this._debounceTimer);
        this._debounceTimer = setTimeout(() => {
          if (window.app && window.app.user) {
            this.syncNow(window.app.user.uid, { silent: true });
          }
        }, 1200);
      }
    }
  },

  async apiGet(apiUrl, paramsObj = {}) {
    const url = new URL(apiUrl);
    Object.entries(paramsObj).forEach(([k, v]) => {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    });
    const res = await fetch(url.toString(), { method: 'GET', redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data.ok) {
      const err = new Error(data.error || 'Google Sheet trả về lỗi');
      err.isApiError = true;
      throw err;
    }
    return data;
  },

  async apiPost(apiUrl, bodyObj) {
    // Dùng text/plain để tránh CORS preflight OPTIONS trên Google Apps Script
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(bodyObj),
      redirect: 'follow'
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Google Sheet trả về lỗi');
    return data;
  },

  async testAndInit(customUrl = null) {
    const apiUrl = (customUrl !== null ? customUrl : this.getApiUrl()).trim();
    if (!apiUrl) throw new Error('Chưa nhập URL Google Apps Script Web App.');
    const res = await this.apiGet(apiUrl, { action: 'init' });
    localStorage.setItem(this.KEY_SHEET_URL, res.spreadsheetUrl || '');
    localStorage.setItem(this.KEY_SHEET_NAME, res.spreadsheetName || 'Google Sheet');
    this.addLog(`Kết nối & khởi tạo 5 bảng (GIAOVIEN, LopHoc, HocSinh, BaiTap, BaiNop) thành công: ${res.spreadsheetName}`, 'success');
    return res;
  },

  async loginTeacherOnline(email, passwordHash) {
    const apiUrl = this.getApiUrl();
    if (!apiUrl) return null;
    try {
      const res = await this.apiGet(apiUrl, { action: 'teacherLogin', email, passwordHash });
      return res.teacher || null;
    } catch (err) {
      throw err;
    }
  },

  async pushTeacher(teacher) {
    const apiUrl = this.getApiUrl();
    await LocalDB.put('teachers', { ...teacher, id: teacher.id || teacher.uid });
    if (!apiUrl) return;
    try {
      await this.apiPost(apiUrl, { action: 'upsertTeacher', teacher: { ...teacher, id: teacher.id || teacher.uid } });
    } catch (_) {
      await this.queueMutation('teachers', 'upsert', { ...teacher, id: teacher.id || teacher.uid });
    }
  },

  async syncNow(teacherId, options = {}) {
    const apiUrl = this.getApiUrl();
    if (!apiUrl) {
      this.setStatus('offline');
      return { ok: false, reason: 'no_url' };
    }
    if (!navigator.onLine) {
      this.setStatus('offline');
      return { ok: false, reason: 'offline' };
    }
    if (this.isSyncing) return { ok: false, reason: 'busy' };

    this.isSyncing = true;
    this.setStatus('syncing');
    try {
      const queue = await LocalDB.getAll('sync_queue');
      const pushFull = !!options.pushFull;

      const dataToPush = { teachers: [], classes: [], students: [], assignments: [], submissions: [] };
      const deletes = { teachers: [], classes: [], students: [], assignments: [], submissions: [] };

      if (pushFull) {
        const [tch, cls, stu, asg, sub] = await Promise.all([
          LocalDB.getAll('teachers'),
          LocalDB.getAll('classes'),
          LocalDB.getAll('students'),
          LocalDB.getAll('assignments'),
          LocalDB.getAll('submissions')
        ]);
        dataToPush.teachers = options.isAdmin
          ? tch
          : tch.filter((x) => (x.id || x.uid) === teacherId);
        dataToPush.classes = cls.filter((x) => x.teacherId === teacherId);
        dataToPush.students = stu.filter((x) => x.teacherId === teacherId);
        dataToPush.assignments = asg.filter((x) => x.teacherId === teacherId);
        dataToPush.submissions = sub.filter((x) => x.teacherId === teacherId);
      } else {
        queue.forEach((q) => {
          if (!dataToPush[q.storeName]) return;
          if (q.op === 'upsert' && q.payload) dataToPush[q.storeName].push(q.payload);
          if (q.op === 'delete') deletes[q.storeName].push(q.targetId);
        });
      }

      const hasOutgoing = Object.values(dataToPush).some((a) => a.length > 0) || Object.values(deletes).some((a) => a.length > 0);
      if (hasOutgoing) {
        const pushRes = await this.apiPost(apiUrl, { action: 'pushSync', data: dataToPush, deletes });
        if (pushRes.spreadsheetUrl) localStorage.setItem(this.KEY_SHEET_URL, pushRes.spreadsheetUrl);
        await LocalDB.clearStore('sync_queue');
      }

      // Kéo dữ liệu mới nhất từ Google Sheet (bao gồm GIAOVIEN và bài nộp mới của học sinh)
      let pulledCount = 0;
      if (!options.pushOnly) {
        const pullRes = await this.apiGet(apiUrl, { action: 'pullAll', teacherId });
        if (pullRes.spreadsheetUrl) localStorage.setItem(this.KEY_SHEET_URL, pullRes.spreadsheetUrl);
        if (pullRes.spreadsheetName) localStorage.setItem(this.KEY_SHEET_NAME, pullRes.spreadsheetName);

        const remote = pullRes.data || {};
        const pendingDeletes = new Set(queue.filter((q) => q.op === 'delete').map((q) => `${q.storeName}:${q.targetId}`));
        const pendingUpserts = new Set(queue.filter((q) => q.op === 'upsert').map((q) => `${q.storeName}:${q.targetId}`));
        const storePairs = [
          ['teachers', remote.teachers || []],
          ['classes', remote.classes || []],
          ['students', remote.students || []],
          ['assignments', remote.assignments || []],
          ['submissions', remote.submissions || []]
        ];

        for (const [store, remoteList] of storePairs) {
          const localList = await LocalDB.getAll(store);
          const localMap = new Map(localList.map((item) => [item.id, item]));
          const toSave = [];
          const remoteIds = new Set();
          for (const item of remoteList) {
            if (!item || !item.id || pendingDeletes.has(`${store}:${item.id}`)) continue;
            remoteIds.add(item.id);
            const localItem = localMap.get(item.id);
            const rTime = Number(item.updatedAt || item.submittedAt || item.createdAt || 0);
            const lTime = localItem ? Number(localItem.updatedAt || localItem.submittedAt || localItem.createdAt || 0) : -1;
            if (!localItem || rTime >= lTime) {
              toSave.push(store === 'teachers' ? item : { ...item, teacherId: item.teacherId || teacherId });
            }
          }
          if (toSave.length > 0) {
            await LocalDB.putMany(store, toSave);
            pulledCount += toSave.length;
          }
          // Nếu tài khoản GV đã bị Quản trị viên xóa trên Sheet GIAOVIEN thì xóa khỏi cache cục bộ
          if (store === 'teachers' && remoteList.length > 0) {
            const removedIds = new Set();
            for (const localItem of localList) {
              if (!remoteIds.has(localItem.id) && !pendingUpserts.has(`teachers:${localItem.id}`)) {
                await LocalDB.delete('teachers', localItem.id);
                removedIds.add(localItem.id);
              }
            }
            if (removedIds.size > 0) {
              try {
                const cached = JSON.parse(localStorage.getItem('edukids_accounts') || '[]');
                localStorage.setItem(
                  'edukids_accounts',
                  JSON.stringify(cached.filter((a) => !removedIds.has(a.uid || a.id)))
                );
              } catch (_) {}
            }
          }
        }
      }

      localStorage.setItem(this.KEY_LAST_SYNC, String(Date.now()));
      this.setStatus('synced');
      if (!options.silent || hasOutgoing || pulledCount > 0) {
        this.addLog(`Đồng bộ hoàn tất (đẩy ${hasOutgoing ? 'dữ liệu mới' : '0'}, nhận ${pulledCount} bản ghi).`, 'success');
      }
      if (typeof this.onDataUpdated === 'function') {
        await this.onDataUpdated();
      }
      return { ok: true, pulledCount };
    } catch (err) {
      this.setStatus('error', err.message);
      this.addLog(`Lỗi đồng bộ: ${err.message}`, 'error');
      return { ok: false, error: err.message };
    } finally {
      this.isSyncing = false;
    }
  },

  async fetchPublicExam(examId, customApiUrl = '') {
    const apiUrl = (customApiUrl || this.getApiUrl()).trim();
    if (!apiUrl) return null;
    try {
      return await this.apiGet(apiUrl, { action: 'getExam', examId });
    } catch {
      return null;
    }
  },

  async fetchOpenExams(customApiUrl = '') {
    const apiUrl = (customApiUrl || this.getApiUrl()).trim();
    if (!apiUrl) return null;
    try {
      return await this.apiGet(apiUrl, { action: 'getOpenExams' });
    } catch {
      return null;
    }
  },

  async submitStudentHomework(submission, customApiUrl = '') {
    await LocalDB.put('submissions', submission);
    const apiUrl = (customApiUrl || this.getApiUrl()).trim();
    if (!apiUrl) return { syncedToSheet: false, reason: 'local_only' };
    try {
      await this.apiPost(apiUrl, { action: 'submitHomework', submission });
      return { syncedToSheet: true };
    } catch (err) {
      await this.queueMutation('submissions', 'upsert', submission);
      return { syncedToSheet: false, error: err.message };
    }
  },

  startAutoSync(getTeacherIdFn) {
    this.stopAutoSync();
    const run = () => {
      const uid = getTeacherIdFn();
      if (uid && this.isAutoSync() && this.getApiUrl() && navigator.onLine) {
        this.syncNow(uid, { silent: true });
      }
    };
    const ms = Math.max(10, this.getIntervalSec()) * 1000;
    this.timerId = setInterval(run, ms);
  },

  stopAutoSync() {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }
};

// ============================================================================
// SMART HOMEWORK HELPER (SINH ĐỀ NHANH TIỂU HỌC OFFLINE + ĐỌC WORD/PDF + AI)
// ============================================================================
const SmartHomeworkHelper = {
  randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  },

  shuffleOptions(correctText, distractors) {
    const uniq = [String(correctText)];
    for (const d of distractors) {
      const s = String(d);
      if (!uniq.includes(s)) uniq.push(s);
    }
    let guard = 1;
    while (uniq.length < 4) {
      const alt = `${correctText} (${guard++})`;
      if (!uniq.includes(alt)) uniq.push(alt);
    }
    const items = uniq.slice(0, 4).map((t, i) => ({ t, ok: i === 0 }));
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return {
      options: items.map((x) => x.t),
      correctIndex: items.findIndex((x) => x.ok)
    };
  },

  generateQuickQuestions(subject, grade = 3, count = 6) {
    const g = Number(grade) || 3;
    const questions = [];

    if (subject === 'Toán') {
      for (let i = 0; i < count; i++) {
        const mode = i % 4;
        if (mode === 0) {
          // Phép cộng / trừ phù hợp khối lớp
          const maxNum = g === 1 ? 20 : g === 2 ? 100 : g === 3 ? 1000 : 10000;
          const a = this.randInt(Math.floor(maxNum * 0.15), Math.floor(maxNum * 0.65));
          const b = this.randInt(Math.floor(maxNum * 0.1), Math.floor(maxNum * 0.35));
          const isAdd = i % 2 === 0;
          const ans = isAdd ? a + b : Math.max(a, b) - Math.min(a, b);
          const expr = isAdd ? `${a} + ${b}` : `${Math.max(a, b)} - ${Math.min(a, b)}`;
          const res = this.shuffleOptions(ans, [ans + 1, ans - 1, ans + 10]);
          questions.push({
            id: 'q-' + Date.now() + '-' + i,
            type: 'mcq',
            text: `Kết quả của phép tính ${expr} là bao nhiêu?`,
            options: res.options,
            correctIndex: res.correctIndex,
            explanation: `Ta tính: ${expr} = ${ans}.`,
            points: 1
          });
        } else if (mode === 1) {
          // Nhân / chia
          const factorMax = g <= 2 ? 5 : g === 3 ? 9 : 12;
          const a = this.randInt(2, factorMax);
          const b = this.randInt(2, 9);
          const prod = a * b;
          if (g >= 3 && i % 3 === 1) {
            questions.push({
              id: 'q-' + Date.now() + '-' + i,
              type: 'fill',
              text: `Điền số thích hợp vào chỗ chấm: ${prod} : ${a} = ...`,
              acceptedAnswers: String(b),
              explanation: `Vì ${a} × ${b} = ${prod} nên ${prod} : ${a} = ${b}.`,
              points: 1
            });
          } else {
            const res = this.shuffleOptions(prod, [prod + a, Math.max(1, prod - a), a + b]);
            questions.push({
              id: 'q-' + Date.now() + '-' + i,
              type: 'mcq',
              text: `Tính nhẩm: ${a} × ${b} = ?`,
              options: res.options,
              correctIndex: res.correctIndex,
              explanation: `${a} × ${b} = ${prod}.`,
              points: 1
            });
          }
        } else if (mode === 2) {
          // Đúng / Sai so sánh
          const base = g === 1 ? 15 : g === 2 ? 60 : 250;
          const x = this.randInt(base, base + 40);
          const y = this.randInt(base, base + 40);
          const isTrue = i % 2 === 0;
          const shownSign = isTrue ? (x >= y ? '≥' : '<') : (x >= y ? '<' : '>');
          const statement = shownSign === '≥' ? `${x + 5} > ${x}` : `${x} ${shownSign} ${y}`;
          const actualTrue = shownSign === '≥' ? true : (shownSign === '<' ? x < y : x > y);
          questions.push({
            id: 'q-' + Date.now() + '-' + i,
            type: 'tf',
            text: `Nhận định sau Đúng hay Sai: "${statement}"?`,
            correctBool: actualTrue,
            explanation: `So sánh hai số: ${statement} là ${actualTrue ? 'Đúng' : 'Sai'}.`,
            points: 1
          });
        } else {
          // Toán có lời văn tiểu học
          const boxes = this.randInt(3, 8);
          const perBox = this.randInt(4, 9);
          const total = boxes * perBox;
          const res = this.shuffleOptions(`${total} quyển vở`, [
            `${total + perBox} quyển vở`,
            `${boxes + perBox} quyển vở`,
            `${Math.max(2, total - boxes)} quyển vở`
          ]);
          questions.push({
            id: 'q-' + Date.now() + '-' + i,
            type: 'mcq',
            text: `Mỗi hộp có ${perBox} quyển vở. Hỏi ${boxes} hộp như thế có tất cả bao nhiêu quyển vở?`,
            options: res.options,
            correctIndex: res.correctIndex,
            explanation: `Số quyển vở có tất cả là: ${perBox} × ${boxes} = ${total} (quyển vở).`,
            points: 1
          });
        }
      }
      return questions;
    }

    if (subject === 'Tiếng Việt') {
      const bank = [
        {
          type: 'mcq',
          text: 'Từ nào dưới đây viết ĐÚNG chính tả?',
          ans: 'chăm chỉ',
          dist: ['trăm chỉ', 'chăm chĩ', 'châm chỉ'],
          exp: '"chăm chỉ" dùng âm đầu ch và thanh hỏi ở tiếng "chỉ".'
        },
        {
          type: 'mcq',
          text: 'Cuối câu hỏi thường sử dụng dấu câu nào?',
          ans: 'Dấu chấm hỏi (?)',
          dist: ['Dấu chấm (.)', 'Dấu phẩy (,)', 'Dấu gạch ngang (-)'],
          exp: 'Cuối câu hỏi luôn đặt dấu chấm hỏi (?).'
        },
        {
          type: 'tf',
          text: 'Trong câu "Mùa xuân đến, trăm hoa đua nở.", từ "đua nở" là từ chỉ hoạt động/trạng thái.',
          correctBool: true,
          exp: '"đua nở" chỉ trạng thái hoạt động của các loài hoa.'
        },
        {
          type: 'fill',
          text: 'Điền âm đầu "s" hoặc "x" vào chỗ trống: "...inh đẹp" (chỉ viết 1 chữ cái).',
          acceptedAnswers: 'x',
          exp: 'Viết đúng là "xinh đẹp".'
        },
        {
          type: 'mcq',
          text: 'Dòng nào dưới đây gồm các từ chỉ sự vật?',
          ans: 'quyển sách, bút chì, bảng đen',
          dist: ['chạy, nhảy, múa hát', 'xanh biếc, rực rỡ, dịu dàng', 'học tập, vui chơi, chăm ngoan'],
          exp: 'Quyển sách, bút chì, bảng đen đều là danh từ chỉ đồ vật (sự vật).'
        },
        {
          type: 'mcq',
          text: 'Từ nào cùng nghĩa với từ "siêng năng"?',
          ans: 'chăm chỉ',
          dist: ['lười biếng', 'nhút nhát', 'vui vẻ'],
          exp: '"Chăm chỉ" đồng nghĩa với "siêng năng".'
        },
        {
          type: 'tf',
          text: 'Tên riêng người Việt Nam (như Nguyễn Minh Anh) cần viết hoa chữ cái đầu của mỗi tiếng.',
          correctBool: true,
          exp: 'Quy tắc viết hoa tên người Việt Nam: viết hoa chữ cái đầu tất cả các tiếng.'
        },
        {
          type: 'fill',
          text: 'Điền tiếng thích hợp hoàn thành thành ngữ: "Có công mài sắt, có ngày nên ..."',
          acceptedAnswers: 'kim',
          exp: 'Thành ngữ đúng là: "Có công mài sắt, có ngày nên kim".'
        }
      ];
      for (let i = 0; i < count; i++) {
        const item = bank[i % bank.length];
        if (item.type === 'mcq') {
          const res = this.shuffleOptions(item.ans, item.dist);
          questions.push({
            id: 'q-' + Date.now() + '-' + i,
            type: 'mcq',
            text: item.text,
            options: res.options,
            correctIndex: res.correctIndex,
            explanation: item.exp,
            points: 1
          });
        } else if (item.type === 'tf') {
          questions.push({
            id: 'q-' + Date.now() + '-' + i,
            type: 'tf',
            text: item.text,
            correctBool: item.correctBool,
            explanation: item.exp,
            points: 1
          });
        } else {
          questions.push({
            id: 'q-' + Date.now() + '-' + i,
            type: 'fill',
            text: item.text,
            acceptedAnswers: item.acceptedAnswers,
            explanation: item.exp,
            points: 1
          });
        }
      }
      return questions;
    }

    if (subject === 'Tiếng Anh') {
      const engBank = [
        { type: 'mcq', text: 'What color is the sky on a sunny day?', ans: 'Blue', dist: ['Green', 'Purple', 'Brown'], exp: 'Bầu trời ngày nắng có màu xanh dương (Blue).' },
        { type: 'mcq', text: 'How do you say "Xin chào" in English?', ans: 'Hello', dist: ['Goodbye', 'Thank you', 'Sorry'], exp: '"Hello" nghĩa là Xin chào.' },
        { type: 'fill', text: 'Điền số còn thiếu (bằng chữ tiếng Anh): One, Two, ..., Four', acceptedAnswers: 'Three|three', exp: 'One, Two, Three, Four (1, 2, 3, 4).' },
        { type: 'tf', text: '"Apple" nghĩa là quả táo. Đúng hay Sai?', correctBool: true, exp: 'Apple = Quả táo.' },
        { type: 'mcq', text: 'Which one is an animal?', ans: 'Cat', dist: ['Pen', 'Book', 'Chair'], exp: 'Cat (con mèo) là động vật.' }
      ];
      for (let i = 0; i < count; i++) {
        const item = engBank[i % engBank.length];
        if (item.type === 'mcq') {
          const res = this.shuffleOptions(item.ans, item.dist);
          questions.push({ id: 'q-' + Date.now() + '-' + i, type: 'mcq', text: item.text, options: res.options, correctIndex: res.correctIndex, explanation: item.exp, points: 1 });
        } else if (item.type === 'tf') {
          questions.push({ id: 'q-' + Date.now() + '-' + i, type: 'tf', text: item.text, correctBool: item.correctBool, explanation: item.exp, points: 1 });
        } else {
          questions.push({ id: 'q-' + Date.now() + '-' + i, type: 'fill', text: item.text, acceptedAnswers: item.acceptedAnswers, explanation: item.exp, points: 1 });
        }
      }
      return questions;
    }

    // Các môn khác (TNXH / Khoa học / Tin học)
    const generalBank = [
      { type: 'tf', text: 'Uống đủ nước sạch và ăn nhiều rau xanh giúp cơ thể khỏe mạnh. Đúng hay Sai?', correctBool: true, exp: 'Nước sạch và rau xanh cung cấp vitamin và giúp cơ thể khỏe mạnh.' },
      { type: 'mcq', text: 'Khi tham gia giao thông cùng bố mẹ bằng xe máy, em cần làm gì?', ans: 'Đội mũ bảo hiểm cài quai đúng cách', dist: ['Đứng trên yên xe', 'Không cần đội mũ bảo hiểm', 'Đùa nghịch khi xe đang chạy'], exp: 'Đội mũ bảo hiểm giúp bảo vệ an toàn khi đi xe máy.' },
      { type: 'tf', text: 'Tắt đèn, tắt quạt khi ra khỏi phòng học giúp tiết kiệm điện. Đúng hay Sai?', correctBool: true, exp: 'Luôn tắt thiết bị điện khi không sử dụng.' },
      { type: 'mcq', text: 'Hành động nào giúp bảo vệ môi trường xanh - sạch - đẹp?', ans: 'Bỏ rác đúng nơi quy định và trồng cây xanh', dist: ['Xả rác bừa bãi ra sân trường', 'Bẻ cành cây trong công viên', 'Lãng phí nước sạch'], exp: 'Bỏ rác đúng nơi quy định và chăm sóc cây xanh giúp môi trường sạch đẹp.' }
    ];
    for (let i = 0; i < count; i++) {
      const item = generalBank[i % generalBank.length];
      if (item.type === 'mcq') {
        const res = this.shuffleOptions(item.ans, item.dist);
        questions.push({ id: 'q-' + Date.now() + '-' + i, type: 'mcq', text: item.text, options: res.options, correctIndex: res.correctIndex, explanation: item.exp, points: 1 });
      } else {
        questions.push({ id: 'q-' + Date.now() + '-' + i, type: 'tf', text: item.text, correctBool: item.correctBool, explanation: item.exp, points: 1 });
      }
    }
    return questions;
  },

  async extractTextFromFile(file) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.pdf') && window.pdfjsLib) {
      const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      let text = '';
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        text += content.items.map((it) => it.str).join(' ') + '\n';
      }
      return text;
    }
    if (lower.endsWith('.docx') && window.mammoth) {
      const res = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      return res.value || '';
    }
    return await file.text();
  },

  _xmlEscape(str) {
    return String(str || '')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  },

  _crc32(bytes) {
    if (!this._crcTable) {
      const tbl = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
          c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        tbl[n] = c >>> 0;
      }
      this._crcTable = tbl;
    }
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = this._crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  },

  _buildStoreZipBlob(entries, mimeType) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = encoder.encode(entry.name);
      const dataBytes = typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;
      const crc = this._crc32(dataBytes);

      const lh = new ArrayBuffer(30);
      const lv = new DataView(lh);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true); // STORE
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);

      localParts.push(new Uint8Array(lh), nameBytes, dataBytes);

      const ch = new ArrayBuffer(46);
      const cv = new DataView(ch);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);

      centralParts.push(new Uint8Array(ch), nameBytes);
      offset += 30 + nameBytes.length + dataBytes.length;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], { type: mimeType });
  },

  buildDocxBlob(paragraphs) {
    const pXml = paragraphs.map((p) => {
      const item = typeof p === 'string' ? { text: p, bold: false } : p;
      const text = this._xmlEscape(item.text || '');
      const rPr = item.bold ? '<w:rPr><w:b/><w:sz w:val="24"/></w:rPr>' : '<w:rPr><w:sz w:val="24"/></w:rPr>';
      return `<w:p><w:pPr><w:spacing w:after="100"/></w:pPr><w:r>${rPr}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
    }).join('');

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${pXml}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>
  </w:body>
</w:document>`;

    return this._buildStoreZipBlob([
      { name: '[Content_Types].xml', content: contentTypes },
      { name: '_rels/.rels', content: rels },
      { name: 'word/document.xml', content: documentXml }
    ], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  },

  downloadWordQuestionTemplate() {
    const paragraphs = [
      { text: 'MẪU FILE WORD CÂU HỎI BÀI TẬP - EDUKIDS TIỂU HỌC', bold: true },
      { text: 'Hướng dẫn: Giữ đúng cấu trúc "Câu X:", các lựa chọn A. B. C. D., dòng "Đáp án:" và "Giải thích:" để hệ thống tự động nhận diện 100% khi tải lên.' },
      { text: '' },
      { text: 'Câu 1: (Trắc nghiệm) Kết quả của phép tính 25 + 15 là bao nhiêu?', bold: true },
      { text: 'A. 30' },
      { text: 'B. 40' },
      { text: 'C. 35' },
      { text: 'D. 45' },
      { text: 'Đáp án: B' },
      { text: 'Giải thích: Ta tính nhẩm 25 + 15 = 40.' },
      { text: '' },
      { text: 'Câu 2: (Đúng/Sai) Số 45 là số lớn hơn 50.', bold: true },
      { text: 'Đáp án: Sai' },
      { text: 'Giải thích: Vì 45 bé hơn 50 nên nhận định trên là Sai.' },
      { text: '' },
      { text: 'Câu 3: (Điền đáp án) Điền số thích hợp vào chỗ chấm: 6 × 7 = ...', bold: true },
      { text: 'Đáp án: 42' },
      { text: 'Giải thích: Theo bảng nhân 6, ta có 6 × 7 = 42.' }
    ];
    const blob = this.buildDocxBlob(paragraphs);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Mau_Cau_Hoi_EduKids.docx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },

  _cleanQuestionLine(line) {
    return String(line || '')
      .replace(/\*\*/g, '')
      .replace(/__/g, '')
      .replace(/^[\-\*•]+\s+/, '')
      .trim();
  },

  _extractQuestionTypeHint(text) {
    let cleaned = text;
    let hint = '';
    const tagMatch = cleaned.match(/^\s*[\(\[]\s*(Trắc nghiệm|Trac nghiem|MCQ|Đúng\s*\/\s*Sai|Dung\s*\/\s*Sai|Đúng\s+Sai|TF|Điền đáp án|Dien dap an|Điền khuyết|Điền từ|Tự luận ngắn|Fill)\s*[\)\]]\s*[:\-]?\s*/i);
    if (tagMatch) {
      const rawTag = tagMatch[1].toLowerCase();
      if (/đúng|dung|tf/.test(rawTag)) hint = 'tf';
      else if (/điền|dien|fill|tự luận/.test(rawTag)) hint = 'fill';
      else hint = 'mcq';
      cleaned = cleaned.slice(tagMatch[0].length).trim();
    }
    return { cleaned, hint };
  },

  _splitInlineOptions(line) {
    // Tách dòng dạng "A. 10  B. 20  C. 30  D. 40" thành các dòng riêng
    const hasMultiple = (line.match(/(?:^|\s)[A-D]\s*[.)]/g) || []).length >= 2;
    if (!hasMultiple) return [line];
    return line
      .replace(/\s+([B-D]\s*[.)])/g, '\n$1')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  },

  parseQuestionsFromText(rawText) {
    // Tách các câu dạng Trắc nghiệm (A/B/C/D), Đúng/Sai, và Điền đáp án
    const expandedLines = [];
    for (const rawLine of String(rawText || '').split(/\r?\n/)) {
      const cleaned = this._cleanQuestionLine(rawLine);
      if (!cleaned) continue;
      for (const part of this._splitInlineOptions(cleaned)) {
        expandedLines.push(part);
      }
    }

    const parsed = [];
    let cur = null;

    const pushCur = () => {
      if (!cur || !cur.text) return;
      const idx = parsed.length;
      const ansLower = (cur.answerText || '').trim().toLowerCase();
      const isTfAnswer = ['đúng', 'dung', 'đ', 'true', 'sai', 's', 'false'].includes(ansLower);

      if (cur.options.filter(Boolean).length >= 2 && cur.typeHint !== 'tf') {
        const opts = [0, 1, 2, 3].map((i) => cur.options[i] || `Phương án ${'ABCD'[i]}`);
        parsed.push({
          id: 'q-' + Date.now() + '-' + idx,
          type: 'mcq',
          text: cur.text,
          options: opts,
          correctIndex: cur.correctIndex >= 0 && cur.correctIndex < 4 ? cur.correctIndex : 0,
          explanation: cur.explanation || '',
          points: 1
        });
      } else if (cur.typeHint === 'tf' || isTfAnswer) {
        const isTrue = /^(đúng|dung|đ|true)$/i.test(ansLower);
        parsed.push({
          id: 'q-' + Date.now() + '-' + idx,
          type: 'tf',
          text: cur.text,
          correctBool: ansLower ? isTrue : true,
          explanation: cur.explanation || '',
          points: 1
        });
      } else if (cur.answerText) {
        parsed.push({
          id: 'q-' + Date.now() + '-' + idx,
          type: 'fill',
          text: cur.text,
          acceptedAnswers: cur.answerText,
          explanation: cur.explanation || '',
          points: 1
        });
      }
    };

    for (const line of expandedLines) {
      const qMatch = line.match(/^(?:Câu|Bài|Question)\s*\d+\s*[:.)\-]\s*(.+)/i);
      if (qMatch) {
        pushCur();
        const { cleaned, hint } = this._extractQuestionTypeHint(qMatch[1].trim());
        cur = { text: cleaned, typeHint: hint, options: [], correctIndex: 0, answerText: '', explanation: '' };
        continue;
      }
      if (!cur) continue;

      const optMatch = line.match(/^([A-D])\s*[.)]\s*(.+)/i);
      if (optMatch) {
        const idx = 'ABCD'.indexOf(optMatch[1].toUpperCase());
        cur.options[idx] = optMatch[2].trim();
        continue;
      }

      const ansMatch = line.match(/^(?:Đáp án đúng|Đáp án|ĐA|Answer)\s*[:\-]\s*(.+)/i);
      if (ansMatch) {
        const val = ansMatch[1].trim();
        const letter = val.match(/^([A-D])(?:\s*[.)]|\b)/i);
        if (letter && cur.options.filter(Boolean).length >= 2) {
          cur.correctIndex = 'ABCD'.indexOf(letter[1].toUpperCase());
        } else {
          cur.answerText = val;
        }
        continue;
      }

      const expMatch = line.match(/^(?:Giải thích|Gợi ý|Hướng dẫn)\s*[:\-]\s*(.+)/i);
      if (expMatch) {
        cur.explanation = expMatch[1].trim();
        continue;
      }

      if (cur.options.length === 0 && !cur.answerText && !cur.explanation) {
        cur.text += ' ' + line;
      }
    }
    pushCur();
    return parsed;
  },

  _normalizeAiQuestions(arr) {
    return (Array.isArray(arr) ? arr : []).map((q, i) => {
      const type = ['mcq', 'tf', 'fill'].includes(q.type) ? q.type : 'mcq';
      const base = {
        id: 'q-' + Date.now() + '-' + i + '-' + Math.random().toString(36).slice(2, 5),
        type,
        text: String(q.text || '').trim(),
        explanation: String(q.explanation || '').trim(),
        points: 1
      };
      if (type === 'tf') {
        base.correctBool = typeof q.correctBool === 'boolean'
          ? q.correctBool
          : !/^(sai|false|0)$/i.test(String(q.correctBool || 'true').trim());
      } else if (type === 'fill') {
        base.acceptedAnswers = String(q.acceptedAnswers || '').trim();
      } else {
        const opts = Array.isArray(q.options) ? q.options.map((o) => String(o || '').trim()).filter(Boolean) : [];
        while (opts.length < 4) opts.push(`Phương án ${'ABCD'[opts.length]}`);
        base.options = opts.slice(0, 4);
        const ci = Number(q.correctIndex);
        base.correctIndex = (Number.isInteger(ci) && ci >= 0 && ci < 4) ? ci : 0;
      }
      return base;
    }).filter((q) => q.text);
  },

  _describeQuestionTypeRule(questionTypeMode) {
    if (questionTypeMode === 'mcq') {
      return 'TẤT CẢ các câu đều là Trắc nghiệm 4 lựa chọn (type: "mcq", 4 phương án A, B, C, D rõ ràng, chỉ 1 đáp án đúng).';
    }
    if (questionTypeMode === 'tf') {
      return 'TẤT CẢ các câu đều là Đúng / Sai (type: "tf", mệnh đề rõ ràng để học sinh chọn Đúng hoặc Sai).';
    }
    if (questionTypeMode === 'fill') {
      return 'TẤT CẢ các câu đều là Điền đáp án ngắn (type: "fill", chỗ chấm "..." rõ ràng, đáp án ngắn gọn 1 số hoặc 1-3 từ; nếu có nhiều cách viết đúng hợp lệ thì ngăn cách bằng dấu "|").';
    }
    return 'Kết hợp hài hòa cả 3 dạng: Trắc nghiệm 4 lựa chọn ("mcq", khoảng 60%), Đúng/Sai ("tf", khoảng 20%), và Điền đáp án ngắn ("fill", khoảng 20%).';
  },

  _describeDifficultyRule(difficultyLevel) {
    if (difficultyLevel === 'basic') {
      return 'Chủ yếu mức Nhận biết và Thông hiểu, bám sát nội dung cơ bản trong KHBD, phù hợp củng cố kiến thức.';
    }
    if (difficultyLevel === 'advanced') {
      return 'Tăng cường mức Thông hiểu và Vận dụng thực tế (tình huống đời sống, bài toán/câu hỏi tư duy) theo định hướng phát triển năng lực.';
    }
    return 'Phân bổ cân bằng theo Thông tư 27 Tiểu học: ~40% Nhận biết, ~40% Thông hiểu, ~20% Vận dụng.';
  },

  async generateFromKHBDWithGemini({
    khbdText,
    subject = 'Toán',
    grade = 3,
    count = 8,
    questionTypeMode = 'mix',
    difficultyLevel = 'balanced',
    customInstruction = ''
  }) {
    const apiKey = (localStorage.getItem('edukids_gemini_key') || '').trim();
    if (!apiKey) {
      return { ok: false, code: 'NO_KEY', error: 'Chưa có Gemini API Key. Thầy/cô vui lòng nhập API Key hoặc chuyển sang tab "Soạn sẵn Prompt" để dùng ChatGPT/Gemini miễn phí.' };
    }
    const cleanKhbd = String(khbdText || '').trim();
    if (!cleanKhbd) {
      return { ok: false, code: 'EMPTY_KHBD', error: 'Chưa có nội dung KHBD. Vui lòng tải file KHBD (.docx/.pdf/.txt) hoặc dán nội dung bài dạy.' };
    }

    const schema = {
      type: 'OBJECT',
      properties: {
        suggestedTitle: { type: 'STRING' },
        questions: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              type: { type: 'STRING' },
              text: { type: 'STRING' },
              options: { type: 'ARRAY', items: { type: 'STRING' } },
              correctIndex: { type: 'INTEGER' },
              correctBool: { type: 'BOOLEAN' },
              acceptedAnswers: { type: 'STRING' },
              explanation: { type: 'STRING' }
            },
            required: ['type', 'text', 'explanation']
          }
        }
      },
      required: ['suggestedTitle', 'questions']
    };

    const prompt = `Bạn là giáo viên Tiểu học giàu kinh nghiệm, am hiểu Chương trình GDPT 2018 và Thông tư 27.
Hãy đọc kỹ Kế hoạch bài dạy (KHBD) dưới đây và tạo bộ ${count} câu hỏi bài tập về nhà bám sát mục tiêu, kiến thức trọng tâm và hoạt động luyện tập trong KHBD.

Thông tin lớp học:
- Môn học: ${subject}
- Khối lớp: Lớp ${grade} (Tiểu học)
- Số lượng: Đúng ${count} câu hỏi
- Dạng câu hỏi: ${this._describeQuestionTypeRule(questionTypeMode)}
- Mức độ nhận thức: ${this._describeDifficultyRule(difficultyLevel)}
${customInstruction ? `- Yêu cầu bổ sung của giáo viên: ${customInstruction}` : ''}

Yêu cầu chất lượng:
1. Ngôn ngữ trong sáng, gần gũi, dễ hiểu với học sinh Lớp ${grade}; câu hỏi không đánh đố, không mơ hồ.
2. Mỗi câu phải có "explanation" ngắn gọn, khích lệ để hiện cho học sinh sau khi nộp bài.
3. Với "mcq": bắt buộc có đúng 4 phần tử trong "options" (chỉ viết nội dung phương án, KHÔNG ghi tiền tố "A. ", "B. "), "correctIndex" từ 0 đến 3.
4. Với "tf": bắt buộc có "correctBool" là true hoặc false.
5. Với "fill": bắt buộc có "acceptedAnswers" ngắn gọn (có thể dùng "|" cho nhiều đáp án tương đương).
6. Đặt "suggestedTitle" là tên bài tập ngắn gọn, rõ ràng theo tên bài học trong KHBD.

NỘI DUNG KHBD ĐÍNH KÈM:
"""
${cleanKhbd.slice(0, 24000)}
"""`;

    const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
    let lastError = 'Không thể kết nối tới Gemini AI.';

    for (const m of models) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(apiKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: schema,
              temperature: 0.4
            }
          })
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          const msg = errBody?.error?.message || `HTTP ${res.status}`;
          lastError = `Gemini (${m}): ${msg}`;
          if (res.status === 400 || res.status === 403) break;
          continue;
        }
        const data = await res.json();
        const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!txt) {
          lastError = `Gemini (${m}) không trả về nội dung hợp lệ.`;
          continue;
        }
        const parsed = JSON.parse(txt);
        const questions = this._normalizeAiQuestions(parsed?.questions);
        if (questions.length > 0) {
          return {
            ok: true,
            mode: `Gemini AI (${m})`,
            suggestedTitle: String(parsed?.suggestedTitle || '').trim(),
            questions
          };
        }
        lastError = 'AI trả về danh sách câu hỏi trống.';
      } catch (err) {
        lastError = err?.message || 'Lỗi kết nối mạng tới Gemini AI.';
      }
    }

    return { ok: false, code: 'API_ERROR', error: lastError };
  },

  buildKHBDExternalPrompt({
    khbdText = '',
    fileName = '',
    subject = 'Toán',
    grade = 3,
    count = 8,
    questionTypeMode = 'mix',
    difficultyLevel = 'balanced',
    outputFormat = 'word',
    includeKhbdContent = true,
    customInstruction = ''
  }) {
    const cleanKhbd = String(khbdText || '').trim();
    const typeRule = this._describeQuestionTypeRule(questionTypeMode);
    const diffRule = this._describeDifficultyRule(difficultyLevel);

    const outputDirective = outputFormat === 'word'
      ? `YÊU CẦU ĐẦU RA (FILE WORD THEO MẪU):
- Hãy tạo cho tôi một file Word (.docx) hoàn chỉnh để tải về (tên gợi ý: BaiTap_${subject.replace(/\s+/g, '')}_Lop${grade}.docx), đồng thời hiển thị nguyên văn nội dung trong khung trả lời để tôi kiểm tra nhanh.
- Nội dung bên trong file Word PHẢI tuân thủ TUYỆT ĐỐI cấu trúc mẫu dưới đây (không dùng bảng biểu cho câu hỏi, không đánh số La Mã, không gộp nhiều phương án lên một dòng nếu không cần thiết) để hệ thống EduKids tự động nhập được 100%.`
      : `YÊU CẦU ĐẦU RA (VĂN BẢN CHUẨN MẪU):
- Chỉ trả về danh sách câu hỏi theo ĐÚNG định dạng mẫu bên dưới (không thêm lời bình luận thừa, không dùng bảng biểu) để tôi copy dán trực tiếp vào Word hoặc hệ thống EduKids.`;

    const templateSample = `=== MẪU ĐỊNH DẠNG BẮT BUỘC ===
Câu 1: (Trắc nghiệm) [Nội dung câu hỏi rõ ràng cho HS Lớp ${grade}]
A. [Phương án A]
B. [Phương án B]
C. [Phương án C]
D. [Phương án D]
Đáp án: B
Giải thích: [Giải thích ngắn gọn, thân thiện]

Câu 2: (Đúng/Sai) [Nhận định để học sinh chọn Đúng hoặc Sai]
Đáp án: Đúng
Giải thích: [Giải thích ngắn gọn]

Câu 3: (Điền đáp án) [Câu hỏi có chỗ trống "..."]
Đáp án: [Đáp án ngắn gọn; nếu có nhiều cách viết đúng thì ngăn cách bằng dấu |]
Giải thích: [Giải thích ngắn gọn]
================================`;

    const khbdSection = (includeKhbdContent && cleanKhbd)
      ? `NỘI DUNG KẾ HOẠCH BÀI DẠY (KHBD${fileName ? ` - File: ${fileName}` : ''}):
"""
${cleanKhbd.slice(0, 20000)}
"""`
      : `TÀI LIỆU KẾ HOẠCH BÀI DẠY (KHBD):
[Tôi đã đính kèm file KHBD${fileName ? ` (${fileName})` : ''} cùng tin nhắn này — hoặc sẽ dán nội dung KHBD ngay bên dưới. Hãy đọc kỹ phần Yêu cầu cần đạt, Kiến thức mới và Luyện tập trong KHBD đó để soạn câu hỏi.]`;

    return `Bạn là giáo viên Tiểu học giàu kinh nghiệm, am hiểu Chương trình GDPT 2018 và Thông tư 27/2020/TT-BGDĐT.
Hãy dựa sát vào Kế hoạch bài dạy (KHBD) gửi kèm để soạn bộ câu hỏi bài tập về nhà cho học sinh.

THÔNG TIN BÀI TẬP:
- Môn học: ${subject}
- Khối lớp: Lớp ${grade} (Tiểu học)
- Số lượng: Đúng ${count} câu hỏi (đánh số liên tục từ Câu 1 đến Câu ${count})
- Dạng câu hỏi: ${typeRule}
- Mức độ nhận thức: ${diffRule}
${customInstruction ? `- Yêu cầu bổ sung của giáo viên: ${customInstruction}` : ''}

QUY TẮC SOẠN CÂU HỎI:
1. Bám sát mục tiêu bài học, kiến thức trọng tâm và phần luyện tập/vận dụng trong KHBD.
2. Ngôn ngữ thân thiện, trong sáng, phù hợp tâm lý lứa tuổi học sinh Lớp ${grade}.
3. Với câu Trắc nghiệm: 4 phương án A, B, C, D hợp lý, không trùng lặp; dòng "Đáp án:" chỉ ghi 1 chữ cái (A, B, C hoặc D).
4. Với câu Đúng/Sai: dòng "Đáp án:" chỉ ghi "Đúng" hoặc "Sai".
5. Với câu Điền đáp án: đáp án ngắn gọn (1 con số hoặc 1-3 từ), dòng "Đáp án:" ghi trực tiếp đáp án đúng.
6. Mỗi câu đều có dòng "Giải thích:" ngắn gọn để học sinh tự học sau khi nộp bài.

${outputDirective}

${templateSample}

${khbdSection}`;
  },

  async generateWithGeminiOrFallback(rawText, subject, grade, count = 6) {
    // 1. Ưu tiên nhận diện nhanh nếu văn bản đã đúng mẫu Câu 1: ... A. ... Đáp án: ...
    const parsedDirect = this.parseQuestionsFromText(rawText);
    if (parsedDirect.length > 0) {
      return { mode: 'Trích xuất chuẩn mẫu từ Word/Văn bản', questions: parsedDirect };
    }

    // 2. Nếu văn bản thô chưa đúng mẫu và có Gemini Key thì nhờ AI chuẩn hóa/tạo câu hỏi
    const apiKey = (localStorage.getItem('edukids_gemini_key') || '').trim();
    if (apiKey) {
      const aiRes = await this.generateFromKHBDWithGemini({
        khbdText: rawText,
        subject,
        grade,
        count
      });
      if (aiRes.ok && aiRes.questions.length > 0) {
        return { mode: aiRes.mode, questions: aiRes.questions, suggestedTitle: aiRes.suggestedTitle };
      }
    }

    // 3. Dự phòng sinh câu hỏi theo môn & khối
    return {
      mode: 'Sinh bài tập thông minh cục bộ',
      questions: this.generateQuickQuestions(subject, grade, count)
    };
  }
};

// Mã Code.gs nhúng sẵn để giáo viên sao chép hoặc tải trực tiếp 1-click
const GOOGLE_APPS_SCRIPT_TEMPLATE = `/**
 * GOOGLE APPS SCRIPT BACKEND - APP GIAO BÀI TẬP ONLINE TIỂU HỌC
 * Múi giờ chuẩn: Asia/Ho_Chi_Minh (GMT+7 - Hà Nội)
 * Gồm 5 Sheet CSDL: GIAOVIEN, LopHoc, HocSinh, BaiTap, BaiNop
 */
const HANOI_TZ = 'Asia/Ho_Chi_Minh';
const DATE_KEYS = ['createdAt', 'updatedAt', 'submittedAt', 'lastLoginAt'];

const SHEET_SCHEMAS = {
  GIAOVIEN: {
    color: '#7C3AED',
    headers: ['id', 'name', 'email', 'passwordHash', 'school', 'phone', 'role', 'status', 'lastLoginAt', 'createdAt', 'updatedAt'],
    labels: ['Mã GV (ID)', 'Họ Và Tên', 'Email Đăng Nhập', 'Mật Khẩu (Mã Hóa)', 'Trường Tiểu Học', 'Số Điện Thoại', 'Vai Trò', 'Trạng Thái', 'Đăng Nhập Gần Nhất (GMT+7)', 'Ngày Tạo (GMT+7)', 'Cập Nhật (GMT+7)']
  },
  LopHoc: {
    color: '#4F46E5',
    headers: ['id', 'teacherId', 'name', 'grade', 'schoolYear', 'teacherName', 'note', 'createdAt', 'updatedAt'],
    labels: ['Mã Lớp', 'Mã GV', 'Tên Lớp', 'Khối', 'Năm Học', 'Giáo Viên CN', 'Ghi Chú', 'Ngày Tạo (GMT+7)', 'Cập Nhật (GMT+7)']
  },
  HocSinh: {
    color: '#0EA5E9',
    headers: ['id', 'teacherId', 'studentCode', 'name', 'classId', 'className', 'parentPhone', 'note', 'createdAt', 'updatedAt'],
    labels: ['Mã HS (ID)', 'Mã GV', 'Số TT / Mã', 'Họ Và Tên', 'Mã Lớp', 'Tên Lớp', 'SĐT Phụ Huynh', 'Ghi Chú', 'Ngày Tạo (GMT+7)', 'Cập Nhật (GMT+7)']
  },
  BaiTap: {
    color: '#10B981',
    headers: ['id', 'teacherId', 'title', 'subject', 'grade', 'classIdsJson', 'classNamesJson', 'dueDate', 'timeLimitMinutes', 'maxAttempts', 'shuffleQuestions', 'showAnswersAfterSubmit', 'status', 'isOpen', 'questionsJson', 'createdAt', 'updatedAt'],
    labels: ['Mã Bài Tập', 'Mã GV', 'Tiêu Đề Bài Tập', 'Môn Học', 'Khối', 'DS Mã Lớp', 'Lớp Được Giao', 'Hạn Nộp', 'Thời Gian (Phút)', 'Số Lượt Tối Đa', 'Trộn Câu Hỏi', 'Hiện Đáp Án', 'Trạng Thái', 'Đang Mở', 'Nội Dung Câu Hỏi (JSON)', 'Ngày Tạo (GMT+7)', 'Cập Nhật (GMT+7)']
  },
  BaiNop: {
    color: '#F59E0B',
    headers: ['id', 'teacherId', 'examId', 'examTitle', 'studentId', 'studentName', 'studentClass', 'correctCount', 'totalQuestions', 'score', 'percent', 'durationSec', 'status', 'teacherSticker', 'teacherNote', 'answersJson', 'submittedAt', 'updatedAt'],
    labels: ['Mã Bài Nộp', 'Mã GV', 'Mã Bài Tập', 'Tên Bài Tập', 'Mã HS', 'Họ Tên Học Sinh', 'Lớp', 'Số Câu Đúng', 'Tổng Số Câu', 'Điểm (Thang 10)', 'Tỉ Lệ (%)', 'Thời Gian Làm (Giây)', 'Trạng Thái', 'Nhãn Khen', 'Nhận Xét Của GV', 'Chi Tiết Bài Làm (JSON)', 'Thời Gian Nộp (GMT+7)', 'Cập Nhật (GMT+7)']
  }
};

function formatHanoiDateTime(ms) {
  if (ms === '' || ms === null || ms === undefined) return '';
  if (typeof ms === 'string' && /^\\d{1,2}\\/\\d{1,2}\\/\\d{4}/.test(ms.trim())) return ms.trim();
  const d = (ms instanceof Date) ? ms : new Date(Number(ms));
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, HANOI_TZ, 'dd/MM/yyyy HH:mm:ss');
}

function parseHanoiDateTime(val) {
  if (val === '' || val === null || val === undefined) return 0;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'number') return val;
  const s = String(val).trim();
  if (/^\\d+$/.test(s)) return Number(s);
  const m = s.match(/^(\\d{1,2})\\/(\\d{1,2})\\/(\\d{4})(?:\\s+(\\d{1,2}):(\\d{1,2})(?::(\\d{1,2}))?)?$/);
  if (m) return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0) - 7, Number(m[5] || 0), Number(m[6] || 0));
  const parsed = Date.parse(s);
  return isNaN(parsed) ? 0 : parsed;
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSheet(ss, sheetName) {
  const schema = SHEET_SCHEMAS[sheetName];
  let sheet = ss.getSheetByName(sheetName) || ss.insertSheet(sheetName);
  if (sheet.getLastRow() === 0 && schema) {
    sheet.getRange(1, 1, 1, schema.labels.length).setValues([schema.labels]);
    sheet.getRange(1, 1, 1, schema.labels.length)
      .setBackground(schema.color).setFontColor('#FFFFFF').setFontWeight('bold')
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
    sheet.setRowHeight(1, 32);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function ensureAllSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  try { ss.setSpreadsheetTimeZone(HANOI_TZ); } catch (e) {}
  Object.keys(SHEET_SCHEMAS).forEach(name => getOrCreateSheet(ss, name));
  const def = ss.getSheetByName('Sheet1') || ss.getSheetByName('Trang tính1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) { try { ss.deleteSheet(def); } catch (e) {} }
  return ss;
}

function readSheetRecords(ss, sheetName) {
  const sheet = getOrCreateSheet(ss, sheetName);
  const schema = SHEET_SCHEMAS[sheetName];
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, schema.headers.length).getValues();
  const out = [];
  for (let r = 0; r < values.length; r++) {
    const row = values[r];
    if (!row[0]) continue;
    const obj = {};
    for (let c = 0; c < schema.headers.length; c++) {
      const k = schema.headers[c];
      let v = row[c];
      if (k.endsWith('Json')) {
        try { v = v ? JSON.parse(String(v)) : []; } catch (e) { v = []; }
      } else if (DATE_KEYS.includes(k)) {
        v = parseHanoiDateTime(v);
      } else if (['grade','timeLimitMinutes','maxAttempts','correctCount','totalQuestions','score','percent','durationSec'].includes(k)) {
        v = (v === '' || v === null) ? 0 : Number(v);
      } else if (['shuffleQuestions','showAnswersAfterSubmit','isOpen'].includes(k)) {
        v = v === true || String(v).toUpperCase() === 'TRUE';
      } else {
        v = (v === null || v === undefined) ? '' : String(v);
      }
      obj[k] = v;
    }
    if (sheetName === 'GIAOVIEN') {
      obj.uid = obj.id; obj.password = obj.passwordHash || '';
    } else if (sheetName === 'BaiTap') {
      obj.classIds = Array.isArray(obj.classIdsJson) ? obj.classIdsJson : [];
      obj.classNames = Array.isArray(obj.classNamesJson) ? obj.classNamesJson : [];
      obj.questions = Array.isArray(obj.questionsJson) ? obj.questionsJson : [];
      delete obj.classIdsJson; delete obj.classNamesJson; delete obj.questionsJson;
    } else if (sheetName === 'BaiNop') {
      obj.answers = Array.isArray(obj.answersJson) ? obj.answersJson : [];
      delete obj.answersJson;
    }
    out.push(obj);
  }
  return out;
}

function serializeInRecord(sheetName, item) {
  const schema = SHEET_SCHEMAS[sheetName];
  const copy = Object.assign({}, item);
  const now = Date.now();
  if (sheetName === 'GIAOVIEN') {
    copy.id = copy.id || copy.uid;
    copy.passwordHash = copy.passwordHash || copy.password || '';
    copy.role = copy.role || 'Giáo viên';
    copy.status = copy.status || 'Đang hoạt động';
    copy.lastLoginAt = copy.lastLoginAt || now;
  } else if (sheetName === 'BaiTap') {
    copy.classIdsJson = JSON.stringify(copy.classIds || []);
    copy.classNamesJson = JSON.stringify(copy.classNames || []);
    copy.questionsJson = JSON.stringify(copy.questions || []);
  } else if (sheetName === 'BaiNop') {
    copy.answersJson = JSON.stringify(copy.answers || []);
    copy.submittedAt = copy.submittedAt || now;
  }
  copy.createdAt = copy.createdAt || copy.submittedAt || now;
  copy.updatedAt = now;
  return schema.headers.map(k => {
    const v = copy[k];
    if (DATE_KEYS.includes(k)) return v ? formatHanoiDateTime(v) : '';
    return (v === undefined || v === null) ? '' : v;
  });
}

function upsertSheetRecords(ss, sheetName, items, deletedIds) {
  const sheet = getOrCreateSheet(ss, sheetName);
  const schema = SHEET_SCHEMAS[sheetName];
  const colCount = schema.headers.length;
  const lastRow = sheet.getLastRow();
  const existingMap = {};
  let existingRows = [];
  if (lastRow > 1) {
    existingRows = sheet.getRange(2, 1, lastRow - 1, colCount).getValues();
    for (let i = 0; i < existingRows.length; i++) {
      const id = String(existingRows[i][0] || '');
      if (id) existingMap[id] = i;
    }
  }
  const delSet = {};
  (deletedIds || []).forEach(id => { delSet[String(id)] = true; });
  const toAppend = [];
  (items || []).forEach(item => {
    if (!item) return;
    const itemId = item.id || item.uid;
    if (!itemId || delSet[String(itemId)]) return;
    const rowArr = serializeInRecord(sheetName, item);
    const idStr = String(itemId);
    if (Object.prototype.hasOwnProperty.call(existingMap, idStr)) {
      const idx = existingMap[idStr];
      if ((parseHanoiDateTime(item.updatedAt || item.submittedAt) || Date.now()) >= parseHanoiDateTime(existingRows[idx][colCount - 1])) {
        existingRows[idx] = rowArr;
      }
    } else {
      toAppend.push(rowArr);
    }
  });
  const finalRows = existingRows.filter(r => r[0] && !delSet[String(r[0])]).concat(toAppend);
  if (lastRow > 1) sheet.getRange(2, 1, lastRow - 1, colCount).clearContent();
  if (finalRows.length > 0) {
    schema.headers.forEach((h, cIdx) => {
      if (DATE_KEYS.includes(h)) sheet.getRange(2, cIdx + 1, finalRows.length, 1).setNumberFormat('@');
    });
    sheet.getRange(2, 1, finalRows.length, colCount).setValues(finalRows);
  }
  return finalRows.length;
}

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const action = p.action || 'ping';
    if (action === 'shorten') {
      const targetUrl = String(p.url || '').trim();
      if (!/^https?:\\/\\//i.test(targetUrl)) return jsonResponse({ ok: false, error: 'Chỉ rút gọn được link http/https' });
      try {
        const res = UrlFetchApp.fetch('https://tinyurl.com/api-create.php?url=' + encodeURIComponent(targetUrl), { muteHttpExceptions: true });
        const txt = res.getContentText().trim();
        if (res.getResponseCode() === 200 && /^https?:\\/\\//i.test(txt)) return jsonResponse({ ok: true, shortUrl: txt, provider: 'tinyurl' });
      } catch (e1) {}
      try {
        const res2 = UrlFetchApp.fetch('https://is.gd/create.php?format=simple&url=' + encodeURIComponent(targetUrl), { muteHttpExceptions: true });
        const txt2 = res2.getContentText().trim();
        if (res2.getResponseCode() === 200 && /^https?:\\/\\//i.test(txt2)) return jsonResponse({ ok: true, shortUrl: txt2, provider: 'is.gd' });
      } catch (e2) {}
      return jsonResponse({ ok: false, error: 'Dịch vụ rút gọn link tạm bận.' });
    }
    const ss = ensureAllSheets();
    if (action === 'ping' || action === 'init') {
      return jsonResponse({ ok: true, action, timezone: HANOI_TZ, spreadsheetName: ss.getName(), spreadsheetUrl: ss.getUrl(), sheets: Object.keys(SHEET_SCHEMAS), serverTime: Date.now(), serverTimeText: formatHanoiDateTime(Date.now()) });
    }
    if (action === 'pullAll') {
      const tid = p.teacherId || '';
      const filt = arr => tid ? arr.filter(x => !x.teacherId || x.teacherId === tid) : arr;
      return jsonResponse({
        ok: true, serverTime: Date.now(), serverTimeText: formatHanoiDateTime(Date.now()), spreadsheetName: ss.getName(), spreadsheetUrl: ss.getUrl(),
        data: {
          teachers: readSheetRecords(ss, 'GIAOVIEN'),
          classes: filt(readSheetRecords(ss, 'LopHoc')),
          students: filt(readSheetRecords(ss, 'HocSinh')),
          assignments: filt(readSheetRecords(ss, 'BaiTap')),
          submissions: filt(readSheetRecords(ss, 'BaiNop'))
        }
      });
    }
    if (action === 'teacherLogin') {
      const em = String(p.email || '').trim().toLowerCase();
      const pw = String(p.passwordHash || '');
      const found = readSheetRecords(ss, 'GIAOVIEN').find(t => String(t.email || '').trim().toLowerCase() === em && t.passwordHash === pw);
      if (!found) return jsonResponse({ ok: false, error: 'Email hoặc mật khẩu không đúng trên Sheet GIAOVIEN.' });
      if (found.status === 'Đã khóa') return jsonResponse({ ok: false, error: 'Tài khoản giáo viên này hiện đang bị khóa.' });
      return jsonResponse({ ok: true, teacher: found });
    }
    if (action === 'getExam') {
      const eid = String(p.examId || '').trim().toLowerCase();
      const exam = readSheetRecords(ss, 'BaiTap').find(x => String(x.id || '').trim().toLowerCase() === eid);
      if (!exam) return jsonResponse({ ok: false, error: 'Không tìm thấy bài tập.' });
      const allCls = readSheetRecords(ss, 'LopHoc');
      const allStu = readSheetRecords(ss, 'HocSinh');
      const classes = (exam.classNames && exam.classNames.length) ? exam.classNames : allCls.map(c => c.name);
      const roster = allStu.filter(s => classes.length === 0 || classes.includes(s.className)).map(s => ({ id: s.id, name: s.name, className: s.className, studentCode: s.studentCode }));
      return jsonResponse({ ok: true, exam, classes, roster });
    }
    if (action === 'getOpenExams') {
      return jsonResponse({
        ok: true,
        exams: readSheetRecords(ss, 'BaiTap').filter(x => x.isOpen && x.status === 'PUBLISHED'),
        classes: readSheetRecords(ss, 'LopHoc').map(c => ({ id: c.id, name: c.name, grade: c.grade })),
        students: readSheetRecords(ss, 'HocSinh').map(s => ({ id: s.id, name: s.name, className: s.className }))
      });
    }
    return jsonResponse({ ok: false, error: 'Action không hợp lệ.' });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = body.action || 'pushSync';
    const ss = ensureAllSheets();
    if (action === 'pushSync') {
      const d = body.data || {}; const del = body.deletes || {};
      const counts = {
        teachers: upsertSheetRecords(ss, 'GIAOVIEN', d.teachers || [], del.teachers || []),
        classes: upsertSheetRecords(ss, 'LopHoc', d.classes || [], del.classes || []),
        students: upsertSheetRecords(ss, 'HocSinh', d.students || [], del.students || []),
        assignments: upsertSheetRecords(ss, 'BaiTap', d.assignments || [], del.assignments || []),
        submissions: upsertSheetRecords(ss, 'BaiNop', d.submissions || [], del.submissions || [])
      };
      return jsonResponse({ ok: true, serverTime: Date.now(), serverTimeText: formatHanoiDateTime(Date.now()), counts, spreadsheetUrl: ss.getUrl() });
    }
    if (action === 'upsertTeacher') {
      const t = body.teacher;
      if (!t || !(t.id || t.uid)) return jsonResponse({ ok: false, error: 'Thiếu thông tin GV.' });
      upsertSheetRecords(ss, 'GIAOVIEN', [t], []);
      return jsonResponse({ ok: true, serverTime: Date.now(), serverTimeText: formatHanoiDateTime(Date.now()) });
    }
    if (action === 'submitHomework') {
      const sub = body.submission;
      if (!sub || !sub.id) return jsonResponse({ ok: false, error: 'Dữ liệu bài nộp không hợp lệ.' });
      const now = Date.now();
      sub.submittedAt = sub.submittedAt || now;
      sub.updatedAt = now;
      upsertSheetRecords(ss, 'BaiNop', [sub], []);
      return jsonResponse({ ok: true, submissionId: sub.id, serverTime: now, submittedAtText: formatHanoiDateTime(sub.submittedAt) });
    }
    return jsonResponse({ ok: false, error: 'Action POST không hợp lệ.' });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}`;
