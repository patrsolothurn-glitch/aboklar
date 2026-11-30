// Suporte: chat com IA + painel admin
const SUPPORT_URL = 'https://dxmuchztqiglbmgswdsh.supabase.co/functions/v1/aboklar-chat';
let CHAT_HISTORY = [];
let CHAT_SESSION = null;

function getChatSession() {
  if (!CHAT_SESSION) CHAT_SESSION = crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36);
  return CHAT_SESSION;
}

// Markdown minimal (negrito, itálico, listas, quebras de linha) — escapa HTML primeiro, nunca confia no texto
function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inlineMd(s) {
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/__([^_]+)__/g, '<b>$1</b>')
    .replace(/\*([^*]+)\*/g, '<i>$1</i>')
    .replace(/_([^_]+)_/g, '<i>$1</i>');
}

function mdToHtml(raw) {
  const lines = escapeHtml(raw).split('\n');
  let html = '';
  let list = null;
  for (const line of lines) {
    const m = line.match(/^[-*]\s+(.+)/);
    if (m) {
      if (!list) list = [];
      list.push('<li>' + inlineMd(m[1]) + '</li>');
      continue;
    }
    if (list) { html += '<ul>' + list.join('') + '</ul>'; list = null; }
    if (html && !html.endsWith('</ul>')) html += '<br>';
    html += inlineMd(line);
  }
  if (list) html += '<ul>' + list.join('') + '</ul>';
  return html;
}

async function renderSupportChat() {
  sectionShell(t('help_chat_title'), `
    <div class="chat-hint">${t('help_chat_hint')}</div>
    <div id="chat-msgs" class="chat-msgs"></div>
    <div class="chat-input-row">
      <input id="chat-in" type="text" placeholder="${t('help_chat_ph')}" onkeydown="if(event.key==='Enter')sendChatMsg()">
      <button class="btn-primary chat-send" onclick="sendChatMsg()">${t('help_chat_send')}</button>
    </div>
  `);
  renderChatMsgs();
}

function renderChatMsgs() {
  const box = document.getElementById('chat-msgs');
  if (!box) return;
  box.innerHTML = CHAT_HISTORY.map(m => `
    <div class="chat-bubble ${m.role}">
      <span>${mdToHtml(m.content)}</span>
    </div>`).join('');
  box.scrollTop = box.scrollHeight;
}

async function sendChatMsg() {
  const inp = document.getElementById('chat-in');
  if (!inp) return;
  const msg = inp.value.trim();
  if (!msg) return;
  inp.value = '';
  inp.disabled = true;

  CHAT_HISTORY.push({ role: 'user', content: msg });
  CHAT_HISTORY.push({ role: 'assistant', content: t('help_chat_thinking') });
  renderChatMsgs();

  try {
    const { data: { session } } = await sb.auth.getSession();
    const res = await fetch(SUPPORT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session ? session.access_token : ''}`
      },
      body: JSON.stringify({
        message: msg,
        history: CHAT_HISTORY.slice(0, -1).filter(m => m.content !== t('help_chat_thinking')),
        session_id: getChatSession(),
        lang: LANG
      })
    });
    const d = await res.json();
    if (d.error) {
      CHAT_HISTORY[CHAT_HISTORY.length - 1].content = `Erro ${d.code}: ${d.message}`;
    } else {
      CHAT_HISTORY[CHAT_HISTORY.length - 1].content = d.reply || t('err_generic');
    }
  } catch (e) {
    CHAT_HISTORY[CHAT_HISTORY.length - 1].content = t('err_generic');
  }
  renderChatMsgs();
  if (inp) inp.disabled = false;
}

// ---- painel admin (só para is_admin) ----
let ADMIN_FILTER = 'unread';
let ADMIN_TAB = 'chats';
let USER_DETAILS = {};      // id -> { subscriptions, bills } já recebido da RPC
let USER_DETAIL_OPEN = {};  // id -> true enquanto o detalhe está expandido

async function renderAdminSupport() {
  sectionShell(t('admin_support'), `
    <div class="seg" style="margin-bottom:14px">
      <button class="seg-btn${ADMIN_TAB === 'stats' ? ' on' : ''}" onclick="setAdminTab('stats')">📊 Stats</button>
      <button class="seg-btn${ADMIN_TAB === 'chats' ? ' on' : ''}" onclick="setAdminTab('chats')">${t('admin_support')}</button>
    </div>
    <div id="admin-content"><p class="muted">A carregar…</p></div>
  `);
  if (ADMIN_TAB === 'stats') loadAdminStats();
  else renderAdminChatsPanel();
}

function setAdminTab(tab) { ADMIN_TAB = tab; renderAdminSupport(); }

let ADMIN_STATS_UPDATED_AT = null;

function fmtHHMM(d) { return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }

function renderInsightsHtml(ins) {
  const usersTotal = ins.users_total || 0;
  const usersWithData = ins.users_with_data || 0;
  const usersActive30d = ins.users_active_30d || 0;
  const usersWithoutData = Math.max(usersTotal - usersWithData, 0);
  const pct = (n, d) => d > 0 ? Math.round((n / d) * 100) : 0;

  const activation = `
    <div class="card" style="padding:14px;margin-bottom:12px">
      <div style="font-size:.68rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">${t('admin_activation')}</div>
      <div style="margin-bottom:6px">${usersWithData} ${t('admin_of')} ${usersTotal} ${t('admin_users_with_data')} (${pct(usersWithData, usersTotal)}%)</div>
      <div>${usersActive30d} ${t('admin_active_30d')} (${pct(usersActive30d, usersTotal)}%)</div>
      ${usersWithoutData > 0 ? `<div class="muted" style="margin-top:8px;color:var(--err)">⚠️ ${usersWithoutData} ${t('admin_users_no_data_warn')}</div>` : ''}
    </div>`;

  const weekly = ins.weekly_signups || [];
  const maxWeek = Math.max(1, ...weekly.map(w => Number(w.count) || 0));
  const growthBars = weekly.length ? weekly.map(w => `
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
      <span style="font-size:.7rem;color:var(--muted);width:76px;flex-shrink:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(String(w.week ?? '—'))}</span>
      <div style="flex:1;background:var(--bg);border-radius:4px;overflow:hidden;height:14px">
        <div style="width:${Math.round(((Number(w.count) || 0) / maxWeek) * 100)}%;background:var(--acc);height:100%"></div>
      </div>
      <span style="font-size:.7rem;width:24px;text-align:right;flex-shrink:0">${Number(w.count) || 0}</span>
    </div>`).join('') : `<p class="muted" style="font-size:.8rem;margin:0">${t('admin_no_data')}</p>`;

  const growth = `
    <div class="card" style="padding:14px;margin-bottom:12px">
      <div style="font-size:.68rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">${t('admin_growth')}</div>
      ${growthBars}
    </div>`;

  const miniList = (items, render) => (items && items.length) ? items.map(render).join('') : `<p class="muted" style="font-size:.8rem;margin:0">${t('admin_no_data')}</p>`;
  const usage = `
    <div class="card" style="padding:14px;margin-bottom:12px">
      <div style="font-size:.68rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">${t('admin_usage')}</div>
      <div style="font-size:.72rem;color:var(--muted);margin-bottom:4px">${t('admin_top_categories')}</div>
      ${miniList(ins.top_categories, c => `<div class="detail-row"><span>${escapeHtml(c.category || '—')}</span><b>${Number(c.count) || 0}</b></div>`)}
      <div style="font-size:.72rem;color:var(--muted);margin:10px 0 4px">${t('admin_top_names')}</div>
      ${miniList(ins.top_names, n => `<div class="detail-row"><span>${escapeHtml(n.name || '—')}</span><b>${Number(n.count) || 0} · ${Number(n.users) || 0} ${t('admin_distinct_users')}</b></div>`)}
      <div style="font-size:.72rem;color:var(--muted);margin:10px 0 4px">${t('admin_by_cycle')}</div>
      ${miniList(ins.by_cycle, c => `<div class="detail-row"><span>${escapeHtml(c.cycle || '—')}</span><b>${Number(c.count) || 0}</b></div>`)}
    </div>`;

  const support = `
    <div class="card" style="padding:14px;margin-bottom:12px">
      <div style="font-size:.68rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">${t('admin_support_14d')}</div>
      ${miniList(ins.support_daily, d => `<div class="detail-row"><span>${escapeHtml(String(d.day ?? '—'))}</span><b>${Number(d.questions) || 0} ${t('admin_questions')} · ${Number(d.users) || 0} ${t('admin_distinct_users')}</b></div>`)}
    </div>`;

  return activation + growth + usage + support;
}

async function loadAdminStats() {
  const box = document.getElementById('admin-content');
  if (!box) return;
  box.innerHTML = `<p class="muted">${t('admin_loading')}</p>`;
  const [statsRes, usersRes, insightsRes] = await Promise.all([
    sb.rpc('get_admin_stats'),
    sb.rpc('get_user_list'),
    sb.rpc('get_admin_insights')
  ]);
  if (statsRes.error || !statsRes.data) {
    box.innerHTML = `<p class="muted" style="color:var(--err)">Erro: ${escapeHtml((statsRes.error && statsRes.error.message) || 'sem dados')}</p>`;
    return;
  }
  const s = { ...statsRes.data, users: (usersRes.data || []).sort((a,b) => (b.is_admin||0)-(a.is_admin||0) || (a.created_at||'z').localeCompare(b.created_at||'z')) };
  const badge = (icon, val, label) => `
    <div style="display:flex;align-items:center;gap:6px;background:var(--bg);border-radius:8px;padding:7px 10px">
      <span style="font-size:1rem">${icon}</span>
      <div>
        <div style="font-weight:700;font-size:.95rem;line-height:1.2">${val}</div>
        <div style="font-size:.68rem;color:var(--muted)">${label}</div>
      </div>
    </div>`;
  const userCard = u => `
    <div class="card" style="padding:16px;margin-bottom:12px">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid var(--border)">
        <div style="width:38px;height:38px;border-radius:50%;background:var(--acc);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:1rem;color:#000;flex-shrink:0">${escapeHtml((u.display_name || '?')[0].toUpperCase())}</div>
        <div style="min-width:0">
          <div style="font-weight:600;font-size:.95rem">${escapeHtml(u.display_name || '—')}</div>
          <div style="font-size:.78rem;color:var(--acc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(u.email || '—')}</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
        ${badge('📅', u.created_at ? new Date(u.created_at).toLocaleDateString('pt-PT') : '—', 'Registo')}
        ${badge('🌐', (u.language || '?').toUpperCase() + ' · ' + (u.currency || '?'), 'Idioma · Moeda')}
        ${badge('📋', u.sub_count || 0, 'Subscrições')}
        ${badge('🧾', u.bill_count || 0, 'Faturas')}
      </div>
      ${u.id ? `
      <button class="btn-secondary" id="detail-btn-${u.id}" style="width:100%;margin-top:10px" onclick="toggleUserDetail('${u.id}')">${t('admin_detail_btn')}</button>
      <div id="detail-${u.id}" style="display:none;margin-top:10px"></div>` : ''}
    </div>`;
  const statBlock = (icon, val, label) => `
    <div style="text-align:center;padding:12px 8px">
      <div style="font-size:1.5rem;font-weight:700;color:var(--acc);line-height:1">${val}</div>
      <div style="font-size:.65rem;color:var(--muted);margin-top:4px">${icon} ${label}</div>
    </div>`;
  const insightsHtml = insightsRes.error
    ? `<p class="muted" style="color:var(--err)">Erro: ${escapeHtml(insightsRes.error.message || 'sem dados')}</p>`
    : renderInsightsHtml(insightsRes.data || {});

  ADMIN_STATS_UPDATED_AT = new Date();
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <span style="font-size:.7rem;color:var(--muted)">${t('admin_updated_at')} ${fmtHHMM(ADMIN_STATS_UPDATED_AT)}</span>
      <button class="btn-secondary" style="padding:6px 12px;font-size:.8rem;min-width:unset;margin:0" onclick="loadAdminStats()">🔄 ${t('admin_refresh')}</button>
    </div>
    ${insightsHtml}
    <div style="font-size:.7rem;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin-bottom:10px">Utilizadores</div>
    ${s.users && s.users.length ? s.users.map(userCard).join('') : '<p class="muted">—</p>'}
    <div style="font-size:.7rem;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:16px 0 10px">Totais</div>
    <div class="card" style="display:grid;grid-template-columns:repeat(3,1fr);margin-bottom:8px;border-radius:14px;overflow:hidden">
      ${statBlock('👤', s.total_users, 'Utilizadores')}
      ${statBlock('📋', s.total_subs, 'Subscrições')}
      ${statBlock('🧾', s.total_bills, 'Faturas')}
    </div>
    <div class="card" style="display:grid;grid-template-columns:1fr 1fr;border-radius:14px;overflow:hidden">
      ${statBlock('🆕', s.new_7d, 'Novos 7 dias')}
      ${statBlock('📅', s.new_30d, 'Novos 30 dias')}
    </div>
  `;
}

// Formata com 2 casas e separador de milhares (apóstrofo, convenção suíça — a app é aboklar.ch).
// fmtMoney() de 04-subs.js não tem separador de milhares; este helper é só para o Painel Admin.
function fmtMoneySep(v, cur) {
  if (v == null || isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('de-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + cur;
}

function renderUserDetailHtml(data) {
  const subs = (data && data.subscriptions) || [];
  const bills = (data && data.bills) || [];
  const addedOn = iso => iso ? ` · ${t('admin_added_on')} ${fmtDate(iso)}` : '';
  const perLbl = { quarterly: t('per_quarterly'), halfyear: t('per_halfyear'), yearly: t('yearly'), once: t('per_once') };

  const subRow = s => {
    const nr = nextRenewal(s);
    const cycle = s.billing_cycle === 'yearly' ? t('yearly') : t('monthly');
    const unit = s.billing_cycle === 'yearly' ? t('unit_year') : t('unit_month');
    const valueTxt = s.amount == null ? '—' : `${fmtMoneySep(s.amount, s.currency || '')} ${unit}`;
    return `
      <div class="row-card" style="padding:10px 12px">
        <div class="row-main">
          <span class="row-name"><span class="dot ${s.active ? 'dot-on' : 'dot-off'}"></span>${escapeHtml(s.name || '?')}</span>
          <span class="row-cat">${[escapeHtml(s.category || ''), cycle, s.active ? t('active_lbl') : t('inactive_lbl')].filter(Boolean).join(' · ')}${addedOn(s.created_at)}</span>
          <span class="row-cat">${valueTxt}</span>
          <span class="row-cat">${nr ? `${fmtDate(nr.date)} (${t('in_days')} ${nr.days}d)` : '—'}</span>
        </div>
      </div>`;
  };

  const billRow = b => {
    const nd = nextBillDue(b);
    const per = perLbl[b.periodicity] || t('monthly');
    const refTxt = `${t('admin_ref_amount')} ${fmtMoneySep(b.reference_amount, b.currency || '')}`;
    const limitTxt = b.limit_amount != null ? ` · ${t('admin_limit_amount')} ${fmtMoneySep(b.limit_amount, b.currency || '')}` : '';
    return `
      <div class="row-card" style="padding:10px 12px">
        <div class="row-main">
          <span class="row-name"><span class="dot ${b.active ? 'dot-on' : 'dot-off'}"></span>${escapeHtml(b.name || '?')}</span>
          <span class="row-cat">${[escapeHtml(b.category || ''), per, b.active ? t('active_lbl') : t('inactive_lbl')].filter(Boolean).join(' · ')}${addedOn(b.created_at)}</span>
          <span class="row-cat">${refTxt}${limitTxt}</span>
          <span class="row-cat">${nd ? `${fmtDate(nd.date)} (${t('in_days')} ${nd.days}d)` : '—'}</span>
        </div>
      </div>`;
  };

  // Estimativa mensal das subscrições ativas (anual ÷ 12), por moeda — nunca soma moedas diferentes.
  const totalsByCur = {};
  for (const s of subs) {
    if (!s.active) continue;
    const amt = Number(s.amount);
    if (isNaN(amt)) continue;
    const monthly = s.billing_cycle === 'yearly' ? amt / 12 : amt;
    const cur = s.currency || '?';
    totalsByCur[cur] = (totalsByCur[cur] || 0) + monthly;
  }
  const estTxt = Object.keys(totalsByCur).length
    ? `<div class="muted" style="font-size:.75rem;margin:-2px 0 8px">${t('admin_est_total')}: ${Object.entries(totalsByCur).map(([c, v]) => `${fmtMoneySep(v, c)} ${t('unit_month')}`).join(' · ')}</div>`
    : '';

  return `
    <div style="border-top:1px dashed var(--border);padding-top:10px">
      <div style="font-size:.68rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:6px">📋 ${t('subs')}</div>
      ${estTxt}
      ${subs.length ? subs.map(subRow).join('') : `<p class="muted" style="font-size:.8rem;margin:0 0 10px">${t('admin_no_subs')}</p>`}
      <div style="font-size:.68rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:10px 0 6px">🧾 ${t('bills')}</div>
      ${bills.length ? bills.map(billRow).join('') : `<p class="muted" style="font-size:.8rem;margin:0">${t('admin_no_bills')}</p>`}
    </div>`;
}

async function toggleUserDetail(id) {
  const box = document.getElementById('detail-' + id);
  const btn = document.getElementById('detail-btn-' + id);
  if (!box) return;

  if (USER_DETAIL_OPEN[id]) {
    USER_DETAIL_OPEN[id] = false;
    box.style.display = 'none';
    box.innerHTML = '';
    if (btn) btn.textContent = t('admin_detail_btn');
    return;
  }

  USER_DETAIL_OPEN[id] = true;
  box.style.display = 'block';
  if (btn) btn.textContent = t('admin_detail_hide');

  if (USER_DETAILS[id]) {
    box.innerHTML = renderUserDetailHtml(USER_DETAILS[id]);
    return;
  }

  box.innerHTML = `<p class="muted" style="font-size:.85rem">${t('admin_loading')}</p>`;
  const { data, error } = await sb.rpc('get_user_details', { p_user_id: id });
  if (!USER_DETAIL_OPEN[id]) return; // utilizador fechou entretanto
  if (error || !data) {
    box.innerHTML = `<p class="muted" style="color:var(--err);font-size:.85rem">Erro: ${escapeHtml((error && error.message) || 'sem dados')}</p>`;
    return;
  }
  USER_DETAILS[id] = data;
  box.innerHTML = renderUserDetailHtml(data);
}

function renderAdminChatsPanel() {
  const box = document.getElementById('admin-content');
  if (!box) return;
  box.innerHTML = `
    <div class="seg" style="margin-bottom:14px">
      <button class="seg-btn${ADMIN_FILTER === 'unread' ? ' on' : ''}" onclick="setAdminFilter('unread')">${t('admin_unread')}</button>
      <button class="seg-btn${ADMIN_FILTER === 'all' ? ' on' : ''}" onclick="setAdminFilter('all')">${t('admin_all')}</button>
    </div>
    <div id="admin-chats"><p class="muted">A carregar…</p></div>
  `;
  loadAdminChats();
}

function setAdminFilter(f) { ADMIN_FILTER = f; renderAdminChatsPanel(); }

async function loadAdminChats() {
  const box = document.getElementById('admin-chats');
  if (!box) return;
  try {
    const { data: { session } } = await sb.auth.getSession();
    const res = await fetch(`${SUPPORT_URL}?admin=1&filter=${ADMIN_FILTER}`, {
      headers: {
        'Authorization': `Bearer ${session ? session.access_token : ''}`
      }
    });
    const d = await res.json();
    if (!res.ok || d.error) {
      box.innerHTML = `<p class="muted" style="color:var(--err)">Erro ${res.status}: ${d.error || t('err_generic')}</p>`;
      return;
    }
    const sessions = d.sessions || [];
    if (!sessions.length) { box.innerHTML = `<p class="muted">—</p>`; return; }
    box.innerHTML = sessions.map(sess => `
      <div class="admin-sess" id="sess-${sess.session_id}">
        <div class="admin-sess-head">
          <span class="row-name">${sess.display_name || sess.user_email || '?'}${!sess.admin_read ? ' 🔴' : ''}</span>
          <span class="row-cat">${fmtDate(sess.last_at)}</span>
        </div>
        <div class="admin-msgs">${sess.messages.map(m =>
          `<div class="chat-bubble ${m.role}">${mdToHtml(m.content)}</div>`
        ).join('')}</div>
        ${!sess.admin_read ? `<button class="btn-secondary" style="margin-top:8px" onclick="markRead('${sess.session_id}')">${t('mark_read')}</button>` : ''}
      </div>
    `).join('');
  } catch (e) {
    box.innerHTML = `<p class="muted" style="color:var(--err)">${t('err_generic')}</p>`;
  }
}

async function markRead(session_id) {
  const { data: { session } } = await sb.auth.getSession();
  const res = await fetch(`${SUPPORT_URL}?mark_read=${session_id}`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${session ? session.access_token : ''}`
    }
  });
  if (!res.ok) {
    let reason = res.status;
    try { const d = await res.json(); reason = d.error || res.status; } catch (_e) {}
    alert(`Erro ${res.status}: ${reason}`);
    return;
  }
  loadAdminChats();
}
