// ============================================================
// dashboard.js — visão geral do personal (/dashboard)
// ------------------------------------------------------------
// Junta o resumo da API com os dados que já existem para
// transformar o dashboard em um painel de ação:
//  - 4 indicadores clicáveis (alunos ativos, em risco, comentários
//    aguardando resposta e treinos ativos);
//  - "Precisam de atenção": alunos em risco (7+ dias sem treinar)
//    e alunos ativos sem treino ativo;
//  - "Atividade recente": últimos treinos registrados pelos alunos;
//  - "Comentários": conversas pendentes primeiro, com atalho para
//    abrir a thread já focada em /comments?thread=ID.
// ============================================================

import {
  getDashboardSummary,
  getStudents,
  getWorkouts,
  getFeedbackThreads,
  getExecutionLogs
} from './api.js';

/* ---------- Estado ---------- */

let loadSeq = 0;

let refs = {};

/* ---------- Ícones inline ---------- */

const ICONS = {
  users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  comment: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  dumbbell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11"/><path d="M17.5 6.5v11"/><path d="M3 9v6"/><path d="M21 9v6"/><path d="M6.5 12h11"/></svg>`,
  arrowRight: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  eye: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`
};

/* ---------- Helpers ---------- */

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPE_MAP[c]);

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

function dayStart(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

// "Hoje, 23:03" / "Ontem, 18:40" / "17/12, 07:55"
function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const diffDays = Math.round((dayStart(now) - dayStart(d)) / 86400000);
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (diffDays === 0) return `Hoje, ${time}`;
  if (diffDays === 1) return `Ontem, ${time}`;
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, ${time}`;
}

function truncate(text, max = 118) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

function plural(n, singular, pluralForm) {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

/* ---------- Render: indicadores ---------- */

function renderStat({ label, value, hint, icon, href, tone }) {
  return `
    <a class="card dash-stat${tone ? ` dash-stat--${tone}` : ''}" href="${href}">
      <span class="dash-stat__icon" aria-hidden="true">${ICONS[icon]}</span>
      <span class="dash-stat__body">
        <span class="dash-stat__label">${escapeHtml(label)}</span>
        <span class="dash-stat__value">${value}</span>
        <span class="dash-stat__hint">${escapeHtml(hint)}</span>
      </span>
      <span class="dash-stat__go" aria-hidden="true">${ICONS.arrowRight}</span>
    </a>
  `;
}

/* ---------- Render: precisam de atenção ---------- */

function renderAttentionItem(item) {
  const s = item.student;
  const isRisk = item.kind === 'risk';
  const goal = s.goal ? `${escapeHtml(s.goal)} · ` : '';
  const reason = isRisk
    ? `Último treino há ${plural(s.last_workout_days_ago, 'dia', 'dias')}`
    : 'Ainda sem treino ativo';
  const badge = isRisk
    ? '<span class="badge badge--at-risk">Em risco</span>'
    : '<span class="badge badge--draft">Sem treino ativo</span>';
  const areaLink = s.access_token
    ? `/aluno/${encodeURIComponent(s.access_token)}`
    : '/students';
  const primaryAction = isRisk
    ? `<a class="btn btn--secondary btn--sm" href="/workouts?student=${s.id}">Ver treinos</a>`
    : `<a class="btn btn--secondary btn--sm" href="/workouts?student=${s.id}&amp;novo=1">Criar treino</a>`;

  return `
    <li class="dash-attention__item">
      <span class="avatar avatar--sm" aria-hidden="true">${escapeHtml(initials(s.name))}</span>
      <div class="dash-attention__who">
        <p class="dash-attention__name">${escapeHtml(s.name)}</p>
        <p class="dash-attention__meta">${goal}${reason}</p>
      </div>
      ${badge}
      <div class="dash-attention__actions">
        ${primaryAction}
        <a class="btn btn--ghost btn--sm dash-icon-btn" href="${areaLink}"
           target="_blank" rel="noopener" title="Abrir área do aluno (link individual)"
           aria-label="Abrir área do aluno de ${escapeHtml(s.name)}">${ICONS.eye}</a>
      </div>
    </li>
  `;
}

function renderAttention(attention) {
  return `
    <section class="card dash-panel" aria-labelledby="dash-attention-title">
      <header class="dash-panel__head">
        <div>
          <h2 class="dash-panel__title" id="dash-attention-title">Precisam de atenção</h2>
          <p class="dash-panel__sub">Alunos em risco ou sem treino ativo</p>
        </div>
        <span class="dash-count${attention.length ? ' dash-count--alert' : ''}">${attention.length}</span>
      </header>

      ${attention.length
        ? `<ul class="dash-attention">${attention.map(renderAttentionItem).join('')}</ul>`
        : `<div class="dash-empty dash-empty--ok">
             <span class="dash-empty__icon" aria-hidden="true">${ICONS.check}</span>
             <div>
               <p class="dash-empty__title">Tudo em dia por aqui</p>
               <p class="dash-empty__text">Nenhum aluno em risco ou sem treino ativo no momento.</p>
             </div>
           </div>`}
    </section>
  `;
}

/* ---------- Render: atividade recente ---------- */

function renderActivityItem(log) {
  const exerciseCount = log.exercises.length;
  const setsCount = log.exercises.reduce((sum, ex) => sum + (Number(ex.sets_done) || 0), 0);
  const studentName = log.student_name || 'Aluno removido';
  const detail = [log.session_name || 'Sessão', log.workout_name || 'Treino excluído']
    .map(escapeHtml)
    .join(' · ');
  const volume = exerciseCount
    ? `${plural(exerciseCount, 'exercício', 'exercícios')} · ${plural(setsCount, 'série', 'séries')}`
    : 'Sem exercícios';

  let status = '';
  if (log.feedback.length > 0) {
    status = log.awaiting_reply
      ? `<a class="dash-pill dash-pill--alert" href="/comments?thread=${log.id}">Aguardando resposta</a>`
      : `<a class="dash-pill dash-pill--ok" href="/comments?thread=${log.id}">Conversa</a>`;
  }

  return `
    <li class="dash-activity__item">
      <span class="dash-activity__icon${log.awaiting_reply ? ' is-alert' : ''}" aria-hidden="true">${ICONS.dumbbell}</span>
      <div class="dash-activity__body">
        <p class="dash-activity__line">
          <strong>${escapeHtml(studentName)}</strong> registrou
          <span class="text-secondary">${detail}</span>
        </p>
        <p class="dash-activity__meta">${formatWhen(log.performed_at)} · ${volume}</p>
      </div>
      ${status}
    </li>
  `;
}

function renderActivity(logs) {
  return `
    <section class="card dash-panel" aria-labelledby="dash-activity-title">
      <header class="dash-panel__head">
        <div>
          <h2 class="dash-panel__title" id="dash-activity-title">Atividade recente</h2>
          <p class="dash-panel__sub">Últimos treinos registrados pelos alunos</p>
        </div>
        <a class="dash-panel__link" href="/students">Ver alunos ${ICONS.arrowRight}</a>
      </header>

      ${logs.length
        ? `<ul class="dash-activity">${logs.map(renderActivityItem).join('')}</ul>`
        : `<div class="dash-empty">
             <span class="dash-empty__icon" aria-hidden="true">${ICONS.clock}</span>
             <div>
               <p class="dash-empty__title">Nenhum treino registrado ainda</p>
               <p class="dash-empty__text">Quando um aluno registrar um treino na área dele, aparece aqui.</p>
             </div>
           </div>`}
    </section>
  `;
}

/* ---------- Render: comentários ---------- */

function renderCommentItem(t) {
  const last = t.feedback[t.feedback.length - 1];
  if (!last) return '';
  const waiting = t.awaiting_reply;
  const who = last.author_role === 'personal' ? 'Você respondeu' : 'Aluno';
  return `
    <li class="dash-comment${waiting ? ' is-waiting' : ''}">
      <div class="dash-comment__head">
        <span class="avatar avatar--sm" aria-hidden="true">${escapeHtml(initials(t.student_name))}</span>
        <div class="dash-comment__who">
          <p class="dash-comment__name">${escapeHtml(t.student_name || 'Aluno removido')}</p>
          <p class="dash-comment__meta">${who} · ${formatWhen(last.created_at)}</p>
        </div>
        ${waiting
          ? '<span class="badge badge--at-risk">Aguardando</span>'
          : '<span class="badge badge--active">Respondido</span>'}
      </div>
      <p class="dash-comment__text">${escapeHtml(truncate(last.message))}</p>
      <a class="dash-comment__link" href="/comments?thread=${t.id}">
        ${waiting ? 'Responder agora' : 'Abrir conversa'} ${ICONS.arrowRight}
      </a>
    </li>
  `;
}

function renderComments(threads, awaitingCount) {
  const ordered = [...threads].sort((a, b) => {
    if (a.awaiting_reply !== b.awaiting_reply) return a.awaiting_reply ? -1 : 1;
    return new Date(b.last_activity_at) - new Date(a.last_activity_at);
  });
  const visible = ordered.slice(0, 3);

  return `
    <section class="card dash-panel" aria-labelledby="dash-comments-title">
      <header class="dash-panel__head">
        <div>
          <h2 class="dash-panel__title" id="dash-comments-title">Comentários</h2>
          <p class="dash-panel__sub">${awaitingCount
            ? `${plural(awaitingCount, 'aluno aguardando', 'alunos aguardando')} resposta`
            : 'Nenhuma conversa pendente'}</p>
        </div>
        <a class="dash-panel__link" href="/comments">Ver todos ${ICONS.arrowRight}</a>
      </header>

      ${visible.length
        ? `<ul class="dash-comments">${visible.map(renderCommentItem).join('')}</ul>`
        : `<div class="dash-empty">
             <span class="dash-empty__icon" aria-hidden="true">${ICONS.comment}</span>
             <div>
               <p class="dash-empty__title">Nenhum comentário ainda</p>
               <p class="dash-empty__text">As mensagens deixadas pelos alunos na área deles aparecem aqui.</p>
             </div>
           </div>`}
    </section>
  `;
}

/* ---------- Render principal ---------- */

function render(data) {
  const { summary, students, workouts, threads, logs } = data;
  const activeStudents = students.filter((s) => s.status === 'ativo');
  const activeWorkouts = workouts.filter((w) => w.status === 'ativo');
  const activeWorkoutByStudent = new Map(activeWorkouts.map((w) => [w.student_id, w]));

  const atRisk = activeStudents
    .filter((s) => s.last_workout_days_ago != null && s.last_workout_days_ago >= 7)
    .sort((a, b) => b.last_workout_days_ago - a.last_workout_days_ago);
  const riskIds = new Set(atRisk.map((s) => s.id));
  const withoutWorkout = activeStudents.filter(
    (s) => !activeWorkoutByStudent.has(s.id) && !riskIds.has(s.id)
  );

  const attention = [
    ...atRisk.map((student) => ({ kind: 'risk', student })),
    ...withoutWorkout.map((student) => ({ kind: 'no-workout', student }))
  ];

  const awaitingThreads = threads.filter((t) => t.awaiting_reply);
  const recentLogs = logs.slice(0, 5);

  const stats = [
    {
      label: 'Alunos ativos',
      value: summary.active_students,
      hint: `${plural(summary.total_students, 'aluno cadastrado', 'alunos cadastrados')}`,
      icon: 'users',
      href: '/students?status=ativo',
      tone: ''
    },
    {
      label: 'Em risco',
      value: atRisk.length,
      hint: atRisk.length ? '7+ dias sem treinar' : 'Ninguém parado',
      icon: 'alert',
      href: '/students?status=em-risco',
      tone: atRisk.length ? 'warning' : 'positive'
    },
    {
      label: 'Aguardando resposta',
      value: awaitingThreads.length,
      // Conta só conversas cuja última mensagem é do aluno (não usa o
      // total de comentários dos últimos 7 dias, que era outra métrica).
      hint: awaitingThreads.length
        ? `${plural(awaitingThreads.length, 'mensagem de aluno', 'mensagens de alunos')} para responder`
        : 'Tudo respondido',
      icon: 'comment',
      href: '/comments?filtro=aguardando',
      tone: awaitingThreads.length ? 'warning' : 'positive'
    },
    {
      label: 'Treinos ativos',
      value: activeWorkouts.length,
      hint: `${plural(workouts.length, 'treino prescrito', 'treinos prescritos')}`,
      icon: 'dumbbell',
      href: '/workouts',
      tone: 'primary'
    }
  ];

  const onboarding = summary.total_students === 0
    ? `
      <div class="card dash-onboarding">
        <div>
          <h2 class="dash-onboarding__title">Comece pelo primeiro aluno</h2>
          <p class="dash-onboarding__text">Cadastre um aluno para montar treinos, acompanhar registros e responder comentários.</p>
        </div>
        <a class="btn btn--primary" href="/students?novo=1">Cadastrar aluno</a>
      </div>
    `
    : '';

  refs.root.innerHTML = `
    ${onboarding}
    <section class="dash-stats" aria-label="Indicadores">
      ${stats.map(renderStat).join('')}
    </section>

    <div class="dash-grid">
      <div class="dash-col dash-col--main">
        ${renderAttention(attention)}
        ${renderActivity(recentLogs)}
      </div>
      <div class="dash-col dash-col--side">
        ${renderComments(threads, awaitingThreads.length)}
      </div>
    </div>
  `;
  refs.root.classList.remove('hidden');
}

function renderError(message) {
  refs.loading.classList.add('hidden');
  refs.root.classList.add('hidden');
  refs.error.innerHTML = `
    <div class="empty-state__icon" aria-hidden="true">${ICONS.alert}</div>
    <h2 class="empty-state__title">Erro ao carregar</h2>
    <p class="empty-state__text">${escapeHtml(message)}</p>
    <button class="btn btn--secondary btn--sm" type="button" id="dashboard-retry">Tentar novamente</button>
  `;
  refs.error.classList.remove('hidden');
  refs.error.querySelector('#dashboard-retry').addEventListener('click', loadDashboard);
}

/* ---------- Carregamento ---------- */

async function loadDashboard() {
  const seq = ++loadSeq;
  refs.error.classList.add('hidden');
  refs.root.classList.add('hidden');
  refs.loading.classList.remove('hidden');

  try {
    const [summary, students, workouts, threads, logs] = await Promise.all([
      getDashboardSummary(),
      getStudents(),
      getWorkouts(),
      getFeedbackThreads(),
      getExecutionLogs()
    ]);
    if (seq !== loadSeq) return;

    refs.loading.classList.add('hidden');
    render({ summary, students, workouts, threads, logs });
  } catch (err) {
    if (seq !== loadSeq) return;
    console.error('[dashboard] Falha ao carregar:', err);
    renderError('Não foi possível carregar o dashboard. Tente novamente.');
  }
}

/* ---------- Init ---------- */

function init() {
  refs = {
    subtitle: document.getElementById('dashboard-subtitle'),
    loading: document.getElementById('loading-state'),
    error: document.getElementById('error-state'),
    root: document.getElementById('dashboard-root')
  };

  const today = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });
  if (refs.subtitle) {
    refs.subtitle.textContent = `Visão geral dos seus alunos · ${today.charAt(0).toUpperCase()}${today.slice(1)}`;
  }

  loadDashboard();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
