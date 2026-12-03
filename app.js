/**
 * app.js
 * Bộ điều phối chính của ứng dụng Giao Bài Tập Online Tiểu Học
 */

const app = {
  user: null,
  currentTab: 'dashboard',
  isStudentMode: false,

  teachers: [],
  classes: [],
  students: [],
  assignments: [],
  submissions: [],

  selectedClassId: 'ALL',
  studentSearchQuery: '',
  assignmentFilterStatus: 'ALL',
  assignmentFilterClass: 'ALL',
  selectedProgressExamId: '',
  progressViewMode: 'by-exam',
  progressStatusFilter: 'ALL',
  selectedMatrixClassId: '',
  selectedReportExamId: '',
  reportScoreMode: 'best',

  draftAssignment: null,
  charts: {},

  async init() {
    await LocalDB.open();

    // Lắng nghe trạng thái đồng bộ Google Sheets
    SheetSync.onStatusChange = (status, detail) => this.updateSyncIndicator(status, detail);
    SheetSync.onDataUpdated = async () => {
      if (this.user && !this.isStudentMode) {
        await this.loadTeacherData();
        if (!this.user) return;
        this.updateUserHeaderInfo();
        this.renderSidebar();
        this.updateSyncIndicator(SheetSync.getApiUrl() ? SheetSync.status : 'offline');
        this.renderCurrentTab();
      }
    };
    window.addEventListener('online', () => {
      if (this.user && SheetSync.getApiUrl()) SheetSync.syncNow(this.user.uid, { silent: true });
    });
    window.addEventListener('offline', () => this.updateSyncIndicator('offline'));

    // Kiểm tra đường dẫn Học sinh: #d=..., #share=... hoặc ?b=... / ?examId=...
    const hash = window.location.hash || '';
    if (hash.startsWith('#d=') || hash.startsWith('#share=')) {
      StudentView.openFromStandaloneShare(hash);
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const examId = params.get('b') || params.get('examId');
    const apiParam = params.get('s')
      ? LinkCodec.expandScriptId(params.get('s'))
      : (params.get('api') || '');
    if (examId) {
      await StudentView.openFromLink(examId, apiParam);
      return;
    }

    // Kiểm tra phiên giáo viên đã đăng nhập
    const savedUid = localStorage.getItem('edukids_session_uid');
    if (savedUid) {
      const found = this.getAccounts().find((a) => (a.uid || a.id) === savedUid);
      if (found && found.status !== 'Đã khóa') {
        this.user = found;
        await this.loadTeacherData();
        if (!this.user) return;
        this.showTeacherShell();
        SheetSync.startAutoSync(() => this.user?.uid);
        if (SheetSync.getApiUrl() && navigator.onLine) {
          SheetSync.syncNow(this.user.uid, { silent: true });
        }
        return;
      }
      if (found && found.status === 'Đã khóa') {
        localStorage.removeItem('edukids_session_uid');
      }
    }

    this.showAuthView();
  },

  // =========================================================================
  // AUTH & DEMO DATA
  // =========================================================================
  isAdmin(user = this.user) {
    return (user?.role || '').trim().toLowerCase() === 'quản trị viên';
  },

  requireAdmin(actionDesc = 'thực hiện thao tác này') {
    if (this.isAdmin()) return true;
    this.showToast(`Chỉ Quản trị viên mới có quyền ${actionDesc}.`, 'error');
    return false;
  },

  updateUserHeaderInfo() {
    if (!this.user) return;
    const nameEl = document.getElementById('sidebar-teacher-name');
    const emailEl = document.getElementById('sidebar-teacher-email');
    const roleEl = document.getElementById('sidebar-teacher-role');
    const mobileEl = document.getElementById('mobile-teacher-name');
    const avatarEl = document.getElementById('sidebar-avatar');
    if (nameEl) nameEl.textContent = this.user.name;
    if (emailEl) emailEl.textContent = this.user.email;
    if (roleEl) roleEl.textContent = this.user.role || 'Giáo viên';
    if (mobileEl) mobileEl.textContent = this.user.name;
    if (avatarEl) avatarEl.textContent = (this.user.name || 'GV').trim().slice(0, 2).toUpperCase();
  },

  getAccounts() {
    try { return JSON.parse(localStorage.getItem('edukids_accounts') || '[]'); }
    catch { return []; }
  },
  saveAccounts(list) {
    localStorage.setItem('edukids_accounts', JSON.stringify(list));
  },

  async syncLocalTeacherRecord(acc) {
    const now = Date.now();
    const record = {
      id: acc.uid || acc.id,
      uid: acc.uid || acc.id,
      name: acc.name,
      email: acc.email,
      password: acc.password || acc.passwordHash || '',
      passwordHash: acc.passwordHash || acc.password || '',
      school: acc.school || '',
      phone: acc.phone || '',
      role: acc.role || 'Giáo viên',
      status: acc.status || 'Đang hoạt động',
      lastLoginAt: now,
      createdAt: acc.createdAt || now,
      updatedAt: now
    };
    const accounts = this.getAccounts();
    const idx = accounts.findIndex((a) => a.uid === record.uid || a.email === record.email);
    if (idx >= 0) accounts[idx] = { ...accounts[idx], ...record };
    else accounts.push(record);
    this.saveAccounts(accounts);
    await LocalDB.put('teachers', record);
    await SheetSync.queueMutation('teachers', 'upsert', record);
    return record;
  },

  async quickDemoLogin() {
    let accounts = this.getAccounts();
    let demo = accounts.find((a) => a.email === 'colan.tieuhoc@demo.edu.vn');
    let isBrandNew = false;
    if (!demo) {
      isBrandNew = true;
      demo = {
        uid: 'gv-demo-01',
        name: 'Cô Nguyễn Thị Lan',
        email: 'colan.tieuhoc@demo.edu.vn',
        password: btoa('123456'),
        passwordHash: btoa('123456'),
        school: 'Trường Tiểu học Bình Minh',
        phone: '0912345678',
        role: 'Giáo viên chủ nhiệm',
        status: 'Đang hoạt động',
        createdAt: Date.now()
      };
    }
    this.user = await this.syncLocalTeacherRecord(demo);
    localStorage.setItem('edukids_session_uid', this.user.uid);
    await this.loadTeacherData();
    if (isBrandNew || (this.classes.length === 0 && this.assignments.length === 0)) {
      await this.seedSampleData(false);
    }
    this.showTeacherShell();
    SheetSync.startAutoSync(() => this.user?.uid);
    this.showToast('Chào mừng Cô Nguyễn Thị Lan! Hệ thống đã sẵn sàng với dữ liệu mẫu.', 'success');
  },

  switchAuthMode(mode) {
    const isLogin = mode === 'login';
    document.getElementById('form-login').classList.toggle('hidden', !isLogin);
    document.getElementById('form-register').classList.toggle('hidden', isLogin);
    document.getElementById('auth-tab-login').className = isLogin
      ? 'py-2 rounded-xl text-sm font-bold bg-white text-indigo-600 shadow-sm transition cursor-pointer'
      : 'py-2 rounded-xl text-sm font-bold text-slate-600 hover:text-slate-800 transition cursor-pointer';
    document.getElementById('auth-tab-register').className = !isLogin
      ? 'py-2 rounded-xl text-sm font-bold bg-white text-indigo-600 shadow-sm transition cursor-pointer'
      : 'py-2 rounded-xl text-sm font-bold text-slate-600 hover:text-slate-800 transition cursor-pointer';
  },

  async handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim().toLowerCase();
    const password = document.getElementById('login-password').value;
    const pwdHash = btoa(password);
    const localFound = this.getAccounts().find(
      (a) => (a.email || '').toLowerCase() === email && (a.password === pwdHash || a.passwordHash === pwdHash)
    );
    let found = localFound;

    // Nếu đã kết nối Google Sheet và đang online, kiểm tra bản ghi mới nhất trên Sheet GIAOVIEN
    if (SheetSync.getApiUrl() && navigator.onLine) {
      const queue = await LocalDB.getAll('sync_queue');
      const hasPendingLocal = queue.some(
        (q) => q.storeName === 'teachers' && q.op === 'upsert' && (q.payload?.email || '').toLowerCase() === email
      );
      if (!hasPendingLocal) {
        this.showLoader('Đang kiểm tra tài khoản trên Google Sheet GIAOVIEN...');
        try {
          found = await SheetSync.loginTeacherOnline(email, pwdHash);
        } catch (err) {
          this.hideLoader();
          if (err.isApiError) {
            return this.showToast(err.message, 'error');
          }
          // Lỗi mạng tạm thời -> fallback dùng tài khoản cục bộ nếu có
          found = localFound;
        }
        this.hideLoader();
      }
    }

    if (!found) {
      return this.showToast('Email hoặc mật khẩu chưa đúng. Bạn có thể bấm "Đăng ký mới" hoặc "Dùng thử nhanh".', 'error');
    }
    if (found.status === 'Đã khóa') {
      return this.showToast('Tài khoản giáo viên này hiện đang bị khóa.', 'error');
    }

    this.user = await this.syncLocalTeacherRecord(found);
    localStorage.setItem('edukids_session_uid', this.user.uid);
    await this.loadTeacherData();
    if (!this.user) return;
    this.showTeacherShell();
    SheetSync.startAutoSync(() => this.user?.uid);
    if (SheetSync.getApiUrl()) SheetSync.syncNow(this.user.uid, { silent: true });
    this.showToast('Đăng nhập thành công!', 'success');
  },

  async handleRegister(e) {
    e.preventDefault();
    const name = document.getElementById('reg-name').value.trim();
    const email = document.getElementById('reg-email').value.trim().toLowerCase();
    const password = document.getElementById('reg-password').value;
    const accounts = this.getAccounts();
    if (accounts.some((a) => a.email.toLowerCase() === email)) {
      return this.showToast('Email này đã được đăng ký!', 'error');
    }
    const now = Date.now();
    const newAcc = {
      id: 'gv-' + now,
      uid: 'gv-' + now,
      name,
      email,
      password: btoa(password),
      passwordHash: btoa(password),
      school: '',
      phone: '',
      role: 'Giáo viên',
      status: 'Đang hoạt động',
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now
    };
    this.user = await this.syncLocalTeacherRecord(newAcc);
    localStorage.setItem('edukids_session_uid', this.user.uid);
    await this.loadTeacherData();
    this.showTeacherShell();
    SheetSync.startAutoSync(() => this.user?.uid);
    this.showToast('Tạo tài khoản giáo viên thành công (đã lưu vào bảng GIAOVIEN)!', 'success');
  },

  handleLogout(showNotice = true) {
    SheetSync.stopAutoSync();
    localStorage.removeItem('edukids_session_uid');
    this.user = null;
    this.teachers = [];
    this.currentTab = 'dashboard';
    this.showAuthView();
    if (showNotice) this.showToast('Đã đăng xuất an toàn.', 'info');
  },

  async seedSampleData(showNotice = true) {
    if (!this.user) return;
    const uid = this.user.uid;
    const now = Date.now();
    const cls1 = { id: 'cls-demo-3a1', teacherId: uid, name: '3A1', grade: 3, schoolYear: '2026 - 2027', teacherName: this.user.name, note: 'Lớp chủ nhiệm', createdAt: now, updatedAt: now };
    const cls2 = { id: 'cls-demo-3a2', teacherId: uid, name: '3A2', grade: 3, schoolYear: '2026 - 2027', teacherName: this.user.name, note: '', createdAt: now, updatedAt: now };
    await LocalDB.putMany('classes', [cls1, cls2]);

    const names3A1 = ['Nguyễn Minh Anh', 'Trần Gia Bảo', 'Lê Ngọc Hân', 'Phạm Đức Khang', 'Hoàng Thảo Vy', 'Vũ Tuấn Kiệt'];
    const stuList = names3A1.map((n, i) => ({
      id: `stu-demo-3a1-${i + 1}`,
      teacherId: uid,
      studentCode: `3A1-0${i + 1}`,
      name: n,
      classId: cls1.id,
      className: '3A1',
      parentPhone: `091234567${i}`,
      note: '',
      createdAt: now,
      updatedAt: now
    }));
    await LocalDB.putMany('students', stuList);

    const sampleAsg = {
      id: 'BT3T12',
      teacherId: uid,
      title: 'Phiếu ôn tập Toán Lớp 3 - Tuần 12 (Phép nhân & Đơn vị đo)',
      subject: 'Toán',
      grade: 3,
      classIds: [cls1.id],
      classNames: ['3A1'],
      dueDate: '',
      timeLimitMinutes: 15,
      maxAttempts: 0,
      shuffleQuestions: false,
      showAnswersAfterSubmit: true,
      status: 'PUBLISHED',
      isOpen: true,
      questions: SmartHomeworkHelper.generateQuickQuestions('Toán', 3, 5),
      createdAt: now - 3600000,
      updatedAt: now - 3600000
    };
    const sampleTv = {
      id: 'BT3V12',
      teacherId: uid,
      title: 'Bài tập Tiếng Việt Lớp 3 - Chính tả & Từ ngữ',
      subject: 'Tiếng Việt',
      grade: 3,
      classIds: [cls1.id, cls2.id],
      classNames: ['3A1', '3A2'],
      dueDate: '',
      timeLimitMinutes: 0,
      maxAttempts: 0,
      shuffleQuestions: false,
      showAnswersAfterSubmit: true,
      status: 'PUBLISHED',
      isOpen: true,
      questions: SmartHomeworkHelper.generateQuickQuestions('Tiếng Việt', 3, 5),
      createdAt: now - 1800000,
      updatedAt: now - 1800000
    };
    await LocalDB.putMany('assignments', [sampleAsg, sampleTv]);

    // Tạo 4 bài nộp mẫu để biểu đồ & báo cáo sống động ngay
    const qs = sampleAsg.questions;
    const makeAns = (okCount) => qs.map((q, idx) => {
      if (idx < okCount) {
        if (q.type === 'tf') return q.correctBool;
        if (q.type === 'fill') return String(q.acceptedAnswers).split('|')[0];
        return q.correctIndex;
      }
      if (q.type === 'tf') return !q.correctBool;
      if (q.type === 'fill') return '0';
      return (q.correctIndex + 1) % 4;
    });

    const sampleSubs = [
      { id: 'sub-demo-1', teacherId: uid, examId: sampleAsg.id, examTitle: sampleAsg.title, studentId: stuList[0].id, studentName: stuList[0].name, studentClass: '3A1', correctCount: 5, totalQuestions: 5, score: 10, percent: 100, durationSec: 112, status: 'COMPLETED', teacherSticker: '🌟 Xuất sắc', teacherNote: 'Con tính rất cẩn thận!', answers: makeAns(5), submittedAt: now - 1200000, updatedAt: now - 1200000 },
      { id: 'sub-demo-2', teacherId: uid, examId: sampleAsg.id, examTitle: sampleAsg.title, studentId: stuList[1].id, studentName: stuList[1].name, studentClass: '3A1', correctCount: 4, totalQuestions: 5, score: 8, percent: 80, durationSec: 145, status: 'COMPLETED', teacherSticker: '👏 Làm tốt', teacherNote: '', answers: makeAns(4), submittedAt: now - 900000, updatedAt: now - 900000 },
      { id: 'sub-demo-3', teacherId: uid, examId: sampleAsg.id, examTitle: sampleAsg.title, studentId: stuList[2].id, studentName: stuList[2].name, studentClass: '3A1', correctCount: 4, totalQuestions: 5, score: 8, percent: 80, durationSec: 160, status: 'COMPLETED', teacherSticker: '', teacherNote: '', answers: makeAns(4), submittedAt: now - 600000, updatedAt: now - 600000 },
      { id: 'sub-demo-4', teacherId: uid, examId: sampleAsg.id, examTitle: sampleAsg.title, studentId: stuList[3].id, studentName: stuList[3].name, studentClass: '3A1', correctCount: 2, totalQuestions: 5, score: 4, percent: 40, durationSec: 95, status: 'COMPLETED', teacherSticker: '💪 Cần cố gắng', teacherNote: 'Con xem lại bảng nhân nhé', answers: makeAns(2), submittedAt: now - 300000, updatedAt: now - 300000 }
    ];
    await LocalDB.putMany('submissions', sampleSubs);

    await this.loadTeacherData();
    if (showNotice) {
      this.renderCurrentTab();
      this.showToast('Đã nạp dữ liệu mẫu Lớp 3A1, 3A2, bài tập & báo cáo!', 'success');
    }
  },

  async loadTeacherData() {
    if (!this.user) return;
    const uid = this.user.uid;
    const [teachers, classes, students, assignments, submissions] = await Promise.all([
      LocalDB.getAll('teachers'),
      LocalDB.getAll('classes'),
      LocalDB.getAll('students'),
      LocalDB.getAll('assignments'),
      LocalDB.getAll('submissions')
    ]);

    // Hợp nhất tài khoản giáo viên giữa LocalDB (Sheet GIAOVIEN) và localStorage
    const accMap = new Map();
    this.getAccounts().forEach((a) => accMap.set(a.uid || a.id, { ...a, id: a.id || a.uid, uid: a.uid || a.id }));
    teachers.forEach((t) => {
      const tid = t.id || t.uid;
      accMap.set(tid, { ...(accMap.get(tid) || {}), ...t, id: tid, uid: tid });
    });
    const mergedTeachers = Array.from(accMap.values()).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    this.saveAccounts(mergedTeachers);

    const currentRecord = mergedTeachers.find((t) => (t.id || t.uid) === uid);
    if (!currentRecord) {
      this.handleLogout(false);
      this.showToast('Tài khoản của bạn đã bị quản trị viên xóa khỏi hệ thống.', 'error');
      return;
    }
    if (currentRecord.status === 'Đã khóa') {
      this.handleLogout(false);
      this.showToast('Tài khoản giáo viên này hiện đang bị khóa.', 'error');
      return;
    }
    this.user = currentRecord;
    this.teachers = this.isAdmin() ? mergedTeachers : [];
    if (this.currentTab === 'sync' && !this.isAdmin()) {
      this.currentTab = 'dashboard';
    }

    this.classes = classes.filter((x) => x.teacherId === uid).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    this.students = students.filter((x) => x.teacherId === uid).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    this.assignments = assignments.filter((x) => x.teacherId === uid).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    this.submissions = submissions.filter((x) => x.teacherId === uid).sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
  },

  // =========================================================================
  // SHELL & NAVIGATION
  // =========================================================================
  showAuthView() {
    document.getElementById('view-teacher-shell').classList.add('hidden');
    document.getElementById('view-student-shell').classList.add('hidden');
    document.getElementById('view-auth').classList.remove('hidden');
    lucide.createIcons();
  },

  showTeacherShell() {
    this.isStudentMode = false;
    if (this.currentTab === 'sync' && !this.isAdmin()) {
      this.currentTab = 'dashboard';
    }
    document.getElementById('view-auth').classList.add('hidden');
    document.getElementById('view-student-shell').classList.add('hidden');
    document.getElementById('view-teacher-shell').classList.remove('hidden');

    this.updateUserHeaderInfo();

    this.updateSyncIndicator(SheetSync.getApiUrl() ? SheetSync.status : 'offline');
    this.renderSidebar();
    this.renderCurrentTab();
  },

  showStudentShell(showBackBtn = false) {
    this.isStudentMode = true;
    document.getElementById('view-auth').classList.add('hidden');
    document.getElementById('view-teacher-shell').classList.add('hidden');
    document.getElementById('view-student-shell').classList.remove('hidden');
    document.getElementById('student-back-teacher-btn').classList.toggle('hidden', !showBackBtn);
  },

  async exitStudentMode() {
    clearInterval(StudentView.timerId);
    this.isStudentMode = false;
    await this.loadTeacherData();
    this.showTeacherShell();
  },

  renderSidebar() {
    const visibleNav = TEACHER_NAV.filter((item) => !item.adminOnly || this.isAdmin());
    document.getElementById('sidebar-nav').innerHTML = visibleNav.map((item) => {
      const active = this.currentTab === item.id;
      return `
        <button onclick="app.navigate('${item.id}')" class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-bold transition cursor-pointer ${
          active ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
        }">
          <i data-lucide="${item.icon}" class="w-4 h-4 shrink-0"></i>
          <span class="truncate">${item.label}</span>
        </button>`;
    }).join('');
    lucide.createIcons();
  },

  toggleMobileSidebar() {
    document.getElementById('teacher-sidebar').classList.toggle('-translate-x-full');
    document.getElementById('sidebar-overlay').classList.toggle('hidden');
  },

  navigate(tabId) {
    if (tabId === 'sync' && !this.isAdmin()) {
      this.showToast('Chỉ Quản trị viên mới có quyền truy cập Database Google Sheet.', 'error');
      if (this.currentTab === 'sync') this.currentTab = 'dashboard';
      this.renderSidebar();
      this.renderCurrentTab();
      return;
    }
    this.currentTab = tabId;
    this.renderSidebar();
    this.renderCurrentTab();
    document.getElementById('teacher-sidebar').classList.add('-translate-x-full');
    document.getElementById('sidebar-overlay').classList.add('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  destroyCharts() {
    Object.values(this.charts).forEach((ch) => { try { ch.destroy(); } catch (_) {} });
    this.charts = {};
  },

  renderCurrentTab() {
    if (this.isStudentMode || !this.user) return;
    if (this.currentTab === 'sync' && !this.isAdmin()) {
      this.currentTab = 'dashboard';
      this.renderSidebar();
    }
    this.destroyCharts();
    const el = document.getElementById('teacher-content');
    switch (this.currentTab) {
      case 'dashboard': TeacherViews.renderDashboard(this, el); break;
      case 'classes': TeacherViews.renderClasses(this, el); break;
      case 'builder': TeacherViews.renderBuilder(this, el); break;
      case 'assignments': TeacherViews.renderAssignments(this, el); break;
      case 'progress': TeacherViews.renderProgress(this, el); break;
      case 'reports': TeacherViews.renderReports(this, el); break;
      case 'sync': TeacherViews.renderSyncSettings(this, el); break;
    }
    lucide.createIcons();
  },

  handleSyncPillClick() {
    if (!this.isAdmin()) return;
    this.navigate('sync');
  },

  updateSyncIndicator(status) {
    const pill = document.getElementById('sync-status-pill');
    if (!pill) return;
    const isAdmin = this.isAdmin();
    pill.disabled = !isAdmin;
    const cursorCls = isAdmin ? 'cursor-pointer hover:opacity-90' : 'cursor-default';
    const hasUrl = !!SheetSync.getApiUrl();
    if (!hasUrl) {
      pill.className = `px-3 py-1.5 rounded-full text-xs font-bold bg-slate-100 text-slate-600 flex items-center gap-1.5 ${cursorCls}`;
      pill.innerHTML = `<span class="w-2 h-2 rounded-full bg-slate-400"></span> ${isAdmin ? 'Lưu cục bộ (Chưa nối Sheet)' : 'Lưu cục bộ'}`;
      return;
    }
    const map = {
      synced: { cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200', dot: 'bg-emerald-500', text: 'Đã đồng bộ Google Sheet' },
      syncing: { cls: 'bg-sky-50 text-sky-700 border border-sky-200', dot: 'bg-sky-500 animate-ping', text: 'Đang đồng bộ...' },
      pending: { cls: 'bg-amber-50 text-amber-800 border border-amber-200', dot: 'bg-amber-500', text: 'Đang chờ đồng bộ...' },
      error: { cls: 'bg-rose-50 text-rose-700 border border-rose-200', dot: 'bg-rose-500', text: 'Lỗi đồng bộ Sheet' },
      offline: { cls: 'bg-slate-100 text-slate-600', dot: 'bg-slate-400', text: 'Đang ngoại tuyến' }
    };
    const cfg = map[status] || map.synced;
    pill.className = `px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-2 transition ${cursorCls} ${cfg.cls}`;
    pill.innerHTML = `<span class="w-2 h-2 rounded-full ${cfg.dot}"></span> ${cfg.text}`;
  },

  // =========================================================================
  // HELPER COMPUTATIONS
  // =========================================================================
  isAssignmentForClass(asg, cls) {
    if (!asg.classIds?.length && !asg.classNames?.length) return true;
    return (asg.classIds || []).includes(cls.id) || (asg.classNames || []).includes(cls.name);
  },

  getRosterForAssignment(asg) {
    if (!asg) return [];
    const targetNames = (asg.classNames || []).map((n) => n.toUpperCase());
    if (targetNames.length === 0) return this.students;
    return this.students.filter((s) => targetNames.includes((s.className || '').toUpperCase()));
  },

  getAssignmentCompletionStats(asg) {
    const roster = this.getRosterForAssignment(asg);
    const subs = this.submissions.filter((s) => s.examId === asg.id);
    const uniqueDone = new Set(subs.map((s) => `${s.studentName.trim().toLowerCase()}|${(s.studentClass || '').trim().toUpperCase()}`)).size;
    const total = Math.max(roster.length, uniqueDone);
    const percent = total > 0 ? Math.round((uniqueDone / total) * 100) : 0;
    return { done: uniqueDone, total, percent, attempts: subs.length };
  },

  buildStudentProgressRows(exam) {
    const roster = this.getRosterForAssignment(exam);
    const examSubs = this.submissions.filter((s) => s.examId === exam.id);
    const subByStu = new Map();
    examSubs.forEach((s) => {
      const k = `${s.studentName.trim().toLowerCase()}|${(s.studentClass || '').trim().toUpperCase()}`;
      if (!subByStu.has(k)) subByStu.set(k, []);
      subByStu.get(k).push(s);
    });

    const rows = [];
    const seen = new Set();

    roster.forEach((st) => {
      const k = `${st.name.trim().toLowerCase()}|${(st.className || '').trim().toUpperCase()}`;
      seen.add(k);
      const attempts = (subByStu.get(k) || []).sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
      const latest = attempts[0] || null;
      const bestScore = attempts.length ? Math.max(...attempts.map((a) => Number(a.score || 0))) : null;
      const status = !latest ? 'NOT_STARTED' : (latest.status === 'LATE' ? 'LATE' : 'COMPLETED');
      rows.push({ name: st.name, className: st.className, inRoster: true, attempts, latest, bestScore, status });
    });

    // Học sinh tự nhập tên làm bài ngoài danh sách lớp
    subByStu.forEach((attempts, k) => {
      if (seen.has(k)) return;
      attempts.sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
      const latest = attempts[0];
      const bestScore = Math.max(...attempts.map((a) => Number(a.score || 0)));
      rows.push({
        name: latest.studentName,
        className: latest.studentClass,
        inRoster: false,
        attempts,
        latest,
        bestScore,
        status: latest.status === 'LATE' ? 'LATE' : 'COMPLETED'
      });
    });

    return rows;
  },

  // =========================================================================
  // QUẢN LÝ LỚP & HỌC SINH ACTIONS
  // =========================================================================
  openClassModal(classId = null) {
    const cls = classId ? this.classes.find((c) => c.id === classId) : null;
    this.openModal(
      cls ? 'Chỉnh sửa thông tin lớp' : 'Tạo lớp học mới',
      `<div class="space-y-4">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Tên lớp *</label>
            <input id="m-cls-name" value="${this.esc(cls?.name || '')}" placeholder="VD: 3A1" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-bold uppercase">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Khối lớp</label>
            <select id="m-cls-grade" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-bold">
              ${[1, 2, 3, 4, 5].map((g) => `<option value="${g}" ${Number(cls?.grade || 3) === g ? 'selected' : ''}>Khối ${g}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Năm học</label>
            <input id="m-cls-year" value="${this.esc(cls?.schoolYear || '2026 - 2027')}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Giáo viên chủ nhiệm</label>
            <input id="m-cls-teacher" value="${this.esc(cls?.teacherName || this.user.name)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300">
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Ghi chú</label>
          <input id="m-cls-note" value="${this.esc(cls?.note || '')}" placeholder="VD: Lớp tăng cường Toán" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300">
        </div>
      </div>`,
      `<button onclick="app.closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 font-bold text-slate-600 cursor-pointer">Hủy</button>
       <button onclick="app.saveClass('${classId || ''}')" class="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Lưu lớp học</button>`
    );
  },

  async saveClass(classId) {
    const name = document.getElementById('m-cls-name').value.trim().toUpperCase();
    if (!name) return this.showToast('Vui lòng nhập tên lớp!', 'error');
    const existing = classId ? this.classes.find((c) => c.id === classId) : null;
    const now = Date.now();
    const record = {
      id: classId || ('cls-' + now),
      teacherId: this.user.uid,
      name,
      grade: Number(document.getElementById('m-cls-grade').value) || 3,
      schoolYear: document.getElementById('m-cls-year').value.trim(),
      teacherName: document.getElementById('m-cls-teacher').value.trim(),
      note: document.getElementById('m-cls-note').value.trim(),
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };
    await LocalDB.put('classes', record);
    await SheetSync.queueMutation('classes', 'upsert', record);
    await this.loadTeacherData();
    this.selectedClassId = record.id;
    this.closeModal();
    this.renderCurrentTab();
    this.showToast(`Đã lưu Lớp ${name}!`, 'success');
  },

  deleteClass(classId) {
    this.confirmAction('Xóa lớp học?', 'Bạn có chắc muốn xóa lớp học này? Danh sách học sinh của lớp vẫn được giữ lại.', async () => {
      await LocalDB.delete('classes', classId);
      await SheetSync.queueMutation('classes', 'delete', classId);
      if (this.selectedClassId === classId) this.selectedClassId = 'ALL';
      await this.loadTeacherData();
      this.renderCurrentTab();
      this.showToast('Đã xóa lớp học.', 'info');
    });
  },

  openStudentModal(stuId = null) {
    if (this.classes.length === 0) return this.showToast('Vui lòng tạo ít nhất 1 lớp học trước!', 'info');
    const stu = stuId ? this.students.find((s) => s.id === stuId) : null;
    const defaultClsId = stu?.classId || (this.selectedClassId !== 'ALL' ? this.selectedClassId : this.classes[0].id);
    this.openModal(
      stu ? 'Sửa thông tin học sinh' : 'Thêm học sinh mới',
      `<div class="space-y-4">
        <div class="grid grid-cols-3 gap-3">
          <div class="col-span-2">
            <label class="block text-xs font-bold text-slate-600 mb-1">Họ và tên học sinh *</label>
            <input id="m-stu-name" value="${this.esc(stu?.name || '')}" placeholder="Nguyễn Minh Anh" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Mã HS / STT</label>
            <input id="m-stu-code" value="${this.esc(stu?.studentCode || '')}" placeholder="3A1-01" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300">
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Chọn lớp *</label>
            <select id="m-stu-class" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-bold">
              ${this.classes.map((c) => `<option value="${c.id}" ${defaultClsId === c.id ? 'selected' : ''}>Lớp ${this.esc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">SĐT Phụ huynh</label>
            <input id="m-stu-phone" value="${this.esc(stu?.parentPhone || '')}" placeholder="0912..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300">
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Ghi chú</label>
          <input id="m-stu-note" value="${this.esc(stu?.note || '')}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300">
        </div>
      </div>`,
      `<button onclick="app.closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 font-bold text-slate-600 cursor-pointer">Hủy</button>
       <button onclick="app.saveStudent('${stuId || ''}')" class="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Lưu học sinh</button>`
    );
  },

  async saveStudent(stuId) {
    const name = document.getElementById('m-stu-name').value.trim();
    const classId = document.getElementById('m-stu-class').value;
    const cls = this.classes.find((c) => c.id === classId);
    if (!name || !cls) return this.showToast('Vui lòng nhập đầy đủ họ tên và lớp!', 'error');
    const existing = stuId ? this.students.find((s) => s.id === stuId) : null;
    const now = Date.now();
    const record = {
      id: stuId || ('stu-' + now + '-' + Math.random().toString(36).slice(2, 5)),
      teacherId: this.user.uid,
      studentCode: document.getElementById('m-stu-code').value.trim(),
      name,
      classId: cls.id,
      className: cls.name,
      parentPhone: document.getElementById('m-stu-phone').value.trim(),
      note: document.getElementById('m-stu-note').value.trim(),
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };
    await LocalDB.put('students', record);
    await SheetSync.queueMutation('students', 'upsert', record);
    await this.loadTeacherData();
    this.closeModal();
    this.renderCurrentTab();
    this.showToast('Đã lưu thông tin học sinh!', 'success');
  },

  deleteStudent(stuId) {
    this.confirmAction('Xóa học sinh?', 'Xóa học sinh này khỏi danh sách lớp?', async () => {
      await LocalDB.delete('students', stuId);
      await SheetSync.queueMutation('students', 'delete', stuId);
      await this.loadTeacherData();
      this.renderCurrentTab();
      this.showToast('Đã xóa học sinh.', 'info');
    });
  },

  openBulkPasteStudentsModal() {
    if (this.classes.length === 0) return this.showToast('Vui lòng tạo ít nhất 1 lớp học trước!', 'info');
    const defaultCls = this.selectedClassId !== 'ALL' ? this.selectedClassId : this.classes[0].id;
    this.openModal(
      'Dán nhanh danh sách học sinh',
      `<div class="space-y-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Thêm vào lớp:</label>
          <select id="bulk-stu-class" class="w-full px-3.5 py-2 rounded-xl border bg-white font-bold">
            ${this.classes.map((c) => `<option value="${c.id}" ${defaultCls === c.id ? 'selected' : ''}>Lớp ${this.esc(c.name)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Mỗi dòng một học sinh (có thể copy thẳng cột tên từ Excel/Word):</label>
          <textarea id="bulk-stu-names" rows="8" placeholder="Nguyễn Minh Anh&#10;Trần Gia Bảo&#10;Lê Ngọc Hân" class="w-full p-3 rounded-xl border border-slate-300 text-sm"></textarea>
        </div>
      </div>`,
      `<button onclick="app.closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer">Hủy</button>
       <button onclick="app.saveBulkPasteStudents()" class="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Thêm danh sách</button>`
    );
  },

  async saveBulkPasteStudents() {
    const classId = document.getElementById('bulk-stu-class').value;
    const cls = this.classes.find((c) => c.id === classId);
    const lines = document.getElementById('bulk-stu-names').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!cls || lines.length === 0) return this.showToast('Vui lòng nhập ít nhất 1 tên học sinh.', 'error');
    const now = Date.now();
    const records = lines.map((name, idx) => ({
      id: `stu-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      teacherId: this.user.uid,
      studentCode: `${cls.name}-${String(idx + 1).padStart(2, '0')}`,
      name,
      classId: cls.id,
      className: cls.name,
      parentPhone: '',
      note: '',
      createdAt: now,
      updatedAt: now
    }));
    await LocalDB.putMany('students', records);
    for (const r of records) await SheetSync.queueMutation('students', 'upsert', r);
    await this.loadTeacherData();
    this.closeModal();
    this.renderCurrentTab();
    this.showToast(`Đã thêm ${records.length} học sinh vào Lớp ${cls.name}!`, 'success');
  },

  async handleImportStudentsExcel(event) {
    const file = event.target.files[0];
    if (!file) return;
    this.showLoader('Đang nhập danh sách học sinh từ Excel...');
    try {
      const { addedStudents, createdClasses } = await ExcelTools.parseStudentImportFile(
        file, this.classes, this.user.uid, this.selectedClassId !== 'ALL' ? this.selectedClassId : ''
      );
      if (createdClasses.length) {
        await LocalDB.putMany('classes', createdClasses);
        for (const c of createdClasses) await SheetSync.queueMutation('classes', 'upsert', c);
      }
      if (addedStudents.length) {
        await LocalDB.putMany('students', addedStudents);
        for (const s of addedStudents) await SheetSync.queueMutation('students', 'upsert', s);
      }
      await this.loadTeacherData();
      this.hideLoader();
      this.renderCurrentTab();
      this.showToast(`Đã nhập ${addedStudents.length} học sinh${createdClasses.length ? ` và tạo ${createdClasses.length} lớp mới` : ''}!`, 'success');
    } catch (err) {
      this.hideLoader();
      this.showToast('Lỗi đọc Excel: ' + err.message, 'error');
    }
    event.target.value = '';
  },

  handleExportStudentsExcel() {
    const cls = this.classes.find((c) => c.id === this.selectedClassId);
    const list = cls ? this.students.filter((s) => s.classId === cls.id || s.className.toUpperCase() === cls.name.toUpperCase()) : this.students;
    if (list.length === 0) return this.showToast('Chưa có học sinh để xuất!', 'info');
    ExcelTools.exportStudents(list, cls ? `Lop_${cls.name}` : 'TatCa');
    this.showToast('Đã xuất file Excel danh sách học sinh!', 'success');
  },

  exportClassMatrixReport(classId) {
    const cls = this.classes.find((c) => c.id === classId);
    if (!cls) return;
    const stu = this.students.filter((s) => s.classId === cls.id || s.className.toUpperCase() === cls.name.toUpperCase());
    const asgs = this.assignments.filter((a) => a.status === 'PUBLISHED' && this.isAssignmentForClass(a, cls));
    ExcelTools.exportClassMatrix(cls, stu, asgs, this.submissions);
    this.showToast(`Đã xuất Excel ma trận tiến độ Lớp ${cls.name}!`, 'success');
  },

  openStudentProfile(stuId) {
    const stu = this.students.find((s) => s.id === stuId);
    if (!stu) return;
    const stuAssignments = this.assignments.filter(
      (a) => a.status === 'PUBLISHED' && (!a.classNames?.length || a.classNames.includes(stu.className))
    );
    const stuSubs = this.submissions.filter(
      (s) => s.studentName.trim().toLowerCase() === stu.name.trim().toLowerCase() &&
        (s.studentClass || '').trim().toUpperCase() === (stu.className || '').trim().toUpperCase()
    );
    const avg = stuSubs.length ? (stuSubs.reduce((a, b) => a + Number(b.score || 0), 0) / stuSubs.length).toFixed(1) : '-';

    this.openModal(
      `Hồ sơ học tập: ${stu.name} (Lớp ${stu.className})`,
      `<div class="space-y-4">
        <div class="grid grid-cols-3 gap-3 text-center">
          <div class="p-3 rounded-2xl bg-indigo-50"><p class="text-[11px] font-bold text-slate-500">Tổng bài được giao</p><p class="text-xl font-extrabold text-indigo-700">${stuAssignments.length}</p></div>
          <div class="p-3 rounded-2xl bg-emerald-50"><p class="text-[11px] font-bold text-slate-500">Lượt đã nộp</p><p class="text-xl font-extrabold text-emerald-700">${stuSubs.length}</p></div>
          <div class="p-3 rounded-2xl bg-amber-50"><p class="text-[11px] font-bold text-slate-500">Điểm trung bình</p><p class="text-xl font-extrabold text-amber-700">${avg}</p></div>
        </div>
        <div class="space-y-2 max-h-72 overflow-y-auto">
          ${stuAssignments.length === 0 ? '<p class="text-slate-400 text-center py-4">Chưa có bài tập nào được giao cho lớp này.</p>' :
            stuAssignments.map((asg) => {
              const tries = stuSubs.filter((s) => s.examId === asg.id);
              const best = tries.length ? Math.max(...tries.map((t) => Number(t.score || 0))) : null;
              return `
                <div class="p-3 rounded-2xl border border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <p class="font-bold text-slate-800 text-sm">${this.esc(asg.title)}</p>
                    <p class="text-xs text-slate-500">${this.esc(asg.subject)} • ${tries.length} lượt làm</p>
                  </div>
                  ${best !== null
                    ? `<span class="px-3 py-1 rounded-full bg-emerald-100 text-emerald-700 font-extrabold text-xs">${best}/10</span>`
                    : `<span class="px-3 py-1 rounded-full bg-rose-100 text-rose-700 font-bold text-xs">Chưa làm</span>`}
                </div>`;
            }).join('')}
        </div>
      </div>`,
      `<button onclick="app.closeModal()" class="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Đóng</button>`
    );
  },

  // =========================================================================
  // ASSIGNMENT BUILDER ACTIONS
  // =========================================================================
  startNewAssignment() {
    this.initDraftAssignment();
    this.navigate('builder');
  },

  initDraftAssignment() {
    const firstCls = this.classes[0];
    this.draftAssignment = {
      id: LinkCodec.generateShortId(this.assignments.map((a) => a.id)),
      teacherId: this.user?.uid || '',
      title: '',
      subject: 'Toán',
      grade: firstCls?.grade || 3,
      classIds: firstCls ? [firstCls.id] : [],
      classNames: firstCls ? [firstCls.name] : [],
      dueDate: '',
      timeLimitMinutes: 0,
      maxAttempts: 0,
      shuffleQuestions: false,
      showAnswersAfterSubmit: true,
      status: 'DRAFT',
      isOpen: true,
      questions: [
        { id: 'q-' + Date.now(), type: 'mcq', text: '', options: ['', '', '', ''], correctIndex: 0, explanation: '', points: 1 }
      ],
      _isEditing: false
    };
  },

  toggleDraftClass(clsId) {
    const d = this.draftAssignment;
    if (!d) return;
    const set = new Set(d.classIds || []);
    if (set.has(clsId)) set.delete(clsId);
    else set.add(clsId);
    d.classIds = Array.from(set);
    d.classNames = this.classes.filter((c) => set.has(c.id)).map((c) => c.name);
    this.renderCurrentTab();
  },

  quickGenerateQuestions(count) {
    const d = this.draftAssignment;
    const generated = SmartHomeworkHelper.generateQuickQuestions(d.subject, d.grade, count);
    if (d.questions.length === 1 && !d.questions[0].text.trim()) {
      d.questions = generated;
    } else {
      d.questions.push(...generated);
    }
    if (!d.title.trim()) {
      d.title = `Bài tập ${d.subject} Lớp ${d.grade} (${d.questions.length} câu)`;
    }
    this.renderCurrentTab();
    this.showToast(`Đã sinh nhanh ${count} câu hỏi ${d.subject} Lớp ${d.grade}!`, 'success');
  },

  downloadWordTemplate() {
    SmartHomeworkHelper.downloadWordQuestionTemplate();
    this.showToast('Đã tải file Word mẫu (Mau_Cau_Hoi_EduKids.docx)!', 'success');
  },

  openKhbdAiModal(initialTab = 'ai') {
    if (!this.draftAssignment) this.initDraftAssignment();
    const hasKey = !!(localStorage.getItem('edukids_gemini_key') || '').trim();
    const prev = this._khbdModalState || {};
    this._khbdModalState = {
      activeTab: initialTab === 'prompt' ? 'prompt' : 'ai',
      count: prev.count || 8,
      questionTypeMode: prev.questionTypeMode || 'mix',
      difficultyLevel: prev.difficultyLevel || 'balanced',
      replaceMode: prev.replaceMode || 'append',
      outputFormat: prev.outputFormat || 'word',
      includeKhbdContent: prev.includeKhbdContent !== undefined ? prev.includeKhbdContent : true,
      customInstruction: prev.customInstruction || '',
      showKeyEditor: !hasKey,
      errorMsg: ''
    };
    this.openModal('AI tạo câu hỏi từ KHBD & Soạn Prompt', '', '');
    this.renderKhbdAiModal();
  },

  switchKhbdTab(tab) {
    if (!this._khbdModalState) return;
    this._khbdModalState.activeTab = tab;
    this._khbdModalState.errorMsg = '';
    this.renderKhbdAiModal();
  },

  renderKhbdAiModal() {
    const d = this.draftAssignment;
    const st = this._khbdModalState;
    if (!d || !st) return;

    const savedKey = (localStorage.getItem('edukids_gemini_key') || '').trim();
    const khbdText = d._khbdText || '';
    const charCount = khbdText.trim().length;
    const subjects = ['Toán', 'Tiếng Việt', 'Tiếng Anh', 'Tự nhiên & Xã hội', 'Khoa học', 'Lịch sử & Địa lý', 'Tin học', 'Đạo đức'];

    const bodyHtml = `
      <div class="space-y-4">
        <!-- Khu vực gửi kèm KHBD -->
        <div class="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p class="text-xs sm:text-sm font-extrabold text-indigo-950">1. Kế hoạch bài dạy (KHBD) gửi kèm</p>
              <p class="text-[11px] text-indigo-700/80">Tải lên file KHBD (.docx, .pdf, .txt) hoặc dán trực tiếp nội dung bài dạy bên dưới.</p>
            </div>
            <div class="flex items-center gap-2">
              <label class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer shadow-sm">
                📎 Chọn file KHBD
                <input type="file" accept=".docx,.pdf,.txt" class="hidden" onchange="app.loadKhbdFile(event)">
              </label>
              ${khbdText ? `<button type="button" onclick="app.clearKhbdAttachment()" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-rose-600 text-xs font-bold cursor-pointer">Xóa</button>` : ''}
            </div>
          </div>

          ${d._khbdFileName ? `
            <div class="flex items-center justify-between px-3 py-2 rounded-xl bg-white border border-emerald-200 text-xs">
              <span class="font-bold text-emerald-700 truncate">📄 ${this.esc(d._khbdFileName)}</span>
              <span class="text-slate-500 font-semibold shrink-0 ml-2">${charCount.toLocaleString('vi-VN')} ký tự</span>
            </div>` : ''}

          <textarea id="khbd-source-text" rows="4" oninput="app.onKhbdTextInput(this.value)" placeholder="Nội dung KHBD sẽ hiện ở đây sau khi chọn file, hoặc thầy/cô có thể dán trực tiếp Yêu cầu cần đạt / Hoạt động dạy học từ giáo án..." class="w-full p-3 rounded-xl border border-indigo-200 bg-white text-xs leading-relaxed focus:outline-none focus:border-indigo-500">${this.esc(khbdText)}</textarea>
        </div>

        <!-- Cấu hình câu hỏi -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-1">Môn học</label>
            <select onchange="app.draftAssignment.subject=this.value; app.refreshKhbdPromptPreview()" class="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold">
              ${subjects.map((s) => `<option value="${s}" ${d.subject === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-1">Khối lớp</label>
            <select onchange="app.draftAssignment.grade=Number(this.value); app.refreshKhbdPromptPreview()" class="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold">
              ${[1, 2, 3, 4, 5].map((g) => `<option value="${g}" ${Number(d.grade) === g ? 'selected' : ''}>Lớp ${g}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-1">Số lượng câu</label>
            <select onchange="app._khbdModalState.count=Number(this.value); app.refreshKhbdPromptPreview()" class="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold">
              ${[5, 8, 10, 12, 15, 20].map((n) => `<option value="${n}" ${st.count === n ? 'selected' : ''}>${n} câu</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-1">Mức độ (TT27)</label>
            <select onchange="app._khbdModalState.difficultyLevel=this.value; app.refreshKhbdPromptPreview()" class="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold">
              <option value="balanced" ${st.difficultyLevel === 'balanced' ? 'selected' : ''}>Cân bằng (NB-TH-VD)</option>
              <option value="basic" ${st.difficultyLevel === 'basic' ? 'selected' : ''}>Cơ bản (NB & TH)</option>
              <option value="advanced" ${st.difficultyLevel === 'advanced' ? 'selected' : ''}>Nâng cao (TH & VD)</option>
            </select>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-1">Dạng câu hỏi</label>
            <select onchange="app._khbdModalState.questionTypeMode=this.value; app.refreshKhbdPromptPreview()" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold">
              <option value="mix" ${st.questionTypeMode === 'mix' ? 'selected' : ''}>Kết hợp (Trắc nghiệm + Đúng/Sai + Điền đáp án)</option>
              <option value="mcq" ${st.questionTypeMode === 'mcq' ? 'selected' : ''}>Chỉ Trắc nghiệm 4 lựa chọn (A/B/C/D)</option>
              <option value="tf" ${st.questionTypeMode === 'tf' ? 'selected' : ''}>Chỉ Đúng / Sai</option>
              <option value="fill" ${st.questionTypeMode === 'fill' ? 'selected' : ''}>Chỉ Điền đáp án ngắn</option>
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-1">Yêu cầu thêm cho AI (tùy chọn)</label>
            <input value="${this.esc(st.customInstruction)}" oninput="app._khbdModalState.customInstruction=this.value; app.refreshKhbdPromptPreview()" placeholder="VD: Tập trung phần Luyện tập, có 2 bài toán thực tế..." class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
          </div>
        </div>

        <!-- Tabs chọn cách thực hiện -->
        <div class="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-2xl">
          <button type="button" onclick="app.switchKhbdTab('ai')" class="py-2.5 px-3 rounded-xl text-xs font-extrabold transition cursor-pointer ${st.activeTab === 'ai' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-800'}">
            🤖 Dùng AI tạo trực tiếp
          </button>
          <button type="button" onclick="app.switchKhbdTab('prompt')" class="py-2.5 px-3 rounded-xl text-xs font-extrabold transition cursor-pointer ${st.activeTab === 'prompt' ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-600 hover:text-slate-800'}">
            📝 Soạn Prompt gửi AI (Word mẫu)
          </button>
        </div>

        ${st.activeTab === 'ai' ? `
          <div class="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 text-xs">
                ${savedKey
                  ? `<span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 font-bold">✅ Đã cấu hình Gemini API Key</span>`
                  : `<span class="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-bold">⚠️ Chưa có Gemini API Key</span>`}
              </div>
              <button type="button" onclick="app._khbdModalState.showKeyEditor=!app._khbdModalState.showKeyEditor; app.renderKhbdAiModal()" class="text-xs font-bold text-indigo-600 hover:underline cursor-pointer">
                ${st.showKeyEditor ? 'Ẩn ô nhập Key' : (savedKey ? 'Đổi API Key' : 'Nhập API Key')}
              </button>
            </div>

            ${st.showKeyEditor ? `
              <div class="p-3 rounded-xl bg-white border border-indigo-100 space-y-2">
                <div class="flex gap-2">
                  <input id="khbd-gemini-key-input" type="password" value="${this.esc(savedKey)}" placeholder="Dán Gemini API Key (AIzaSy...)" class="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono">
                  <button type="button" onclick="app.saveInlineGeminiKey()" class="px-3.5 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs cursor-pointer">Lưu Key</button>
                </div>
                <p class="text-[11px] text-slate-500">
                  Lấy key miễn phí tại <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" class="text-indigo-600 font-bold underline">Google AI Studio</a>, hoặc bấm sang tab
                  <button type="button" onclick="app.switchKhbdTab('prompt')" class="text-violet-700 font-bold underline cursor-pointer">Soạn Prompt gửi AI ngoài</button> để dùng ChatGPT / Gemini web miễn phí!
                </p>
              </div>` : ''}

            <div class="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-700">
              <label class="flex items-center gap-1.5 cursor-pointer">
                <input type="radio" name="khbd-replace-mode" value="append" ${st.replaceMode === 'append' ? 'checked' : ''} onchange="app._khbdModalState.replaceMode='append'" class="accent-indigo-600">
                Thêm vào bài tập hiện có
              </label>
              <label class="flex items-center gap-1.5 cursor-pointer">
                <input type="radio" name="khbd-replace-mode" value="replace" ${st.replaceMode === 'replace' ? 'checked' : ''} onchange="app._khbdModalState.replaceMode='replace'" class="accent-indigo-600">
                Thay thế toàn bộ câu hỏi hiện có
              </label>
            </div>

            ${st.errorMsg ? `
              <div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 space-y-1.5">
                <p class="font-bold">${this.esc(st.errorMsg)}</p>
                <button type="button" onclick="app.switchKhbdTab('prompt')" class="text-violet-700 font-extrabold underline cursor-pointer">→ Chuyển sang Soạn Prompt gửi ChatGPT / Gemini ngay</button>
              </div>` : ''}
          </div>
        ` : `
          <div class="p-4 rounded-2xl border border-violet-200 bg-violet-50/50 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap gap-3 text-xs font-bold text-slate-700">
                <label class="flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="khbd-out-fmt" value="word" ${st.outputFormat === 'word' ? 'checked' : ''} onchange="app._khbdModalState.outputFormat='word'; app.refreshKhbdPromptPreview()" class="accent-violet-600">
                  Yêu cầu AI tạo file Word (.docx) theo mẫu
                </label>
                <label class="flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="khbd-out-fmt" value="text" ${st.outputFormat === 'text' ? 'checked' : ''} onchange="app._khbdModalState.outputFormat='text'; app.refreshKhbdPromptPreview()" class="accent-violet-600">
                  Trả về văn bản chuẩn mẫu để copy
                </label>
              </div>
              <button type="button" onclick="app.downloadWordTemplate()" class="px-3 py-1.5 rounded-xl bg-white border border-violet-300 text-violet-700 hover:bg-violet-100 font-bold text-xs cursor-pointer">
                ⬇️ Tải file Word (.docx) mẫu
              </button>
            </div>

            <label class="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input type="checkbox" ${st.includeKhbdContent ? 'checked' : ''} onchange="app._khbdModalState.includeKhbdContent=this.checked; app.refreshKhbdPromptPreview()" class="w-4 h-4 accent-violet-600">
              Gửi kèm nội dung KHBD vào cuối Prompt (bỏ tích nếu thầy/cô muốn tự tải file KHBD lên ChatGPT/Gemini)
            </label>

            <div>
              <div class="flex items-center justify-between mb-1">
                <label class="text-[11px] font-bold text-violet-900">Prompt đã soạn sẵn (có thể chỉnh sửa trước khi sao chép):</label>
                <button type="button" onclick="app.copyKhbdPrompt()" class="px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-bold text-xs cursor-pointer">📋 Sao chép Prompt</button>
              </div>
              <textarea id="khbd-prompt-output" rows="8" class="w-full p-3 rounded-xl border border-violet-200 bg-white font-mono text-[11px] leading-relaxed focus:outline-none focus:border-violet-500"></textarea>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-600">
              <span>💡 Sau khi AI tạo xong file Word (.docx) hoặc văn bản, bấm <b>"Nhập kết quả vào bài tập"</b> để tự động tách câu hỏi.</span>
              <div class="flex gap-2 font-bold">
                <a href="https://chatgpt.com/" target="_blank" rel="noopener" class="text-emerald-700 hover:underline">Mở ChatGPT ↗</a>
                <a href="https://gemini.google.com/" target="_blank" rel="noopener" class="text-indigo-700 hover:underline">Mở Gemini ↗</a>
              </div>
            </div>
          </div>
        `}
      </div>`;

    const footerHtml = st.activeTab === 'ai'
      ? `<button type="button" onclick="app.closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 font-bold text-slate-600 cursor-pointer">Đóng</button>
         <button type="button" onclick="app.handleGenerateFromKhbdAi()" class="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-extrabold text-xs sm:text-sm shadow cursor-pointer">✨ Tạo câu hỏi từ KHBD ngay</button>`
      : `<button type="button" onclick="app.closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 font-bold text-slate-600 cursor-pointer">Đóng</button>
         <button type="button" onclick="app.copyKhbdPrompt()" class="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-extrabold text-xs sm:text-sm cursor-pointer">📋 Sao chép Prompt</button>
         <button type="button" onclick="app.openImportQuestionsModal()" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm cursor-pointer">📥 Nhập kết quả từ AI →</button>`;

    document.getElementById('modal-body').innerHTML = bodyHtml;
    document.getElementById('modal-footer').innerHTML = footerHtml;
    lucide.createIcons();
    if (st.activeTab === 'prompt') {
      this.refreshKhbdPromptPreview();
    }
  },

  onKhbdTextInput(val) {
    if (!this.draftAssignment) return;
    this.draftAssignment._khbdText = val;
    if (this._khbdModalState?.activeTab === 'prompt') {
      this.refreshKhbdPromptPreview();
    }
  },

  async loadKhbdFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    this.showLoader('Đang đọc nội dung KHBD...');
    try {
      const text = await SmartHomeworkHelper.extractTextFromFile(file);
      if (!text || !text.trim()) {
        this.hideLoader();
        return this.showToast('Không đọc được văn bản từ file này (file ảnh scan chưa hỗ trợ OCR).', 'error');
      }
      this.draftAssignment._khbdText = text.trim();
      this.draftAssignment._khbdFileName = file.name;
      this.hideLoader();
      this.renderKhbdAiModal();
      this.showToast(`Đã đọc KHBD "${file.name}"!`, 'success');
    } catch (err) {
      this.hideLoader();
      this.showToast('Lỗi đọc file KHBD: ' + err.message, 'error');
    }
    event.target.value = '';
  },

  clearKhbdAttachment() {
    if (!this.draftAssignment) return;
    this.draftAssignment._khbdText = '';
    this.draftAssignment._khbdFileName = '';
    this.renderKhbdAiModal();
  },

  saveInlineGeminiKey() {
    const input = document.getElementById('khbd-gemini-key-input');
    if (!input) return;
    const key = input.value.trim();
    localStorage.setItem('edukids_gemini_key', key);
    if (this._khbdModalState) {
      this._khbdModalState.showKeyEditor = !key;
      this._khbdModalState.errorMsg = '';
    }
    this.renderKhbdAiModal();
    this.showToast(key ? 'Đã lưu Gemini API Key!' : 'Đã xóa Gemini API Key.', key ? 'success' : 'info');
  },

  refreshKhbdPromptPreview() {
    const out = document.getElementById('khbd-prompt-output');
    const d = this.draftAssignment;
    const st = this._khbdModalState;
    if (!out || !d || !st) return;
    out.value = SmartHomeworkHelper.buildKHBDExternalPrompt({
      khbdText: d._khbdText || '',
      fileName: d._khbdFileName || '',
      subject: d.subject,
      grade: d.grade,
      count: st.count,
      questionTypeMode: st.questionTypeMode,
      difficultyLevel: st.difficultyLevel,
      outputFormat: st.outputFormat,
      includeKhbdContent: st.includeKhbdContent,
      customInstruction: st.customInstruction
    });
  },

  copyKhbdPrompt() {
    const out = document.getElementById('khbd-prompt-output');
    if (!out || !out.value.trim()) return;
    this.copyRawText(out.value);
    this.showToast('Đã sao chép Prompt! Hãy dán vào ChatGPT / Gemini / Claude.', 'success');
  },

  async handleGenerateFromKhbdAi() {
    const d = this.draftAssignment;
    const st = this._khbdModalState;
    if (!d || !st) return;

    const srcEl = document.getElementById('khbd-source-text');
    if (srcEl) d._khbdText = srcEl.value;

    this.showLoader('Gemini AI đang đọc KHBD và soạn câu hỏi...');
    const res = await SmartHomeworkHelper.generateFromKHBDWithGemini({
      khbdText: d._khbdText || '',
      subject: d.subject,
      grade: d.grade,
      count: st.count,
      questionTypeMode: st.questionTypeMode,
      difficultyLevel: st.difficultyLevel,
      customInstruction: st.customInstruction
    });
    this.hideLoader();

    if (!res.ok) {
      st.errorMsg = res.error;
      if (res.code === 'NO_KEY') st.showKeyEditor = true;
      this.renderKhbdAiModal();
      return this.showToast(res.error, 'error');
    }

    const isSingleEmpty = d.questions.length === 1 && !d.questions[0].text.trim();
    if (st.replaceMode === 'replace' || isSingleEmpty) {
      d.questions = res.questions;
    } else {
      d.questions.push(...res.questions);
    }

    if (!d.title.trim() && res.suggestedTitle) {
      d.title = res.suggestedTitle;
    }

    this.closeModal();
    this.renderCurrentTab();
    this.showToast(`AI đã tạo thành công ${res.questions.length} câu hỏi từ KHBD (${res.mode})!`, 'success');
  },

  openImportQuestionsModal() {
    this.openModal(
      'Nhập câu hỏi từ Word / PDF / Văn bản',
      `<div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs text-slate-600 flex-1">Tải file <b>.docx, .pdf, .txt</b> (bao gồm file Word do ChatGPT/Gemini tạo theo mẫu) hoặc dán văn bản bên dưới.</p>
          <button type="button" onclick="app.downloadWordTemplate()" class="px-3 py-1.5 rounded-xl bg-violet-50 border border-violet-200 text-violet-700 hover:bg-violet-100 font-bold text-xs shrink-0 cursor-pointer">
            ⬇️ Tải file Word (.docx) mẫu
          </button>
        </div>
        <label class="block p-4 rounded-2xl border-2 border-dashed border-indigo-300 bg-indigo-50/40 text-center cursor-pointer hover:bg-indigo-50">
          <input type="file" accept=".docx,.pdf,.txt" class="hidden" onchange="app.loadTextFromImportFile(event)">
          <span class="text-xs font-extrabold text-indigo-700">📁 Chọn file Word (.docx), PDF hoặc TXT</span>
        </label>
        <textarea id="imp-q-text" rows="8" placeholder="Câu 1: (Trắc nghiệm) 25 + 15 bằng bao nhiêu?&#10;A. 30&#10;B. 40&#10;C. 35&#10;D. 45&#10;Đáp án: B&#10;Giải thích: 25 + 15 = 40.&#10;&#10;Câu 2: (Đúng/Sai) Số 45 lớn hơn 50.&#10;Đáp án: Sai&#10;&#10;Câu 3: (Điền đáp án) 6 × 7 = ...&#10;Đáp án: 42" class="w-full p-3 rounded-xl border border-slate-300 text-xs sm:text-sm"></textarea>
        <p class="text-[11px] text-slate-500">Muốn AI tự nghĩ câu hỏi từ giáo án (KHBD)? <button type="button" onclick="app.openKhbdAiModal('prompt')" class="text-indigo-600 font-bold underline cursor-pointer">Mở công cụ AI / Soạn Prompt từ KHBD →</button></p>
      </div>`,
      `<button onclick="app.closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 font-bold cursor-pointer">Hủy</button>
       <button onclick="app.handleImportQuestionsFromText()" class="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Phân tích & Thêm câu hỏi</button>`
    );
  },

  async loadTextFromImportFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    this.showLoader('Đang đọc nội dung file...');
    try {
      const text = await SmartHomeworkHelper.extractTextFromFile(file);
      document.getElementById('imp-q-text').value = text;
      this.hideLoader();
      this.showToast('Đã trích xuất nội dung file!', 'success');
    } catch (err) {
      this.hideLoader();
      this.showToast('Lỗi đọc file: ' + err.message, 'error');
    }
    event.target.value = '';
  },

  async handleImportQuestionsFromText() {
    const raw = (document.getElementById('imp-q-text').value || '').trim();
    if (!raw) return this.showToast('Vui lòng nhập hoặc tải nội dung trước!', 'error');
    this.showLoader('Đang tách & tạo câu hỏi...');
    const d = this.draftAssignment;
    const res = await SmartHomeworkHelper.generateWithGeminiOrFallback(raw, d.subject, d.grade, 6);
    this.hideLoader();
    if (d.questions.length === 1 && !d.questions[0].text.trim()) {
      d.questions = res.questions;
    } else {
      d.questions.push(...res.questions);
    }
    if (!d.title.trim() && res.suggestedTitle) {
      d.title = res.suggestedTitle;
    }
    this.closeModal();
    this.renderCurrentTab();
    this.showToast(`Đã thêm ${res.questions.length} câu hỏi (${res.mode})!`, 'success');
  },

  addDraftQuestion(type = 'mcq') {
    const base = { id: 'q-' + Date.now(), type, text: '', explanation: '', points: 1 };
    if (type === 'tf') base.correctBool = true;
    else if (type === 'fill') base.acceptedAnswers = '';
    else { base.options = ['', '', '', '']; base.correctIndex = 0; }
    this.draftAssignment.questions.push(base);
    this.renderCurrentTab();
  },

  changeDraftQuestionType(qi, newType) {
    const q = this.draftAssignment.questions[qi];
    q.type = newType;
    if (newType === 'tf' && q.correctBool === undefined) q.correctBool = true;
    if (newType === 'fill' && q.acceptedAnswers === undefined) q.acceptedAnswers = '';
    if (newType === 'mcq' && (!q.options || q.options.length < 4)) {
      q.options = q.options && q.options.length ? [...q.options, '', '', '', ''].slice(0, 4) : ['', '', '', ''];
      q.correctIndex = 0;
    }
    this.renderCurrentTab();
  },

  moveDraftQuestion(qi, dir) {
    const arr = this.draftAssignment.questions;
    const target = qi + dir;
    if (target < 0 || target >= arr.length) return;
    [arr[qi], arr[target]] = [arr[target], arr[qi]];
    this.renderCurrentTab();
  },

  duplicateDraftQuestion(qi) {
    const copy = JSON.parse(JSON.stringify(this.draftAssignment.questions[qi]));
    copy.id = 'q-' + Date.now();
    this.draftAssignment.questions.splice(qi + 1, 0, copy);
    this.renderCurrentTab();
  },

  removeDraftQuestion(qi) {
    if (this.draftAssignment.questions.length <= 1) return this.showToast('Bài tập cần ít nhất 1 câu hỏi!', 'info');
    this.draftAssignment.questions.splice(qi, 1);
    this.renderCurrentTab();
  },

  async saveDraftAssignment(publishNow) {
    const d = this.draftAssignment;
    if (!d.title.trim()) return this.showToast('Vui lòng nhập tiêu đề bài tập!', 'error');
    const validQs = (d.questions || []).filter((q) => q.text && q.text.trim());
    if (validQs.length === 0) return this.showToast('Vui lòng nhập nội dung ít nhất 1 câu hỏi!', 'error');

    const now = Date.now();
    const record = {
      ...d,
      teacherId: this.user.uid,
      questions: validQs,
      status: publishNow ? 'PUBLISHED' : 'DRAFT',
      isOpen: publishNow ? true : d.isOpen,
      createdAt: d.createdAt || now,
      updatedAt: now
    };
    delete record._isEditing;
    delete record._khbdText;
    delete record._khbdFileName;

    await LocalDB.put('assignments', record);
    await SheetSync.queueMutation('assignments', 'upsert', record);
    await this.loadTeacherData();
    this.draftAssignment = null;
    this.navigate('assignments');
    if (publishNow) {
      this.showToast('Đã giao bài tập thành công!', 'success');
      this.openShareAssignmentModal(record.id);
    } else {
      this.showToast('Đã lưu bản nháp bài tập.', 'success');
    }
  },

  // =========================================================================
  // SHARE LINK & QR CODE MODAL (RÚT GỌN LINK + MÃ NGẮN + QR + ZALO)
  // =========================================================================
  buildZaloShareMessage(asg, linkUrl) {
    const classTxt = (asg.classNames || []).join(', ') || 'cả lớp';
    return `Kính gửi Quý phụ huynh lớp ${classTxt},\nCô gửi bài tập "${asg.title}" (${asg.subject}) để các con ôn tập tại nhà.\n👉 Bấm vào link để làm bài ngay:\n${linkUrl}\n(Hoặc vào Cổng Học Sinh và nhập mã bài: ${asg.id})`;
  },

  renderShareQr(text) {
    const box = document.getElementById('share-qr-box');
    if (box && window.QRCode) {
      box.innerHTML = '';
      new QRCode(box, {
        text: text.length > 900 ? text.slice(0, 900) : text,
        width: 132,
        height: 132,
        colorDark: '#1e1b4b',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M
      });
    }
  },

  openShareAssignmentModal(asgId) {
    const asg = this.assignments.find((a) => a.id === asgId);
    if (!asg) return;
    const sheetUrl = SheetSync.getApiUrl();
    const rosterNames = this.getRosterForAssignment(asg).map((s) => `${s.name}|${s.className}`);
    const cloudLink = LinkCodec.buildCloudLink(asg.id, sheetUrl);
    const standaloneLink = LinkCodec.buildStandaloneLink(asg, rosterNames, sheetUrl, true);
    const baseBestLink = sheetUrl ? cloudLink : standaloneLink;
    const cachedShort = LinkCodec.getCachedShortUrl(baseBestLink);
    const activeLink = cachedShort || baseBestLink;
    const zaloMsg = this.buildZaloShareMessage(asg, activeLink);

    this._shareState = { asgId, baseBestLink, cloudLink, standaloneLink, rosterNames, sheetUrl };

    this.openModal(
      'Link bài tập rút gọn & Mã QR',
      `<div class="space-y-4">
        <div class="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 flex flex-col sm:flex-row items-center gap-4">
          <div id="share-qr-box" class="bg-white p-2.5 rounded-2xl border border-indigo-100 shadow-sm shrink-0"></div>
          <div class="space-y-2 text-center sm:text-left flex-1 min-w-0">
            <div class="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <span class="px-2.5 py-0.5 rounded-full bg-indigo-600 text-white text-xs font-extrabold">Mã bài: ${this.esc(asg.id)}</span>
              <button onclick="app.copyRawText('${this.esc(asg.id)}'); app.showToast('Đã sao chép mã bài ${this.esc(asg.id)}!', 'success')" class="px-2 py-0.5 rounded-lg bg-white border border-indigo-200 text-indigo-700 text-[11px] font-bold cursor-pointer hover:bg-indigo-100">Copy mã</button>
            </div>
            <h4 class="font-extrabold text-slate-800 text-base leading-snug">${this.esc(asg.title)}</h4>
            <p class="text-xs text-slate-600">
              ${sheetUrl
                ? '✅ Đã nối Google Sheet: link dùng mã rút gọn <b>?b=' + this.esc(asg.id) + '</b>, điểm tự về bảng của cô.'
                : '💡 Chưa nối Google Sheet: đang dùng <b>Link nén siêu gọn (#d=)</b>, mở được ngay trên mọi thiết bị.'}
            </p>
            <button onclick="app.downloadQrPng('${this.esc(asg.id)}')" class="px-3 py-1.5 rounded-xl bg-white border border-indigo-200 text-indigo-700 font-bold text-xs cursor-pointer hover:bg-indigo-100">⬇️ Tải ảnh mã QR</button>
          </div>
        </div>

        <!-- Link chính đã tối ưu gọn nhẹ + nút rút gọn 1-click -->
        <div class="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <label class="text-xs font-extrabold text-emerald-900">🔗 Link gọn gửi Phụ huynh / Học sinh:</label>
            <span id="share-link-status" class="text-[11px] font-bold ${cachedShort ? 'text-emerald-700' : 'text-slate-500'}">
              ${cachedShort ? '✨ Đã rút gọn siêu ngắn' : `Độ dài: ${activeLink.length} ký tự`}
            </span>
          </div>
          <div class="flex flex-col sm:flex-row gap-2">
            <input id="share-primary-link" readonly value="${this.esc(activeLink)}" class="flex-1 px-3 py-2.5 rounded-xl border border-emerald-300 bg-white text-xs sm:text-sm font-mono font-bold text-indigo-900">
            <div class="flex gap-2 shrink-0">
              <button onclick="app.copyTextFromInput('share-primary-link')" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer">📋 Sao chép</button>
              <button id="btn-shorten-link" onclick="app.shortenShareModalLink()" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs cursor-pointer flex items-center gap-1">⚡ Rút gọn siêu ngắn</button>
            </div>
          </div>
          ${!sheetUrl ? `
            <label class="flex items-center gap-2 text-xs text-slate-600 font-semibold cursor-pointer pt-0.5">
              <input id="share-include-roster" type="checkbox" checked onchange="app.toggleStandaloneRosterInShare(this.checked)" class="w-3.5 h-3.5 accent-indigo-600">
              Kèm sẵn danh sách tên học sinh trong link (bỏ chọn để link ngắn hơn nữa)
            </label>` : ''}
        </div>

        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">💬 Tin nhắn mẫu gửi nhóm Zalo Phụ huynh (tự cập nhật theo link rút gọn):</label>
          <textarea id="share-zalo-msg" rows="4" class="w-full p-3 rounded-xl border border-slate-300 text-xs">${this.esc(zaloMsg)}</textarea>
          <div class="flex justify-end mt-1.5">
            <button onclick="app.copyTextFromInput('share-zalo-msg')" class="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs cursor-pointer">📋 Sao chép tin nhắn Zalo</button>
          </div>
        </div>

        <details class="text-xs text-slate-500 bg-slate-50 rounded-2xl p-3 border border-slate-200">
          <summary class="font-bold cursor-pointer text-slate-700">Xem link dự phòng & tùy chọn khác</summary>
          <div class="mt-3 space-y-2.5">
            ${sheetUrl ? `
              <div>
                <label class="block font-bold text-slate-600 mb-1">Link gốc Google Sheet (?b=):</label>
                <div class="flex gap-2">
                  <input id="share-cloud-link" readonly value="${this.esc(cloudLink)}" class="flex-1 px-2.5 py-1.5 rounded-lg border bg-white font-mono text-[11px]">
                  <button onclick="app.copyTextFromInput('share-cloud-link')" class="px-3 py-1.5 rounded-lg bg-slate-200 font-bold cursor-pointer">Copy</button>
                </div>
              </div>` : ''}
            <div>
              <label class="block font-bold text-slate-600 mb-1">Link độc lập nén gọn (#d=):</label>
              <div class="flex gap-2">
                <input id="share-standalone-link" readonly value="${this.esc(standaloneLink)}" class="flex-1 px-2.5 py-1.5 rounded-lg border bg-white font-mono text-[11px]">
                <button onclick="app.copyTextFromInput('share-standalone-link')" class="px-3 py-1.5 rounded-lg bg-slate-200 font-bold cursor-pointer">Copy</button>
              </div>
            </div>
          </div>
        </details>
      </div>`,
      `<button onclick="app.closeModal(); app.previewAsStudent('${asg.id}')" class="px-4 py-2 rounded-xl bg-amber-400 text-slate-900 font-extrabold text-xs cursor-pointer">🎒 Làm thử ngay</button>
       <button onclick="app.closeModal()" class="px-5 py-2 rounded-xl bg-slate-800 text-white font-bold text-xs cursor-pointer">Đóng</button>`
    );

    setTimeout(() => this.renderShareQr(activeLink.length > 900 ? cloudLink : activeLink), 30);
  },

  toggleStandaloneRosterInShare(includeRoster) {
    const st = this._shareState;
    if (!st) return;
    const asg = this.assignments.find((a) => a.id === st.asgId);
    if (!asg) return;
    const updatedLink = LinkCodec.buildStandaloneLink(asg, st.rosterNames, st.sheetUrl, includeRoster);
    st.baseBestLink = updatedLink;
    const cached = LinkCodec.getCachedShortUrl(updatedLink);
    const active = cached || updatedLink;
    document.getElementById('share-primary-link').value = active;
    document.getElementById('share-standalone-link').value = updatedLink;
    document.getElementById('share-zalo-msg').value = this.buildZaloShareMessage(asg, active);
    document.getElementById('share-link-status').textContent = cached ? '✨ Đã rút gọn siêu ngắn' : `Độ dài: ${active.length} ký tự`;
    this.renderShareQr(active.length > 900 ? st.cloudLink : active);
  },

  async shortenShareModalLink() {
    const st = this._shareState;
    if (!st) return;
    const asg = this.assignments.find((a) => a.id === st.asgId);
    const btn = document.getElementById('btn-shorten-link');
    const statusEl = document.getElementById('share-link-status');
    const targetUrl = st.baseBestLink;

    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ Đang rút gọn...';
    }
    try {
      const res = await LinkCodec.shortenUrl(targetUrl, st.sheetUrl);
      document.getElementById('share-primary-link').value = res.shortUrl;
      if (asg) {
        document.getElementById('share-zalo-msg').value = this.buildZaloShareMessage(asg, res.shortUrl);
      }
      if (statusEl) {
        statusEl.className = 'text-[11px] font-extrabold text-emerald-700';
        statusEl.textContent = `✨ Đã rút gọn (${res.shortUrl.length} ký tự)`;
      }
      this.renderShareQr(res.shortUrl);
      this.copyRawText(res.shortUrl);
      this.showToast('Đã rút gọn & sao chép link siêu ngắn!', 'success');
    } catch (err) {
      this.showToast(err.message, 'info');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '⚡ Rút gọn siêu ngắn';
      }
    }
  },

  downloadQrPng(asgId) {
    const box = document.getElementById('share-qr-box');
    const canvas = box?.querySelector('canvas');
    const img = box?.querySelector('img');
    const url = canvas ? canvas.toDataURL('image/png') : img?.src;
    if (!url) return this.showToast('Không tìm thấy ảnh QR.', 'error');
    const a = document.createElement('a');
    a.href = url;
    a.download = `QR_${asgId}.png`;
    a.click();
  },

  previewAsStudent(asgId) {
    const asg = this.assignments.find((a) => a.id === asgId);
    if (!asg) return;
    StudentView.exam = asg;
    StudentView.customApiUrl = SheetSync.getApiUrl();
    StudentView.availableClasses = asg.classNames || [];
    StudentView.roster = this.getRosterForAssignment(asg).map((s) => ({ id: s.id, name: s.name, className: s.className }));
    this.showStudentShell(true);
    StudentView.renderWelcome();
  },

  async toggleAssignmentOpen(asgId, isOpen) {
    const asg = this.assignments.find((a) => a.id === asgId);
    if (!asg) return;
    const updated = { ...asg, isOpen, updatedAt: Date.now() };
    await LocalDB.put('assignments', updated);
    await SheetSync.queueMutation('assignments', 'upsert', updated);
    await this.loadTeacherData();
    this.renderCurrentTab();
    this.showToast(isOpen ? 'Đã mở lại bài tập!' : 'Đã đóng bài tập.', 'info');
  },

  async publishAssignmentNow(asgId) {
    const asg = this.assignments.find((a) => a.id === asgId);
    if (!asg) return;
    const updated = { ...asg, status: 'PUBLISHED', isOpen: true, updatedAt: Date.now() };
    await LocalDB.put('assignments', updated);
    await SheetSync.queueMutation('assignments', 'upsert', updated);
    await this.loadTeacherData();
    this.renderCurrentTab();
    this.openShareAssignmentModal(asgId);
  },

  editAssignment(asgId) {
    const asg = this.assignments.find((a) => a.id === asgId);
    if (!asg) return;
    this.draftAssignment = JSON.parse(JSON.stringify(asg));
    this.draftAssignment._isEditing = true;
    this.navigate('builder');
  },

  async duplicateAssignment(asgId) {
    const asg = this.assignments.find((a) => a.id === asgId);
    if (!asg) return;
    const now = Date.now();
    const copy = {
      ...JSON.parse(JSON.stringify(asg)),
      id: LinkCodec.generateShortId(this.assignments.map((a) => a.id)),
      title: asg.title + ' (Bản sao)',
      status: 'DRAFT',
      createdAt: now,
      updatedAt: now
    };
    await LocalDB.put('assignments', copy);
    await SheetSync.queueMutation('assignments', 'upsert', copy);
    await this.loadTeacherData();
    this.renderCurrentTab();
    this.showToast('Đã nhân bản bài tập!', 'success');
  },

  deleteAssignment(asgId) {
    this.confirmAction('Xóa bài tập?', 'Bạn có chắc muốn xóa bài tập này?', async () => {
      await LocalDB.delete('assignments', asgId);
      await SheetSync.queueMutation('assignments', 'delete', asgId);
      await this.loadTeacherData();
      this.renderCurrentTab();
      this.showToast('Đã xóa bài tập.', 'info');
    });
  },

  // =========================================================================
  // PROGRESS & REPORTS ACTIONS
  // =========================================================================
  copyNotDoneList(examId) {
    const exam = this.assignments.find((a) => a.id === examId);
    if (!exam) return;
    const notDone = this.buildStudentProgressRows(exam).filter((r) => r.status === 'NOT_STARTED');
    if (notDone.length === 0) return this.showToast('Tất cả học sinh đã hoàn thành bài!', 'success');
    const text = `📌 Nhắc nhở hoàn thành bài tập "${exam.title}":\n` +
      notDone.map((r, i) => `${i + 1}. ${r.name} (Lớp ${r.className})`).join('\n') +
      `\nPhụ huynh nhắc các con hoàn thành bài sớm nhé ạ!`;
    this.copyRawText(text);
    this.showToast(`Đã sao chép danh sách ${notDone.length} học sinh chưa làm!`, 'success');
  },

  exportSelectedReportExcel() {
    const exam = this.assignments.find((a) => a.id === this.selectedReportExamId);
    if (!exam) return this.showToast('Chưa chọn bài tập để xuất!', 'info');
    const roster = this.getRosterForAssignment(exam);
    const subs = this.submissions.filter((s) => s.examId === exam.id);
    ExcelTools.exportAssignmentReport(exam, roster, subs);
    this.showToast('Đã xuất báo cáo Excel chi tiết (4 bảng)!', 'success');
  },

  openSubmissionDetailModal(subId) {
    const sub = this.submissions.find((s) => s.id === subId);
    if (!sub) return;
    const exam = this.assignments.find((a) => a.id === sub.examId);
    const qs = exam?.questions || [];
    const labels = ['A', 'B', 'C', 'D'];
    const stickers = ['🌟 Xuất sắc', '👏 Làm tốt lắm', '💡 Tiến bộ nhiều', '💪 Cần cố gắng thêm'];

    this.openModal(
      `Chi tiết bài làm: ${sub.studentName} (${sub.studentClass})`,
      `<div class="space-y-4">
        <div class="p-3.5 rounded-2xl bg-indigo-50 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p class="font-extrabold text-indigo-950">${this.esc(sub.examTitle)}</p>
            <p class="text-xs text-slate-600">Nộp lúc ${TimeVN.format(sub.submittedAt)} (GMT+7) • Thời gian làm: ${sub.durationSec || 0}s</p>
          </div>
          <span class="px-3.5 py-1.5 rounded-xl bg-white font-black text-indigo-700 text-base shadow-sm">${sub.score}/10 (${sub.correctCount}/${sub.totalQuestions})</span>
        </div>

        <div class="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2.5">
          <p class="text-xs font-extrabold text-amber-900">Nhãn khen & Nhận xét của giáo viên:</p>
          <div class="flex flex-wrap gap-2">
            ${stickers.map((st) => `
              <button type="button" onclick="document.getElementById('fb-sticker').value='${st}'; this.parentNode.querySelectorAll('button').forEach(b=>b.classList.remove('ring-2','ring-amber-500')); this.classList.add('ring-2','ring-amber-500')" class="px-3 py-1 rounded-full bg-white border border-amber-200 text-xs font-bold cursor-pointer ${sub.teacherSticker === st ? 'ring-2 ring-amber-500' : ''}">${st}</button>
            `).join('')}
          </div>
          <input id="fb-sticker" type="hidden" value="${this.esc(sub.teacherSticker || '')}">
          <input id="fb-note" value="${this.esc(sub.teacherNote || '')}" placeholder="Viết lời nhận xét động viên học sinh..." class="w-full px-3.5 py-2 rounded-xl border border-amber-200 bg-white text-xs sm:text-sm">
        </div>

        <div class="space-y-2.5 max-h-64 overflow-y-auto">
          ${qs.map((q, i) => {
            const ans = (sub.answers || [])[i];
            const ok = ExcelTools.isAnswerCorrect(q, ans);
            let chosen = 'Chưa chọn';
            if (q.type === 'tf') chosen = ans === true ? 'ĐÚNG' : ans === false ? 'SAI' : 'Chưa chọn';
            else if (q.type === 'fill') chosen = ans || 'Trống';
            else if (ans !== null && ans !== undefined && q.options[ans] !== undefined) chosen = `${labels[ans]}. ${q.options[ans]}`;
            return `
              <div class="p-3 rounded-xl border ${ok ? 'border-emerald-200 bg-emerald-50/40' : 'border-rose-200 bg-rose-50/40'} text-xs">
                <p class="font-bold text-slate-800 mb-1">Câu ${i + 1}: ${this.esc(q.text)}</p>
                <p class="font-bold ${ok ? 'text-emerald-700' : 'text-rose-600'}">HS chọn: ${this.esc(chosen)} ${ok ? '✅' : '❌'}</p>
              </div>`;
          }).join('')}
        </div>
      </div>`,
      `<button onclick="app.closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 font-bold text-xs cursor-pointer">Đóng</button>
       <button onclick="app.saveTeacherFeedback('${sub.id}')" class="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs cursor-pointer">Lưu nhận xét</button>`
    );
  },

  async saveTeacherFeedback(subId) {
    const sub = this.submissions.find((s) => s.id === subId);
    if (!sub) return;
    const updated = {
      ...sub,
      teacherSticker: document.getElementById('fb-sticker').value.trim(),
      teacherNote: document.getElementById('fb-note').value.trim(),
      updatedAt: Date.now()
    };
    await LocalDB.put('submissions', updated);
    await SheetSync.queueMutation('submissions', 'upsert', updated);
    await this.loadTeacherData();
    this.closeModal();
    this.renderCurrentTab();
    this.showToast('Đã lưu nhận xét cho học sinh!', 'success');
  },

  // =========================================================================
  // GOOGLE SHEET SYNC & SETTINGS ACTIONS
  // =========================================================================
  saveSyncPreferences() {
    if (!this.requireAdmin('thay đổi cài đặt đồng bộ')) return;
    const auto = document.getElementById('sync-auto-toggle').checked;
    const sec = Number(document.getElementById('sync-interval-select').value) || 30;
    SheetSync.setAutoSync(auto);
    SheetSync.setIntervalSec(sec);
    SheetSync.startAutoSync(() => this.user?.uid);
    this.showToast('Đã lưu cài đặt đồng bộ tự động.', 'success');
  },

  async testAndSaveSheetUrl() {
    if (!this.requireAdmin('cấu hình Database Google Sheet')) return;
    const url = document.getElementById('sync-api-url').value.trim();
    if (!url) return this.showToast('Vui lòng dán URL Google Apps Script Web App!', 'error');
    this.showLoader('Đang kết nối & khởi tạo 5 bảng (GIAOVIEN, LopHoc, HocSinh, BaiTap, BaiNop)...', 40);
    try {
      const res = await SheetSync.testAndInit(url);
      SheetSync.setApiUrl(url);
      this.showLoader('Đang đồng bộ dữ liệu hai chiều với Google Sheet...', 75);
      await SheetSync.syncNow(this.user.uid, { pushFull: true, isAdmin: this.isAdmin() });
      this.hideLoader();
      this.renderCurrentTab();
      this.showToast(`Kết nối thành công tới "${res.spreadsheetName}"!`, 'success');
    } catch (err) {
      this.hideLoader();
      this.showToast('Lỗi kết nối Google Sheet: ' + err.message, 'error');
    }
  },

  async manualPushAllToSheet() {
    if (!SheetSync.getApiUrl()) {
      return this.showToast(
        this.isAdmin() ? 'Chưa nhập URL Google Sheet!' : 'Hệ thống chưa kết nối Google Sheet. Vui lòng liên hệ Quản trị viên.',
        'error'
      );
    }
    this.showLoader('Đang đồng bộ toàn bộ dữ liệu với Google Sheet...', 50);
    const res = await SheetSync.syncNow(this.user.uid, { pushFull: true, isAdmin: this.isAdmin() });
    this.hideLoader();
    this.renderCurrentTab();
    if (res.ok) this.showToast('Đã đồng bộ hoàn tất với Google Sheet!', 'success');
    else this.showToast('Lỗi đồng bộ: ' + (res.error || 'Vui lòng kiểm tra URL'), 'error');
  },

  clearSheetUrl() {
    if (!this.requireAdmin('ngắt kết nối Database Google Sheet')) return;
    SheetSync.setApiUrl('');
    this.updateSyncIndicator('offline');
    this.renderCurrentTab();
    this.showToast('Đã ngắt kết nối Google Sheet (vẫn lưu cục bộ).', 'info');
  },

  copyCodeGs() {
    if (!this.requireAdmin('truy cập mã nguồn Database Google Sheet')) return;
    this.copyRawText(GOOGLE_APPS_SCRIPT_TEMPLATE);
    this.showToast('Đã sao chép toàn bộ mã Code.gs!', 'success');
  },

  downloadCodeGs() {
    if (!this.requireAdmin('tải mã nguồn Database Google Sheet')) return;
    const blob = new Blob([GOOGLE_APPS_SCRIPT_TEMPLATE], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Code.gs';
    a.click();
    this.showToast('Đã tải file Code.gs!', 'success');
  },

  async updateTeacherName() {
    const name = document.getElementById('set-teacher-name').value.trim();
    const school = (document.getElementById('set-teacher-school')?.value || '').trim();
    const phone = (document.getElementById('set-teacher-phone')?.value || '').trim();
    if (!name) return this.showToast('Vui lòng nhập họ và tên!', 'error');
    const updated = {
      ...this.user,
      id: this.user.uid,
      name,
      school,
      phone,
      updatedAt: Date.now()
    };
    this.user = await this.syncLocalTeacherRecord(updated);
    await this.loadTeacherData();
    this.updateUserHeaderInfo();
    this.renderCurrentTab();
    this.showToast('Đã cập nhật hồ sơ giáo viên & đồng bộ sheet GIAOVIEN!', 'success');
  },

  openTeacherAccountModal(teacherId = null) {
    if (!this.requireAdmin('quản lý tài khoản giáo viên')) return;
    const t = teacherId ? this.teachers.find((x) => (x.id || x.uid) === teacherId) : null;
    this.openModal(
      t ? 'Chỉnh sửa tài khoản giáo viên' : 'Thêm tài khoản giáo viên (Sheet GIAOVIEN)',
      `<div class="space-y-3.5">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Họ và tên *</label>
            <input id="m-tch-name" value="${this.esc(t?.name || '')}" placeholder="Thầy Trần Văn Nam" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 font-bold text-sm">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Email đăng nhập *</label>
            <input id="m-tch-email" type="email" value="${this.esc(t?.email || '')}" placeholder="giaovien@truong.edu.vn" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm">
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">${t ? 'Mật khẩu mới (bỏ trống nếu giữ nguyên)' : 'Mật khẩu * (tối thiểu 6 ký tự)'}</label>
            <input id="m-tch-pass" type="password" placeholder="••••••" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Vai trò</label>
            <select id="m-tch-role" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold">
              ${['Giáo viên', 'Giáo viên chủ nhiệm', 'Tổ trưởng chuyên môn', 'Quản trị viên'].map((r) => `<option value="${r}" ${t?.role === r ? 'selected' : ''}>${r}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Trường Tiểu học</label>
            <input id="m-tch-school" value="${this.esc(t?.school || '')}" placeholder="Tiểu học Bình Minh" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Số điện thoại</label>
            <input id="m-tch-phone" value="${this.esc(t?.phone || '')}" placeholder="09..." class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm">
          </div>
        </div>
      </div>`,
      `<button onclick="app.closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 font-bold text-xs cursor-pointer">Hủy</button>
       <button onclick="app.saveTeacherAccount('${teacherId || ''}')" class="px-5 py-2 rounded-xl bg-violet-600 text-white font-bold text-xs cursor-pointer">Lưu tài khoản</button>`
    );
  },

  async saveTeacherAccount(teacherId) {
    if (!this.requireAdmin('quản lý tài khoản giáo viên')) return;
    const name = document.getElementById('m-tch-name').value.trim();
    const email = document.getElementById('m-tch-email').value.trim().toLowerCase();
    const pass = document.getElementById('m-tch-pass').value;
    const role = document.getElementById('m-tch-role').value;
    const school = document.getElementById('m-tch-school').value.trim();
    const phone = document.getElementById('m-tch-phone').value.trim();

    if (!name || !email) return this.showToast('Vui lòng nhập đầy đủ họ tên và email!', 'error');
    const existing = teacherId ? this.teachers.find((x) => (x.id || x.uid) === teacherId) : null;
    if (!existing && pass.length < 6) return this.showToast('Mật khẩu cần tối thiểu 6 ký tự!', 'error');
    if (pass && pass.length < 6) return this.showToast('Mật khẩu mới cần tối thiểu 6 ký tự!', 'error');
    if (!existing && this.teachers.some((x) => (x.email || '').toLowerCase() === email)) {
      return this.showToast('Email này đã tồn tại trong bảng GIAOVIEN!', 'error');
    }

    const now = Date.now();
    const id = existing ? (existing.id || existing.uid) : ('gv-' + now);
    const pwdHash = pass ? btoa(pass) : (existing?.passwordHash || existing?.password || btoa('123456'));
    const record = {
      id,
      uid: id,
      name,
      email,
      password: pwdHash,
      passwordHash: pwdHash,
      school,
      phone,
      role,
      status: existing?.status || 'Đang hoạt động',
      lastLoginAt: existing?.lastLoginAt || 0,
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };
    const accounts = this.getAccounts();
    const idx = accounts.findIndex((a) => (a.uid || a.id) === id);
    if (idx >= 0) accounts[idx] = record;
    else accounts.push(record);
    this.saveAccounts(accounts);
    const isSelf = this.user && this.user.uid === id;
    if (isSelf) {
      this.user = record;
    }
    await LocalDB.put('teachers', record);
    await SheetSync.queueMutation('teachers', 'upsert', record);
    await this.loadTeacherData();
    this.closeModal();
    if (isSelf) {
      this.updateUserHeaderInfo();
      this.renderSidebar();
      this.updateSyncIndicator(SheetSync.getApiUrl() ? SheetSync.status : 'offline');
    }
    this.renderCurrentTab();
    this.showToast('Đã lưu tài khoản giáo viên vào bảng GIAOVIEN!', 'success');
  },

  async toggleTeacherStatus(teacherId) {
    if (!this.requireAdmin('khóa hoặc mở khóa tài khoản giáo viên')) return;
    const t = this.teachers.find((x) => (x.id || x.uid) === teacherId);
    if (!t || teacherId === this.user.uid) return;
    const nextStatus = t.status === 'Đã khóa' ? 'Đang hoạt động' : 'Đã khóa';
    const updated = { ...t, id: t.id || t.uid, status: nextStatus, updatedAt: Date.now() };
    const accounts = this.getAccounts();
    const idx = accounts.findIndex((a) => (a.uid || a.id) === updated.id);
    if (idx >= 0) { accounts[idx] = updated; this.saveAccounts(accounts); }
    await LocalDB.put('teachers', updated);
    await SheetSync.queueMutation('teachers', 'upsert', updated);
    await this.loadTeacherData();
    this.renderCurrentTab();
    this.showToast(`Đã chuyển trạng thái "${nextStatus}" cho ${t.name}.`, 'info');
  },

  deleteTeacherAccount(teacherId) {
    if (!this.requireAdmin('xóa tài khoản giáo viên')) return;
    if (teacherId === this.user.uid) return this.showToast('Không thể xóa tài khoản đang đăng nhập.', 'error');
    this.confirmAction('Xóa tài khoản giáo viên?', 'Xóa tài khoản này khỏi hệ thống và Sheet GIAOVIEN?', async () => {
      if (!this.requireAdmin('xóa tài khoản giáo viên')) return;
      const accounts = this.getAccounts().filter((a) => (a.uid || a.id) !== teacherId);
      this.saveAccounts(accounts);
      await LocalDB.delete('teachers', teacherId);
      await SheetSync.queueMutation('teachers', 'delete', teacherId);
      await this.loadTeacherData();
      this.renderCurrentTab();
      this.showToast('Đã xóa tài khoản giáo viên.', 'info');
    });
  },

  saveGeminiKey() {
    const key = document.getElementById('set-gemini-key').value.trim();
    localStorage.setItem('edukids_gemini_key', key);
    this.showToast(key ? 'Đã lưu Gemini API Key!' : 'Đã xóa Gemini API Key.', 'success');
  },

  async exportBackupJSON() {
    if (!this.requireAdmin('sao lưu toàn bộ cơ sở dữ liệu')) return;
    const now = Date.now();
    const backup = {
      exportedAt: now,
      exportedAtText: TimeVN.format(now) + ' (GMT+7)',
      teacher: this.user,
      teachers: this.teachers,
      classes: this.classes,
      students: this.students,
      assignments: this.assignments,
      submissions: this.submissions
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `SaoLuu_BaiTapTieuHoc_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    this.showToast('Đã tải file sao lưu JSON!', 'success');
  },

  async importBackupJSON(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (!this.requireAdmin('khôi phục cơ sở dữ liệu')) {
      event.target.value = '';
      return;
    }
    try {
      const data = JSON.parse(await file.text());
      const uid = this.user.uid;
      if (Array.isArray(data.teachers)) {
        await LocalDB.putMany('teachers', data.teachers.map((t) => ({ ...t, id: t.id || t.uid })));
      }
      for (const [store, list] of [
        ['classes', data.classes],
        ['students', data.students],
        ['assignments', data.assignments],
        ['submissions', data.submissions]
      ]) {
        if (Array.isArray(list)) {
          await LocalDB.putMany(store, list.map((it) => ({ ...it, teacherId: uid })));
        }
      }
      await this.loadTeacherData();
      this.renderCurrentTab();
      this.showToast('Đã khôi phục dữ liệu từ file sao lưu!', 'success');
    } catch (err) {
      this.showToast('File sao lưu không hợp lệ: ' + err.message, 'error');
    }
    event.target.value = '';
  },

  // =========================================================================
  // UI UTILITIES (MODAL, TOAST, LOADER, CLIPBOARD, ESCAPE)
  // =========================================================================
  showLoader(text = 'Đang xử lý...', percent = null) {
    document.getElementById('global-loader-text').textContent = text;
    const wrap = document.getElementById('global-loader-progress-wrap');
    if (percent !== null) {
      wrap.classList.remove('hidden');
      document.getElementById('global-loader-progress-bar').style.width = `${percent}%`;
      document.getElementById('global-loader-percent').textContent = `${percent}%`;
    } else {
      wrap.classList.add('hidden');
    }
    document.getElementById('global-loader').classList.remove('hidden');
  },
  hideLoader() { document.getElementById('global-loader').classList.add('hidden'); },

  openModal(title, bodyHtml, footerHtml = '') {
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = bodyHtml;
    document.getElementById('modal-footer').innerHTML = footerHtml;
    document.getElementById('app-modal').classList.remove('hidden');
    lucide.createIcons();
  },
  closeModal() { document.getElementById('app-modal').classList.add('hidden'); },

  confirmAction(title, message, onOk) {
    this.openModal(
      title,
      `<p class="text-slate-600 font-semibold">${this.esc(message)}</p>`,
      `<button onclick="app.closeModal()" class="px-4 py-2 rounded-xl bg-slate-100 font-bold text-slate-600 cursor-pointer">Hủy</button>
       <button id="m-confirm-yes" class="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Đồng ý</button>`
    );
    document.getElementById('m-confirm-yes').onclick = () => { this.closeModal(); onOk(); };
  },

  showToast(msg, type = 'info') {
    const colors = { success: 'bg-emerald-600', error: 'bg-rose-600', info: 'bg-indigo-600' };
    const div = document.createElement('div');
    div.className = `${colors[type] || colors.info} text-white px-4 py-3 rounded-2xl shadow-lg text-xs sm:text-sm font-bold pointer-events-auto fade-in`;
    div.textContent = msg;
    document.getElementById('toast-container').appendChild(div);
    setTimeout(() => div.remove(), 3500);
  },

  copyRawText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).catch(() => this._fallbackCopy(text));
    } else {
      this._fallbackCopy(text);
    }
  },
  _fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  },
  copyTextFromInput(elId) {
    const el = document.getElementById(elId);
    if (!el) return;
    this.copyRawText(el.value);
    this.showToast('Đã sao chép vào bộ nhớ tạm!', 'success');
  },

  formatTimeAgo(ts) {
    if (!ts) return '-';
    const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diff < 60) return 'Vừa xong';
    if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
    return TimeVN.formatDateOnly(ts);
  },

  esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
};

window.addEventListener('DOMContentLoaded', () => app.init());
