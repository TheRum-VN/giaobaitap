/**
 * ============================================================================
 * GOOGLE APPS SCRIPT BACKEND - APP GIAO BÀI TẬP ONLINE TIỂU HỌC
 * Múi giờ chuẩn: Asia/Ho_Chi_Minh (GMT+7 - Hà Nội)
 * Gồm 5 Sheet CSDL: GIAOVIEN, LopHoc, HocSinh, BaiTap, BaiNop
 * ============================================================================
 * Hướng dẫn cài đặt (2 phút):
 * 1. Tạo một Google Sheet mới trên Google Drive (vd: "CSDL Giao Bai Tap Tieu Hoc").
 * 2. Vào menu: Tiện ích mở rộng (Extensions) -> Apps Script.
 * 3. Xóa mã mặc định, dán toàn bộ mã này vào và bấm Lưu (Ctrl + S).
 * 4. Bấm "Triển khai" (Deploy) -> "Tùy chọn triển khai mới" (New deployment):
 *    - Loại: Ứng dụng web (Web app)
 *    - Thực thi dưới danh nghĩa (Execute as): Tôi (Me)
 *    - Ai có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 * 5. Sao chép URL Web App (/exec) và dán vào mục "Database Google Sheet" trong App.
 * ============================================================================
 */

const HANOI_TZ = 'Asia/Ho_Chi_Minh';
const DATE_KEYS = ['createdAt', 'updatedAt', 'submittedAt', 'lastLoginAt'];

const SHEET_SCHEMAS = {
  GIAOVIEN: {
    color: '#7C3AED',
    headers: [
      'id', 'name', 'email', 'passwordHash', 'school',
      'phone', 'role', 'status', 'lastLoginAt', 'createdAt', 'updatedAt'
    ],
    labels: [
      'Mã GV (ID)', 'Họ Và Tên', 'Email Đăng Nhập', 'Mật Khẩu (Mã Hóa)', 'Trường Tiểu Học',
      'Số Điện Thoại', 'Vai Trò', 'Trạng Thái', 'Đăng Nhập Gần Nhất (GMT+7)', 'Ngày Tạo (GMT+7)', 'Cập Nhật (GMT+7)'
    ]
  },
  LopHoc: {
    color: '#4F46E5',
    headers: [
      'id', 'teacherId', 'name', 'grade', 'schoolYear',
      'teacherName', 'note', 'createdAt', 'updatedAt'
    ],
    labels: [
      'Mã Lớp', 'Mã GV', 'Tên Lớp', 'Khối', 'Năm Học',
      'Giáo Viên CN', 'Ghi Chú', 'Ngày Tạo (GMT+7)', 'Cập Nhật (GMT+7)'
    ]
  },
  HocSinh: {
    color: '#0EA5E9',
    headers: [
      'id', 'teacherId', 'studentCode', 'name', 'classId',
      'className', 'parentPhone', 'note', 'createdAt', 'updatedAt'
    ],
    labels: [
      'Mã HS (ID)', 'Mã GV', 'Số TT / Mã', 'Họ Và Tên', 'Mã Lớp',
      'Tên Lớp', 'SĐT Phụ Huynh', 'Ghi Chú', 'Ngày Tạo (GMT+7)', 'Cập Nhật (GMT+7)'
    ]
  },
  BaiTap: {
    color: '#10B981',
    headers: [
      'id', 'teacherId', 'title', 'subject', 'grade', 'classIdsJson',
      'classNamesJson', 'dueDate', 'timeLimitMinutes', 'maxAttempts',
      'shuffleQuestions', 'showAnswersAfterSubmit', 'status', 'isOpen',
      'questionsJson', 'createdAt', 'updatedAt'
    ],
    labels: [
      'Mã Bài Tập', 'Mã GV', 'Tiêu Đề Bài Tập', 'Môn Học', 'Khối', 'DS Mã Lớp',
      'Lớp Được Giao', 'Hạn Nộp', 'Thời Gian (Phút)', 'Số Lượt Tối Đa',
      'Trộn Câu Hỏi', 'Hiện Đáp Án', 'Trạng Thái', 'Đang Mở',
      'Nội Dung Câu Hỏi (JSON)', 'Ngày Tạo (GMT+7)', 'Cập Nhật (GMT+7)'
    ]
  },
  BaiNop: {
    color: '#F59E0B',
    headers: [
      'id', 'teacherId', 'examId', 'examTitle', 'studentId', 'studentName',
      'studentClass', 'correctCount', 'totalQuestions', 'score', 'percent',
      'durationSec', 'status', 'teacherSticker', 'teacherNote',
      'answersJson', 'submittedAt', 'updatedAt'
    ],
    labels: [
      'Mã Bài Nộp', 'Mã GV', 'Mã Bài Tập', 'Tên Bài Tập', 'Mã HS', 'Họ Tên Học Sinh',
      'Lớp', 'Số Câu Đúng', 'Tổng Số Câu', 'Điểm (Thang 10)', 'Tỉ Lệ (%)',
      'Thời Gian Làm (Giây)', 'Trạng Thái', 'Nhãn Khen', 'Nhận Xét Của GV',
      'Chi Tiết Bài Làm (JSON)', 'Thời Gian Nộp (GMT+7)', 'Cập Nhật (GMT+7)'
    ]
  }
};

function formatHanoiDateTime(ms) {
  if (ms === '' || ms === null || ms === undefined) return '';
  if (typeof ms === 'string' && /^\d{1,2}\/\d{1,2}\/\d{4}/.test(ms.trim())) {
    return ms.trim();
  }
  const d = (ms instanceof Date) ? ms : new Date(Number(ms));
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, HANOI_TZ, 'dd/MM/yyyy HH:mm:ss');
}

function parseHanoiDateTime(val) {
  if (val === '' || val === null || val === undefined) return 0;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'number') return val;
  const s = String(val).trim();
  if (/^\d+$/.test(s)) return Number(s);
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
  if (m) {
    const dd = Number(m[1]);
    const mm = Number(m[2]) - 1;
    const yyyy = Number(m[3]);
    const hh = Number(m[4] || 0);
    const mi = Number(m[5] || 0);
    const ss = Number(m[6] || 0);
    // Múi giờ Hà Nội cố định UTC+7 (không có giờ mùa hè)
    return Date.UTC(yyyy, mm, dd, hh - 7, mi, ss);
  }
  const parsed = Date.parse(s);
  return isNaN(parsed) ? 0 : parsed;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSheet(ss, sheetName) {
  const schema = SHEET_SCHEMAS[sheetName];
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }
  if (sheet.getLastRow() === 0 && schema) {
    sheet.getRange(1, 1, 1, schema.labels.length).setValues([schema.labels]);
    const headerRange = sheet.getRange(1, 1, 1, schema.labels.length);
    headerRange
      .setBackground(schema.color)
      .setFontColor('#FFFFFF')
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setVerticalAlignment('middle');
    sheet.setRowHeight(1, 32);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function ensureAllSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  try { ss.setSpreadsheetTimeZone(HANOI_TZ); } catch (e) {}
  Object.keys(SHEET_SCHEMAS).forEach(name => getOrCreateSheet(ss, name));
  const defaultSheet = ss.getSheetByName('Sheet1') || ss.getSheetByName('Trang tính1');
  if (defaultSheet && defaultSheet.getLastRow() === 0 && ss.getSheets().length > 1) {
    try { ss.deleteSheet(defaultSheet); } catch (e) {}
  }
  return ss;
}

function readSheetRecords(ss, sheetName) {
  const sheet = getOrCreateSheet(ss, sheetName);
  const schema = SHEET_SCHEMAS[sheetName];
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, schema.headers.length).getValues();
  const records = [];
  for (let r = 0; r < values.length; r++) {
    const row = values[r];
    if (!row[0]) continue;
    const obj = {};
    for (let c = 0; c < schema.headers.length; c++) {
      const key = schema.headers[c];
      let val = row[c];
      if (key.endsWith('Json')) {
        try {
          val = val ? JSON.parse(String(val)) : [];
        } catch (e) {
          val = [];
        }
      } else if (DATE_KEYS.includes(key)) {
        val = parseHanoiDateTime(val);
      } else if (['grade', 'timeLimitMinutes', 'maxAttempts', 'correctCount', 'totalQuestions', 'percent', 'durationSec', 'score'].includes(key)) {
        val = val === '' || val === null ? 0 : Number(val);
      } else if (['shuffleQuestions', 'showAnswersAfterSubmit', 'isOpen'].includes(key)) {
        val = val === true || String(val).toUpperCase() === 'TRUE';
      } else {
        val = val === null || val === undefined ? '' : String(val);
      }
      obj[key] = val;
    }
    records.push(normalizeOutRecord(sheetName, obj));
  }
  return records;
}

function normalizeOutRecord(sheetName, obj) {
  if (sheetName === 'GIAOVIEN') {
    obj.uid = obj.id;
    obj.password = obj.passwordHash || '';
  } else if (sheetName === 'BaiTap') {
    obj.classIds = Array.isArray(obj.classIdsJson) ? obj.classIdsJson : [];
    obj.classNames = Array.isArray(obj.classNamesJson) ? obj.classNamesJson : [];
    obj.questions = Array.isArray(obj.questionsJson) ? obj.questionsJson : [];
    delete obj.classIdsJson;
    delete obj.classNamesJson;
    delete obj.questionsJson;
  } else if (sheetName === 'BaiNop') {
    obj.answers = Array.isArray(obj.answersJson) ? obj.answersJson : [];
    delete obj.answersJson;
  }
  return obj;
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

  return schema.headers.map(key => {
    const v = copy[key];
    if (DATE_KEYS.includes(key)) {
      return v ? formatHanoiDateTime(v) : '';
    }
    if (v === undefined || v === null) return '';
    return v;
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

  const deleteSet = {};
  (deletedIds || []).forEach(id => { deleteSet[String(id)] = true; });

  const toAppend = [];
  (items || []).forEach(item => {
    if (!item) return;
    const itemId = item.id || item.uid;
    if (!itemId || deleteSet[String(itemId)]) return;
    const rowArr = serializeInRecord(sheetName, item);
    const idStr = String(itemId);
    if (Object.prototype.hasOwnProperty.call(existingMap, idStr)) {
      const idx = existingMap[idStr];
      const oldUpdated = parseHanoiDateTime(existingRows[idx][colCount - 1]);
      const newUpdated = parseHanoiDateTime(item.updatedAt || item.submittedAt) || Date.now();
      if (newUpdated >= oldUpdated) {
        existingRows[idx] = rowArr;
      }
    } else {
      toAppend.push(rowArr);
    }
  });

  const finalRows = existingRows.filter(r => r[0] && !deleteSet[String(r[0])]).concat(toAppend);

  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, colCount).clearContent();
  }
  if (finalRows.length > 0) {
    const dataRange = sheet.getRange(2, 1, finalRows.length, colCount);
    // Định dạng cột ngày giờ là text thuần để giữ nguyên chuỗi dd/MM/yyyy HH:mm:ss GMT+7
    schema.headers.forEach((h, cIdx) => {
      if (DATE_KEYS.includes(h)) {
        sheet.getRange(2, cIdx + 1, finalRows.length, 1).setNumberFormat('@');
      }
    });
    dataRange.setValues(finalRows);
  }
  return finalRows.length;
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = params.action || 'ping';

    if (action === 'shorten') {
      const targetUrl = String(params.url || '').trim();
      if (!/^https?:\/\//i.test(targetUrl)) {
        return jsonResponse({ ok: false, error: 'Chỉ rút gọn được đường dẫn http:// hoặc https://' });
      }
      try {
        const res = UrlFetchApp.fetch('https://tinyurl.com/api-create.php?url=' + encodeURIComponent(targetUrl), { muteHttpExceptions: true });
        const txt = res.getContentText().trim();
        if (res.getResponseCode() === 200 && /^https?:\/\//i.test(txt)) {
          return jsonResponse({ ok: true, shortUrl: txt, provider: 'tinyurl' });
        }
      } catch (err1) {}
      try {
        const res2 = UrlFetchApp.fetch('https://is.gd/create.php?format=simple&url=' + encodeURIComponent(targetUrl), { muteHttpExceptions: true });
        const txt2 = res2.getContentText().trim();
        if (res2.getResponseCode() === 200 && /^https?:\/\//i.test(txt2)) {
          return jsonResponse({ ok: true, shortUrl: txt2, provider: 'is.gd' });
        }
      } catch (err2) {}
      return jsonResponse({ ok: false, error: 'Dịch vụ rút gọn link tạm bận, vui lòng thử lại.' });
    }

    const ss = ensureAllSheets();

    if (action === 'ping' || action === 'init') {
      return jsonResponse({
        ok: true,
        action: action,
        timezone: HANOI_TZ,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        sheets: Object.keys(SHEET_SCHEMAS),
        serverTime: Date.now(),
        serverTimeText: formatHanoiDateTime(Date.now())
      });
    }

    if (action === 'pullAll') {
      const teacherId = params.teacherId || '';
      const filterByTeacher = (arr) => teacherId ? arr.filter(x => !x.teacherId || x.teacherId === teacherId) : arr;
      return jsonResponse({
        ok: true,
        serverTime: Date.now(),
        serverTimeText: formatHanoiDateTime(Date.now()),
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        data: {
          teachers: readSheetRecords(ss, 'GIAOVIEN'),
          classes: filterByTeacher(readSheetRecords(ss, 'LopHoc')),
          students: filterByTeacher(readSheetRecords(ss, 'HocSinh')),
          assignments: filterByTeacher(readSheetRecords(ss, 'BaiTap')),
          submissions: filterByTeacher(readSheetRecords(ss, 'BaiNop'))
        }
      });
    }

    if (action === 'teacherLogin') {
      const email = String(params.email || '').trim().toLowerCase();
      const passwordHash = String(params.passwordHash || '');
      const teachers = readSheetRecords(ss, 'GIAOVIEN');
      const found = teachers.find(t => String(t.email || '').trim().toLowerCase() === email && t.passwordHash === passwordHash);
      if (!found) {
        return jsonResponse({ ok: false, error: 'Email hoặc mật khẩu không đúng trên Google Sheet GIAOVIEN.' });
      }
      if (found.status === 'Đã khóa') {
        return jsonResponse({ ok: false, error: 'Tài khoản giáo viên này hiện đang bị khóa.' });
      }
      return jsonResponse({ ok: true, teacher: found });
    }

    if (action === 'getExam') {
      const examId = String(params.examId || '').trim().toLowerCase();
      const exams = readSheetRecords(ss, 'BaiTap');
      const exam = exams.find(x => String(x.id || '').trim().toLowerCase() === examId);
      if (!exam) {
        return jsonResponse({ ok: false, error: 'Không tìm thấy bài tập này trên hệ thống.' });
      }
      const allClasses = readSheetRecords(ss, 'LopHoc');
      const allStudents = readSheetRecords(ss, 'HocSinh');
      const targetClasses = (exam.classNames && exam.classNames.length > 0)
        ? exam.classNames
        : allClasses.map(c => c.name);
      const roster = allStudents
        .filter(s => targetClasses.length === 0 || targetClasses.includes(s.className))
        .map(s => ({ id: s.id, name: s.name, className: s.className, studentCode: s.studentCode }));
      return jsonResponse({
        ok: true,
        exam: exam,
        classes: targetClasses,
        roster: roster
      });
    }

    if (action === 'getOpenExams') {
      const exams = readSheetRecords(ss, 'BaiTap').filter(x => x.isOpen && x.status === 'PUBLISHED');
      const classes = readSheetRecords(ss, 'LopHoc').map(c => ({ id: c.id, name: c.name, grade: c.grade }));
      const students = readSheetRecords(ss, 'HocSinh').map(s => ({ id: s.id, name: s.name, className: s.className }));
      return jsonResponse({
        ok: true,
        exams: exams,
        classes: classes,
        students: students
      });
    }

    return jsonResponse({ ok: false, error: 'Action không hợp lệ: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = body.action || 'pushSync';
    const ss = ensureAllSheets();

    if (action === 'pushSync') {
      const payload = body.data || {};
      const deletes = body.deletes || {};
      const counts = {
        teachers: upsertSheetRecords(ss, 'GIAOVIEN', payload.teachers || [], deletes.teachers || []),
        classes: upsertSheetRecords(ss, 'LopHoc', payload.classes || [], deletes.classes || []),
        students: upsertSheetRecords(ss, 'HocSinh', payload.students || [], deletes.students || []),
        assignments: upsertSheetRecords(ss, 'BaiTap', payload.assignments || [], deletes.assignments || []),
        submissions: upsertSheetRecords(ss, 'BaiNop', payload.submissions || [], deletes.submissions || [])
      };
      return jsonResponse({
        ok: true,
        serverTime: Date.now(),
        serverTimeText: formatHanoiDateTime(Date.now()),
        counts: counts,
        spreadsheetUrl: ss.getUrl()
      });
    }

    if (action === 'upsertTeacher') {
      const teacher = body.teacher;
      if (!teacher || !(teacher.id || teacher.uid)) {
        return jsonResponse({ ok: false, error: 'Thiếu thông tin tài khoản giáo viên.' });
      }
      upsertSheetRecords(ss, 'GIAOVIEN', [teacher], []);
      return jsonResponse({
        ok: true,
        serverTime: Date.now(),
        serverTimeText: formatHanoiDateTime(Date.now())
      });
    }

    if (action === 'submitHomework') {
      const sub = body.submission;
      if (!sub || !sub.id) {
        return jsonResponse({ ok: false, error: 'Dữ liệu bài nộp không hợp lệ.' });
      }
      const now = Date.now();
      sub.submittedAt = sub.submittedAt || now;
      sub.updatedAt = now;
      upsertSheetRecords(ss, 'BaiNop', [sub], []);
      return jsonResponse({
        ok: true,
        submissionId: sub.id,
        serverTime: now,
        submittedAtText: formatHanoiDateTime(sub.submittedAt)
      });
    }

    return jsonResponse({ ok: false, error: 'Action POST không hợp lệ: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}
