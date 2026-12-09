'use strict';

const path = require('node:path');

const SCHOOL_CONFIG = {
  code: process.env.SCHOOL_CODE || 'CNHB',
  name: process.env.SCHOOL_NAME || 'Trường THPT CNHB',
  domain: process.env.SCHOOL_DOMAIN || 'cnhb.edu.vn',
  baseScore: 100,
};

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const DB_PATH = path.join(DATA_DIR, 'school.db');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

const CLASSES_BY_GRADE = {
  10: [
    '10 Toán Lý 1',
    '10 Toán Lý 2',
    '10 Toán Hoá',
    '10 Toán Tin',
    '10C1',
    '10C2',
    '10D1',
    '10D2',
    '10D3',
    '10D4',
  ],
  11: [
    '11A1',
    '11A2',
    '11A3',
    '11C1',
    '11C2',
    '11C3',
    '11D1',
    '11D2',
    '11D3',
    '11D4',
    '11D5',
  ],
  12: [
    '12A1',
    '12A2',
    '12A3',
    '12C1',
    '12C2',
    '12C3',
    '12D1',
    '12D2',
    '12D3',
    '12D4',
  ],
};

const ALL_CLASSES = [
  ...CLASSES_BY_GRADE[10],
  ...CLASSES_BY_GRADE[11],
  ...CLASSES_BY_GRADE[12],
];

const CLASS_SET = new Set(ALL_CLASSES);

function getGradeOfClass(className) {
  if (!className) return null;
  if (CLASSES_BY_GRADE[10].includes(className)) return 10;
  if (CLASSES_BY_GRADE[11].includes(className)) return 11;
  if (CLASSES_BY_GRADE[12].includes(className)) return 12;
  return null;
}

const ROLES = [
  { key: 'admin', label: 'Quản trị viên (Admin)', group: 'Quản trị', level: 100 },
  { key: 'mod', label: 'Điều hành viên (Mod)', group: 'Quản trị', level: 90 },
  { key: 'qtv_doan', label: 'QTV Đoàn trường', group: 'Đoàn trường', level: 70 },
  { key: 'bi_thu', label: 'Bí thư lớp', group: 'Đoàn trường', level: 50 },
  { key: 'sao_do', label: 'Sao đỏ', group: 'Đoàn trường', level: 40 },
  { key: 'giao_vien', label: 'Giáo viên bộ môn', group: 'Học tập', level: 60 },
  { key: 'hoc_sinh', label: 'Học sinh', group: 'Học tập', level: 10 },
  { key: 'khach', label: 'Khách tham quan', group: 'Khách', level: 0 },
];

// Assignable roles by admins/mods (khach is auto-provisioned for visitors)
const ROLE_KEYS = new Set(ROLES.map((r) => r.key));
const ASSIGNABLE_ROLE_KEYS = new Set(ROLES.filter((r) => r.key !== 'khach').map((r) => r.key));

const SUBJECTS = [
  'Toán học',
  'Vật lý',
  'Hoá học',
  'Sinh học',
  'Tin học',
  'Ngữ văn',
  'Tiếng Anh',
  'Lịch sử',
  'Địa lý',
  'GDKT & PL',
  'Công nghệ',
  'Giáo dục thể chất',
  'GDQP - AN',
  'Hoạt động trải nghiệm',
];

const DEFAULT_TIMETABLE_SLOTS = [
  { period: 1, session: 'sang', start_time: '07:15', end_time: '08:00', label: '' },
  { period: 2, session: 'sang', start_time: '08:05', end_time: '08:50', label: '' },
  { period: 3, session: 'sang', start_time: '09:10', end_time: '09:55', label: 'Sau ra chơi' },
  { period: 4, session: 'sang', start_time: '10:00', end_time: '10:45', label: '' },
  { period: 5, session: 'sang', start_time: '10:50', end_time: '11:35', label: '' },
  { period: 6, session: 'chieu', start_time: '13:30', end_time: '14:15', label: '' },
  { period: 7, session: 'chieu', start_time: '14:20', end_time: '15:05', label: '' },
  { period: 8, session: 'chieu', start_time: '15:20', end_time: '16:05', label: 'Sau ra chơi' },
  { period: 9, session: 'chieu', start_time: '16:10', end_time: '16:55', label: '' },
  { period: 10, session: 'chieu', start_time: '17:00', end_time: '17:45', label: '' },
];

const DEFAULT_VIOLATION_TYPES = [
  { code: 'DI_MUON', name: 'Đi học muộn', points: 2, category: 'Chuyên cần', description: 'Đến trường sau giờ truy bài hoặc vào lớp muộn không phép.' },
  { code: 'NGHI_KHONG_PHEP', name: 'Nghỉ học không phép', points: 5, category: 'Chuyên cần', description: 'Vắng buổi học hoặc bỏ tiết không có giấy xin phép của phụ huynh.' },
  { code: 'KHONG_DONG_PHUC', name: 'Vi phạm đồng phục', points: 3, category: 'Tác phong', description: 'Không mặc đúng đồng phục quy định, không sơ vin hoặc đi dép lê.' },
  { code: 'QUEN_THE', name: 'Không đeo thẻ học sinh', points: 1, category: 'Tác phong', description: 'Không đeo thẻ học sinh khi đến trường và trong giờ học.' },
  { code: 'DIEN_THOAI', name: 'Sử dụng điện thoại trong giờ học', points: 3, category: 'Nề nếp học tập', description: 'Dùng điện thoại hoặc thiết bị điện tử khi chưa được giáo viên cho phép.' },
  { code: 'MAT_TRAT_TU', name: 'Nói chuyện riêng / Mất trật tự', points: 2, category: 'Nề nếp học tập', description: 'Làm việc riêng, gây ồn ào ảnh hưởng đến giờ học hoặc giờ sinh hoạt chung.' },
  { code: 'KHONG_TRUC_NHAT', name: 'Không trực nhật / Vệ sinh lớp kém', points: 3, category: 'Vệ sinh', description: 'Lớp bẩn, không đổ rác, không lau bảng hoặc không tắt điện/quạt khi ra về.' },
  { code: 'VUT_RAC', name: 'Vứt rác bừa bãi / Ăn quà trong lớp', points: 2, category: 'Vệ sinh', description: 'Xả rác không đúng nơi quy định hoặc ăn uống trong phòng học.' },
  { code: 'AN_TOAN_GT', name: 'Vi phạm an toàn giao thông', points: 5, category: 'An toàn', description: 'Không đội mũ bảo hiểm, đi xe phân khối lớn trái quy định hoặc tụ tập cổng trường.' },
  { code: 'VO_LE', name: 'Vô lễ / Xúc phạm thầy cô, bạn bè', points: 10, category: 'Đạo đức', description: 'Có lời nói, hành vi thiếu tôn trọng giáo viên, nhân viên hoặc bạn học.' },
  { code: 'GAY_GO', name: 'Gây gổ / Đánh nhau', points: 15, category: 'Đạo đức', description: 'Xô xát, kích động bạo lực trong và ngoài khuôn viên nhà trường.' },
];

const DEFAULT_ACHIEVEMENT_CRITERIA = [
  {
    code: 'MIENG_10',
    name: 'Điểm 10 kiểm tra miệng',
    unit: 'lượt',
    weight: 3,
    value_mode: 'count',
    description: 'Số lượng điểm 10 đạt được qua kiểm tra miệng, hỏi bài hoặc phát biểu trên lớp.',
    sort_order: 1,
  },
  {
    code: 'MIENG_9',
    name: 'Điểm 9 kiểm tra miệng',
    unit: 'lượt',
    weight: 2,
    value_mode: 'count',
    description: 'Số lượng điểm 9 đạt được qua kiểm tra miệng, hỏi bài hoặc phát biểu trên lớp.',
    sort_order: 2,
  },
  {
    code: 'KT_15P_CAO',
    name: 'Điểm 9–10 kiểm tra thường xuyên',
    unit: 'bài',
    weight: 2.5,
    value_mode: 'count',
    description: 'Số bài kiểm tra 15 phút hoặc đánh giá thường xuyên đạt từ 9 điểm trở lên.',
    sort_order: 3,
  },
  {
    code: 'KT_HOC_KY',
    name: 'Điểm kiểm tra học kỳ (Giữa kỳ)',
    unit: 'điểm',
    weight: 1.5,
    value_mode: 'score',
    description: 'Điểm kiểm tra giữa học kỳ hoặc điểm trung bình các môn giữa kỳ (thang 10).',
    sort_order: 4,
  },
  {
    code: 'KT_CUOI_KY',
    name: 'Điểm kiểm tra cuối kỳ',
    unit: 'điểm',
    weight: 2,
    value_mode: 'score',
    description: 'Điểm kiểm tra cuối học kỳ hoặc điểm tổng kết cuối kỳ (thang 10).',
    sort_order: 5,
  },
  {
    code: 'GIAI_HSG',
    name: 'Giải Học sinh giỏi / Thành tích nổi bật',
    unit: 'giải',
    weight: 5,
    value_mode: 'count',
    description: 'Giải thưởng các kỳ thi học sinh giỏi, KHKT, Olympic cấp trường/tỉnh/quốc gia.',
    sort_order: 6,
  },
];

const SECURITY = {
  minPasswordLength: 6,
  maxLoginAttempts: 10,
  lockoutMs: 15 * 60 * 1000, // 15 minutes
  sessionTtlMs: 7 * 24 * 60 * 60 * 1000, // 7 days
  sessionCookieName: 'cnhb_sid',
  maxJsonBodyBytes: 18 * 1024 * 1024,
  maxImageBytes: 5 * 1024 * 1024,
  maxDocBytes: 10 * 1024 * 1024,
};

module.exports = {
  SCHOOL_CONFIG,
  PORT,
  HOST,
  DATA_DIR,
  DB_PATH,
  UPLOADS_DIR,
  CLASSES_BY_GRADE,
  ALL_CLASSES,
  CLASS_SET,
  getGradeOfClass,
  ROLES,
  ROLE_KEYS,
  ASSIGNABLE_ROLE_KEYS,
  SUBJECTS,
  DEFAULT_TIMETABLE_SLOTS,
  DEFAULT_VIOLATION_TYPES,
  DEFAULT_ACHIEVEMENT_CRITERIA,
  SECURITY,
};
