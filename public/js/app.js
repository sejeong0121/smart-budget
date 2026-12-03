const state = {
  user: null,
  authMode: 'login',
  currentMonth: new Date().toISOString().slice(0, 7),
  transactions: [],
  categoryChart: null,
  trendChart: null
};

const $ = (id) => document.getElementById(id);

function formatWon(num) {
  return `${Number(num || 0).toLocaleString('ko-KR')}원`;
}

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '요청 처리 중 오류가 발생했습니다.');
  return data;
}

function setAuthMode(mode) {
  state.authMode = mode;
  $('tab-login').classList.toggle('active', mode === 'login');
  $('tab-register').classList.toggle('active', mode === 'register');
  $('name-field').classList.toggle('hidden', mode === 'login');
  $('auth-submit-btn').textContent = mode === 'login' ? '로그인' : '회원가입';
}

async function checkSession() {
  try {
    const { user } = await api('/api/auth/me');
    enterApp(user);
  } catch {
    $('auth-view').classList.remove('hidden');
    $('app-view').classList.add('hidden');
  }
}

function enterApp(user) {
  state.user = user;
  $('auth-view').classList.add('hidden');
  $('app-view').classList.remove('hidden');
  $('user-greeting').textContent = `${user.name}님`;
  $('month-picker').value = state.currentMonth;
  refreshAll();
}

async function refreshAll() {
  await Promise.all([loadSummary(), loadTransactions()]);
}

async function loadSummary() {
  const data = await api(`/api/transactions/summary?month=${state.currentMonth}`);
  $('stat-income').textContent = formatWon(data.totalIncome);
  $('stat-expense').textContent = formatWon(data.totalExpense);
  $('stat-balance').textContent = formatWon(data.balance);

  const budget = data.monthlyBudget || 0;
  const pct = budget > 0 ? Math.round((data.totalExpense / budget) * 100) : 0;
  $('stat-budget-pct').textContent = `${pct}%`;
  $('stat-budget-detail').textContent = `예산 ${formatWon(budget)} 중 ${formatWon(data.totalExpense)} 사용`;

  const bar = $('budget-progress-bar');
  bar.style.width = `${Math.min(pct, 100)}%`;
  bar.classList.remove('warn', 'danger');
  if (pct >= 100) bar.classList.add('danger');
  else if (pct >= 70) bar.classList.add('warn');

  $('budget-alert-banner').classList.toggle('hidden', pct < 100);

  renderCategoryChart(data.categories);
  renderTrendChart(data.trend);
}

function renderCategoryChart(categories) {
  const canvas = $('category-chart');
  const emptyEl = $('category-empty');

  if (state.categoryChart) {
    state.categoryChart.destroy();
    state.categoryChart = null;
  }

  if (!categories.length) {
    canvas.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    return;
  }

  canvas.classList.remove('hidden');
  emptyEl.classList.add('hidden');

  const colors = ['#4f46e5', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#64748b'];
  state.categoryChart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: categories.map((c) => c.category),
      datasets: [{
        data: categories.map((c) => c.total),
        backgroundColor: colors,
        borderWidth: 0
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '62%',
      plugins: {
        legend: { position: 'right', labels: { boxWidth: 12, padding: 14 } }
      }
    }
  });
}

function renderTrendChart(trend) {
  const canvas = $('trend-chart');
  if (state.trendChart) {
    state.trendChart.destroy();
    state.trendChart = null;
  }

  state.trendChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: trend.map((t) => t.month.slice(2).replace('-', '.')),
      datasets: [
        {
          label: '수입',
          data: trend.map((t) => t.income),
          backgroundColor: 'rgba(16, 185, 129, 0.78)',
          borderRadius: 6
        },
        {
          label: '지출',
          data: trend.map((t) => t.expense),
          backgroundColor: 'rgba(239, 68, 68, 0.78)',
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'top' } },
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            callback: (val) => `${(val / 10000).toLocaleString()}만`
          }
        }
      }
    }
  });
}

async function loadTransactions() {
  const params = new URLSearchParams({
    month: state.currentMonth,
    type: $('filter-type').value,
    category: $('filter-category').value,
    search: $('filter-search').value
  });

  const { transactions } = await api(`/api/transactions?${params.toString()}`);
  state.transactions = transactions;
  renderTable(transactions);
}

function renderTable(list) {
  const tbody = $('tx-tbody');
  const emptyEl = $('tx-empty');
  tbody.innerHTML = '';

  if (!list.length) {
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  for (const tx of list) {
    const tr = document.createElement('tr');
    const isInc = tx.type === 'income';
    tr.innerHTML = `
      <td>${tx.date}</td>
      <td><span class="badge ${isInc ? 'badge-income' : 'badge-expense'}">${isInc ? '수입' : '지출'}</span></td>
      <td>${tx.category}</td>
      <td>${escapeHtml(tx.memo || '-')}</td>
      <td class="text-right ${isInc ? 'amount-income' : 'amount-expense'}">
        ${isInc ? '+' : '-'}${formatWon(tx.amount)}
      </td>
      <td class="text-center">
        <button class="action-btn action-edit" data-id="${tx.id}">수정</button>
        <button class="action-btn action-delete" data-id="${tx.id}">삭제</button>
      </td>
    `;
    tbody.appendChild(tr);
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

function openTxModal(tx = null) {
  $('modal-title').textContent = tx ? '내역 수정' : '내역 추가';
  $('tx-id').value = tx ? tx.id : '';
  $('tx-type').value = tx ? tx.type : 'expense';
  $('tx-date').value = tx ? tx.date : new Date().toISOString().slice(0, 10);
  $('tx-category').value = tx ? tx.category : '식비';
  $('tx-amount').value = tx ? tx.amount : '';
  $('tx-memo').value = tx ? tx.memo : '';
  $('tx-modal').classList.remove('hidden');
}

function closeTxModal() {
  $('tx-modal').classList.add('hidden');
}

function shiftMonth(delta) {
  const [y, m] = state.currentMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  state.currentMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  $('month-picker').value = state.currentMonth;
  refreshAll();
}

$('tab-login').addEventListener('click', () => setAuthMode('login'));
$('tab-register').addEventListener('click', () => setAuthMode('register'));

$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const payload = {
      email: $('auth-email').value,
      password: $('auth-password').value
    };
    if (state.authMode === 'register') {
      payload.name = $('auth-name').value;
    }
    const endpoint = state.authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
    const { user } = await api(endpoint, { method: 'POST', body: JSON.stringify(payload) });
    showToast(`${user.name}님, 환영합니다!`);
    enterApp(user);
  } catch (err) {
    showToast(err.message);
  }
});

$('demo-login-btn').addEventListener('click', async () => {
  try {
    const { user } = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'sejeong@budget.kr', password: '1234' })
    });
    showToast('전세정 계정으로 로그인되었습니다.');
    enterApp(user);
  } catch (err) {
    showToast(err.message);
  }
});

$('logout-btn').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' });
  state.user = null;
  $('app-view').classList.add('hidden');
  $('auth-view').classList.remove('hidden');
  showToast('로그아웃되었습니다.');
});

$('month-picker').addEventListener('change', (e) => {
  if (e.target.value) {
    state.currentMonth = e.target.value;
    refreshAll();
  }
});
$('prev-month-btn').addEventListener('click', () => shiftMonth(-1));
$('next-month-btn').addEventListener('click', () => shiftMonth(1));

$('filter-type').addEventListener('change', loadTransactions);
$('filter-category').addEventListener('change', loadTransactions);
$('filter-search').addEventListener('input', loadTransactions);

$('add-tx-btn').addEventListener('click', () => openTxModal());
$('close-modal-btn').addEventListener('click', closeTxModal);
$('cancel-modal-btn').addEventListener('click', closeTxModal);

$('tx-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('tx-id').value;
  const payload = {
    type: $('tx-type').value,
    date: $('tx-date').value,
    category: $('tx-category').value,
    amount: Number($('tx-amount').value),
    memo: $('tx-memo').value
  };
  try {
    if (id) {
      await api(`/api/transactions/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      showToast('내역이 수정되었습니다.');
    } else {
      await api('/api/transactions', { method: 'POST', body: JSON.stringify(payload) });
      showToast('새 내역이 추가되었습니다.');
    }
    closeTxModal();
    refreshAll();
  } catch (err) {
    showToast(err.message);
  }
});

$('tx-tbody').addEventListener('click', async (e) => {
  const id = Number(e.target.dataset.id);
  if (!id) return;
  if (e.target.classList.contains('action-edit')) {
    const tx = state.transactions.find((t) => t.id === id);
    if (tx) openTxModal(tx);
  } else if (e.target.classList.contains('action-delete')) {
    if (!confirm('이 내역을 삭제하시겠습니까?')) return;
    try {
      await api(`/api/transactions/${id}`, { method: 'DELETE' });
      showToast('내역이 삭제되었습니다.');
      refreshAll();
    } catch (err) {
      showToast(err.message);
    }
  }
});

$('edit-budget-btn').addEventListener('click', () => {
  $('budget-input').value = state.user?.monthly_budget || 1000000;
  $('budget-modal').classList.remove('hidden');
});
$('close-budget-btn').addEventListener('click', () => $('budget-modal').classList.add('hidden'));
$('cancel-budget-btn').addEventListener('click', () => $('budget-modal').classList.add('hidden'));

$('budget-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const { monthly_budget } = await api('/api/auth/budget', {
      method: 'PUT',
      body: JSON.stringify({ monthly_budget: Number($('budget-input').value) })
    });
    state.user.monthly_budget = monthly_budget;
    $('budget-modal').classList.add('hidden');
    showToast('월 예산이 저장되었습니다.');
    loadSummary();
  } catch (err) {
    showToast(err.message);
  }
});

$('export-csv-btn').addEventListener('click', () => {
  window.location.href = `/api/transactions/export/csv?month=${state.currentMonth}`;
});

checkSession();
