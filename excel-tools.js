/**
 * excel-tools.js
 * Hỗ trợ nhập/xuất file Excel (.xlsx) dễ dàng cho giáo viên Tiểu học
 * Sử dụng thư viện SheetJS (XLSX)
 */

const ExcelTools = {
  ensureXLSX() {
    if (!window.XLSX) {
      throw new Error('Thư viện SheetJS (XLSX) chưa sẵn sàng. Vui lòng kiểm tra kết nối mạng.');
    }
  },

  setColWidths(ws, widths) {
    ws['!cols'] = widths.map((w) => ({ wch: w }));
  },

  normalizeHeader(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]/g, '');
  },

  downloadStudentTemplate() {
    this.ensureXLSX();
    const rows = [
      { 'STT': 1, 'Họ và tên': 'Nguyễn Minh Anh', 'Lớp': '3A1', 'Mã HS': '3A1-01', 'SĐT phụ huynh': '0912345678', 'Ghi chú': '' },
      { 'STT': 2, 'Họ và tên': 'Trần Gia Bảo', 'Lớp': '3A1', 'Mã HS': '3A1-02', 'SĐT phụ huynh': '0987654321', 'Ghi chú': '' },
      { 'STT': 3, 'Họ và tên': 'Lê Ngọc Hân', 'Lớp': '3A1', 'Mã HS': '3A1-03', 'SĐT phụ huynh': '', 'Ghi chú': 'Học sinh giỏi' }
    ];
    const ws = XLSX.utils.json_to_sheet(rows);
    this.setColWidths(ws, [6, 26, 10, 12, 16, 22]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'MauDanhSachHS');
    XLSX.writeFile(wb, 'Mau_DanhSach_HocSinh_TieuHoc.xlsx');
  },

  async parseStudentImportFile(file, existingClasses, teacherId, fallbackClassId = '') {
    this.ensureXLSX();
    const wb = XLSX.read(await file.arrayBuffer());
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rawRows = XLSX.utils.sheet_to_json(sheet);

    const createdClasses = [];
    const classMap = new Map(existingClasses.map((c) => [c.name.toUpperCase(), c]));
    const fallbackClass = existingClasses.find((c) => c.id === fallbackClassId) || existingClasses[0] || null;
    const addedStudents = [];
    const now = Date.now();

    rawRows.forEach((row, idx) => {
      const normalizedEntries = Object.entries(row).map(([k, v]) => [this.normalizeHeader(k), v]);
      const pick = (keys, fallbackIdx = -1) => {
        for (const k of keys) {
          const hit = normalizedEntries.find(([nk]) => nk.includes(k));
          if (hit && hit[1] !== undefined && hit[1] !== null && String(hit[1]).trim() !== '') {
            return String(hit[1]).trim();
          }
        }
        if (fallbackIdx >= 0 && Object.values(row)[fallbackIdx] !== undefined) {
          return String(Object.values(row)[fallbackIdx]).trim();
        }
        return '';
      };

      const name = pick(['hovaten', 'hoten', 'tenhocsinh', 'fullname', 'name'], 1);
      if (!name) return;

      let className = pick(['tenlop', 'lop', 'class'], 2).toUpperCase();
      if (!className && fallbackClass) className = fallbackClass.name.toUpperCase();
      if (!className) className = '3A1';

      let cls = classMap.get(className);
      if (!cls) {
        const gradeMatch = className.match(/^([1-5])/);
        cls = {
          id: 'cls-' + now + '-' + createdClasses.length,
          teacherId,
          name: className,
          grade: gradeMatch ? Number(gradeMatch[1]) : 3,
          schoolYear: '2026 - 2027',
          teacherName: '',
          note: 'Tạo tự động khi nhập Excel',
          createdAt: now,
          updatedAt: now
        };
        classMap.set(className, cls);
        createdClasses.push(cls);
      }

      const studentCode = pick(['mahs', 'sothutu', 'stt']) || `${cls.name}-${String(idx + 1).padStart(2, '0')}`;
      const parentPhone = pick(['sdt', 'dienthoai', 'phone', 'phuhuynh']);
      const note = pick(['ghichu', 'note']);

      addedStudents.push({
        id: 'stu-' + now + '-' + idx + '-' + Math.random().toString(36).slice(2, 5),
        teacherId,
        studentCode,
        name,
        classId: cls.id,
        className: cls.name,
        parentPhone,
        note,
        createdAt: now,
        updatedAt: now
      });
    });

    return { addedStudents, createdClasses };
  },

  exportStudents(students, label = 'TatCa') {
    this.ensureXLSX();
    const rows = students.map((s, i) => ({
      'STT': i + 1,
      'Mã HS': s.studentCode || '',
      'Họ và tên': s.name,
      'Lớp': s.className,
      'SĐT Phụ huynh': s.parentPhone || '',
      'Ghi chú': s.note || ''
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    this.setColWidths(ws, [6, 12, 26, 10, 16, 24]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'DanhSachHocSinh');
    const safeLabel = String(label).replace(/[^a-zA-Z0-9_-]/g, '_');
    XLSX.writeFile(wb, `DanhSach_HocSinh_${safeLabel}.xlsx`);
  },

  exportAssignmentReport(assignment, rosterStudents, examSubmissions) {
    this.ensureXLSX();
    const wb = XLSX.utils.book_new();

    // Nhóm bài nộp theo học sinh
    const stuMap = new Map();
    examSubmissions.forEach((s) => {
      const key = `${s.studentName.trim().toLowerCase()}|${(s.studentClass || '').trim().toUpperCase()}`;
      if (!stuMap.has(key)) stuMap.set(key, []);
      stuMap.get(key).push(s);
    });

    const completedRows = [];
    let sumBest = 0;
    let sumDuration = 0;

    Array.from(stuMap.values()).forEach((attempts, idx) => {
      attempts.sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
      const latest = attempts[0];
      const best = attempts.reduce((m, c) => ((c.score || 0) >= (m.score || 0) ? c : m), attempts[0]);
      sumBest += Number(best.score || 0);
      sumDuration += Number(latest.durationSec || 0);
      completedRows.push({
        'STT': idx + 1,
        'Họ và tên': latest.studentName,
        'Lớp': latest.studentClass,
        'Số lượt nộp': attempts.length,
        'Điểm cao nhất': best.score,
        'Điểm gần nhất': latest.score,
        'Số câu đúng (gần nhất)': `${latest.correctCount}/${latest.totalQuestions}`,
        'Tỉ lệ đúng (%)': `${Math.round(((best.correctCount || 0) / (best.totalQuestions || 1)) * 100)}%`,
        'Thời gian làm (giây)': latest.durationSec || 0,
        'Nhãn / Nhận xét GV': [latest.teacherSticker, latest.teacherNote].filter(Boolean).join(' - '),
        'Nộp lúc (GMT+7)': latest.submittedAt ? TimeVN.format(latest.submittedAt) : ''
      });
    });

    // Học sinh chưa làm bài
    const doneKeys = new Set(stuMap.keys());
    const notDoneStudents = rosterStudents.filter((st) => {
      const k = `${st.name.trim().toLowerCase()}|${(st.className || '').trim().toUpperCase()}`;
      return !doneKeys.has(k);
    });

    const notDoneRows = notDoneStudents.map((st, idx) => ({
      'STT': idx + 1,
      'Mã HS': st.studentCode || '',
      'Họ và tên': st.name,
      'Lớp': st.className,
      'SĐT Phụ huynh': st.parentPhone || '',
      'Trạng thái': 'Chưa làm bài'
    }));

    // Sheet 1: Tổng quan
    const doneCount = completedRows.length;
    const totalRoster = Math.max(rosterStudents.length, doneCount);
    const avgScore = doneCount > 0 ? Math.round((sumBest / doneCount) * 10) / 10 : 0;
    const avgSec = doneCount > 0 ? Math.round(sumDuration / doneCount) : 0;

    const overviewRows = [
      { 'Thông tin': 'Tiêu đề bài tập', 'Giá trị': assignment.title },
      { 'Thông tin': 'Môn học / Khối', 'Giá trị': `${assignment.subject} - Khối ${assignment.grade}` },
      { 'Thông tin': 'Lớp được giao', 'Giá trị': (assignment.classNames || []).join(', ') || 'Tất cả' },
      { 'Thông tin': 'Hạn nộp (GMT+7)', 'Giá trị': assignment.dueDate ? TimeVN.format(new Date(assignment.dueDate).getTime(), false) : 'Không giới hạn' },
      { 'Thông tin': 'Tổng số câu hỏi', 'Giá trị': (assignment.questions || []).length },
      { 'Thông tin': 'Sĩ số lớp được giao', 'Giá trị': totalRoster },
      { 'Thông tin': 'Số học sinh đã làm', 'Giá trị': doneCount },
      { 'Thông tin': 'Số học sinh chưa làm', 'Giá trị': notDoneRows.length },
      { 'Thông tin': 'Tỉ lệ hoàn thành', 'Giá trị': `${totalRoster > 0 ? Math.round((doneCount / totalRoster) * 100) : 0}%` },
      { 'Thông tin': 'Điểm trung bình (thang 10)', 'Giá trị': avgScore },
      { 'Thông tin': 'Thời gian làm trung bình', 'Giá trị': `${avgSec} giây` },
      { 'Thông tin': 'Ngày xuất báo cáo (GMT+7)', 'Giá trị': TimeVN.format(Date.now()) }
    ];
    const wsOverview = XLSX.utils.json_to_sheet(overviewRows);
    this.setColWidths(wsOverview, [28, 45]);
    XLSX.utils.book_append_sheet(wb, wsOverview, '1_TongQuan');

    // Sheet 2: Kết quả HS
    const wsDone = XLSX.utils.json_to_sheet(
      completedRows.length ? completedRows : [{ 'Thông báo': 'Chưa có học sinh nào nộp bài.' }]
    );
    this.setColWidths(wsDone, [6, 24, 10, 12, 14, 14, 18, 14, 18, 28, 20]);
    XLSX.utils.book_append_sheet(wb, wsDone, '2_KetQuaHocSinh');

    // Sheet 3: Chưa làm bài
    const wsNotDone = XLSX.utils.json_to_sheet(
      notDoneRows.length ? notDoneRows : [{ 'Thông báo': 'Tất cả học sinh trong danh sách lớp đã hoàn thành bài tập!' }]
    );
    this.setColWidths(wsNotDone, [6, 12, 26, 10, 16, 16]);
    XLSX.utils.book_append_sheet(wb, wsNotDone, '3_ChuaLamBai');

    // Sheet 4: Phân tích từng câu hỏi
    const qs = assignment.questions || [];
    const qRows = qs.map((q, qi) => {
      let correctTotal = 0;
      let attemptTotal = 0;
      examSubmissions.forEach((sub) => {
        if (!Array.isArray(sub.answers)) return;
        attemptTotal++;
        if (this.isAnswerCorrect(q, sub.answers[qi])) correctTotal++;
      });
      const pct = attemptTotal > 0 ? Math.round((correctTotal / attemptTotal) * 100) : 0;
      return {
        'Câu': `Câu ${qi + 1}`,
        'Dạng câu hỏi': q.type === 'tf' ? 'Đúng/Sai' : q.type === 'fill' ? 'Điền đáp án' : 'Trắc nghiệm',
        'Nội dung câu hỏi': q.text,
        'Số lượt trả lời đúng': correctTotal,
        'Tổng lượt nộp': attemptTotal,
        'Tỉ lệ làm đúng (%)': `${pct}%`,
        'Mức độ nắm bài': pct >= 80 ? 'Tốt' : pct >= 50 ? 'Trung bình' : 'Cần ôn lại'
      };
    });
    const wsQuestions = XLSX.utils.json_to_sheet(qRows);
    this.setColWidths(wsQuestions, [8, 14, 52, 18, 14, 18, 16]);
    XLSX.utils.book_append_sheet(wb, wsQuestions, '4_PhanTichCauHoi');

    const safeTitle = String(assignment.title || 'BaoCao').slice(0, 28).replace(/[^a-zA-Z0-9_-]/g, '_');
    XLSX.writeFile(wb, `BaoCao_BaiTap_${safeTitle}.xlsx`);
  },

  exportClassMatrix(cls, classStudents, classAssignments, submissions) {
    this.ensureXLSX();
    const rows = classStudents.map((st, idx) => {
      const row = {
        'STT': idx + 1,
        'Mã HS': st.studentCode || '',
        'Họ và tên': st.name,
        'Lớp': cls.name
      };
      let done = 0;
      let sumScore = 0;
      classAssignments.forEach((asg, ai) => {
        const colName = `BT${ai + 1}: ${asg.title.slice(0, 20)}`;
        const stuSubs = submissions.filter(
          (s) => s.examId === asg.id &&
            s.studentName.trim().toLowerCase() === st.name.trim().toLowerCase() &&
            (s.studentClass || '').trim().toUpperCase() === cls.name.toUpperCase()
        );
        if (stuSubs.length > 0) {
          const best = Math.max(...stuSubs.map((s) => Number(s.score || 0)));
          row[colName] = best;
          done++;
          sumScore += best;
        } else {
          row[colName] = 'Chưa làm';
        }
      });
      row['Hoàn thành'] = `${done}/${classAssignments.length}`;
      row['Điểm TB'] = done > 0 ? Math.round((sumScore / done) * 10) / 10 : '-';
      return row;
    });

    const ws = XLSX.utils.json_to_sheet(
      rows.length ? rows : [{ 'Thông báo': 'Lớp chưa có học sinh.' }]
    );
    const widths = [6, 12, 24, 10, ...classAssignments.map(() => 18), 14, 12];
    this.setColWidths(ws, widths);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `TienDo_${cls.name}`);
    XLSX.writeFile(wb, `BangTongHop_TienDo_Lop_${cls.name}.xlsx`);
  },

  isAnswerCorrect(q, ans) {
    if (ans === null || ans === undefined || ans === '') return false;
    if (q.type === 'tf') {
      return Boolean(ans) === Boolean(q.correctBool);
    }
    if (q.type === 'fill') {
      const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const accepted = String(q.acceptedAnswers || '').split('|').map(norm).filter(Boolean);
      return accepted.includes(norm(ans));
    }
    return Number(ans) === Number(q.correctIndex);
  }
};
