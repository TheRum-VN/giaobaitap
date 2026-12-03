/**
 * teacher-views.js
 * Giao diện & logic 7 phân hệ dành cho Giáo viên Tiểu học:
 * 1. Tổng quan (Dashboard)
 * 2. Quản lý Lớp & Học sinh
 * 3. Tạo Bài tập & Link
 * 4. Quản lý Bài tập đã giao & Mã QR
 * 5. Theo dõi Tiến độ làm bài
 * 6. Báo cáo Kết quả chi tiết & Xuất Excel
 * 7. Database Google Sheet, Đồng bộ tự động & Cài đặt
 */

const TEACHER_NAV = [
  { id: 'dashboard', label: 'Tổng quan', icon: 'layout-dashboard' },
  { id: 'classes', label: 'Quản lý Lớp & HS', icon: 'school' },
  { id: 'builder', label: 'Tạo Bài tập mới', icon: 'file-plus-2' },
  { id: 'assignments', label: 'Bài tập & Link giao', icon: 'link' },
  { id: 'progress', label: 'Theo dõi tiến độ', icon: 'list-checks' },
  { id: 'reports', label: 'Báo cáo & Xuất Excel', icon: 'bar-chart-3' },
  { id: 'sync', label: 'Database Google Sheet', icon: 'database', adminOnly: true }
];

const TeacherViews = {
  // =========================================================================
  // 1. TỔNG QUAN (DASHBOARD)
  // =========================================================================
  renderDashboard(app, el) {
    const openAssignments = app.assignments.filter((a) => a.status === 'PUBLISHED' && a.isOpen);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todaySubs = app.submissions.filter((s) => (s.submittedAt || 0) >= todayStart.getTime());

    // Tính tỉ lệ hoàn thành trung bình trên các bài đã giao
    let totalExpected = 0;
    let totalCompletedUnique = 0;
    openAssignments.forEach((asg) => {
      const roster = app.getRosterForAssignment(asg);
      const doneSet = new Set(
        app.submissions
          .filter((s) => s.examId === asg.id)
          .map((s) => `${s.studentName.trim().toLowerCase()}|${(s.studentClass || '').trim().toUpperCase()}`)
      );
      totalExpected += Math.max(roster.length, doneSet.size);
      totalCompletedUnique += doneSet.size;
    });
    const avgCompletion = totalExpected > 0 ? Math.round((totalCompletedUnique / totalExpected) * 100) : 0;
    const recentSubs = app.submissions.slice(0, 6);
    const sheetMeta = SheetSync.getSpreadsheetMeta();
    const hasSheet = !!SheetSync.getApiUrl();

    el.innerHTML = `
      <div class="fade-in space-y-6">
        <div class="bg-gradient-to-r from-indigo-600 via-blue-600 to-sky-500 rounded-3xl p-6 sm:p-7 text-white shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-xs font-bold mb-2">
              <i data-lucide="sparkles" class="w-3.5 h-3.5"></i> Hệ thống Giao bài tập Online Tiểu học
            </div>
            <h2 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Xin chào, ${app.esc(app.user.name)}!</h2>
            <p class="text-sky-100 text-sm mt-1 max-w-2xl">
              ${hasSheet
                ? `Đang kết nối Database Google Sheet (${app.esc(sheetMeta.name || 'Đã liên kết')}) — tự động đồng bộ kết quả làm bài của học sinh.`
                : (app.isAdmin()
                  ? 'Dữ liệu đang lưu an toàn trên trình duyệt. Thầy/cô có thể kết nối Google Sheet để đồng bộ tự động giữa nhiều thiết bị.'
                  : 'Dữ liệu đang lưu an toàn trên trình duyệt. Liên hệ Quản trị viên để cấu hình đồng bộ Google Sheet.')}
            </p>
          </div>
          <div class="flex flex-wrap gap-2.5 shrink-0">
            <button onclick="app.startNewAssignment()" class="px-4 py-2.5 rounded-xl bg-white text-indigo-700 hover:bg-indigo-50 font-extrabold text-sm shadow flex items-center gap-2 cursor-pointer transition">
              <i data-lucide="plus-circle" class="w-4 h-4"></i> Tạo bài tập & Link
            </button>
            <button onclick="app.navigate('progress')" class="px-4 py-2.5 rounded-xl bg-white/20 hover:bg-white/30 text-white font-bold text-sm backdrop-blur flex items-center gap-2 cursor-pointer transition">
              <i data-lucide="list-checks" class="w-4 h-4"></i> Xem tiến độ
            </button>
          </div>
        </div>

        <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          ${this.kpiCard('Lớp học', app.classes.length, 'school', 'bg-indigo-50 text-indigo-600')}
          ${this.kpiCard('Học sinh', app.students.length, 'users', 'bg-sky-50 text-sky-600')}
          ${this.kpiCard('Bài đang mở', openAssignments.length, 'send', 'bg-emerald-50 text-emerald-600')}
          ${this.kpiCard('Nộp hôm nay', todaySubs.length, 'clock', 'bg-amber-50 text-amber-600')}
          ${this.kpiCard('Tỉ lệ hoàn thành', avgCompletion + '%', 'trending-up', 'bg-violet-50 text-violet-600')}
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div class="lg:col-span-2 bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-sm">
            <div class="flex items-center justify-between mb-4">
              <h3 class="font-extrabold text-slate-800 text-base flex items-center gap-2">
                <i data-lucide="activity" class="w-4 h-4 text-indigo-600"></i> Học sinh nộp bài gần đây
              </h3>
              <button onclick="app.navigate('reports')" class="text-xs font-bold text-indigo-600 hover:underline cursor-pointer">Xem báo cáo chi tiết →</button>
            </div>
            ${recentSubs.length === 0 ? `
              <div class="py-10 text-center text-slate-400 text-sm">
                <p class="mb-2">Chưa có học sinh nào nộp bài.</p>
                <button onclick="app.navigate('assignments')" class="px-4 py-2 rounded-xl bg-indigo-50 text-indigo-700 font-bold text-xs cursor-pointer">Lấy link bài tập để gửi học sinh</button>
              </div>` : `
              <div class="overflow-x-auto">
                <table class="w-full text-left text-xs sm:text-sm">
                  <thead class="text-slate-500 border-b border-slate-100 text-xs uppercase">
                    <tr>
                      <th class="py-2.5 pr-3">Học sinh</th>
                      <th class="py-2.5 px-2">Lớp</th>
                      <th class="py-2.5 px-2">Bài tập</th>
                      <th class="py-2.5 px-2 text-center">Điểm</th>
                      <th class="py-2.5 pl-2 text-right">Thời gian</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${recentSubs.map((s) => `
                      <tr class="hover:bg-slate-50/70">
                        <td class="py-2.5 pr-3 font-bold text-slate-800">${app.esc(s.studentName)}</td>
                        <td class="py-2.5 px-2"><span class="px-2 py-0.5 rounded-lg bg-sky-50 text-sky-700 font-bold text-xs">${app.esc(s.studentClass)}</span></td>
                        <td class="py-2.5 px-2 text-slate-600 max-w-[180px] truncate">${app.esc(s.examTitle || '')}</td>
                        <td class="py-2.5 px-2 text-center">
                          <span class="px-2 py-0.5 rounded-full text-xs font-extrabold ${s.score >= 8 ? 'bg-emerald-100 text-emerald-700' : s.score >= 5 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-700'}">
                            ${s.score}/10
                          </span>
                        </td>
                        <td class="py-2.5 pl-2 text-right text-xs text-slate-400">${app.formatTimeAgo(s.submittedAt)}</td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>`}
          </div>

          <div class="space-y-4">
            <div class="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm">
              <h3 class="font-extrabold text-slate-800 text-base mb-3 flex items-center gap-2">
                <i data-lucide="zap" class="w-4 h-4 text-amber-500"></i> Thao tác nhanh
              </h3>
              <div class="space-y-2.5">
                <button onclick="app.navigate('classes')" class="w-full p-3 rounded-2xl bg-slate-50 hover:bg-indigo-50 border border-slate-200/70 flex items-center gap-3 text-left transition cursor-pointer">
                  <div class="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0"><i data-lucide="user-plus" class="w-4 h-4"></i></div>
                  <div><p class="font-bold text-slate-800 text-sm">Thêm lớp & Nhập Excel HS</p><p class="text-xs text-slate-500">Quản lý danh sách từng lớp</p></div>
                </button>
                ${app.isAdmin() ? `
                <button onclick="app.navigate('sync')" class="w-full p-3 rounded-2xl bg-slate-50 hover:bg-emerald-50 border border-slate-200/70 flex items-center gap-3 text-left transition cursor-pointer">
                  <div class="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0"><i data-lucide="sheet" class="w-4 h-4"></i></div>
                  <div><p class="font-bold text-slate-800 text-sm">Kết nối Google Sheet</p><p class="text-xs text-slate-500">${hasSheet ? 'Đã kết nối • Bấm để đồng bộ' : 'Lưu CSDL & đồng bộ tự động'}</p></div>
                </button>` : ''}
                <button onclick="app.navigate('reports')" class="w-full p-3 rounded-2xl bg-slate-50 hover:bg-amber-50 border border-slate-200/70 flex items-center gap-3 text-left transition cursor-pointer">
                  <div class="w-9 h-9 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0"><i data-lucide="file-spreadsheet" class="w-4 h-4"></i></div>
                  <div><p class="font-bold text-slate-800 text-sm">Xuất báo cáo Excel (.xlsx)</p><p class="text-xs text-slate-500">Bảng điểm & phân tích từng câu</p></div>
                </button>
              </div>
            </div>

            <div class="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm">
              <div class="flex items-center justify-between mb-3">
                <h3 class="font-extrabold text-slate-800 text-sm">Bài tập đang mở (${openAssignments.length})</h3>
                <button onclick="app.navigate('assignments')" class="text-xs font-bold text-indigo-600 hover:underline cursor-pointer">Tất cả</button>
              </div>
              ${openAssignments.length === 0 ? '<p class="text-xs text-slate-400">Chưa có bài tập nào đang mở.</p>' : `
                <div class="space-y-2.5">
                  ${openAssignments.slice(0, 3).map((asg) => {
                    const stats = app.getAssignmentCompletionStats(asg);
                    return `
                      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                        <div class="flex items-center justify-between gap-2 mb-1">
                          <p class="font-bold text-slate-800 text-xs truncate">${app.esc(asg.title)}</p>
                          <span class="text-[11px] font-extrabold text-indigo-600 shrink-0">${stats.done}/${stats.total}</span>
                        </div>
                        <div class="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div class="h-full bg-emerald-500 rounded-full" style="width:${stats.percent}%"></div>
                        </div>
                      </div>`;
                  }).join('')}
                </div>`}
            </div>
          </div>
        </div>
      </div>`;
  },

  kpiCard(label, value, icon, colorCls) {
    return `
      <div class="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm flex items-center gap-3.5">
        <div class="w-11 h-11 rounded-2xl ${colorCls} flex items-center justify-center shrink-0">
          <i data-lucide="${icon}" class="w-5 h-5"></i>
        </div>
        <div class="min-w-0">
          <p class="text-xs font-semibold text-slate-500 truncate">${label}</p>
          <p class="text-2xl font-extrabold text-slate-800 leading-tight">${value}</p>
        </div>
      </div>`;
  },

  // =========================================================================
  // 2. QUẢN LÝ LỚP & DANH SÁCH HỌC SINH
  // =========================================================================
  renderClasses(app, el) {
    if (app.selectedClassId !== 'ALL' && !app.classes.some((c) => c.id === app.selectedClassId)) {
      app.selectedClassId = app.classes[0]?.id || 'ALL';
    }
    const activeCls = app.classes.find((c) => c.id === app.selectedClassId) || null;
    const searchQ = (app.studentSearchQuery || '').trim().toLowerCase();
    const visibleStudents = app.students.filter((s) => {
      const matchClass = !activeCls || s.classId === activeCls.id || (s.className || '').toUpperCase() === activeCls.name.toUpperCase();
      const matchSearch = !searchQ || s.name.toLowerCase().includes(searchQ) || (s.studentCode || '').toLowerCase().includes(searchQ);
      return matchClass && matchSearch;
    });

    el.innerHTML = `
      <div class="fade-in space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 class="text-2xl font-extrabold text-slate-800">Quản lý Lớp & Học sinh</h2>
            <p class="text-sm text-slate-500">Quản lý danh sách học sinh theo từng lớp, nhập/xuất Excel và theo dõi hồ sơ học tập.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="app.openClassModal()" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm shadow-sm flex items-center gap-1.5 cursor-pointer">
              <i data-lucide="plus" class="w-4 h-4"></i> Tạo lớp mới
            </button>
          </div>
        </div>

        <!-- Danh sách thẻ Lớp học -->
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button onclick="app.selectedClassId='ALL'; app.renderCurrentTab()" class="text-left p-4 rounded-2xl border-2 transition cursor-pointer ${
            app.selectedClassId === 'ALL' ? 'border-indigo-500 bg-indigo-50/70 shadow-sm' : 'border-slate-200 bg-white hover:border-indigo-300'
          }">
            <div class="flex items-center justify-between mb-2">
              <span class="px-2.5 py-1 rounded-lg bg-slate-800 text-white text-xs font-extrabold">Tất cả lớp</span>
              <span class="text-xs font-bold text-slate-500">${app.classes.length} lớp</span>
            </div>
            <p class="text-xl font-extrabold text-slate-800">${app.students.length} học sinh</p>
            <p class="text-xs text-slate-500 mt-0.5">Xem toàn bộ danh sách</p>
          </button>

          ${app.classes.map((cls) => {
            const stuCount = app.students.filter((s) => s.classId === cls.id || (s.className || '').toUpperCase() === cls.name.toUpperCase()).length;
            const asgCount = app.assignments.filter((a) => a.status === 'PUBLISHED' && app.isAssignmentForClass(a, cls)).length;
            const isActive = app.selectedClassId === cls.id;
            return `
              <div onclick="app.selectedClassId='${cls.id}'; app.renderCurrentTab()" class="p-4 rounded-2xl border-2 transition cursor-pointer flex flex-col justify-between ${
                isActive ? 'border-indigo-500 bg-indigo-50/70 shadow-sm' : 'border-slate-200 bg-white hover:border-indigo-300'
              }">
                <div>
                  <div class="flex items-center justify-between mb-2">
                    <span class="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-extrabold">Lớp ${app.esc(cls.name)}</span>
                    <span class="text-[11px] font-bold text-slate-500">Khối ${cls.grade || 3}</span>
                  </div>
                  <p class="text-xl font-extrabold text-slate-800">${stuCount} HS</p>
                  <p class="text-xs text-slate-500 mt-0.5">${asgCount} bài tập đã giao • ${app.esc(cls.schoolYear || '2026-2027')}</p>
                </div>
                <div class="flex items-center justify-end gap-2 mt-3 pt-2 border-t border-slate-200/60" onclick="event.stopPropagation()">
                  <button onclick="app.openClassModal('${cls.id}')" class="text-xs font-bold text-indigo-600 hover:underline cursor-pointer">Sửa</button>
                  <button onclick="app.deleteClass('${cls.id}')" class="text-xs font-bold text-rose-500 hover:underline cursor-pointer">Xóa</button>
                </div>
              </div>`;
          }).join('')}
        </div>

        <!-- Bảng danh sách học sinh -->
        <div class="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-sm space-y-4">
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 class="font-extrabold text-slate-800 text-lg">
                ${activeCls ? `Danh sách học sinh Lớp ${app.esc(activeCls.name)}` : 'Tất cả học sinh'} (${visibleStudents.length})
              </h3>
              <p class="text-xs text-slate-500">Học sinh làm bài trực tiếp bằng tên và lớp, không cần nhớ mật khẩu.</p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button onclick="app.openStudentModal()" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer">
                <i data-lucide="user-plus" class="w-3.5 h-3.5"></i> Thêm học sinh
              </button>
              <button onclick="app.openBulkPasteStudentsModal()" class="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer">
                <i data-lucide="clipboard-paste" class="w-3.5 h-3.5"></i> Dán nhanh danh sách
              </button>
              <label class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer">
                <i data-lucide="upload" class="w-3.5 h-3.5"></i> Nhập Excel
                <input type="file" accept=".xlsx,.xls,.csv" class="hidden" onchange="app.handleImportStudentsExcel(event)">
              </label>
              <button onclick="app.handleExportStudentsExcel()" class="px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer">
                <i data-lucide="download" class="w-3.5 h-3.5"></i> Xuất Excel
              </button>
              <button onclick="ExcelTools.downloadStudentTemplate()" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs cursor-pointer">
                Tải file mẫu
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <div class="relative flex-1 min-w-[220px] max-w-md">
              <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"></i>
              <input value="${app.esc(app.studentSearchQuery || '')}" oninput="app.studentSearchQuery=this.value; app.renderCurrentTab()" placeholder="Tìm theo tên hoặc mã học sinh..." class="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-indigo-500">
            </div>
            ${activeCls ? `
              <button onclick="app.exportClassMatrixReport('${activeCls.id}')" class="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer">
                <i data-lucide="table" class="w-3.5 h-3.5"></i> Xuất bảng tiến độ Lớp ${app.esc(activeCls.name)}
              </button>` : ''}
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs sm:text-sm">
              <thead class="bg-slate-50 text-slate-500 text-xs uppercase">
                <tr>
                  <th class="py-3 px-3">STT</th>
                  <th class="py-3 px-3">Mã HS</th>
                  <th class="py-3 px-3">Họ và tên</th>
                  <th class="py-3 px-3">Lớp</th>
                  <th class="py-3 px-3">SĐT Phụ huynh</th>
                  <th class="py-3 px-3 text-center">Bài đã làm</th>
                  <th class="py-3 px-3 text-center">Điểm TB</th>
                  <th class="py-3 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${visibleStudents.length === 0 ? `
                  <tr><td colspan="8" class="py-10 text-center text-slate-400">Chưa có học sinh nào. Hãy thêm thủ công, dán danh sách hoặc nhập từ file Excel.</td></tr>` :
                  visibleStudents.map((s, idx) => {
                    const stuSubs = app.submissions.filter(
                      (sub) => sub.studentName.trim().toLowerCase() === s.name.trim().toLowerCase() &&
                        (sub.studentClass || '').trim().toUpperCase() === (s.className || '').trim().toUpperCase()
                    );
                    const doneExams = new Set(stuSubs.map((sub) => sub.examId)).size;
                    const avgScore = stuSubs.length ? (stuSubs.reduce((a, b) => a + Number(b.score || 0), 0) / stuSubs.length).toFixed(1) : '-';
                    return `
                      <tr class="hover:bg-slate-50/80">
                        <td class="py-3 px-3 text-slate-400 font-semibold">${idx + 1}</td>
                        <td class="py-3 px-3 font-mono text-xs text-slate-500">${app.esc(s.studentCode || '-')}</td>
                        <td class="py-3 px-3">
                          <button onclick="app.openStudentProfile('${s.id}')" class="font-bold text-slate-800 hover:text-indigo-600 text-left cursor-pointer">${app.esc(s.name)}</button>
                          ${s.note ? `<p class="text-[11px] text-slate-400">${app.esc(s.note)}</p>` : ''}
                        </td>
                        <td class="py-3 px-3"><span class="px-2.5 py-0.5 rounded-lg bg-sky-50 text-sky-700 font-bold text-xs">${app.esc(s.className)}</span></td>
                        <td class="py-3 px-3 text-xs text-slate-600">${app.esc(s.parentPhone || '-')}</td>
                        <td class="py-3 px-3 text-center font-bold text-indigo-600">${doneExams}</td>
                        <td class="py-3 px-3 text-center font-extrabold ${avgScore !== '-' && Number(avgScore) >= 8 ? 'text-emerald-600' : 'text-slate-700'}">${avgScore}</td>
                        <td class="py-3 px-3 text-right whitespace-nowrap space-x-2">
                          <button onclick="app.openStudentProfile('${s.id}')" class="text-indigo-600 font-bold text-xs hover:underline cursor-pointer">Hồ sơ</button>
                          <button onclick="app.openStudentModal('${s.id}')" class="text-slate-600 font-bold text-xs hover:underline cursor-pointer">Sửa</button>
                          <button onclick="app.deleteStudent('${s.id}')" class="text-rose-500 font-bold text-xs hover:underline cursor-pointer">Xóa</button>
                        </td>
                      </tr>`;
                  }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;
  },

  // =========================================================================
  // 3. TẠO BÀI TẬP & LINK GIAO BÀI
  // =========================================================================
  renderBuilder(app, el) {
    if (!app.draftAssignment) {
      app.initDraftAssignment();
    }
    const d = app.draftAssignment;
    const subjects = ['Toán', 'Tiếng Việt', 'Tiếng Anh', 'Tự nhiên & Xã hội', 'Khoa học', 'Lịch sử & Địa lý', 'Tin học', 'Đạo đức'];
    const labels = ['A', 'B', 'C', 'D'];

    el.innerHTML = `
      <div class="fade-in space-y-6">
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 class="text-2xl font-extrabold text-slate-800">${d._isEditing ? 'Chỉnh sửa Bài tập' : 'Tạo Bài tập & Link giao bài'}</h2>
            <p class="text-sm text-slate-500">Hỗ trợ trắc nghiệm, Đúng/Sai, Điền đáp án. Có thể sinh nhanh bài tập Tiểu học hoặc nhập từ Word/PDF.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="app.saveDraftAssignment(false)" class="px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs sm:text-sm cursor-pointer">Lưu bản nháp</button>
            <button onclick="app.saveDraftAssignment(true)" class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm shadow-md flex items-center gap-1.5 cursor-pointer">
              <i data-lucide="send" class="w-4 h-4"></i> Giao bài & Lấy Link ngay
            </button>
          </div>
        </div>

        <!-- Thông tin chung bài tập -->
        <div class="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-sm space-y-4">
          <h3 class="font-extrabold text-slate-800 text-base flex items-center gap-2">
            <i data-lucide="sliders-horizontal" class="w-4 h-4 text-indigo-600"></i> 1. Thông tin & Cài đặt giao bài
          </h3>
          <div class="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div class="md:col-span-2">
              <label class="block text-xs font-bold text-slate-600 mb-1">Tiêu đề bài tập *</label>
              <input value="${app.esc(d.title)}" oninput="app.draftAssignment.title=this.value" placeholder="VD: Phiếu bài tập Toán Tuần 12 - Phép nhân" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold focus:outline-none focus:border-indigo-500">
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-600 mb-1">Môn học</label>
              <select onchange="app.draftAssignment.subject=this.value" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white font-semibold">
                ${subjects.map((s) => `<option value="${s}" ${d.subject === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-600 mb-1">Khối lớp</label>
              <select onchange="app.draftAssignment.grade=Number(this.value)" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white font-semibold">
                ${[1, 2, 3, 4, 5].map((g) => `<option value="${g}" ${Number(d.grade) === g ? 'selected' : ''}>Khối ${g} (Lớp ${g})</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label class="block text-xs font-bold text-slate-600 mb-1">Hạn nộp bài (tùy chọn)</label>
              <input type="datetime-local" value="${app.esc(d.dueDate || '')}" onchange="app.draftAssignment.dueDate=this.value" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm">
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-600 mb-1">Thời gian làm bài (phút, 0 = không giới hạn)</label>
              <input type="number" min="0" value="${d.timeLimitMinutes || 0}" oninput="app.draftAssignment.timeLimitMinutes=Number(this.value)||0" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm">
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-600 mb-1">Số lượt làm tối đa (0 = không giới hạn)</label>
              <input type="number" min="0" value="${d.maxAttempts || 0}" oninput="app.draftAssignment.maxAttempts=Number(this.value)||0" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm">
            </div>
          </div>

          <div>
            <label class="block text-xs font-bold text-slate-600 mb-2">Giao cho lớp học:</label>
            <div class="flex flex-wrap gap-2">
              ${app.classes.length === 0 ? `<span class="text-xs text-amber-700 bg-amber-50 px-3 py-1.5 rounded-xl font-semibold">Chưa tạo lớp nào (sẽ giao mở cho học sinh tự nhập lớp).</span>` :
                app.classes.map((cls) => {
                  const checked = (d.classIds || []).includes(cls.id);
                  return `
                    <button type="button" onclick="app.toggleDraftClass('${cls.id}')" class="px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      checked ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300'
                    }">
                      ${checked ? '✓ ' : ''}Lớp ${app.esc(cls.name)}
                    </button>`;
                }).join('')}
            </div>
          </div>

          <div class="flex flex-wrap gap-5 pt-2">
            <label class="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 cursor-pointer">
              <input type="checkbox" ${d.showAnswersAfterSubmit !== false ? 'checked' : ''} onchange="app.draftAssignment.showAnswersAfterSubmit=this.checked" class="w-4 h-4 accent-indigo-600">
              Cho học sinh xem đáp án & giải thích sau khi nộp
            </label>
            <label class="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 cursor-pointer">
              <input type="checkbox" ${d.shuffleQuestions ? 'checked' : ''} onchange="app.draftAssignment.shuffleQuestions=this.checked" class="w-4 h-4 accent-indigo-600">
              Trộn ngẫu nhiên thứ tự câu hỏi
            </label>
          </div>
        </div>

        <!-- Công cụ thêm nhanh câu hỏi từ KHBD / AI / Word -->
        <div class="bg-gradient-to-r from-indigo-50 via-sky-50 to-violet-50 rounded-3xl border border-indigo-200/80 p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 shadow-sm">
          <div class="space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="font-extrabold text-indigo-950 text-sm sm:text-base flex items-center gap-2">
                <i data-lucide="sparkles" class="w-4 h-4 text-indigo-600"></i> Tạo câu hỏi bằng AI từ KHBD & Word mẫu
              </h3>
              ${d._khbdText ? `<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-bold">📎 KHBD sẵn sàng (${app.esc(d._khbdFileName || 'Văn bản')})</span>` : ''}
            </div>
            <p class="text-xs text-indigo-800/80">Đính kèm Kế hoạch bài dạy (KHBD) để AI tạo câu hỏi trực tiếp, hoặc soạn sẵn Prompt gửi ChatGPT/Gemini tạo file Word theo mẫu.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="app.openKhbdAiModal('ai')" class="px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-extrabold text-xs shadow-sm flex items-center gap-1.5 cursor-pointer">
              <i data-lucide="wand-2" class="w-3.5 h-3.5"></i> AI tạo từ KHBD
            </button>
            <button onclick="app.openKhbdAiModal('prompt')" class="px-3.5 py-2.5 rounded-xl bg-white border border-violet-300 text-violet-700 hover:bg-violet-50 font-extrabold text-xs shadow-sm flex items-center gap-1.5 cursor-pointer">
              <i data-lucide="message-square-code" class="w-3.5 h-3.5"></i> Soạn Prompt (Word mẫu)
            </button>
            <button onclick="app.openImportQuestionsModal()" class="px-3.5 py-2.5 rounded-xl bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-50 font-bold text-xs cursor-pointer">📄 Nhập Word / PDF</button>
            <button onclick="app.quickGenerateQuestions(5)" class="px-3 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs shadow-sm cursor-pointer">⚡ +5 câu</button>
            <button onclick="app.quickGenerateQuestions(10)" class="px-3 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-bold text-xs shadow-sm cursor-pointer">⚡ +10 câu</button>
          </div>
        </div>

        <!-- Danh sách câu hỏi -->
        <div class="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-sm space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h3 class="font-extrabold text-slate-800 text-base">2. Nội dung câu hỏi (${(d.questions || []).length} câu)</h3>
            <div class="flex flex-wrap gap-2">
              <button onclick="app.addDraftQuestion('mcq')" class="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs cursor-pointer">+ Trắc nghiệm (A/B/C/D)</button>
              <button onclick="app.addDraftQuestion('tf')" class="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs cursor-pointer">+ Đúng / Sai</button>
              <button onclick="app.addDraftQuestion('fill')" class="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-xs cursor-pointer">+ Điền đáp án</button>
            </div>
          </div>

          <div class="space-y-4">
            ${(d.questions || []).map((q, qi) => `
              <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <span class="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-extrabold">Câu ${qi + 1}</span>
                    <select onchange="app.changeDraftQuestionType(${qi}, this.value)" class="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-bold">
                      <option value="mcq" ${q.type === 'mcq' ? 'selected' : ''}>Trắc nghiệm 4 lựa chọn</option>
                      <option value="tf" ${q.type === 'tf' ? 'selected' : ''}>Đúng / Sai</option>
                      <option value="fill" ${q.type === 'fill' ? 'selected' : ''}>Điền vào chỗ trống</option>
                    </select>
                  </div>
                  <div class="flex items-center gap-2">
                    ${qi > 0 ? `<button onclick="app.moveDraftQuestion(${qi}, -1)" class="px-2 py-1 rounded-lg bg-white border text-xs font-bold cursor-pointer">↑</button>` : ''}
                    ${qi < d.questions.length - 1 ? `<button onclick="app.moveDraftQuestion(${qi}, 1)" class="px-2 py-1 rounded-lg bg-white border text-xs font-bold cursor-pointer">↓</button>` : ''}
                    <button onclick="app.duplicateDraftQuestion(${qi})" class="px-2.5 py-1 rounded-lg bg-white border text-xs font-bold text-slate-600 cursor-pointer">Nhân bản</button>
                    <button onclick="app.removeDraftQuestion(${qi})" class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 text-xs font-bold cursor-pointer">Xóa</button>
                  </div>
                </div>

                <textarea rows="2" oninput="app.draftAssignment.questions[${qi}].text=this.value" placeholder="Nhập nội dung câu hỏi cho học sinh..." class="w-full p-3 rounded-xl border border-slate-300 bg-white text-sm font-bold focus:outline-none focus:border-indigo-500">${app.esc(q.text)}</textarea>

                ${q.type === 'tf' ? `
                  <div class="flex gap-3">
                    <button type="button" onclick="app.draftAssignment.questions[${qi}].correctBool=true; app.renderCurrentTab()" class="flex-1 py-2.5 rounded-xl border-2 font-bold text-sm cursor-pointer ${q.correctBool === true ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-white text-slate-600'}">
                      ${q.correctBool === true ? '✓ ' : ''}Đáp án đúng: ĐÚNG
                    </button>
                    <button type="button" onclick="app.draftAssignment.questions[${qi}].correctBool=false; app.renderCurrentTab()" class="flex-1 py-2.5 rounded-xl border-2 font-bold text-sm cursor-pointer ${q.correctBool === false ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-200 bg-white text-slate-600'}">
                      ${q.correctBool === false ? '✓ ' : ''}Đáp án đúng: SAI
                    </button>
                  </div>` : q.type === 'fill' ? `
                  <div>
                    <label class="block text-xs font-bold text-slate-600 mb-1">Đáp án đúng (nếu nhiều cách viết đúng, ngăn cách bằng dấu |, VD: 12|mười hai)</label>
                    <input value="${app.esc(q.acceptedAnswers || '')}" oninput="app.draftAssignment.questions[${qi}].acceptedAnswers=this.value" placeholder="VD: 24" class="w-full px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50/40 text-sm font-bold">
                  </div>` : `
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    ${labels.map((lb, oi) => `
                      <div class="flex items-center gap-2 p-2 rounded-xl border-2 ${q.correctIndex === oi ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 bg-white'}">
                        <button type="button" onclick="app.draftAssignment.questions[${qi}].correctIndex=${oi}; app.renderCurrentTab()" title="Đặt làm đáp án đúng" class="w-8 h-8 rounded-lg font-extrabold text-xs shrink-0 cursor-pointer ${q.correctIndex === oi ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600'}">${lb}</button>
                        <input value="${app.esc((q.options || [])[oi] || '')}" oninput="app.draftAssignment.questions[${qi}].options[${oi}]=this.value" placeholder="Phương án ${lb}" class="w-full bg-transparent text-sm font-semibold focus:outline-none">
                      </div>`).join('')}
                  </div>`}

                <input value="${app.esc(q.explanation || '')}" oninput="app.draftAssignment.questions[${qi}].explanation=this.value" placeholder="Giải thích / lời khuyên cho học sinh (hiện sau khi nộp)..." class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-600">
              </div>`).join('')}
          </div>
        </div>
      </div>`;
  },

  // =========================================================================
  // 4. BÀI TẬP ĐÃ GIAO & LINK / MÃ QR
  // =========================================================================
  renderAssignments(app, el) {
    const filterStatus = app.assignmentFilterStatus || 'ALL';
    const filterClass = app.assignmentFilterClass || 'ALL';
    const filtered = app.assignments.filter((a) => {
      if (filterStatus === 'OPEN' && !(a.status === 'PUBLISHED' && a.isOpen)) return false;
      if (filterStatus === 'CLOSED' && !(a.status === 'PUBLISHED' && !a.isOpen)) return false;
      if (filterStatus === 'DRAFT' && a.status !== 'DRAFT') return false;
      if (filterClass !== 'ALL') {
        const cls = app.classes.find((c) => c.id === filterClass);
        if (cls && !app.isAssignmentForClass(a, cls)) return false;
      }
      return true;
    });

    el.innerHTML = `
      <div class="fade-in space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 class="text-2xl font-extrabold text-slate-800">Bài tập đã giao & Quản lý Link</h2>
            <p class="text-sm text-slate-500">Lấy link gửi Zalo phụ huynh, tạo mã QR cho học sinh quét, hoặc mở thử giao diện học sinh.</p>
          </div>
          <button onclick="app.startNewAssignment()" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm shadow-sm flex items-center gap-1.5 cursor-pointer">
            <i data-lucide="plus" class="w-4 h-4"></i> Tạo bài tập mới
          </button>
        </div>

        <div class="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex flex-wrap gap-3 items-center">
          <select onchange="app.assignmentFilterStatus=this.value; app.renderCurrentTab()" class="px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-bold bg-slate-50">
            <option value="ALL" ${filterStatus === 'ALL' ? 'selected' : ''}>Tất cả trạng thái (${app.assignments.length})</option>
            <option value="OPEN" ${filterStatus === 'OPEN' ? 'selected' : ''}>🟢 Đang mở</option>
            <option value="CLOSED" ${filterStatus === 'CLOSED' ? 'selected' : ''}>🔴 Đã đóng</option>
            <option value="DRAFT" ${filterStatus === 'DRAFT' ? 'selected' : ''}>📝 Bản nháp</option>
          </select>
          <select onchange="app.assignmentFilterClass=this.value; app.renderCurrentTab()" class="px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-bold bg-slate-50">
            <option value="ALL">Tất cả các lớp</option>
            ${app.classes.map((c) => `<option value="${c.id}" ${filterClass === c.id ? 'selected' : ''}>Lớp ${app.esc(c.name)}</option>`).join('')}
          </select>
        </div>

        ${filtered.length === 0 ? `
          <div class="bg-white rounded-3xl border border-dashed border-slate-300 p-12 text-center">
            <p class="font-bold text-slate-600 mb-2">Chưa có bài tập nào phù hợp</p>
            <button onclick="app.startNewAssignment()" class="px-4 py-2 rounded-xl bg-indigo-50 text-indigo-700 font-bold text-sm cursor-pointer">+ Tạo bài tập đầu tiên</button>
          </div>` : `
          <div class="grid grid-cols-1 gap-4">
            ${filtered.map((asg) => {
              const stats = app.getAssignmentCompletionStats(asg);
              const isPublished = asg.status === 'PUBLISHED';
              const classBadge = (asg.classNames && asg.classNames.length) ? asg.classNames.join(', ') : 'Mở tự do';
              return `
                <div class="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div class="flex-1 min-w-0 space-y-2">
                    <div class="flex flex-wrap items-center gap-2">
                      ${!isPublished
                        ? '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">📝 Bản nháp</span>'
                        : asg.isOpen
                          ? '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">🟢 Đang mở</span>'
                          : '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-700">🔴 Đã đóng</span>'}
                      <span class="px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold">${app.esc(asg.subject)} • Khối ${asg.grade || 3}</span>
                      <span class="px-2.5 py-0.5 rounded-lg bg-sky-50 text-sky-700 text-xs font-bold">Lớp: ${app.esc(classBadge)}</span>
                      <span class="text-xs text-slate-500 font-semibold">${(asg.questions || []).length} câu</span>
                    </div>
                    <h4 class="font-extrabold text-slate-800 text-base sm:text-lg truncate">${app.esc(asg.title)}</h4>
                    <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>Hạn nộp: <b>${asg.dueDate ? TimeVN.format(new Date(asg.dueDate).getTime(), false) : 'Không giới hạn'}</b></span>
                      <span>Thời gian: <b>${asg.timeLimitMinutes > 0 ? asg.timeLimitMinutes + ' phút' : 'Tự do'}</b></span>
                      <span>Lượt nộp: <b>${stats.attempts}</b></span>
                    </div>
                    ${isPublished ? `
                      <div class="max-w-md pt-1">
                        <div class="flex justify-between text-xs font-bold mb-1">
                          <span class="text-slate-600">Tiến độ hoàn thành</span>
                          <span class="text-indigo-700">${stats.done}/${stats.total} học sinh (${stats.percent}%)</span>
                        </div>
                        <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div class="h-full bg-gradient-to-r from-indigo-500 to-emerald-500 rounded-full transition-all" style="width:${stats.percent}%"></div>
                        </div>
                      </div>` : ''}
                  </div>

                  <div class="flex flex-wrap gap-2 shrink-0">
                    ${isPublished ? `
                      <button onclick="app.openShareAssignmentModal('${asg.id}')" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer">
                        <i data-lucide="qr-code" class="w-3.5 h-3.5"></i> Lấy Link & QR
                      </button>
                      <button onclick="app.previewAsStudent('${asg.id}')" class="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-900 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer">
                        <i data-lucide="play" class="w-3.5 h-3.5"></i> Làm thử
                      </button>
                      <button onclick="app.selectedProgressExamId='${asg.id}'; app.navigate('progress')" class="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs cursor-pointer">Tiến độ</button>
                      <button onclick="app.selectedReportExamId='${asg.id}'; app.navigate('reports')" class="px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 font-bold text-xs cursor-pointer">Báo cáo</button>
                      <button onclick="app.toggleAssignmentOpen('${asg.id}', ${!asg.isOpen})" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer">${asg.isOpen ? 'Đóng' : 'Mở'}</button>
                    ` : `
                      <button onclick="app.publishAssignmentNow('${asg.id}')" class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer">Giao bài ngay</button>
                    `}
                    <button onclick="app.editAssignment('${asg.id}')" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer">Sửa</button>
                    <button onclick="app.duplicateAssignment('${asg.id}')" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer">Nhân bản</button>
                    <button onclick="app.deleteAssignment('${asg.id}')" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold text-xs cursor-pointer">Xóa</button>
                  </div>
                </div>`;
            }).join('')}
          </div>`}
      </div>`;
  },

  // =========================================================================
  // 5. THEO DÕI TIẾN ĐỘ LÀM BÀI
  // =========================================================================
  renderProgress(app, el) {
    const published = app.assignments.filter((a) => a.status === 'PUBLISHED');
    if ((!app.selectedProgressExamId || !published.some((a) => a.id === app.selectedProgressExamId)) && published.length > 0) {
      app.selectedProgressExamId = published[0].id;
    }
    const mode = app.progressViewMode || 'by-exam'; // 'by-exam' | 'matrix'

    if (mode === 'matrix') {
      if (!app.selectedMatrixClassId || !app.classes.some((c) => c.id === app.selectedMatrixClassId)) {
        app.selectedMatrixClassId = app.classes[0]?.id || '';
      }
      const cls = app.classes.find((c) => c.id === app.selectedMatrixClassId);
      const clsStudents = cls ? app.students.filter((s) => s.classId === cls.id || s.className.toUpperCase() === cls.name.toUpperCase()) : [];
      const clsExams = cls ? published.filter((a) => app.isAssignmentForClass(a, cls)) : [];

      el.innerHTML = `
        <div class="fade-in space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 class="text-2xl font-extrabold text-slate-800">Theo dõi tiến độ làm bài</h2>
              <p class="text-sm text-slate-500">Ma trận tổng hợp tiến độ hoàn thành tất cả bài tập theo từng lớp.</p>
            </div>
            <div class="flex gap-2">
              <button onclick="app.progressViewMode='by-exam'; app.renderCurrentTab()" class="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs cursor-pointer">Theo từng bài tập</button>
              <button onclick="app.progressViewMode='matrix'; app.renderCurrentTab()" class="px-3.5 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs cursor-pointer">Ma trận theo Lớp</button>
            </div>
          </div>

          <div class="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center justify-between gap-3">
            <select onchange="app.selectedMatrixClassId=this.value; app.renderCurrentTab()" class="px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-bold bg-slate-50">
              ${app.classes.length === 0 ? '<option value="">Chưa có lớp học</option>' :
                app.classes.map((c) => `<option value="${c.id}" ${cls && cls.id === c.id ? 'selected' : ''}>Lớp ${app.esc(c.name)}</option>`).join('')}
            </select>
            ${cls ? `
              <button onclick="app.exportClassMatrixReport('${cls.id}')" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer">
                <i data-lucide="file-spreadsheet" class="w-4 h-4"></i> Xuất Excel Ma trận Lớp ${app.esc(cls.name)}
              </button>` : ''}
          </div>

          <div class="bg-white rounded-3xl border border-slate-200/80 overflow-hidden shadow-sm">
            <div class="overflow-x-auto">
              <table class="w-full text-left text-xs sm:text-sm">
                <thead class="bg-slate-50 text-slate-600 text-xs">
                  <tr>
                    <th class="py-3 px-3 sticky left-0 bg-slate-50">Học sinh</th>
                    ${clsExams.map((e, i) => `<th class="py-3 px-3 text-center min-w-[110px]" title="${app.esc(e.title)}">BT${i + 1}: ${app.esc(e.title.slice(0, 14))}...</th>`).join('')}
                    <th class="py-3 px-3 text-center">Hoàn thành</th>
                    <th class="py-3 px-3 text-center">ĐTB</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${!cls || clsStudents.length === 0 ? `<tr><td colspan="${clsExams.length + 3}" class="py-10 text-center text-slate-400">Chưa có học sinh trong lớp này.</td></tr>` :
                    clsStudents.map((st) => {
                      let done = 0;
                      let sum = 0;
                      const cells = clsExams.map((asg) => {
                        const subs = app.submissions.filter(
                          (s) => s.examId === asg.id &&
                            s.studentName.trim().toLowerCase() === st.name.trim().toLowerCase() &&
                            (s.studentClass || '').trim().toUpperCase() === cls.name.toUpperCase()
                        );
                        if (subs.length === 0) {
                          return `<td class="py-2.5 px-3 text-center"><span class="px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 text-[11px] font-bold">Chưa làm</span></td>`;
                        }
                        const best = Math.max(...subs.map((x) => Number(x.score || 0)));
                        done++;
                        sum += best;
                        return `<td class="py-2.5 px-3 text-center"><span class="px-2.5 py-0.5 rounded-full text-xs font-extrabold ${best >= 8 ? 'bg-emerald-100 text-emerald-700' : best >= 5 ? 'bg-sky-100 text-sky-700' : 'bg-amber-100 text-amber-800'}">${best}</span></td>`;
                      }).join('');
                      const avg = done > 0 ? (sum / done).toFixed(1) : '-';
                      return `
                        <tr class="hover:bg-slate-50">
                          <td class="py-2.5 px-3 font-bold text-slate-800 sticky left-0 bg-white">${app.esc(st.name)}</td>
                          ${cells}
                          <td class="py-2.5 px-3 text-center font-bold text-indigo-600">${done}/${clsExams.length}</td>
                          <td class="py-2.5 px-3 text-center font-extrabold text-slate-800">${avg}</td>
                        </tr>`;
                    }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>`;
      return;
    }

    // Sub-mode: Theo từng bài tập
    const exam = published.find((a) => a.id === app.selectedProgressExamId) || null;
    const statusFilter = app.progressStatusFilter || 'ALL';
    const rows = exam ? app.buildStudentProgressRows(exam) : [];
    const doneRows = rows.filter((r) => r.status !== 'NOT_STARTED');
    const notDoneRows = rows.filter((r) => r.status === 'NOT_STARTED');
    const filteredRows = rows.filter((r) => {
      if (statusFilter === 'DONE') return r.status !== 'NOT_STARTED';
      if (statusFilter === 'NOT_DONE') return r.status === 'NOT_STARTED';
      return true;
    });

    el.innerHTML = `
      <div class="fade-in space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 class="text-2xl font-extrabold text-slate-800">Theo dõi tiến độ làm bài</h2>
            <p class="text-sm text-slate-500">Kiểm tra nhanh học sinh đã hoàn thành, nộp muộn hay chưa làm bài để nhắc nhở kịp thời.</p>
          </div>
          <div class="flex gap-2">
            <button onclick="app.progressViewMode='by-exam'; app.renderCurrentTab()" class="px-3.5 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs cursor-pointer">Theo từng bài tập</button>
            <button onclick="app.progressViewMode='matrix'; app.renderCurrentTab()" class="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs cursor-pointer">Ma trận theo Lớp</button>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3">
          <select onchange="app.selectedProgressExamId=this.value; app.renderCurrentTab()" class="flex-1 min-w-[240px] px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-bold bg-slate-50">
            ${published.length === 0 ? '<option value="">Chưa có bài tập đã giao</option>' :
              published.map((e) => `<option value="${e.id}" ${exam && exam.id === e.id ? 'selected' : ''}>${app.esc(e.title)} (${app.esc((e.classNames || []).join(', ') || 'Tất cả')})</option>`).join('')}
          </select>
          <select onchange="app.progressStatusFilter=this.value; app.renderCurrentTab()" class="px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-bold bg-slate-50">
            <option value="ALL" ${statusFilter === 'ALL' ? 'selected' : ''}>Tất cả (${rows.length})</option>
            <option value="DONE" ${statusFilter === 'DONE' ? 'selected' : ''}>Đã làm (${doneRows.length})</option>
            <option value="NOT_DONE" ${statusFilter === 'NOT_DONE' ? 'selected' : ''}>Chưa làm (${notDoneRows.length})</option>
          </select>
          ${exam && notDoneRows.length > 0 ? `
            <button onclick="app.copyNotDoneList('${exam.id}')" class="px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-xs flex items-center gap-1.5 cursor-pointer">
              <i data-lucide="copy" class="w-3.5 h-3.5"></i> Copy DS chưa làm gửi Zalo (${notDoneRows.length})
            </button>` : ''}
        </div>

        ${exam ? `
          <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
            ${this.kpiCard('Tổng HS được giao', rows.length, 'users', 'bg-slate-100 text-slate-700')}
            ${this.kpiCard('Đã hoàn thành', doneRows.length, 'check-circle-2', 'bg-emerald-50 text-emerald-600')}
            ${this.kpiCard('Chưa làm bài', notDoneRows.length, 'alert-circle', 'bg-rose-50 text-rose-600')}
            ${this.kpiCard('Tỉ lệ xong', (rows.length ? Math.round((doneRows.length / rows.length) * 100) : 0) + '%', 'percent', 'bg-indigo-50 text-indigo-600')}
          </div>` : ''}

        <div class="bg-white rounded-3xl border border-slate-200/80 overflow-hidden shadow-sm">
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs sm:text-sm">
              <thead class="bg-slate-50 text-slate-500 text-xs uppercase">
                <tr>
                  <th class="py-3 px-4">STT</th>
                  <th class="py-3 px-4">Học sinh</th>
                  <th class="py-3 px-4">Lớp</th>
                  <th class="py-3 px-4 text-center">Trạng thái</th>
                  <th class="py-3 px-4 text-center">Số lượt</th>
                  <th class="py-3 px-4 text-center">Điểm cao nhất</th>
                  <th class="py-3 px-4 text-right">Nộp gần nhất</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${filteredRows.length === 0 ? `<tr><td colspan="7" class="py-10 text-center text-slate-400">Không có dữ liệu hiển thị.</td></tr>` :
                  filteredRows.map((r, idx) => `
                    <tr class="hover:bg-slate-50">
                      <td class="py-3 px-4 text-slate-400 font-semibold">${idx + 1}</td>
                      <td class="py-3 px-4 font-bold text-slate-800">
                        ${app.esc(r.name)}
                        ${!r.inRoster ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">Ngoài DS</span>' : ''}
                      </td>
                      <td class="py-3 px-4"><span class="px-2 py-0.5 rounded-lg bg-sky-50 text-sky-700 font-bold text-xs">${app.esc(r.className)}</span></td>
                      <td class="py-3 px-4 text-center">
                        ${r.status === 'COMPLETED'
                          ? '<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-xs">✅ Hoàn thành</span>'
                          : r.status === 'LATE'
                            ? '<span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-xs">⏰ Nộp muộn</span>'
                            : '<span class="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold text-xs">⏳ Chưa làm</span>'}
                      </td>
                      <td class="py-3 px-4 text-center font-bold text-slate-700">${r.attempts.length}</td>
                      <td class="py-3 px-4 text-center font-extrabold ${r.bestScore !== null && r.bestScore >= 8 ? 'text-emerald-600' : 'text-indigo-700'}">${r.bestScore !== null ? r.bestScore + '/10' : '-'}</td>
                      <td class="py-3 px-4 text-right text-xs text-slate-500">${r.latest ? TimeVN.format(r.latest.submittedAt) : '-'}</td>
                    </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;
  },

  // =========================================================================
  // 6. BÁO CÁO KẾT QUẢ CHI TIẾT & XUẤT EXCEL
  // =========================================================================
  renderReports(app, el) {
    const published = app.assignments.filter((a) => a.status === 'PUBLISHED');
    if ((!app.selectedReportExamId || !published.some((a) => a.id === app.selectedReportExamId)) && published.length > 0) {
      app.selectedReportExamId = published[0].id;
    }
    const exam = published.find((a) => a.id === app.selectedReportExamId) || null;
    const examSubs = exam ? app.submissions.filter((s) => s.examId === exam.id) : [];
    const viewMode = app.reportScoreMode || 'best'; // 'best' | 'latest' | 'avg'

    // Gom theo học sinh
    const stuMap = new Map();
    examSubs.forEach((s) => {
      const k = `${s.studentName.trim().toLowerCase()}|${(s.studentClass || '').trim().toUpperCase()}`;
      if (!stuMap.has(k)) stuMap.set(k, { name: s.studentName.trim(), className: (s.studentClass || '').trim().toUpperCase(), attempts: [] });
      stuMap.get(k).attempts.push(s);
    });

    const grouped = Array.from(stuMap.values()).map((g) => {
      g.attempts.sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
      const latest = g.attempts[0];
      const best = g.attempts.reduce((m, c) => ((c.score || 0) >= (m.score || 0) ? c : m), g.attempts[0]);
      const avgScore = Math.round((g.attempts.reduce((sum, c) => sum + Number(c.score || 0), 0) / g.attempts.length) * 10) / 10;
      const shownSub = viewMode === 'latest' ? latest : best;
      const displayScore = viewMode === 'avg' ? avgScore : shownSub.score;
      return { ...g, latest, best, shownSub, displayScore };
    }).sort((a, b) => b.displayScore - a.displayScore);

    const roster = exam ? app.getRosterForAssignment(exam) : [];
    const doneCount = grouped.length;
    const notDoneCount = Math.max(0, roster.length - doneCount);
    const avgClassScore = doneCount > 0 ? Math.round((grouped.reduce((s, g) => s + Number(g.displayScore || 0), 0) / doneCount) * 10) / 10 : 0;
    const maxScore = doneCount > 0 ? Math.max(...grouped.map((g) => Number(g.displayScore || 0))) : 0;
    const avgDuration = doneCount > 0 ? Math.round(grouped.reduce((s, g) => s + Number(g.latest.durationSec || 0), 0) / doneCount) : 0;

    // Phân tích từng câu hỏi
    const questionStats = (exam?.questions || []).map((q, qi) => {
      let ok = 0;
      let total = 0;
      examSubs.forEach((sub) => {
        if (!Array.isArray(sub.answers)) return;
        total++;
        if (ExcelTools.isAnswerCorrect(q, sub.answers[qi])) ok++;
      });
      const pct = total > 0 ? Math.round((ok / total) * 100) : 0;
      return { qi, q, ok, total, pct };
    });

    el.innerHTML = `
      <div class="fade-in space-y-6">
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-3 no-print">
          <div>
            <h2 class="text-2xl font-extrabold text-slate-800">Báo cáo kết quả chi tiết</h2>
            <p class="text-sm text-slate-500">Phân tích điểm số, độ khó từng câu hỏi, xem bài làm & xuất file Excel 4 bảng chi tiết.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="app.exportSelectedReportExcel()" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer">
              <i data-lucide="file-spreadsheet" class="w-4 h-4"></i> Xuất Excel chi tiết (.xlsx)
            </button>
            <button onclick="window.print()" class="px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer">
              <i data-lucide="printer" class="w-4 h-4"></i> In / Xuất PDF
            </button>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap gap-3 items-center no-print">
          <select onchange="app.selectedReportExamId=this.value; app.renderCurrentTab()" class="flex-1 min-w-[240px] px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-bold bg-slate-50">
            ${published.length === 0 ? '<option value="">Chưa có bài tập đã giao</option>' :
              published.map((e) => `<option value="${e.id}" ${exam && exam.id === e.id ? 'selected' : ''}>${app.esc(e.title)} (${app.esc((e.classNames || []).join(', ') || 'Tất cả')})</option>`).join('')}
          </select>
          <select onchange="app.reportScoreMode=this.value; app.renderCurrentTab()" class="px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-bold bg-slate-50">
            <option value="best" ${viewMode === 'best' ? 'selected' : ''}>Hiển thị: Điểm cao nhất</option>
            <option value="latest" ${viewMode === 'latest' ? 'selected' : ''}>Hiển thị: Lượt gần nhất</option>
            <option value="avg" ${viewMode === 'avg' ? 'selected' : ''}>Hiển thị: Trung bình các lượt</option>
          </select>
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          ${this.kpiCard('Đã nộp / Sĩ số', `${doneCount}/${Math.max(roster.length, doneCount)}`, 'user-check', 'bg-indigo-50 text-indigo-600')}
          ${this.kpiCard('Chưa làm', notDoneCount, 'user-x', 'bg-rose-50 text-rose-600')}
          ${this.kpiCard('Điểm TB lớp', avgClassScore + '/10', 'award', 'bg-emerald-50 text-emerald-600')}
          ${this.kpiCard('Điểm cao nhất', maxScore + '/10', 'trophy', 'bg-amber-50 text-amber-600')}
          ${this.kpiCard('Thời gian TB', avgDuration + 's', 'timer', 'bg-sky-50 text-sky-600')}
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div class="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm">
            <h3 class="font-bold text-slate-800 text-sm mb-3">Tỉ lệ hoàn thành bài tập</h3>
            <div class="h-56"><canvas id="chart-report-completion"></canvas></div>
          </div>
          <div class="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm">
            <h3 class="font-bold text-slate-800 text-sm mb-3">Phổ điểm học sinh (Thang 10)</h3>
            <div class="h-56"><canvas id="chart-report-scores"></canvas></div>
          </div>
        </div>

        <!-- Phân tích từng câu hỏi -->
        <div class="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-sm space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="font-extrabold text-slate-800 text-base">Phân tích tỉ lệ làm đúng theo từng câu hỏi</h3>
            <span class="text-xs text-slate-500">Tổng ${examSubs.length} lượt nộp</span>
          </div>
          ${questionStats.length === 0 ? '<p class="text-sm text-slate-400">Chưa có câu hỏi.</p>' : `
            <div class="space-y-3">
              ${questionStats.map((qs) => `
                <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
                  <div class="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <p class="text-xs sm:text-sm font-bold text-slate-800 flex-1">
                      <span class="text-indigo-700">Câu ${qs.qi + 1}:</span> ${app.esc(qs.q.text)}
                    </p>
                    <span class="px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                      qs.total === 0 ? 'bg-slate-200 text-slate-600' :
                      qs.pct >= 80 ? 'bg-emerald-100 text-emerald-700' :
                      qs.pct >= 50 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-700'
                    }">${qs.ok}/${qs.total} đúng (${qs.pct}%)</span>
                  </div>
                  <div class="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div class="h-full rounded-full ${qs.pct >= 80 ? 'bg-emerald-500' : qs.pct >= 50 ? 'bg-amber-500' : 'bg-rose-500'}" style="width:${qs.pct}%"></div>
                  </div>
                </div>`).join('')}
            </div>`}
        </div>

        <!-- Bảng điểm chi tiết học sinh -->
        <div class="bg-white rounded-3xl border border-slate-200/80 overflow-hidden shadow-sm">
          <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 class="font-extrabold text-slate-800 text-base">Bảng điểm chi tiết học sinh</h3>
            <span class="text-xs text-slate-500">${grouped.length} học sinh đã nộp</span>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs sm:text-sm">
              <thead class="bg-slate-50 text-slate-500 text-xs uppercase">
                <tr>
                  <th class="py-3 px-4">STT</th>
                  <th class="py-3 px-4">Họ và tên</th>
                  <th class="py-3 px-4">Lớp</th>
                  <th class="py-3 px-4 text-center">Số lượt</th>
                  <th class="py-3 px-4 text-center">Câu đúng</th>
                  <th class="py-3 px-4 text-center">Điểm</th>
                  <th class="py-3 px-4 text-center">Khen / Nhận xét</th>
                  <th class="py-3 px-4 text-right no-print">Chi tiết</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${grouped.length === 0 ? `<tr><td colspan="8" class="py-10 text-center text-slate-400">Chưa có học sinh nào nộp bài tập này.</td></tr>` :
                  grouped.map((g, i) => `
                    <tr class="hover:bg-slate-50">
                      <td class="py-3 px-4 text-slate-400 font-bold">${i + 1}</td>
                      <td class="py-3 px-4 font-bold text-slate-800">${app.esc(g.name)}</td>
                      <td class="py-3 px-4"><span class="px-2 py-0.5 rounded-lg bg-sky-50 text-sky-700 font-bold text-xs">${app.esc(g.className)}</span></td>
                      <td class="py-3 px-4 text-center font-bold text-indigo-600">${g.attempts.length}</td>
                      <td class="py-3 px-4 text-center font-bold text-slate-700">${g.shownSub.correctCount}/${g.shownSub.totalQuestions}</td>
                      <td class="py-3 px-4 text-center font-extrabold ${g.displayScore >= 8 ? 'text-emerald-600' : g.displayScore >= 5 ? 'text-indigo-700' : 'text-rose-600'}">${g.displayScore}</td>
                      <td class="py-3 px-4 text-center text-xs">
                        ${g.latest.teacherSticker ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">${app.esc(g.latest.teacherSticker)}</span>` : '<span class="text-slate-400">-</span>'}
                      </td>
                      <td class="py-3 px-4 text-right no-print">
                        <button onclick="app.openSubmissionDetailModal('${g.shownSub.id}')" class="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs cursor-pointer">Xem bài & Chấm</button>
                      </td>
                    </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;

    setTimeout(() => {
      const c1 = document.getElementById('chart-report-completion');
      if (c1 && window.Chart) {
        app.charts.completion = new Chart(c1, {
          type: 'doughnut',
          data: {
            labels: ['Đã hoàn thành', 'Chưa làm'],
            datasets: [{ data: [doneCount, notDoneCount], backgroundColor: ['#10b981', '#e2e8f0'], borderWidth: 0 }]
          },
          options: { responsive: true, maintainAspectRatio: false, cutout: '65%' }
        });
      }
      const c2 = document.getElementById('chart-report-scores');
      if (c2 && window.Chart) {
        const buckets = [0, 0, 0, 0];
        grouped.forEach((g) => {
          const sc = Number(g.displayScore || 0);
          if (sc < 5) buckets[0]++;
          else if (sc < 7) buckets[1]++;
          else if (sc < 9) buckets[2]++;
          else buckets[3]++;
        });
        app.charts.scores = new Chart(c2, {
          type: 'bar',
          data: {
            labels: ['Cần cố gắng (<5)', 'Đạt (5-6.9)', 'Khá (7-8.9)', 'Giỏi (9-10)'],
            datasets: [{ label: 'Số học sinh', data: buckets, backgroundColor: ['#f43f5e', '#f59e0b', '#0ea5e9', '#10b981'], borderRadius: 10 }]
          },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
        });
      }
    }, 40);
  },

  // =========================================================================
  // 7. DATABASE GOOGLE SHEET, ĐỒNG BỘ TỰ ĐỘNG & CÀI ĐẶT
  // =========================================================================
  renderSyncSettings(app, el) {
    if (!app.isAdmin()) {
      el.innerHTML = `
        <div class="fade-in max-w-xl mx-auto bg-white rounded-3xl border border-rose-200 p-8 text-center shadow-sm space-y-3">
          <div class="w-12 h-12 mx-auto rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
            <i data-lucide="shield-alert" class="w-6 h-6"></i>
          </div>
          <h2 class="text-xl font-extrabold text-slate-800">Không có quyền truy cập</h2>
          <p class="text-sm text-slate-500">Chỉ <b>Quản trị viên</b> mới có quyền xem Database Google Sheet và quản lý hoặc xóa tài khoản giáo viên.</p>
          <button onclick="app.navigate('dashboard')" class="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer">← Quay lại Tổng quan</button>
        </div>`;
      return;
    }

    const apiUrl = SheetSync.getApiUrl();
    const autoSync = SheetSync.isAutoSync();
    const intervalSec = SheetSync.getIntervalSec();
    const lastSync = SheetSync.getLastSyncAt();
    const meta = SheetSync.getSpreadsheetMeta();
    const logs = SheetSync.getLogs();
    const geminiKey = localStorage.getItem('edukids_gemini_key') || '';

    el.innerHTML = `
      <div class="fade-in space-y-6 max-w-4xl">
        <div>
          <h2 class="text-2xl font-extrabold text-slate-800">Database Google Sheet & Đồng bộ tự động</h2>
          <p class="text-sm text-slate-500">Lưu toàn bộ Lớp học, Học sinh, Bài tập và Bài nộp trực tiếp lên Google Sheet làm CSDL đám mây.</p>
        </div>

        <!-- Cấu hình kết nối Google Sheet -->
        <div class="bg-white rounded-3xl border border-indigo-200/80 p-5 sm:p-6 shadow-sm space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-extrabold text-slate-800 text-base flex items-center gap-2">
              <i data-lucide="database" class="w-5 h-5 text-indigo-600"></i> Kết nối Google Apps Script Web App
            </h3>
            ${meta.url ? `<a href="${app.esc(meta.url)}" target="_blank" rel="noopener" class="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-xs flex items-center gap-1.5 hover:bg-emerald-100"><i data-lucide="external-link" class="w-3.5 h-3.5"></i> Mở Google Sheet (${app.esc(meta.name || 'CSDL')})</a>` : ''}
          </div>

          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">URL Web App từ Google Apps Script (/exec)</label>
            <input id="sync-api-url" value="${app.esc(apiUrl)}" placeholder="https://script.google.com/macros/s/.../exec" class="w-full px-4 py-2.5 rounded-xl border border-slate-300 font-mono text-xs sm:text-sm focus:outline-none focus:border-indigo-500">
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <label class="flex items-center gap-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
              <input id="sync-auto-toggle" type="checkbox" ${autoSync ? 'checked' : ''} onchange="app.saveSyncPreferences()" class="w-4 h-4 accent-indigo-600">
              <div>
                <p class="text-xs font-bold text-slate-800">Tự động đồng bộ hai chiều</p>
                <p class="text-[11px] text-slate-500">Tự đẩy thay đổi & nhận bài nộp mới từ HS</p>
              </div>
            </label>
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-slate-700">Chu kỳ đồng bộ:</span>
              <select id="sync-interval-select" onchange="app.saveSyncPreferences()" class="px-3 py-1.5 rounded-xl border bg-white text-xs font-bold">
                <option value="15" ${intervalSec === 15 ? 'selected' : ''}>Mỗi 15 giây</option>
                <option value="30" ${intervalSec === 30 ? 'selected' : ''}>Mỗi 30 giây</option>
                <option value="60" ${intervalSec === 60 ? 'selected' : ''}>Mỗi 60 giây</option>
              </select>
            </div>
          </div>

          <div class="flex flex-wrap gap-2.5">
            <button onclick="app.testAndSaveSheetUrl()" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm shadow-sm cursor-pointer">🔌 Lưu & Khởi tạo 5 Sheet</button>
            <button onclick="app.manualPushAllToSheet()" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm cursor-pointer">☁️ Đồng bộ toàn bộ ngay</button>
            <button onclick="app.clearSheetUrl()" class="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs cursor-pointer">Ngắt kết nối</button>
          </div>
          <p class="text-xs text-slate-500">Lần đồng bộ gần nhất (GMT+7 Hà Nội): <b>${lastSync ? TimeVN.format(lastSync) : 'Chưa đồng bộ'}</b></p>
        </div>

        <!-- Quản lý tài khoản giáo viên (Sheet GIAOVIEN) -->
        ${app.isAdmin() ? `
        <div class="bg-white rounded-3xl border border-violet-200/80 p-5 sm:p-6 shadow-sm space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="font-extrabold text-slate-800 text-base flex items-center gap-2">
                <i data-lucide="shield-check" class="w-5 h-5 text-violet-600"></i> Quản lý Tài khoản Giáo viên (Sheet GIAOVIEN)
              </h3>
              <p class="text-xs text-slate-500">Đồng bộ danh sách giáo viên, phân quyền và theo dõi thời gian đăng nhập theo giờ Hà Nội (GMT+7).</p>
            </div>
            <button onclick="app.openTeacherAccountModal()" class="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer">
              <i data-lucide="user-plus" class="w-3.5 h-3.5"></i> Thêm tài khoản GV
            </button>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs sm:text-sm">
              <thead class="bg-slate-50 text-slate-500 text-xs uppercase">
                <tr>
                  <th class="py-2.5 px-3">Giáo viên</th>
                  <th class="py-2.5 px-3">Email</th>
                  <th class="py-2.5 px-3">Trường / SĐT</th>
                  <th class="py-2.5 px-3 text-center">Trạng thái</th>
                  <th class="py-2.5 px-3 text-right">Đăng nhập gần nhất</th>
                  <th class="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${(app.teachers || []).length === 0 ? `<tr><td colspan="6" class="py-6 text-center text-slate-400">Chưa có tài khoản giáo viên nào.</td></tr>` :
                  (app.teachers || []).map((t) => {
                    const tid = t.id || t.uid;
                    const isSelf = tid === app.user.uid;
                    return `
                    <tr class="hover:bg-slate-50">
                      <td class="py-2.5 px-3">
                        <p class="font-bold text-slate-800">${app.esc(t.name)} ${isSelf ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px]">Đang dùng</span>' : ''}</p>
                        <p class="text-[11px] text-slate-400">${app.esc(t.role || 'Giáo viên')}</p>
                      </td>
                      <td class="py-2.5 px-3 font-mono text-xs text-slate-600">${app.esc(t.email)}</td>
                      <td class="py-2.5 px-3 text-xs text-slate-600">${app.esc(t.school || '-')}${t.phone ? ' • ' + app.esc(t.phone) : ''}</td>
                      <td class="py-2.5 px-3 text-center">
                        <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${t.status === 'Đã khóa' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}">${app.esc(t.status || 'Đang hoạt động')}</span>
                      </td>
                      <td class="py-2.5 px-3 text-right text-xs text-slate-500">${t.lastLoginAt ? TimeVN.format(t.lastLoginAt) : '-'}</td>
                      <td class="py-2.5 px-3 text-right whitespace-nowrap space-x-2">
                        <button onclick="app.openTeacherAccountModal('${app.esc(tid)}')" class="text-indigo-600 font-bold text-xs hover:underline cursor-pointer">Sửa</button>
                        ${!isSelf ? `
                          <button onclick="app.toggleTeacherStatus('${app.esc(tid)}')" class="text-amber-600 font-bold text-xs hover:underline cursor-pointer">${t.status === 'Đã khóa' ? 'Mở khóa' : 'Khóa'}</button>
                          <button onclick="app.deleteTeacherAccount('${app.esc(tid)}')" class="text-rose-500 font-bold text-xs hover:underline cursor-pointer">Xóa</button>
                        ` : ''}
                      </td>
                    </tr>`;
                  }).join('')}
              </tbody>
            </table>
          </div>
        </div>` : ''}

        <!-- Hướng dẫn tạo Google Sheet Database trong 2 phút -->
        <div class="bg-gradient-to-br from-sky-50 to-indigo-50 rounded-3xl border border-sky-200 p-5 sm:p-6 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-extrabold text-indigo-900 text-base">📘 Hướng dẫn tạo Database Google Sheet (chỉ 2 phút)</h3>
            <div class="flex gap-2">
              <button onclick="app.copyCodeGs()" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer">📋 Sao chép mã Code.gs</button>
              <button onclick="app.downloadCodeGs()" class="px-3.5 py-2 rounded-xl bg-white border border-indigo-200 text-indigo-700 font-bold text-xs cursor-pointer">⬇️ Tải file Code.gs</button>
            </div>
          </div>
          <ol class="space-y-2 text-xs sm:text-sm text-slate-700 list-decimal pl-5">
            <li>Mở <a href="https://sheets.new" target="_blank" rel="noopener" class="text-indigo-700 font-bold underline">sheets.new</a> để tạo một Google Sheet mới trên Google Drive của thầy/cô.</li>
            <li>Trên thanh menu Google Sheet, chọn <b>Tiện ích mở rộng (Extensions) → Apps Script</b>.</li>
            <li>Xóa đoạn code mặc định, bấm nút <b>Sao chép mã Code.gs</b> ở trên rồi dán vào và bấm Lưu (Ctrl + S).</li>
            <li>Bấm <b>Triển khai (Deploy) → Tùy chọn triển khai mới (New deployment)</b> → chọn loại <b>Ứng dụng web (Web app)</b> → mục <i>Ai có quyền truy cập</i> chọn <b>Bất kỳ ai (Anyone)</b> → Bấm <b>Triển khai</b>.</li>
            <li>Sao chép URL Web App (có đuôi <code class="bg-white px-1.5 py-0.5 rounded">/exec</code>), dán vào ô phía trên và bấm <b>Lưu & Khởi tạo 5 Sheet</b>. Hệ thống sẽ tự tạo sẵn 5 bảng theo giờ Hà Nội (GMT+7): <b>GIAOVIEN, LopHoc, HocSinh, BaiTap, BaiNop</b>!</li>
          </ol>
        </div>

        <!-- Nhật ký đồng bộ & Sao lưu / Dữ liệu mẫu -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div class="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm space-y-3">
            <h3 class="font-extrabold text-slate-800 text-sm">Nhật ký đồng bộ (GMT+7)</h3>
            <div class="max-h-52 overflow-y-auto space-y-2 text-xs">
              ${logs.length === 0 ? '<p class="text-slate-400">Chưa có hoạt động đồng bộ.</p>' :
                logs.map((l) => `
                  <div class="p-2.5 rounded-xl ${l.type === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-slate-50 text-slate-700'}">
                    <span class="text-[10px] text-slate-400 block">${TimeVN.format(l.time)}</span>
                    <span class="font-semibold">${app.esc(l.message)}</span>
                  </div>`).join('')}
            </div>
          </div>

          <div class="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-sm space-y-3">
            <h3 class="font-extrabold text-slate-800 text-sm">Hồ sơ cá nhân & Sao lưu</h3>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input id="set-teacher-name" value="${app.esc(app.user.name)}" placeholder="Họ và tên" class="px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold">
              <input id="set-teacher-school" value="${app.esc(app.user.school || '')}" placeholder="Trường Tiểu học..." class="px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm">
            </div>
            <div class="flex gap-2">
              <input id="set-teacher-phone" value="${app.esc(app.user.phone || '')}" placeholder="Số điện thoại" class="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm">
              <button onclick="app.updateTeacherName()" class="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs cursor-pointer">Lưu hồ sơ</button>
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-500 mb-1">Gemini API Key (tùy chọn để AI tạo câu hỏi từ file PDF/Word)</label>
              <div class="flex gap-2">
                <input id="set-gemini-key" type="password" value="${app.esc(geminiKey)}" placeholder="AIzaSy..." class="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono">
                <button onclick="app.saveGeminiKey()" class="px-3.5 py-2 rounded-xl bg-slate-800 text-white font-bold text-xs cursor-pointer">Lưu</button>
              </div>
            </div>
            <div class="flex flex-wrap gap-2 pt-1">
              <button onclick="app.exportBackupJSON()" class="px-3.5 py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-xs cursor-pointer">📥 Sao lưu JSON</button>
              <label class="px-3.5 py-2 rounded-xl bg-sky-50 text-sky-700 border border-sky-200 font-bold text-xs cursor-pointer">
                📤 Khôi phục JSON
                <input type="file" accept=".json" class="hidden" onchange="app.importBackupJSON(event)">
              </label>
              <button onclick="app.seedSampleData(true)" class="px-3.5 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 font-bold text-xs cursor-pointer">✨ Nạp dữ liệu mẫu Tiểu học</button>
            </div>
          </div>
        </div>
      </div>`;
  }
};
