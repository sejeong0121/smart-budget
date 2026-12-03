const EXPENSE_CATEGORIES = [
  '식비',
  '카페/간식',
  '교통',
  '쇼핑',
  '주거/통신',
  '문화/여가',
  '의료/건강',
  '용돈/기타'
];

const INCOME_CATEGORIES = [
  '급여',
  '부수입',
  '용돈/기타'
];

const DEFAULT_FIXED_TEMPLATES = [
  { id: 'tpl-telecom', category: '주거/통신', memo: '휴대폰 통신비', amount: 65000 },
  { id: 'tpl-transit', category: '교통', memo: '정기 교통권', amount: 62000 },
  { id: 'tpl-ott', category: '문화/여가', memo: 'OTT·스트리밍 구독', amount: 17000 },
  { id: 'tpl-gym', category: '의료/건강', memo: '헬스장 정기권', amount: 60000 }
];

const state = {
  user: null,
  authMode: 'login',
  currentMonth: new Date().toISOString().slice(0, 7),
  currentMonthBudget: 1000000,
  transactions: [],
  categoryChart: null,
  trendChart: null,
  fixedMode: 'template',
  fixedPrevItems: []
};

const $ = (id) => document.getElementById(id);

function formatWon(num) {
  return `${Number(num || 0).toLocaleString('ko-KR')}원`;
}

function formatMonthKo(ym) {
  const [y, m] = ym.split('-');
  return `${y}년 ${Number(m)}월`;
}

function getPrevMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function clampDateToMonth(ym, day) {
  const [y, m] = ym.split('-').map(Number);
  const maxDay = new Date(y, m, 0).getDate();
  const safeDay = Math.min(Math.max(Number(day) || 1, 1), maxDay);
  return `${ym}-${String(safeDay).padStart(2, '0')}`;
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

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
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

function renderExpenseDiff(data) {
  const badge = $('stat-expense-diff');
  const prevEl = $('stat-expense-prev');
  badge.classList.remove('up', 'down', 'neutral');

  if (data.expenseDiffPct === null || data.expenseDiffPct === undefined) {
    badge.textContent = '첫 기록 달';
    badge.classList.add('neutral');
  } else if (data.expenseDiffPct > 0) {
    badge.textContent = `▲ ${data.expenseDiffPct}%`;
    badge.classList.add('up');
  } else if (data.expenseDiffPct < 0) {
    badge.textContent = `▼ ${Math.abs(data.expenseDiffPct)}%`;
    badge.classList.add('down');
  } else {
    badge.textContent = '전월 동일';
    badge.classList.add('neutral');
  }

  prevEl.textContent = data.prevMonthExpense > 0
    ? `전월 지출 ${formatWon(data.prevMonthExpense)}`
    : '전월 지출 기록 없음';
}

function renderInsightBanner(data) {
  $('insight-month-label').textContent = `${formatMonthKo(data.month)} 소비 브리핑`;
  const body = $('insight-body');

  if (!data.totalExpense || !data.categories.length) {
    body.innerHTML = `
      <p class="insight-empty">
        ${formatMonthKo(data.month)}에는 아직 지출 내역이 없습니다. 지출을 기록하면 주요 소비 카테고리와 일평균 지출을 자동으로 브리핑해 드립니다.
      </p>
    `;
    return;
  }

  const top = data.categories[0];
  const topPct = Math.round((top.total / data.totalExpense) * 100);
  const [y, m] = data.month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const dailyAvg = Math.round(data.totalExpense / daysInMonth);

  let diffComment = '전월 지출 기록이 없어 이번 달이 첫 비교 기준입니다.';
  if (data.expenseDiffPct !== null && data.expenseDiffPct !== undefined) {
    const absAmount = formatWon(Math.abs(data.totalExpense - data.prevMonthExpense));
    if (data.expenseDiffPct > 0) {
      diffComment = `전월보다 <span class="insight-metric up">${data.expenseDiffPct}% 증가</span>했어요 (+${absAmount})`;
    } else if (data.expenseDiffPct < 0) {
      diffComment = `전월보다 <span class="insight-metric down">${Math.abs(data.expenseDiffPct)}% 절약</span>했어요 (-${absAmount})`;
    } else {
      diffComment = '전월과 <span class="insight-metric">동일한 수준</span>으로 지출 중이에요.';
    }
  }

  body.innerHTML = `
    <div class="insight-item">
      <span class="insight-item-label">가장 큰 지출 TOP 1</span>
      <span class="insight-item-text">
        ${escapeHtml(top.category)} <span class="insight-metric">${topPct}%</span> (${formatWon(top.total)})
      </span>
    </div>
    <div class="insight-item">
      <span class="insight-item-label">${daysInMonth}일 기준 일평균 지출</span>
      <span class="insight-item-text">
        하루 평균 <span class="insight-metric">${formatWon(dailyAvg)}</span> 사용
      </span>
    </div>
    <div class="insight-item">
      <span class="insight-item-label">전월 대비 소비 흐름</span>
      <span class="insight-item-text">${diffComment}</span>
    </div>
  `;
}

async function loadSummary() {
  const data = await api(`/api/transactions/summary?month=${state.currentMonth}`);
  $('stat-income').textContent = formatWon(data.totalIncome);
  $('stat-expense').textContent = formatWon(data.totalExpense);
  $('stat-balance').textContent = formatWon(data.balance);

  renderExpenseDiff(data);
  renderInsightBanner(data);

  const budget = Number(data.monthlyBudget || 0);
  state.currentMonthBudget = budget;
  const pct = budget > 0 ? Math.round((data.totalExpense / budget) * 100) : 0;
  const remaining = budget - data.totalExpense;
  const budgetDetailText = remaining >= 0
    ? `예산 ${formatWon(budget)} · 잔여 ${formatWon(remaining)}`
    : `예산 ${formatWon(budget)} · ${formatWon(Math.abs(remaining))} 초과`;

  $('stat-budget-pct').textContent = `${pct}%`;
  $('stat-budget-detail').textContent = budgetDetailText;

  const bar = $('budget-progress-bar');
  bar.style.width = `${Math.min(pct, 100)}%`;
  bar.classList.remove('warn', 'danger');
  if (pct >= 100) bar.classList.add('danger');
  else if (pct >= 70) bar.classList.add('warn');

  const heroPct = $('hero-budget-pct');
  const heroDetail = $('hero-budget-detail');
  const heroBar = $('hero-budget-bar');
  if (heroPct && heroDetail && heroBar) {
    heroPct.textContent = `${pct}%`;
    heroDetail.textContent = budgetDetailText;
    heroBar.style.width = `${Math.min(pct, 100)}%`;
    heroBar.classList.remove('warn', 'danger');
    if (pct >= 100) heroBar.classList.add('danger');
    else if (pct >= 70) heroBar.classList.add('warn');
  }

  $('budget-alert-banner').classList.toggle('hidden', pct < 100);

  renderCategoryChart(data.categories, data.totalExpense);
  renderTrendChart(data.trend);
}

function renderCategoryChart(categories, totalExpense) {
  const canvas = $('category-chart');
  const canvasWrap = canvas.parentElement;
  const legendEl = $('category-legend-list');
  const emptyEl = $('category-empty');

  if (state.categoryChart) {
    state.categoryChart.destroy();
    state.categoryChart = null;
  }

  if (!categories.length) {
    canvasWrap.classList.add('hidden');
    if (legendEl) {
      legendEl.innerHTML = '';
      legendEl.classList.add('hidden');
    }
    emptyEl.classList.remove('hidden');
    return;
  }

  canvasWrap.classList.remove('hidden');
  if (legendEl) legendEl.classList.remove('hidden');
  emptyEl.classList.add('hidden');

  const centerTotalPlugin = {
    id: 'centerTotalPlugin',
    afterDraw(chart) {
      const { ctx, chartArea } = chart;
      if (!chartArea) return;
      const centerX = (chartArea.left + chartArea.right) / 2;
      const centerY = (chartArea.top + chartArea.bottom) / 2;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#6b7280';
      ctx.font = '500 11px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Pretendard", sans-serif';
      ctx.fillText('총 지출', centerX, centerY - 11);
      ctx.fillStyle = '#111827';
      ctx.font = '800 15px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Pretendard", sans-serif';
      ctx.fillText(formatWon(totalExpense), centerX, centerY + 10);
      ctx.restore();
    }
  };

  const colors = ['#3b82f6', '#38bdf8', '#10b981', '#f43f5e', '#8b5cf6', '#f59e0b', '#06b6d4', '#64748b'];
  state.categoryChart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: categories.map((c) => c.category),
      datasets: [{
        data: categories.map((c) => c.total),
        backgroundColor: colors,
        borderWidth: 2,
        borderColor: '#ffffff'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '70%',
      plugins: {
        legend: { display: false }
      }
    },
    plugins: [centerTotalPlugin]
  });

  if (legendEl) {
    legendEl.innerHTML = categories.map((item, idx) => {
      const pct = totalExpense > 0 ? Math.round((item.total / totalExpense) * 100) : 0;
      const color = colors[idx % colors.length];
      return `
        <div class="category-legend-row">
          <span class="category-legend-left">
            <span class="category-legend-dot" style="background: ${color};"></span>
            <span class="category-legend-name">${escapeHtml(item.category)}</span>
          </span>
          <span class="category-legend-pct">${pct}%</span>
        </div>
      `;
    }).join('');
  }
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
          backgroundColor: '#14b87a',
          borderRadius: 7,
          borderSkipped: false,
          barPercentage: 0.52,
          categoryPercentage: 0.64
        },
        {
          label: '지출',
          data: trend.map((t) => t.expense),
          backgroundColor: '#f05264',
          borderRadius: 7,
          borderSkipped: false,
          barPercentage: 0.52,
          categoryPercentage: 0.64
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'top',
          labels: {
            usePointStyle: true,
            pointStyle: 'circle',
            boxWidth: 8,
            padding: 16,
            color: '#6b7280',
            font: {
              family: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Pretendard", sans-serif',
              size: 12,
              weight: '600'
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: '#6b7280',
            font: {
              family: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Pretendard", sans-serif',
              size: 12
            }
          }
        },
        y: {
          beginAtZero: true,
          border: { display: false, dash: [4, 4] },
          grid: {
            color: 'rgba(15, 23, 42, 0.07)',
            tickLength: 0
          },
          ticks: {
            color: '#6b7280',
            font: {
              family: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Pretendard", sans-serif',
              size: 11
            },
            callback: (val) => `${(val / 10000).toLocaleString()}만`
          }
        }
      }
    }
  });
}

function renderFilterSummary(list) {
  const countEl = $('filter-summary-count');
  const totalEl = $('filter-summary-total');
  const filterType = $('filter-type').value;

  countEl.innerHTML = `조회 결과 <strong>${list.length}건</strong>`;
  totalEl.classList.remove('income', 'expense');

  if (filterType === 'expense') {
    const sum = list.reduce((acc, tx) => acc + Number(tx.amount || 0), 0);
    totalEl.classList.add('expense');
    totalEl.innerHTML = `지출 합계 <strong>-${formatWon(sum)}</strong>`;
  } else if (filterType === 'income') {
    const sum = list.reduce((acc, tx) => acc + Number(tx.amount || 0), 0);
    totalEl.classList.add('income');
    totalEl.innerHTML = `수입 합계 <strong>+${formatWon(sum)}</strong>`;
  } else {
    const net = list.reduce(
      (acc, tx) => acc + (tx.type === 'income' ? Number(tx.amount || 0) : -Number(tx.amount || 0)),
      0
    );
    const sign = net > 0 ? '+' : net < 0 ? '-' : '';
    if (net > 0) totalEl.classList.add('income');
    else if (net < 0) totalEl.classList.add('expense');
    totalEl.innerHTML = `순합계 <strong>${sign}${formatWon(Math.abs(net))}</strong>`;
  }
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
  renderFilterSummary(transactions);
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
      <td>${escapeHtml(tx.date)}</td>
      <td><span class="badge ${isInc ? 'badge-income' : 'badge-expense'}">${isInc ? '수입' : '지출'}</span></td>
      <td>${escapeHtml(tx.category)}</td>
      <td>${escapeHtml(tx.memo || '-')}</td>
      <td class="text-right ${isInc ? 'amount-income' : 'amount-expense'}">
        ${isInc ? '+' : '-'}${formatWon(tx.amount)}
      </td>
      <td class="text-center">
        <button class="action-btn action-edit" type="button" data-id="${tx.id}">수정</button>
        <button class="action-btn action-delete" type="button" data-id="${tx.id}">삭제</button>
      </td>
    `;
    tbody.appendChild(tr);
  }
}

function syncTxCategoryOptions(type, selectedCategory = null) {
  const select = $('tx-category');
  const baseList = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const options = [...baseList];

  if (selectedCategory && !options.includes(selectedCategory)) {
    options.push(selectedCategory);
  }

  select.innerHTML = options
    .map((cat) => `<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`)
    .join('');

  select.value = selectedCategory && options.includes(selectedCategory) ? selectedCategory : options[0];
}

function openTxModal(tx = null) {
  const type = tx ? tx.type : 'expense';
  $('modal-title').textContent = tx ? '내역 수정' : '내역 추가';
  $('tx-id').value = tx ? tx.id : '';
  $('tx-type').value = type;
  $('tx-date').value = tx ? tx.date : new Date().toISOString().slice(0, 10);
  syncTxCategoryOptions(type, tx ? tx.category : null);
  $('tx-amount').value = tx ? tx.amount : '';
  $('tx-memo').value = tx ? tx.memo : '';
  $('tx-modal').classList.remove('hidden');
}

function closeTxModal() {
  $('tx-modal').classList.add('hidden');
}

function setFixedMode(mode) {
  state.fixedMode = mode;
  $('tab-fixed-template').classList.toggle('active', mode === 'template');
  $('tab-fixed-prev').classList.toggle('active', mode === 'prev');
  $('fixed-template-panel').classList.toggle('hidden', mode !== 'template');
  $('fixed-prev-panel').classList.toggle('hidden', mode !== 'prev');
  updateFixedSelectionSummary();
}

function renderFixedTemplateList() {
  const listEl = $('fixed-template-list');
  listEl.innerHTML = DEFAULT_FIXED_TEMPLATES.map((tpl) => `
    <div class="fixed-item" data-tpl-id="${tpl.id}">
      <label class="fixed-item-left">
        <input type="checkbox" class="fixed-item-check fixed-tpl-check" data-tpl-id="${tpl.id}" />
        <span class="fixed-item-info">
          <span class="fixed-item-title">${escapeHtml(tpl.memo)}</span>
          <span class="fixed-item-meta">${escapeHtml(tpl.category)}</span>
        </span>
      </label>
      <input
        type="number"
        class="input-control input-sm fixed-amount-input"
        data-tpl-amount="${tpl.id}"
        min="1"
        step="1000"
        value="${tpl.amount}"
        aria-label="${escapeHtml(tpl.memo)} 금액"
      />
    </div>
  `).join('');
  $('fixed-template-all').checked = false;
}

function renderFixedPrevList(items) {
  const listEl = $('fixed-prev-list');
  const emptyEl = $('fixed-prev-empty');
  $('fixed-prev-all').checked = false;

  if (!items.length) {
    listEl.innerHTML = '';
    emptyEl.classList.remove('hidden');
    return;
  }

  emptyEl.classList.add('hidden');
  listEl.innerHTML = items.map((tx, idx) => {
    const day = tx.date ? tx.date.slice(8, 10) : '01';
    const targetDate = clampDateToMonth(state.currentMonth, day);
    return `
      <div class="fixed-item" data-prev-idx="${idx}">
        <label class="fixed-item-left">
          <input type="checkbox" class="fixed-item-check fixed-prev-check" data-prev-idx="${idx}" />
          <span class="fixed-item-info">
            <span class="fixed-item-title">${escapeHtml(tx.memo || tx.category)}</span>
            <span class="fixed-item-meta">${escapeHtml(tx.category)} · ${escapeHtml(targetDate)} 예정</span>
          </span>
        </label>
        <span class="fixed-item-amount">${formatWon(tx.amount)}</span>
      </div>
    `;
  }).join('');
}

function getSelectedFixedItems() {
  if (state.fixedMode === 'template') {
    const date = $('fixed-template-date').value || clampDateToMonth(state.currentMonth, 1);
    const checks = Array.from(document.querySelectorAll('.fixed-tpl-check:checked'));
    return checks.map((chk) => {
      const tpl = DEFAULT_FIXED_TEMPLATES.find((t) => t.id === chk.dataset.tplId);
      const amountInput = document.querySelector(`[data-tpl-amount="${tpl.id}"]`);
      const amount = Math.round(Number(amountInput ? amountInput.value : tpl.amount));
      return {
        type: 'expense',
        category: tpl.category,
        memo: tpl.memo,
        amount,
        date
      };
    });
  }

  const checks = Array.from(document.querySelectorAll('.fixed-prev-check:checked'));
  return checks.map((chk) => {
    const tx = state.fixedPrevItems[Number(chk.dataset.prevIdx)];
    const day = tx.date ? tx.date.slice(8, 10) : '01';
    return {
      type: 'expense',
      category: tx.category,
      memo: tx.memo || '',
      amount: Math.round(Number(tx.amount)),
      date: clampDateToMonth(state.currentMonth, day)
    };
  });
}

function updateFixedSelectionSummary() {
  const items = getSelectedFixedItems();
  const total = items.reduce((acc, item) => acc + (Number.isFinite(item.amount) && item.amount > 0 ? item.amount : 0), 0);
  $('fixed-selection-summary').innerHTML = `선택 <strong>${items.length}건</strong> · 합계 <strong>${formatWon(total)}</strong>`;

  if (state.fixedMode === 'template') {
    const allChecks = document.querySelectorAll('.fixed-tpl-check');
    const checkedCount = document.querySelectorAll('.fixed-tpl-check:checked').length;
    $('fixed-template-all').checked = allChecks.length > 0 && checkedCount === allChecks.length;
    document.querySelectorAll('#fixed-template-list .fixed-item').forEach((row) => {
      const chk = row.querySelector('.fixed-tpl-check');
      row.classList.toggle('selected', Boolean(chk && chk.checked));
    });
  } else {
    const allChecks = document.querySelectorAll('.fixed-prev-check');
    const checkedCount = document.querySelectorAll('.fixed-prev-check:checked').length;
    $('fixed-prev-all').checked = allChecks.length > 0 && checkedCount === allChecks.length;
    document.querySelectorAll('#fixed-prev-list .fixed-item').forEach((row) => {
      const chk = row.querySelector('.fixed-prev-check');
      row.classList.toggle('selected', Boolean(chk && chk.checked));
    });
  }
}

async function openFixedModal() {
  const prevMonth = getPrevMonth(state.currentMonth);
  const todayDay = new Date().getDate();

  $('fixed-target-month').textContent = `${formatMonthKo(state.currentMonth)} 내역으로 일괄 등록됩니다.`;
  $('fixed-template-date').value = clampDateToMonth(state.currentMonth, todayDay);
  $('fixed-prev-label').textContent = `${formatMonthKo(prevMonth)} 지출 전체 선택`;

  renderFixedTemplateList();
  setFixedMode('template');
  $('fixed-modal').classList.remove('hidden');

  try {
    const { transactions } = await api(`/api/transactions?month=${prevMonth}&type=expense`);
    state.fixedPrevItems = transactions;
    renderFixedPrevList(transactions);
    updateFixedSelectionSummary();
  } catch (err) {
    state.fixedPrevItems = [];
    renderFixedPrevList([]);
    showToast(err.message);
  }
}

function closeFixedModal() {
  $('fixed-modal').classList.add('hidden');
}

function shiftMonth(delta) {
  const [y, m] = state.currentMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  state.currentMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  $('month-picker').value = state.currentMonth;
  refreshAll();
}

/* Auth events */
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

/* Month & Filter events */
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

/* Transaction Modal events */
$('add-tx-btn').addEventListener('click', () => openTxModal());
$('close-modal-btn').addEventListener('click', closeTxModal);
$('cancel-modal-btn').addEventListener('click', closeTxModal);

$('tx-type').addEventListener('change', (e) => {
  syncTxCategoryOptions(e.target.value);
});

$('quick-amount-bar').addEventListener('click', (e) => {
  const btn = e.target.closest('.quick-amt-btn');
  if (!btn) return;
  const input = $('tx-amount');
  if (btn.dataset.reset === 'true') {
    input.value = '';
    input.focus();
    return;
  }
  const addVal = Number(btn.dataset.add || 0);
  const current = Number(input.value) || 0;
  input.value = current + addVal;
  input.focus();
});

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

/* Fixed Expense Modal events */
$('fixed-tx-btn').addEventListener('click', openFixedModal);
$('close-fixed-btn').addEventListener('click', closeFixedModal);
$('cancel-fixed-btn').addEventListener('click', closeFixedModal);
$('tab-fixed-template').addEventListener('click', () => setFixedMode('template'));
$('tab-fixed-prev').addEventListener('click', () => setFixedMode('prev'));

$('fixed-template-all').addEventListener('change', (e) => {
  document.querySelectorAll('.fixed-tpl-check').forEach((chk) => {
    chk.checked = e.target.checked;
  });
  updateFixedSelectionSummary();
});

$('fixed-prev-all').addEventListener('change', (e) => {
  document.querySelectorAll('.fixed-prev-check').forEach((chk) => {
    chk.checked = e.target.checked;
  });
  updateFixedSelectionSummary();
});

$('fixed-template-list').addEventListener('change', updateFixedSelectionSummary);
$('fixed-template-list').addEventListener('input', updateFixedSelectionSummary);
$('fixed-prev-list').addEventListener('change', updateFixedSelectionSummary);

$('submit-fixed-btn').addEventListener('click', async () => {
  const items = getSelectedFixedItems();
  if (!items.length) {
    showToast('등록할 고정 지출 항목을 1건 이상 선택해주세요.');
    return;
  }
  const hasInvalidAmount = items.some((item) => !Number.isFinite(item.amount) || item.amount <= 0);
  if (hasInvalidAmount) {
    showToast('선택된 항목의 금액은 0보다 커야 합니다.');
    return;
  }

  try {
    const { insertedCount } = await api('/api/transactions/bulk', {
      method: 'POST',
      body: JSON.stringify({ items })
    });
    closeFixedModal();
    showToast(`${insertedCount}건의 고정 지출이 일괄 등록되었습니다.`);
    refreshAll();
  } catch (err) {
    showToast(err.message);
  }
});

/* Budget Modal events */
function openBudgetModal() {
  $('budget-modal-title').textContent = `${state.currentMonth} 월 예산 설정`;
  $('budget-modal-desc').textContent = `${formatMonthKo(state.currentMonth)}에만 적용되는 목표 예산을 설정합니다.`;
  $('budget-input').value = state.currentMonthBudget ?? state.user?.monthly_budget ?? 1000000;
  $('budget-modal').classList.remove('hidden');
}

$('edit-budget-btn').addEventListener('click', openBudgetModal);
if ($('hero-edit-budget-btn')) {
  $('hero-edit-budget-btn').addEventListener('click', openBudgetModal);
}
$('close-budget-btn').addEventListener('click', () => $('budget-modal').classList.add('hidden'));
$('cancel-budget-btn').addEventListener('click', () => $('budget-modal').classList.add('hidden'));

$('budget-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const { monthly_budget } = await api('/api/auth/budget', {
      method: 'PUT',
      body: JSON.stringify({
        month: state.currentMonth,
        monthly_budget: Number($('budget-input').value)
      })
    });
    state.currentMonthBudget = monthly_budget;
    $('budget-modal').classList.add('hidden');
    showToast(`${state.currentMonth} 월 예산이 저장되었습니다.`);
    loadSummary();
  } catch (err) {
    showToast(err.message);
  }
});

/* CSV Export */
$('export-csv-btn').addEventListener('click', () => {
  window.location.href = `/api/transactions/export/csv?month=${state.currentMonth}`;
});

checkSession();
