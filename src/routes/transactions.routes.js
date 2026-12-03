const express = require('express');
const { queryAll, queryOne, runQuery } = require('../db/database');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

router.get('/', (req, res) => {
  const { month, type, category, search } = req.query;
  let sql = 'SELECT * FROM transactions WHERE user_id = ?';
  const params = [req.user.id];

  if (month) {
    sql += ' AND substr(date, 1, 7) = ?';
    params.push(month);
  }
  if (type && (type === 'income' || type === 'expense')) {
    sql += ' AND type = ?';
    params.push(type);
  }
  if (category && category !== 'all') {
    sql += ' AND category = ?';
    params.push(category);
  }
  if (search && search.trim()) {
    sql += ' AND (memo LIKE ? OR category LIKE ?)';
    const kw = `%${search.trim()}%`;
    params.push(kw, kw);
  }

  sql += ' ORDER BY date DESC, id DESC';
  const items = queryAll(sql, params);
  res.json({ transactions: items });
});

router.get('/summary', (req, res) => {
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  const user = queryOne('SELECT monthly_budget FROM users WHERE id = ?', [req.user.id]);
  const monthBudgetRow = queryOne(
    'SELECT amount FROM monthly_budgets WHERE user_id = ? AND month = ?',
    [req.user.id, month]
  );
  const resolvedBudget = monthBudgetRow
    ? Number(monthBudgetRow.amount)
    : (user ? user.monthly_budget : 1000000);

  const monthRows = queryAll(
    'SELECT type, category, amount FROM transactions WHERE user_id = ? AND substr(date, 1, 7) = ?',
    [req.user.id, month]
  );

  let totalIncome = 0;
  let totalExpense = 0;
  const categoryMap = {};

  for (const row of monthRows) {
    if (row.type === 'income') {
      totalIncome += row.amount;
    } else {
      totalExpense += row.amount;
      categoryMap[row.category] = (categoryMap[row.category] || 0) + row.amount;
    }
  }

  const [yStr, mStr] = month.split('-');
  const baseDate = new Date(Number(yStr), Number(mStr) - 1, 1);
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }

  const trendRows = queryAll(
    `SELECT substr(date, 1, 7) as ym, type, SUM(amount) as total
     FROM transactions
     WHERE user_id = ? AND substr(date, 1, 7) >= ? AND substr(date, 1, 7) <= ?
     GROUP BY ym, type`,
    [req.user.id, months[0], months[months.length - 1]]
  );

  const trend = months.map((ym) => {
    const inc = trendRows.find((r) => r.ym === ym && r.type === 'income');
    const exp = trendRows.find((r) => r.ym === ym && r.type === 'expense');
    return {
      month: ym,
      income: inc ? inc.total : 0,
      expense: exp ? exp.total : 0
    };
  });

  const prevDate = new Date(baseDate.getFullYear(), baseDate.getMonth() - 1, 1);
  const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
  const prevExpenseRow = queryOne(
    `SELECT COALESCE(SUM(amount), 0) as total
     FROM transactions
     WHERE user_id = ? AND type = 'expense' AND substr(date, 1, 7) = ?`,
    [req.user.id, prevMonth]
  );
  const prevMonthExpense = prevExpenseRow ? Number(prevExpenseRow.total || 0) : 0;
  const expenseDiffPct = prevMonthExpense > 0
    ? Math.round(((totalExpense - prevMonthExpense) / prevMonthExpense) * 100)
    : null;

  const categories = Object.entries(categoryMap)
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total);

  res.json({
    month,
    totalIncome,
    totalExpense,
    prevMonthExpense,
    expenseDiffPct,
    balance: totalIncome - totalExpense,
    monthlyBudget: resolvedBudget,
    categories,
    trend
  });
});

router.get('/export/csv', (req, res) => {
  const { month } = req.query;
  let sql = 'SELECT date, type, category, amount, memo FROM transactions WHERE user_id = ?';
  const params = [req.user.id];
  if (month) {
    sql += ' AND substr(date, 1, 7) = ?';
    params.push(month);
  }
  sql += ' ORDER BY date DESC, id DESC';

  const rows = queryAll(sql, params);
  const header = '날짜,구분,카테고리,금액,메모';
  const lines = rows.map((r) => {
    const typeKo = r.type === 'income' ? '수입' : '지출';
    const safeMemo = `"${String(r.memo || '').replace(/"/g, '""')}"`;
    return `${r.date},${typeKo},${r.category},${r.amount},${safeMemo}`;
  });

  const csvContent = '\uFEFF' + [header, ...lines].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="smartbudget_${month || 'all'}.csv"`);
  res.send(csvContent);
});

router.post('/bulk', (req, res) => {
  const { items } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: '등록할 내역을 1건 이상 선택해주세요.' });
  }

  const validated = [];
  for (const item of items) {
    const { type, category, amount, memo, date } = item || {};
    const numAmount = Math.round(Number(amount));
    if (
      (type !== 'income' && type !== 'expense') ||
      !category ||
      !String(category).trim() ||
      !Number.isFinite(numAmount) ||
      numAmount <= 0 ||
      !date ||
      !String(date).trim()
    ) {
      return res.status(400).json({ error: '일괄 등록 항목의 입력값을 다시 확인해주세요.' });
    }
    validated.push([
      req.user.id,
      type,
      String(category).trim(),
      numAmount,
      String(memo || '').trim(),
      String(date).trim()
    ]);
  }

  for (const params of validated) {
    runQuery(
      'INSERT INTO transactions (user_id, type, category, amount, memo, date) VALUES (?, ?, ?, ?, ?, ?)',
      params
    );
  }

  res.status(201).json({ insertedCount: validated.length });
});

router.post('/', (req, res) => {
  const { type, category, amount, memo, date } = req.body;
  if (!type || !category || !amount || !date) {
    return res.status(400).json({ error: '필수 항목을 모두 입력해주세요.' });
  }
  const numAmount = Math.round(Number(amount));
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    return res.status(400).json({ error: '금액은 0보다 큰 숫자여야 합니다.' });
  }

  const id = runQuery(
    'INSERT INTO transactions (user_id, type, category, amount, memo, date) VALUES (?, ?, ?, ?, ?, ?)',
    [req.user.id, type, category.trim(), numAmount, (memo || '').trim(), date]
  );
  const created = queryOne('SELECT * FROM transactions WHERE id = ?', [id]);
  res.status(201).json({ transaction: created });
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = queryOne('SELECT * FROM transactions WHERE id = ? AND user_id = ?', [id, req.user.id]);
  if (!existing) return res.status(404).json({ error: '내역을 찾을 수 없습니다.' });

  const { type, category, amount, memo, date } = req.body;
  const numAmount = Math.round(Number(amount));
  if (!type || !category || !Number.isFinite(numAmount) || numAmount <= 0 || !date) {
    return res.status(400).json({ error: '입력값을 다시 확인해주세요.' });
  }

  runQuery(
    'UPDATE transactions SET type = ?, category = ?, amount = ?, memo = ?, date = ? WHERE id = ? AND user_id = ?',
    [type, category.trim(), numAmount, (memo || '').trim(), date, id, req.user.id]
  );
  const updated = queryOne('SELECT * FROM transactions WHERE id = ?', [id]);
  res.json({ transaction: updated });
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = queryOne('SELECT id FROM transactions WHERE id = ? AND user_id = ?', [id, req.user.id]);
  if (!existing) return res.status(404).json({ error: '내역을 찾을 수 없습니다.' });

  runQuery('DELETE FROM transactions WHERE id = ? AND user_id = ?', [id, req.user.id]);
  res.json({ deleted: true });
});

module.exports = router;
