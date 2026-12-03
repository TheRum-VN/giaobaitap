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
    if (!data.ok) throw new Error(data.error || 'Google Sheet trả về lỗi');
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
        dataToPush.teachers = tch;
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
          for (const item of remoteList) {
            if (!item || !item.id || pendingDeletes.has(`${store}:${item.id}`)) continue;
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

  parseQuestionsFromText(rawText) {
    // Tách các câu dạng: "Câu 1: ... A. ... B. ... C. ... D. ... Đáp án: A"
    const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const parsed = [];
    let cur = null;

    const pushCur = () => {
      if (cur && cur.text) {
        if (cur.options.length >= 2) {
          while (cur.options.length < 4) cur.options.push('Phương án khác');
          parsed.push({
            id: 'q-' + Date.now() + '-' + parsed.length,
            type: 'mcq',
            text: cur.text,
            options: cur.options.slice(0, 4),
            correctIndex: cur.correctIndex >= 0 ? cur.correctIndex : 0,
            explanation: cur.explanation || '',
            points: 1
          });
        } else if (cur.answerText) {
          parsed.push({
            id: 'q-' + Date.now() + '-' + parsed.length,
            type: 'fill',
            text: cur.text,
            acceptedAnswers: cur.answerText,
            explanation: cur.explanation || '',
            points: 1
          });
        }
      }
    };

    for (const line of lines) {
      const qMatch = line.match(/^(?:Câu|Bài)\s*\d+\s*[:.)\-]\s*(.+)/i);
      if (qMatch) {
        pushCur();
        cur = { text: qMatch[1].trim(), options: [], correctIndex: 0, answerText: '', explanation: '' };
        continue;
      }
      if (!cur) continue;
      const optMatch = line.match(/^([A-D])\s*[.)]\s*(.+)/i);
      if (optMatch) {
        const idx = 'ABCD'.indexOf(optMatch[1].toUpperCase());
        cur.options[idx] = optMatch[2].trim();
        continue;
      }
      const ansMatch = line.match(/^(?:Đáp án|ĐA|Answer)\s*[:\-]\s*(.+)/i);
      if (ansMatch) {
        const val = ansMatch[1].trim();
        const letter = val.match(/^([A-D])\b/i);
        if (letter && cur.options.length > 0) {
          cur.correctIndex = 'ABCD'.indexOf(letter[1].toUpperCase());
        } else {
          cur.answerText = val;
        }
        continue;
      }
      const expMatch = line.match(/^(?:Giải thích|Gợi ý)\s*[:\-]\s*(.+)/i);
      if (expMatch) {
        cur.explanation = expMatch[1].trim();
        continue;
      }
      if (cur.options.length === 0) {
        cur.text += ' ' + line;
      }
    }
    pushCur();
    return parsed;
  },

  async generateWithGeminiOrFallback(rawText, subject, grade, count = 6) {
    const apiKey = (localStorage.getItem('edukids_gemini_key') || '').trim();
    if (apiKey) {
      try {
        const schema = {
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
        };
        const prompt = `Tạo ${count} câu hỏi bài tập về nhà cho học sinh Tiểu học (Lớp ${grade}, môn ${subject}).
Dựa trên nội dung sau (nếu có): """${rawText.slice(0, 8000)}"""
Mỗi câu có type là "mcq" (4 options, correctIndex 0-3), "tf" (correctBool true/false), hoặc "fill" (acceptedAnswers). Ngôn ngữ thân thiện với học sinh tiểu học.`;
        const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
        for (const m of models) {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: 'application/json', responseSchema: schema }
            })
          });
          if (res.ok) {
            const data = await res.json();
            const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (txt) {
              const arr = JSON.parse(txt);
              return {
                mode: `Gemini AI (${m})`,
                questions: arr.map((q, i) => ({
                  id: 'q-' + Date.now() + '-' + i,
                  type: ['mcq', 'tf', 'fill'].includes(q.type) ? q.type : 'mcq',
                  text: q.text,
                  options: q.options || ['A', 'B', 'C', 'D'],
                  correctIndex: Number(q.correctIndex) || 0,
                  correctBool: !!q.correctBool,
                  acceptedAnswers: q.acceptedAnswers || '',
                  explanation: q.explanation || '',
                  points: 1
                }))
              };
            }
          }
        }
      } catch (_) {}
    }

    // Thử phân tích định dạng câu hỏi có sẵn trong văn bản
    const parsed = this.parseQuestionsFromText(rawText);
    if (parsed.length > 0) {
      return { mode: 'Trích xuất tự động từ văn bản', questions: parsed };
    }

    // Dự phòng sinh câu hỏi theo môn & khối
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
