const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { queryOne, runQuery } = require('../db/database');
const { authMiddleware, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

router.post('/register', (req, res) => {
  const { email, name, password } = req.body;
  if (!email || !name || !password) {
    return res.status(400).json({ error: '모든 항목을 입력해주세요.' });
  }
  if (password.length < 4) {
    return res.status(400).json({ error: '비밀번호는 4자 이상이어야 합니다.' });
  }

  const existing = queryOne('SELECT id FROM users WHERE email = ?', [email.trim()]);
  if (existing) {
    return res.status(409).json({ error: '이미 가입된 이메일입니다.' });
  }

  const hash = bcrypt.hashSync(password, 10);
  const userId = runQuery(
    'INSERT INTO users (email, name, password_hash, monthly_budget) VALUES (?, ?, ?, ?)',
    [email.trim(), name.trim(), hash, 1000000]
  );

  const token = jwt.sign({ id: userId, email: email.trim(), name: name.trim() }, JWT_SECRET, { expiresIn: '7d' });
  res.cookie('token', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.status(201).json({ user: { id: userId, email: email.trim(), name: name.trim(), monthly_budget: 1000000 } });
});

router.post('/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: '이메일과 비밀번호를 입력해주세요.' });
  }

  const user = queryOne('SELECT * FROM users WHERE email = ?', [email.trim()]);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: '이메일 또는 비밀번호가 올바르지 않습니다.' });
  }

  const token = jwt.sign({ id: user.id, email: user.email, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
  res.cookie('token', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      monthly_budget: user.monthly_budget
    }
  });
});

router.post('/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ message: '로그아웃되었습니다.' });
});

router.get('/me', authMiddleware, (req, res) => {
  const user = queryOne('SELECT id, email, name, monthly_budget FROM users WHERE id = ?', [req.user.id]);
  if (!user) return res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
  res.json({ user });
});

router.put('/budget', authMiddleware, (req, res) => {
  const budget = Math.round(Number(req.body.monthly_budget));
  if (!Number.isFinite(budget) || budget < 0) {
    return res.status(400).json({ error: '올바른 예산 금액을 입력해주세요.' });
  }

  const rawMonth = req.body.month;
  if (rawMonth !== undefined && rawMonth !== null && String(rawMonth).trim() !== '') {
    const month = String(rawMonth).trim();
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: '올바른 월(YYYY-MM) 형식을 입력해주세요.' });
    }
    runQuery(
      `INSERT INTO monthly_budgets (user_id, month, amount)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id, month) DO UPDATE SET amount = excluded.amount`,
      [req.user.id, month, budget]
    );
    return res.json({ month, monthly_budget: budget });
  }

  runQuery('UPDATE users SET monthly_budget = ? WHERE id = ?', [budget, req.user.id]);
  res.json({ monthly_budget: budget });
});

module.exports = router;
