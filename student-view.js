/**
 * student-view.js
 * Giao diện làm bài tập Online hiện đại, thân thiện cho Học sinh Tiểu học:
 * - Hỗ trợ Link Cloud (?examId=...&api=...), Link độc lập (#share=...), và Cổng Học Sinh
 * - Phong cách Claymorphism mềm mại, chữ lớn dễ đọc (Baloo 2 + Nunito), nút bấm to rõ
 * - Hỗ trợ 3 dạng câu hỏi: Trắc nghiệm A/B/C/D, Đúng/Sai, Điền đáp án
 * - Âm thanh khích lệ (Web Audio API), lưu nháp tự động, pháo giấy chúc mừng khi nộp bài
 */

const KidSound = {
  enabled: true,
  ctx: null,

  getCtx() {
    if (!this.enabled) return null;
    if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
    }
    return this.ctx;
  },

  playTone(freq, duration = 0.08, type = 'sine', vol = 0.08) {
    try {
      const ctx = this.getCtx();
      if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(vol, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch (_) {}
  },

  click() {
    this.playTone(580, 0.06, 'sine', 0.06);
  },

  celebrate() {
    if (!this.enabled) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.16, 'triangle', 0.09), idx * 90);
    });
  }
};

const StudentView = {
  exam: null,
  roster: [],
  availableClasses: [],
  customApiUrl: '',
  studentInfo: { id: '', name: '', className: '' },
  answers: [],
  currentIndex: 0,
  startTime: 0,
  timeLeftSec: 0,
  timerId: null,
  questionOrder: [], // hỗ trợ trộn câu hỏi

  async openFromLink(examId, apiUrl = '') {
    this.customApiUrl = apiUrl || SheetSync.getApiUrl();
    app.showLoader('Đang mở bài tập cho con...', 40);

    let exam = null;
    let roster = [];
    let classes = [];

    // 1. Thử lấy từ Google Sheet nếu có API URL
    if (this.customApiUrl) {
      const remote = await SheetSync.fetchPublicExam(examId, this.customApiUrl);
      if (remote && remote.exam) {
        exam = remote.exam;
        roster = remote.roster || [];
        classes = remote.classes || exam.classNames || [];
      }
    }

    // 2. Fallback: tìm trong IndexedDB cục bộ (hỗ trợ không phân biệt hoa thường)
    if (!exam) {
      const targetId = String(examId || '').trim().toLowerCase();
      const allAsg = await LocalDB.getAll('assignments');
      exam = allAsg.find((a) => String(a.id || '').trim().toLowerCase() === targetId) || null;
      if (exam) {
        const allStu = await LocalDB.getAll('students');
        const targetClasses = exam.classNames || [];
        classes = targetClasses;
        roster = allStu
          .filter((s) => targetClasses.length === 0 || targetClasses.includes(s.className))
          .map((s) => ({ id: s.id, name: s.name, className: s.className }));
      }
    }

    app.hideLoader();
    app.showStudentShell(false);

    if (!exam) {
      this.renderNotFound(
        'Không tìm thấy bài tập này',
        'Đường link có thể chưa đúng hoặc chưa kết nối Google Sheet. Con hãy nhờ cô giáo gửi lại Link đầy đủ nhé!'
      );
      return;
    }

    this.exam = exam;
    this.roster = roster;
    this.availableClasses = classes.length ? classes : (exam.classNames || []);
    this.renderWelcome();
  },

  openFromStandaloneShare(hashStr) {
    const decoded = LinkCodec.decodeStandalone(hashStr);
    app.showStudentShell(false);
    if (!decoded || !decoded.exam) {
      this.renderNotFound('Link bài tập không hợp lệ', 'Con hãy nhờ thầy/cô giáo gửi lại đường link mới nhé!');
      return;
    }
    this.exam = decoded.exam;
    this.customApiUrl = decoded.apiUrl || SheetSync.getApiUrl() || '';
    this.availableClasses = decoded.exam.classNames || [];
    this.roster = decoded.roster || [];
    this.renderWelcome();
  },

  async openPortal() {
    app.showLoader('Đang tải danh sách bài tập đang mở...', 40);
    const apiUrl = SheetSync.getApiUrl();
    let openExams = [];
    let classes = [];
    let students = [];

    if (apiUrl) {
      const remote = await SheetSync.fetchOpenExams(apiUrl);
      if (remote && remote.ok) {
        openExams = remote.exams || [];
        classes = remote.classes || [];
        students = remote.students || [];
      }
    }
    if (openExams.length === 0) {
      const localAsg = await LocalDB.getAll('assignments');
      openExams = localAsg.filter((a) => a.status === 'PUBLISHED' && a.isOpen);
      classes = await LocalDB.getAll('classes');
      students = await LocalDB.getAll('students');
    }

    app.hideLoader();
    app.showStudentShell(app.user !== null);

    const el = document.getElementById('student-content');
    el.innerHTML = `
      <div class="max-w-3xl mx-auto space-y-6 fade-in">
        <div class="bg-white rounded-[2rem] border-4 border-sky-200 p-6 sm:p-8 shadow-xl text-center">
          <div class="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shadow-md mb-3">
            <i data-lucide="backpack" class="w-8 h-8"></i>
          </div>
          <h2 class="text-2xl sm:text-3xl font-black text-indigo-950 font-kid-display">Chào mừng con đến Góc Học Tập!</h2>
          <p class="text-sm sm:text-base font-bold text-slate-500 mt-1">Con có thể nhập Mã bài tập hoặc chọn bài tập đang mở bên dưới để làm ngay.</p>

          <form onsubmit="StudentView.handleQuickCodeSubmit(event)" class="mt-5 flex flex-col sm:flex-row gap-2.5 max-w-lg mx-auto">
            <input id="portal-code-input" placeholder="Nhập mã bài tập (VD: BT4K9P)" class="flex-1 px-4 py-3 rounded-2xl border-2 border-indigo-200 font-bold text-base uppercase focus:outline-none focus:border-indigo-500">
            <button type="submit" class="px-6 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-base shadow-md cursor-pointer transition">Vào làm bài</button>
          </form>
        </div>

        <div class="bg-white rounded-[2rem] border-4 border-indigo-100 p-6 shadow-lg space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-lg font-black text-indigo-950 font-kid-display">Bài tập đang mở (${openExams.length})</h3>
            ${classes.length ? `
              <select id="portal-class-filter" onchange="StudentView.filterPortalExams(this.value)" class="px-3.5 py-2 rounded-xl border-2 border-sky-200 bg-sky-50 font-bold text-sm text-indigo-900">
                <option value="ALL">Tất cả các lớp</option>
                ${classes.map((c) => `<option value="${app.esc(c.name)}">Lớp ${app.esc(c.name)}</option>`).join('')}
              </select>` : ''}
          </div>
          <div id="portal-exams-list" class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            ${this.renderPortalCards(openExams)}
          </div>
        </div>
      </div>`;
    this._portalCache = { openExams, classes, students };
    lucide.createIcons();
  },

  renderPortalCards(list) {
    if (!list.length) {
      return `<p class="col-span-full text-center text-slate-400 font-bold py-8">Hiện chưa có bài tập nào đang mở.</p>`;
    }
    return list.map((ex) => `
      <div class="p-4 rounded-2xl border-2 border-sky-100 bg-gradient-to-br from-white to-sky-50/50 flex flex-col justify-between gap-3 hover:border-indigo-300 transition">
        <div>
          <div class="flex items-center justify-between gap-2 mb-1.5">
            <span class="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-xs font-extrabold">${app.esc(ex.subject)}</span>
            <span class="text-xs font-bold text-slate-500">${(ex.questions || []).length} câu</span>
          </div>
          <h4 class="font-black text-slate-800 text-base leading-snug">${app.esc(ex.title)}</h4>
          <p class="text-xs font-bold text-sky-700 mt-1">Lớp: ${app.esc((ex.classNames || []).join(', ') || 'Tất cả')}</p>
        </div>
        <button onclick="StudentView.openFromLink('${ex.id}')" class="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-500 text-white font-black text-sm shadow cursor-pointer hover:opacity-95 transition">
          Làm bài ngay →
        </button>
      </div>`).join('');
  },

  filterPortalExams(className) {
    if (!this._portalCache) return;
    const list = className === 'ALL'
      ? this._portalCache.openExams
      : this._portalCache.openExams.filter((ex) => !ex.classNames || ex.classNames.length === 0 || ex.classNames.includes(className));
    document.getElementById('portal-exams-list').innerHTML = this.renderPortalCards(list);
  },

  handleQuickCodeSubmit(e) {
    e.preventDefault();
    const code = document.getElementById('portal-code-input').value.trim();
    if (!code) return;
    this.openFromLink(code);
  },

  renderNotFound(title, message) {
    document.getElementById('student-content').innerHTML = `
      <div class="max-w-md mx-auto bg-white rounded-[2rem] border-4 border-rose-100 p-8 text-center shadow-xl fade-in">
        <div class="w-16 h-16 mx-auto rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center mb-4">
          <i data-lucide="search-x" class="w-8 h-8"></i>
        </div>
        <h2 class="text-xl font-black text-slate-800 mb-2">${app.esc(title)}</h2>
        <p class="text-sm font-bold text-slate-500 mb-5">${app.esc(message)}</p>
        <button onclick="StudentView.openPortal()" class="px-5 py-2.5 rounded-2xl bg-indigo-600 text-white font-black text-sm cursor-pointer">Về Cổng Học Sinh</button>
      </div>`;
    lucide.createIcons();
  },

  renderWelcome() {
    clearInterval(this.timerId);
    const ex = this.exam;
    if (!ex.isOpen) {
      this.renderNotFound('Bài tập đã đóng', 'Cô giáo đã tạm khóa bài tập này. Con hãy hỏi cô nếu cần làm bù nhé!');
      return;
    }
    if (ex.dueDate && Date.now() > new Date(ex.dueDate).getTime()) {
      // Cho phép thông báo quá hạn nhưng vẫn cho làm (nộp muộn) để không chặn học sinh tiểu học, hiển thị badge rõ ràng
    }

    const defaultClass = this.studentInfo.className || this.availableClasses[0] || '';
    const classRoster = this.roster.filter((r) => !defaultClass || !r.className || r.className.toUpperCase() === defaultClass.toUpperCase());

    document.getElementById('student-content').innerHTML = `
      <div class="max-w-lg mx-auto bg-white rounded-[2rem] shadow-xl border-4 border-indigo-100 p-6 sm:p-8 text-center fade-in">
        <div class="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shadow-md mb-4">
          <i data-lucide="book-open" class="w-8 h-8"></i>
        </div>
        <span class="inline-block px-3.5 py-1 rounded-full bg-indigo-100 text-indigo-700 font-extrabold text-xs mb-2">
          ${app.esc(ex.subject)} • Khối ${ex.grade || 3} ${this.availableClasses.length ? '• Lớp ' + app.esc(this.availableClasses.join(', ')) : ''}
        </span>
        <h2 class="text-2xl sm:text-3xl font-black text-indigo-950 font-kid-display leading-tight mb-2">${app.esc(ex.title)}</h2>
        <p class="text-sm font-bold text-slate-500 mb-6">
          Gồm <b>${(ex.questions || []).length} câu hỏi</b>${ex.timeLimitMinutes > 0 ? ` • Thời gian <b>${ex.timeLimitMinutes} phút</b>` : ''}.
          Con hãy đọc kỹ từng câu nhé!
        </p>

        <form onsubmit="StudentView.startHomework(event)" class="text-left space-y-4">
          <div>
            <label class="block text-sm font-extrabold text-slate-700 mb-1.5">Lớp của con:</label>
            ${this.availableClasses.length > 0 ? `
              <select id="stu-class-select" onchange="StudentView.onClassChange(this.value)" class="w-full px-4 py-3.5 rounded-2xl border-2 border-slate-200 text-base font-extrabold bg-slate-50 focus:outline-none focus:border-indigo-500">
                ${this.availableClasses.map((c) => `<option value="${app.esc(c)}" ${c.toUpperCase() === defaultClass.toUpperCase() ? 'selected' : ''}>Lớp ${app.esc(c)}</option>`).join('')}
              </select>` : `
              <input id="stu-class-input" required value="${app.esc(defaultClass)}" placeholder="Ví dụ: 3A1" class="w-full px-4 py-3.5 rounded-2xl border-2 border-slate-200 text-base font-extrabold uppercase focus:outline-none focus:border-indigo-500">`}
          </div>

          <div id="stu-name-field-wrap">
            ${this.renderNameInputHTML(classRoster)}
          </div>

          <button type="submit" class="w-full py-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-sky-500 hover:from-indigo-700 hover:to-sky-600 text-white font-black text-lg shadow-lg border-b-4 border-indigo-800 active:translate-y-0.5 transition cursor-pointer">
            Bắt đầu làm bài ngay
          </button>
        </form>
      </div>`;
    lucide.createIcons();
  },

  renderNameInputHTML(classRoster) {
    if (classRoster.length > 0) {
      return `
        <label class="block text-sm font-extrabold text-slate-700 mb-1.5">Chọn tên của con:</label>
        <select id="stu-name-select" onchange="StudentView.onRosterSelect(this.value)" class="w-full px-4 py-3.5 rounded-2xl border-2 border-slate-200 text-base font-extrabold bg-slate-50 focus:outline-none focus:border-indigo-500 mb-2">
          <option value="">-- Chọn họ tên trong danh sách lớp --</option>
          ${classRoster.map((r) => `<option value="${app.esc(r.name)}" ${this.studentInfo.name === r.name ? 'selected' : ''}>${app.esc(r.name)}</option>`).join('')}
          <option value="__CUSTOM__">Tên con chưa có trong danh sách (tự nhập)</option>
        </select>
        <input id="stu-name-manual" value="${app.esc(this.studentInfo.name)}" placeholder="Hoặc gõ họ tên đầy đủ của con..." class="hidden w-full px-4 py-3 rounded-2xl border-2 border-indigo-200 text-base font-bold focus:outline-none focus:border-indigo-500">`;
    }
    return `
      <label class="block text-sm font-extrabold text-slate-700 mb-1.5">Họ và tên của con:</label>
      <input id="stu-name-manual" required value="${app.esc(this.studentInfo.name)}" placeholder="Ví dụ: Nguyễn Minh Anh" class="w-full px-4 py-3.5 rounded-2xl border-2 border-slate-200 text-base font-bold focus:outline-none focus:border-indigo-500">`;
  },

  onClassChange(clsName) {
    const filtered = this.roster.filter((r) => !r.className || r.className.toUpperCase() === clsName.toUpperCase());
    document.getElementById('stu-name-field-wrap').innerHTML = this.renderNameInputHTML(filtered);
  },

  onRosterSelect(val) {
    const manual = document.getElementById('stu-name-manual');
    if (!manual) return;
    if (val === '__CUSTOM__') {
      manual.classList.remove('hidden');
      manual.required = true;
      manual.value = '';
      manual.focus();
    } else {
      manual.classList.add('hidden');
      manual.required = false;
      manual.value = val;
    }
  },

  async startHomework(e) {
    e.preventDefault();
    const clsSelect = document.getElementById('stu-class-select');
    const clsInput = document.getElementById('stu-class-input');
    const className = (clsSelect ? clsSelect.value : clsInput.value).trim().toUpperCase();

    const nameSelect = document.getElementById('stu-name-select');
    const nameManual = document.getElementById('stu-name-manual');
    let name = '';
    if (nameSelect && nameSelect.value && nameSelect.value !== '__CUSTOM__') {
      name = nameSelect.value.trim();
    } else if (nameManual) {
      name = nameManual.value.trim();
    }

    if (!name || !className) {
      return app.showToast('Con hãy chọn hoặc nhập đầy đủ họ tên và lớp nhé!', 'error');
    }

    // Kiểm tra giới hạn lượt làm (cục bộ)
    if (this.exam.maxAttempts > 0) {
      const allSubs = await LocalDB.getAll('submissions');
      const count = allSubs.filter(
        (s) => s.examId === this.exam.id &&
          s.studentName.trim().toLowerCase() === name.toLowerCase() &&
          (s.studentClass || '').toUpperCase() === className
      ).length;
      if (count >= this.exam.maxAttempts) {
        return app.showToast(`Con đã hoàn thành đủ ${this.exam.maxAttempts} lượt làm bài cho phép rồi nhé!`, 'info');
      }
    }

    const matchedRoster = this.roster.find(
      (r) => r.name.trim().toLowerCase() === name.toLowerCase() &&
        (!r.className || r.className.toUpperCase() === className)
    );
    this.studentInfo = { id: matchedRoster?.id || '', name, className };

    const qs = this.exam.questions || [];
    this.questionOrder = qs.map((_, i) => i);
    if (this.exam.shuffleQuestions) {
      for (let i = this.questionOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.questionOrder[i], this.questionOrder[j]] = [this.questionOrder[j], this.questionOrder[i]];
      }
    }

    const draftKey = `edukids_draft_${this.exam.id}_${name.toLowerCase()}`;
    const savedDraft = localStorage.getItem(draftKey);
    if (savedDraft) {
      try {
        const parsed = JSON.parse(savedDraft);
        this.answers = Array.isArray(parsed) && parsed.length === qs.length ? parsed : new Array(qs.length).fill(null);
      } catch {
        this.answers = new Array(qs.length).fill(null);
      }
    } else {
      this.answers = new Array(qs.length).fill(null);
    }

    this.currentIndex = 0;
    this.startTime = Date.now();
    KidSound.click();

    if (this.exam.timeLimitMinutes > 0) {
      this.timeLeftSec = this.exam.timeLimitMinutes * 60;
      this.timerId = setInterval(() => {
        this.timeLeftSec--;
        const badge = document.getElementById('stu-timer-badge');
        if (badge) {
          const m = Math.floor(this.timeLeftSec / 60);
          const s = String(this.timeLeftSec % 60).padStart(2, '0');
          badge.textContent = `${m}:${s}`;
        }
        if (this.timeLeftSec <= 0) {
          clearInterval(this.timerId);
          this.submitHomework();
        }
      }, 1000);
    }

    this.renderQuestion();
  },

  saveDraft() {
    if (!this.exam || !this.studentInfo.name) return;
    const draftKey = `edukids_draft_${this.exam.id}_${this.studentInfo.name.toLowerCase()}`;
    localStorage.setItem(draftKey, JSON.stringify(this.answers));
  },

  selectMcq(realQIdx, optIdx) {
    KidSound.click();
    this.answers[realQIdx] = optIdx;
    this.saveDraft();
    this.renderQuestion();
  },

  selectTf(realQIdx, boolVal) {
    KidSound.click();
    this.answers[realQIdx] = boolVal;
    this.saveDraft();
    this.renderQuestion();
  },

  updateFill(realQIdx, val) {
    this.answers[realQIdx] = val;
    this.saveDraft();
    // Cập nhật số câu đã trả lời mà không re-render mất focus ô nhập
    const answered = this.answers.filter((a) => a !== null && a !== '').length;
    const badge = document.getElementById('stu-answered-count');
    if (badge) badge.textContent = `Đã làm: ${answered}/${this.answers.length}`;
  },

  toggleSound() {
    KidSound.enabled = !KidSound.enabled;
    this.renderQuestion();
  },

  renderQuestion() {
    const qs = this.exam.questions || [];
    const total = qs.length;
    const realQIdx = this.questionOrder[this.currentIndex];
    const q = qs[realQIdx];
    const currentAns = this.answers[realQIdx];
    const answered = this.answers.filter((a) => a !== null && a !== '').length;
    const pct = Math.round(((this.currentIndex + 1) / Math.max(1, total)) * 100);
    const labels = ['A', 'B', 'C', 'D'];
    const badgeColors = ['bg-rose-500', 'bg-sky-500', 'bg-amber-500', 'bg-emerald-500'];

    document.getElementById('student-content').innerHTML = `
      <div class="max-w-3xl mx-auto space-y-5 fade-in">
        <!-- Thanh thông tin học sinh -->
        <div class="bg-white rounded-2xl p-3.5 sm:p-4 shadow-sm border-2 border-indigo-100 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 font-black flex items-center justify-center">
              ${app.esc(this.studentInfo.name.slice(0, 1).toUpperCase())}
            </div>
            <div>
              <p class="font-black text-slate-800 text-sm sm:text-base leading-tight">${app.esc(this.studentInfo.name)}</p>
              <p class="text-xs font-bold text-sky-600">Lớp ${app.esc(this.studentInfo.className)}</p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            ${this.exam.timeLimitMinutes > 0 ? `
              <span class="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 font-black text-xs flex items-center gap-1">
                <i data-lucide="timer" class="w-3.5 h-3.5"></i>
                <span id="stu-timer-badge">${Math.floor(this.timeLeftSec / 60)}:${String(this.timeLeftSec % 60).padStart(2, '0')}</span>
              </span>` : ''}
            <span id="stu-answered-count" class="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-800 font-extrabold text-xs">
              Đã làm: ${answered}/${total}
            </span>
            <button onclick="StudentView.toggleSound()" title="Bật/tắt âm thanh" class="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer">
              <i data-lucide="${KidSound.enabled ? 'volume-2' : 'volume-x'}" class="w-4 h-4"></i>
            </button>
          </div>
        </div>

        <!-- Thanh tiến độ -->
        <div class="w-full h-4 bg-white rounded-full overflow-hidden border-2 border-indigo-100 p-0.5">
          <div class="h-full bg-gradient-to-r from-indigo-500 via-sky-500 to-emerald-400 rounded-full transition-all duration-300" style="width:${pct}%"></div>
        </div>

        <!-- Thẻ câu hỏi chính -->
        <div class="bg-white rounded-[2rem] p-6 sm:p-8 shadow-xl border-4 border-indigo-100">
          <div class="flex items-center justify-between gap-2 mb-4">
            <span class="inline-block px-4 py-1 rounded-full bg-indigo-100 text-indigo-700 font-black text-sm">
              Câu ${this.currentIndex + 1} / ${total}
            </span>
            <span class="text-xs font-extrabold text-slate-400">
              ${q.type === 'tf' ? 'Chọn Đúng hoặc Sai' : q.type === 'fill' ? 'Điền câu trả lời' : 'Chọn 1 đáp án đúng'}
            </span>
          </div>

          <h3 class="text-xl sm:text-2xl font-black text-slate-800 leading-relaxed mb-6">${app.esc(q.text)}</h3>

          ${q.type === 'tf' ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button type="button" onclick="StudentView.selectTf(${realQIdx}, true)" class="p-5 rounded-2xl border-4 font-black text-lg flex items-center justify-center gap-3 transition cursor-pointer ${
                currentAns === true
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-700 shadow-md -translate-y-0.5'
                  : 'border-slate-200 bg-slate-50 hover:border-emerald-300 text-slate-700'
              }">
                <i data-lucide="check-circle-2" class="w-7 h-7"></i> ĐÚNG
              </button>
              <button type="button" onclick="StudentView.selectTf(${realQIdx}, false)" class="p-5 rounded-2xl border-4 font-black text-lg flex items-center justify-center gap-3 transition cursor-pointer ${
                currentAns === false
                  ? 'border-rose-500 bg-rose-50 text-rose-700 shadow-md -translate-y-0.5'
                  : 'border-slate-200 bg-slate-50 hover:border-rose-300 text-slate-700'
              }">
                <i data-lucide="x-circle" class="w-7 h-7"></i> SAI
              </button>
            </div>` : q.type === 'fill' ? `
            <div class="p-5 rounded-2xl bg-sky-50/70 border-2 border-sky-200">
              <label class="block text-sm font-extrabold text-sky-900 mb-2">Con hãy gõ đáp án của mình vào ô dưới đây:</label>
              <input value="${app.esc(currentAns || '')}" oninput="StudentView.updateFill(${realQIdx}, this.value)" placeholder="Nhập câu trả lời..." class="w-full px-5 py-4 rounded-2xl border-3 border-indigo-300 bg-white text-xl font-black text-indigo-900 focus:outline-none focus:border-indigo-600">
            </div>` : `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              ${(q.options || []).map((opt, idx) => {
                const selected = currentAns === idx;
                return `
                  <button type="button" onclick="StudentView.selectMcq(${realQIdx}, ${idx})" class="text-left p-4 rounded-2xl border-4 flex items-center gap-3.5 transition cursor-pointer min-h-[68px] ${
                    selected
                      ? 'border-indigo-500 bg-indigo-50 shadow-md -translate-y-0.5'
                      : 'border-slate-200 bg-slate-50/80 hover:border-sky-300 hover:bg-white'
                  }">
                    <span class="w-11 h-11 rounded-xl ${badgeColors[idx % 4]} text-white font-black text-lg flex items-center justify-center shrink-0 shadow-sm">${labels[idx]}</span>
                    <span class="font-extrabold text-slate-800 text-base sm:text-lg leading-snug">${app.esc(opt)}</span>
                  </button>`;
              }).join('')}
            </div>`}
        </div>

        <!-- Điều hướng câu -->
        <div class="flex items-center justify-between gap-3">
          <button ${this.currentIndex === 0 ? 'disabled' : ''} onclick="KidSound.click(); StudentView.currentIndex--; StudentView.renderQuestion()" class="px-5 py-3.5 rounded-2xl bg-white border-2 border-slate-200 border-b-4 font-extrabold text-slate-700 disabled:opacity-40 cursor-pointer flex items-center gap-1.5">
            <i data-lucide="arrow-left" class="w-4 h-4"></i> Câu trước
          </button>
          ${this.currentIndex < total - 1
            ? `<button onclick="KidSound.click(); StudentView.currentIndex++; StudentView.renderQuestion()" class="px-6 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black border-b-4 border-indigo-800 shadow-md cursor-pointer flex items-center gap-1.5">
                Câu tiếp <i data-lucide="arrow-right" class="w-4 h-4"></i>
              </button>`
            : `<button onclick="StudentView.confirmSubmit()" class="px-7 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-black border-b-4 border-emerald-700 shadow-lg cursor-pointer flex items-center gap-2">
                <i data-lucide="check-circle" class="w-5 h-5"></i> Nộp bài cho cô
              </button>`}
        </div>

        <!-- Bảng chuyển nhanh câu hỏi -->
        <div class="bg-white rounded-2xl p-4 border-2 border-indigo-100">
          <p class="text-xs font-extrabold text-slate-500 mb-2.5">Chọn nhanh câu hỏi (xanh lá = đã trả lời):</p>
          <div class="flex flex-wrap gap-2">
            ${this.questionOrder.map((qIdx, dispIdx) => {
              const ans = this.answers[qIdx];
              const isDone = ans !== null && ans !== '';
              const isCur = dispIdx === this.currentIndex;
              return `
                <button onclick="KidSound.click(); StudentView.currentIndex=${dispIdx}; StudentView.renderQuestion()" class="w-10 h-10 rounded-xl font-black text-sm cursor-pointer transition ${
                  isCur ? 'bg-indigo-600 text-white ring-4 ring-indigo-200' :
                  isDone ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }">${dispIdx + 1}</button>`;
            }).join('')}
          </div>
        </div>
      </div>`;
    lucide.createIcons();
  },

  confirmSubmit() {
    const unanswered = this.answers.filter((a) => a === null || a === '').length;
    const msg = unanswered > 0
      ? `Con còn ${unanswered} câu chưa trả lời. Con vẫn muốn nộp bài chứ?`
      : 'Con đã trả lời xong tất cả câu hỏi rồi! Con nộp bài cho cô nhé?';
    app.confirmAction('Nộp bài tập', msg, () => this.submitHomework());
  },

  async submitHomework() {
    clearInterval(this.timerId);
    const qs = this.exam.questions || [];
    let correct = 0;
    qs.forEach((q, i) => {
      if (ExcelTools.isAnswerCorrect(q, this.answers[i])) correct++;
    });
    const total = qs.length || 1;
    const score = Math.round((correct / total) * 100) / 10;
    const percent = Math.round((correct / total) * 100);
    const durationSec = Math.max(1, Math.round((Date.now() - this.startTime) / 1000));
    const isLate = !!(this.exam.dueDate && Date.now() > new Date(this.exam.dueDate).getTime());

    const submission = {
      id: 'sub-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      teacherId: this.exam.teacherId || (app.user ? app.user.uid : ''),
      examId: this.exam.id,
      examTitle: this.exam.title,
      studentId: this.studentInfo.id || '',
      studentName: this.studentInfo.name,
      studentClass: this.studentInfo.className,
      correctCount: correct,
      totalQuestions: qs.length,
      score,
      percent,
      durationSec,
      status: isLate ? 'LATE' : 'COMPLETED',
      teacherSticker: '',
      teacherNote: '',
      answers: this.answers,
      submittedAt: Date.now(),
      updatedAt: Date.now()
    };

    app.showLoader('Đang chấm điểm & gửi kết quả cho cô giáo...', 65);
    const syncRes = await SheetSync.submitStudentHomework(submission, this.customApiUrl);
    app.hideLoader();

    const draftKey = `edukids_draft_${this.exam.id}_${this.studentInfo.name.toLowerCase()}`;
    localStorage.removeItem(draftKey);
    if (app.user) await app.loadTeacherData();

    KidSound.celebrate();
    this.renderResult(correct, qs.length, score, percent, durationSec, syncRes);
  },

  renderResult(correct, total, score, percent, durationSec, syncRes) {
    const labels = ['A', 'B', 'C', 'D'];
    const stars = percent >= 85 ? 3 : percent >= 50 ? 2 : 1;
    const praise = percent >= 90
      ? 'Xuất sắc quá con ơi! Cô khen con rất chăm chỉ!'
      : percent >= 70
        ? 'Con làm tốt lắm! Cố gắng thêm chút nữa để đạt 10 điểm nhé!'
        : 'Con đã hoàn thành bài rồi! Xem lại đáp án bên dưới để nhớ bài hơn nha!';

    document.getElementById('student-content').innerHTML = `
      <div class="max-w-3xl mx-auto space-y-6 fade-in relative">
        <div class="bg-white rounded-[2rem] shadow-xl border-4 border-amber-200 p-6 sm:p-8 text-center overflow-hidden relative">
          <div class="flex justify-center gap-2 mb-3">
            ${[1, 2, 3].map((n) => `
              <div class="w-12 h-12 rounded-2xl flex items-center justify-center ${n <= stars ? 'bg-amber-400 text-white shadow-md scale-110' : 'bg-slate-100 text-slate-300'} transition">
                <i data-lucide="star" class="w-7 h-7 ${n <= stars ? 'fill-current' : ''}"></i>
              </div>`).join('')}
          </div>

          <h2 class="text-2xl sm:text-3xl font-black text-indigo-950 font-kid-display mb-1">Chúc mừng con đã hoàn thành bài!</h2>
          <p class="text-slate-600 font-bold mb-5">${app.esc(this.studentInfo.name)} • Lớp ${app.esc(this.studentInfo.className)} • ${durationSec} giây</p>

          <div class="inline-flex items-center gap-6 bg-gradient-to-r from-indigo-50 to-sky-50 border-2 border-indigo-200 px-8 py-4 rounded-3xl mb-5">
            <div>
              <p class="text-xs font-extrabold text-slate-500">SỐ CÂU ĐÚNG</p>
              <p class="text-3xl font-black text-emerald-600">${correct}/${total}</p>
            </div>
            <div class="w-px h-10 bg-indigo-200"></div>
            <div>
              <p class="text-xs font-extrabold text-slate-500">ĐIỂM SỐ</p>
              <p class="text-3xl font-black text-indigo-600">${score}/10</p>
            </div>
          </div>

          <p class="text-base font-extrabold text-indigo-900 mb-4">${praise}</p>

          <div class="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-extrabold mb-6 ${
            syncRes.syncedToSheet ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-800'
          }">
            <i data-lucide="check-circle-2" class="w-4 h-4"></i>
            ${syncRes.syncedToSheet
              ? 'Đã đồng bộ bài làm trực tiếp lên Google Sheet của cô giáo!'
              : 'Đã lưu kết quả bài làm an toàn!'}
          </div>

          <div class="flex flex-wrap justify-center gap-3">
            <button onclick="StudentView.renderWelcome()" class="px-6 py-3 rounded-2xl bg-amber-400 hover:bg-amber-500 text-slate-900 font-black border-b-4 border-amber-600 shadow cursor-pointer">
              Làm lại để luyện tập
            </button>
            <button onclick="StudentView.openPortal()" class="px-6 py-3 rounded-2xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-black cursor-pointer">
              Xem bài tập khác
            </button>
          </div>
        </div>

        ${this.exam.showAnswersAfterSubmit !== false ? `
          <div class="bg-white rounded-[2rem] p-6 shadow-lg border-2 border-slate-200 space-y-3.5">
            <h3 class="font-black text-lg text-slate-800 flex items-center gap-2">
              <i data-lucide="book-open-check" class="w-5 h-5 text-indigo-600"></i> Xem lại đáp án & Giải thích
            </h3>
            ${(this.exam.questions || []).map((q, i) => {
              const stuAns = this.answers[i];
              const ok = ExcelTools.isAnswerCorrect(q, stuAns);
              let stuText = 'Chưa trả lời';
              let rightText = '';
              if (q.type === 'tf') {
                if (stuAns !== null && stuAns !== '') stuText = stuAns ? 'ĐÚNG' : 'SAI';
                rightText = q.correctBool ? 'ĐÚNG' : 'SAI';
              } else if (q.type === 'fill') {
                if (stuAns) stuText = String(stuAns);
                rightText = String(q.acceptedAnswers || '').split('|')[0];
              } else {
                if (stuAns !== null && stuAns !== undefined && q.options[stuAns] !== undefined) {
                  stuText = `${labels[stuAns]}. ${q.options[stuAns]}`;
                }
                rightText = `${labels[q.correctIndex]}. ${q.options[q.correctIndex] || ''}`;
              }
              return `
                <div class="p-4 rounded-2xl border-2 ${ok ? 'border-emerald-200 bg-emerald-50/40' : 'border-rose-200 bg-rose-50/40'}">
                  <div class="flex items-start justify-between gap-2 mb-1">
                    <p class="font-extrabold text-slate-800">Câu ${i + 1}: ${app.esc(q.text)}</p>
                    <span class="px-2.5 py-0.5 rounded-full text-xs font-black shrink-0 ${ok ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'}">${ok ? 'Đúng' : 'Chưa đúng'}</span>
                  </div>
                  <p class="text-sm font-bold ${ok ? 'text-emerald-700' : 'text-rose-600'}">Con chọn: ${app.esc(stuText)}</p>
                  ${!ok ? `<p class="text-sm font-extrabold text-emerald-700 mt-0.5">Đáp án đúng: ${app.esc(rightText)}</p>` : ''}
                  ${q.explanation ? `<p class="text-xs text-slate-600 mt-1.5 bg-white/70 p-2 rounded-xl">💡 ${app.esc(q.explanation)}</p>` : ''}
                </div>`;
            }).join('')}
          </div>` : ''}
      </div>`;
    lucide.createIcons();
  }
};
