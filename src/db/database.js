const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, '../../data/budget.db');
let db = null;

function saveDatabase() {
  if (!db) return;
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, buffer);
}

async function initDatabase() {
  const SQL = await initSqlJs();
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      monthly_budget INTEGER DEFAULT 1000000,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('income', 'expense')),
      category TEXT NOT NULL,
      amount INTEGER NOT NULL,
      memo TEXT DEFAULT '',
      date TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS monthly_budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      month TEXT NOT NULL,
      amount INTEGER NOT NULL,
      UNIQUE(user_id, month),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  seedDemoUser();
  saveDatabase();
  return db;
}

function seedDemoUser() {
  const existing = queryOne('SELECT id FROM users WHERE email = ?', ['sejeong@budget.kr']);
  if (existing) return;

  const hash = bcrypt.hashSync('1234', 10);
  runQuery(
    'INSERT INTO users (email, name, password_hash, monthly_budget) VALUES (?, ?, ?, ?)',
    ['sejeong@budget.kr', '전세정', hash, 1000000]
  );
  const demoUser = queryOne('SELECT id FROM users WHERE email = ?', ['sejeong@budget.kr']);
  const uid = demoUser.id;

  const now = new Date();
  const getYM = (offset) => {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  };

  const m0 = getYM(0);
  const m1 = getYM(-1);
  const m2 = getYM(-2);

  const sampleData = [
    // 2개월 전 (총 지출 약 78만원)
    [uid, 'income', '급여', 950000, '아르바이트 급여', `${m2}-05`],
    [uid, 'income', '용돈/기타', 250000, '생활비 지원', `${m2}-10`],
    [uid, 'expense', '주거/통신', 250000, '통신비 및 공과금', `${m2}-06`],
    [uid, 'expense', '식비', 240000, '학식 및 외식', `${m2}-12`],
    [uid, 'expense', '교통', 75000, '대중교통 이용', `${m2}-15`],
    [uid, 'expense', '쇼핑', 165000, '가을 의류 구매', `${m2}-20`],
    [uid, 'expense', '카페/간식', 52000, '커피 및 간식', `${m2}-24`],
    // 1개월 전 (총 지출 약 84만원)
    [uid, 'income', '급여', 980000, '아르바이트 급여', `${m1}-05`],
    [uid, 'income', '부수입', 150000, '중고거래 판매', `${m1}-14`],
    [uid, 'expense', '주거/통신', 255000, '통신비 및 구독료', `${m1}-06`],
    [uid, 'expense', '식비', 275000, '점심 및 모임 식사', `${m1}-11`],
    [uid, 'expense', '문화/여가', 110000, '영화 및 여가 활동', `${m1}-18`],
    [uid, 'expense', '교통', 78000, '대중교통 및 택시', `${m1}-21`],
    [uid, 'expense', '카페/간식', 58000, '카페 이용', `${m1}-25`],
    [uid, 'expense', '의료/건강', 65000, '영양제 및 헬스장', `${m1}-27`],
    // 이번 달 (총 지출 약 87.5만원 -> 예산 100만원 대비 88%)
    [uid, 'income', '급여', 1050000, '11월 급여', `${m0}-05`],
    [uid, 'income', '용돈/기타', 150000, '프로젝트 장려금', `${m0}-10`],
    [uid, 'expense', '주거/통신', 250000, '통신비 및 고정 지출', `${m0}-05`],
    [uid, 'expense', '식비', 165000, '마트 장보기 및 식사', `${m0}-07`],
    [uid, 'expense', '교통', 76000, '교통비 정산', `${m0}-08`],
    [uid, 'expense', '카페/간식', 42000, '아이스 아메리카노 외', `${m0}-11`],
    [uid, 'expense', '쇼핑', 189000, '겨울 의류 구매', `${m0}-13`],
    [uid, 'expense', '문화/여가', 69000, '공연 및 취미 활동', `${m0}-15`],
    [uid, 'expense', '식비', 84000, '친구들과 저녁 식사', `${m0}-17`]
  ];

  for (const row of sampleData) {
    runQuery(
      'INSERT INTO transactions (user_id, type, category, amount, memo, date) VALUES (?, ?, ?, ?, ?, ?)',
      row
    );
  }
}

function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function runQuery(sql, params = []) {
  db.run(sql, params);
  saveDatabase();
  const res = db.exec('SELECT last_insert_rowid() as id');
  return res.length > 0 && res[0].values.length > 0 ? res[0].values[0][0] : null;
}

module.exports = {
  initDatabase,
  queryAll,
  queryOne,
  runQuery
};
