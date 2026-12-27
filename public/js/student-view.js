// ============================================================
// student-view.js — app do aluno (/aluno e /aluno/:token)
// ------------------------------------------------------------
// Dois modos de entrada:
//  - 'session' → /aluno: o aluno cria a própria conta (autocadastro)
//    ou entra com login + senha; a sessão fica em cookie próprio.
//  - 'token'   → /aluno/:token: link individual gerado pelo admin.
//
// Experiência mobile-first em telas:
//  - entrar / criar conta (fora do shell);
//  - anamnese em 4 passos (objetivo → experiência/divisão → rotina →
//    limitações + revisão) que gera o treino ativo (IA quando configurada
//    no servidor ou gerador local);
//  - shell com barra do topo + navegação inferior: Treino, Histórico,
//    Progresso e Perfil;
//  - Treino: herói do treino ativo, abas de sessão, cartões de exercício
//    com séries tocáveis e detalhes sob demanda (carga/dica), ajustes
//    (editar, trocar, remover, adicionar) e registro em folha inferior
//    com recado opcional para o admin;
//  - Histórico: registros expansíveis com conversa aluno ⇄ admin;
//  - Progresso: números, últimos 7 dias, meta semanal e distribuição;
//  - Perfil: plano/anamnese, ações de treino, conta e sair.
// ============================================================

import {
  getStudentArea,
  submitExecutionByToken,
  addFeedbackByToken,
  saveOnboardingByToken,
  regenerateWorkoutByToken,
  getExerciseOptionsByToken,
  getExerciseAlternativesByToken,
  updateExerciseByToken,
  deleteExerciseByToken,
  replaceExerciseByToken,
  addExerciseByToken,
  getStudentAuthMe,
  studentRegister,
  studentLogin,
  studentLogout,
  getMyStudentArea,
  submitMyExecution,
  addMyFeedback,
  saveMyOnboarding,
  regenerateMyWorkout,
  getMyExerciseOptions,
  getMyExerciseAlternatives,
  updateMyExercise,
  deleteMyExercise,
  replaceMyExercise,
  addMyExercise
} from './api.js';
import { toast } from './toast.js';

/* ---------- Opções da anamnese (espelham server/options.js) ---------- */

const GOALS = ['hipertrofia', 'emagrecimento', 'condicionamento', 'forca', 'saude'];
const GOAL_LABELS = {
  hipertrofia: 'Hipertrofia',
  emagrecimento: 'Emagrecimento',
  condicionamento: 'Condicionamento físico',
  forca: 'Força',
  saude: 'Saúde e bem-estar'
};
const GOAL_HINTS = {
  hipertrofia: 'Ganhar massa muscular e força.',
  emagrecimento: 'Reduzir gordura mantendo massa magra.',
  condicionamento: 'Melhorar fôlego e disposição.',
  forca: 'Levantar mais carga com segurança.',
  saude: 'Mover o corpo e viver com mais bem-estar.'
};

const EXPERIENCES = ['iniciante', 'intermediario', 'avancado'];
const EXPERIENCE_LABELS = {
  iniciante: 'Iniciante',
  intermediario: 'Intermediário',
  avancado: 'Avançado'
};

const SPLITS = ['full_body', 'abc', 'upper_lower', 'abcd'];
const SPLIT_LABELS = {
  full_body: 'Full body',
  abc: 'ABC (Empurrar / Puxar / Pernas)',
  upper_lower: 'Upper / Lower (Superiores e Inferiores)',
  abcd: 'ABCD (4 dias)'
};
const SPLIT_SHORT = {
  full_body: 'Full body',
  abc: 'ABC',
  upper_lower: 'Upper / Lower',
  abcd: 'ABCD'
};
const SPLIT_HINTS = {
  full_body: 'Corpo inteiro em todas as sessões. Bom para 2–3 dias por semana.',
  abc: 'Empurrar, puxar e pernas. Bom para 3–6 dias por semana.',
  upper_lower: 'Superiores e inferiores alternados. Bom para 4 dias por semana.',
  abcd: 'Peito/tríceps, costas/bíceps, pernas e ombros/core. Bom para 4 dias por semana.'
};

const LOCATIONS = ['academia', 'casa', 'ar_livre'];
const LOCATION_LABELS = {
  academia: 'Academia completa',
  casa: 'Em casa',
  ar_livre: 'Ao ar livre'
};
const LOCATION_SHORT = {
  academia: 'Academia',
  casa: 'Em casa',
  ar_livre: 'Ao ar livre'
};

const EQUIPMENTS = ['halteres', 'barra', 'elastico', 'kettlebell'];
const EQUIPMENT_LABELS = {
  halteres: 'Halteres',
  barra: 'Barra',
  elastico: 'Elástico',
  kettlebell: 'Kettlebell'
};

const STUDENT_LOGIN_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;

const ONB_STEPS = {
  1: {
    title: 'Qual é o seu objetivo?',
    sub: 'O treino é montado para te ajudar a chegar lá com segurança e constância.'
  },
  2: {
    title: 'Sua experiência e divisão',
    sub: 'Escolha como você se sente hoje e como prefere organizar os treinos da semana.'
  },
  3: {
    title: 'Onde e quantos dias?',
    sub: 'Ajustamos volume, exercícios e equipamentos ao seu dia a dia.'
  },
  4: {
    title: 'Últimos detalhes',
    sub: 'Se houver alguma limitação, conte aqui. Depois revise e gere seu treino.'
  }
};

const NAV_ITEMS = [
  { id: 'workout', label: 'Treino', icon: 'dumbbell' },
  { id: 'history', label: 'Histórico', icon: 'history' },
  { id: 'progress', label: 'Progresso', icon: 'chart' },
  { id: 'profile', label: 'Perfil', icon: 'user' }
];

/* ---------- Estado ---------- */

let authMode = 'token';      // 'token' | 'session'
let authTab = 'login';       // 'login' | 'register' (modo sessão sem login)
let authBusy = false;
let logoutBusy = false;
let app = null;              // elemento #student-app (delegação de eventos)

let loggedStudent = null;    // resposta de /student-auth/me no modo sessão
let token = '';
let student = null;
let workout = null;          // árvore do treino ativo (ou null)
let logs = [];               // execuções do aluno (mais recente primeiro)
let selectedSessionId = null;
let marks = {};              // "sessionId:exerciseId" -> { sets: Set<number>, load: string }
let commentDraft = '';
let isSubmitting = false;
const replyDrafts = new Map(); // execution_log_id -> texto digitado no histórico

// Navegação e detalhes expandidos
let screen = 'workout';      // 'workout' | 'history' | 'progress' | 'profile'
const openLogIds = new Set();
const expandedMenus = new Set();
const openLoad = new Set();
const openTips = new Set();
let pendingFocus = null;     // seletor para devolver o foco após renderApp()

// Folhas inferiores (registro e ajustes)
let sheet = null;            // { type: 'register'|'edit'|'swap'|'remove'|'add', exerciseId?, sessionId? }
let sheetError = '';
let sheetBusy = false;
let alternatives = null;     // lista da troca (null = carregando)
let alternativesFor = null;
let alternativesError = '';
let options = null;          // biblioteca liberada para "adicionar exercício"
let optionsLoading = false;
let optionsError = '';

// Anamnese em passos
let showOnboarding = false;
let onbStep = 1;
let onbDraft = null;
let onboardingError = '';
let onboardingBusy = false;
let isRegenerating = false;

/* ---------- Ícones inline ---------- */

const ICONS = {
  dumbbell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11"/><path d="M17.5 6.5v11"/><path d="M3 9v6"/><path d="M21 9v6"/><path d="M6.5 12h11"/></svg>`,
  warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  archive: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  history: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  sparkle: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/></svg>`,
  chart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>`,
  user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  x: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  chevronDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`,
  chevronLeft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>`,
  dots: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>`,
  edit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
  swap: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
  message: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`
};

/* ---------- Helpers ---------- */

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPE_MAP[c]);

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

function formatShort(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
  });
}

function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const markKey = (sessionId, exerciseId) => `${sessionId}:${exerciseId}`;

function getMark(sessionId, exerciseId) {
  const key = markKey(sessionId, exerciseId);
  if (!marks[key]) marks[key] = { sets: new Set(), load: '' };
  return marks[key];
}

function currentSession() {
  if (!workout) return null;
  return (workout.sessions || []).find((s) => s.id === selectedSessionId) || null;
}

function findExercise(exerciseId) {
  if (!workout) return null;
  for (const session of workout.sessions || []) {
    const found = (session.exercises || []).find((ex) => ex.id === exerciseId);
    if (found) return found;
  }
  return null;
}

function sessionCode(session, index) {
  const m = /^Treino\s+([A-Za-z])\b/i.exec(String(session?.name || ''));
  return m ? m[1].toUpperCase() : String.fromCharCode(65 + (index || 0));
}

function sessionStats(session) {
  const exercises = session?.exercises || [];
  let totalSets = 0;
  let doneEx = 0;
  let doneSets = 0;
  for (const ex of exercises) {
    totalSets += Number(ex.sets) || 0;
    const mark = getMark(session.id, ex.id);
    if (mark.sets.size > 0) doneEx += 1;
    doneSets += mark.sets.size;
  }
  return { n: exercises.length, totalSets, doneEx, doneSets };
}

function sessionMetaText(stats) {
  return `${stats.n} ${stats.n === 1 ? 'exercício' : 'exercícios'} · ${stats.totalSets} ${stats.totalSets === 1 ? 'série' : 'séries'} · ${stats.doneEx} marcado${stats.doneEx === 1 ? '' : 's'}`;
}

function ctaCountText(stats) {
  return `${stats.doneEx} de ${stats.n} ${stats.n === 1 ? 'exercício marcado' : 'exercícios marcados'}`;
}

function onboardingDraftFromStudent() {
  const o = student?.onboarding || {};
  return {
    goal: GOALS.includes(o.goal) ? o.goal : 'hipertrofia',
    experience: EXPERIENCES.includes(o.experience) ? o.experience : 'iniciante',
    split: SPLITS.includes(o.split) ? o.split : 'abc',
    days_per_week: Number.isInteger(o.days_per_week) ? o.days_per_week : 3,
    location: LOCATIONS.includes(o.location) ? o.location : 'academia',
    equipment: Array.isArray(o.equipment) ? o.equipment.filter((e) => EQUIPMENTS.includes(e)) : [],
    limitations: typeof o.limitations === 'string' ? o.limitations : ''
  };
}

function equipmentHint(location) {
  if (location === 'academia') return 'Na academia, todos os equipamentos estão disponíveis.';
  if (location === 'ar_livre') return 'Ao ar livre, o elástico é sempre liberado. Marque o que você costuma levar.';
  return 'Marque os equipamentos que você tem em casa.';
}

function equipmentSummary(o) {
  if (!o) return '—';
  if (o.location === 'academia') return 'Todos (academia)';
  const list = (o.equipment || []).map((eq) => EQUIPMENT_LABELS[eq] || eq);
  return list.length ? list.join(', ') : 'Nenhum';
}

function planBrief() {
  const o = student?.onboarding;
  if (!o) return 'Seu treino ativo está logo abaixo.';
  const parts = [];
  if (GOAL_LABELS[o.goal]) parts.push(GOAL_LABELS[o.goal]);
  if (o.days_per_week) parts.push(`${o.days_per_week}x/semana`);
  if (LOCATION_LABELS[o.location]) parts.push(LOCATION_LABELS[o.location]);
  return parts.length ? parts.join(' · ') : 'Seu treino ativo está logo abaixo.';
}

function sourceBadges(source, edited) {
  const badge = source === 'ia'
    ? `<span class="sapp-badge sapp-badge--ia">${ICONS.sparkle} Gerado por IA</span>`
    : source === 'local'
      ? '<span class="sapp-badge sapp-badge--local">Gerado automaticamente</span>'
      : '<span class="sapp-badge sapp-badge--admin">Montado pelo admin</span>';
  return `${badge}${edited ? '<span class="sapp-badge sapp-badge--edited">Ajustado por você</span>' : ''}`;
}

function syncSheetLock() {
  const open = Boolean(sheet) && Boolean(app?.querySelector('.sapp-sheet-layer'));
  document.body.classList.toggle('sapp-sheet-open', open);
}

/* ---------- Adaptadores (token × sessão) ---------- */

function fetchArea() {
  return authMode === 'session' ? getMyStudentArea() : getStudentArea(token);
}
function saveExecution(data) {
  return authMode === 'session' ? submitMyExecution(data) : submitExecutionByToken(token, data);
}
function saveFeedback(data) {
  return authMode === 'session' ? addMyFeedback(data) : addFeedbackByToken(token, data);
}
function saveOnboarding(data) {
  return authMode === 'session' ? saveMyOnboarding(data) : saveOnboardingByToken(token, data);
}
function regenerateWorkout() {
  return authMode === 'session' ? regenerateMyWorkout() : regenerateWorkoutByToken(token);
}
function fetchExerciseOptions() {
  return authMode === 'session' ? getMyExerciseOptions() : getExerciseOptionsByToken(token);
}
function fetchAlternatives(exerciseId) {
  return authMode === 'session'
    ? getMyExerciseAlternatives(exerciseId)
    : getExerciseAlternativesByToken(token, exerciseId);
}
function updateExerciseReq(exerciseId, data) {
  return authMode === 'session'
    ? updateMyExercise(exerciseId, data)
    : updateExerciseByToken(token, exerciseId, data);
}
function deleteExerciseReq(exerciseId) {
  return authMode === 'session'
    ? deleteMyExercise(exerciseId)
    : deleteExerciseByToken(token, exerciseId);
}
function replaceExerciseReq(exerciseId, libraryKey) {
  return authMode === 'session'
    ? replaceMyExercise(exerciseId, libraryKey)
    : replaceExerciseByToken(token, exerciseId, libraryKey);
}
function addExerciseReq(sessionId, data) {
  return authMode === 'session'
    ? addMyExercise(sessionId, data)
    : addExerciseByToken(token, sessionId, data);
}

/* ---------- Render: carregando / fatal / pausado ---------- */

function renderLoading() {
  document.body.classList.remove('sapp-sheet-open');
  app.className = 'sapp';
  app.innerHTML = `
    <div class="sapp-loading" role="status" aria-live="polite">
      <div class="spinner" aria-hidden="true"></div>
      <p>Carregando…</p>
    </div>
  `;
}

function renderFatal({ title, message, retry = false }) {
  document.body.classList.remove('sapp-sheet-open');
  app.className = 'sapp sapp-fatal';
  app.innerHTML = `
    <header class="sapp-bar">
      <div class="sapp-bar__brand">
        <img class="sapp-bar__mark" src="/assets/grimorio.svg" alt="" width="26" height="26">
        <span class="sapp-bar__name">Grimório</span>
      </div>
    </header>
    <div class="sapp-fatal__inner">
      <div class="sapp-state" role="alert">
        <div class="sapp-state__icon" aria-hidden="true">${ICONS.warning}</div>
        <h1 class="sapp-state__title">${escapeHtml(title)}</h1>
        <p class="sapp-state__text">${escapeHtml(message)}</p>
        ${retry ? `<div class="sapp-state__actions"><button class="btn btn--primary" type="button" data-action="retry-load">Tentar novamente</button></div>` : ''}
      </div>
    </div>
  `;
}

function renderInvalidLink() {
  renderFatal({
    title: 'Link inválido ou expirado',
    message: 'Este link não está mais ativo. Peça um novo link ao admin do Grimório.'
  });
}

function renderPaused() {
  document.body.classList.remove('sapp-sheet-open');
  app.className = 'sapp';
  app.innerHTML = `
    ${renderTopBar()}
    <main class="sapp-main">
      <div class="sapp-state sapp-state--inline sapp-state--spaced">
        <div class="sapp-state__icon" aria-hidden="true">${ICONS.archive}</div>
        <h1 class="sapp-state__title">Acompanhamento pausado</h1>
        <p class="sapp-state__text">Sua área está indisponível no momento. Fale com o admin do Grimório para reativar o acompanhamento.</p>
      </div>
    </main>
  `;
}

/* ---------- Tela de entrar / criar conta (modo sessão) ---------- */

function renderAuth(notice = '') {
  document.body.classList.remove('sapp-sheet-open');
  authBusy = false;
  app.className = 'sapp sapp--auth';

  const isRegister = authTab === 'register';
  const tabClass = (tab) => `sapp-tab${authTab === tab ? ' is-active' : ''}`;

  app.innerHTML = `
    <section class="sapp-auth" aria-labelledby="student-auth-title">
      <div class="sapp-auth__brand">
        <img class="sapp-auth__mark" src="/assets/grimorio.svg" alt="" width="46" height="46">
        <div>
          <p class="sapp-auth__kicker">Área do aluno</p>
          <p class="sapp-auth__title">Grimório</p>
        </div>
      </div>

      <div class="sapp-card sapp-auth__card">
        <h2 class="sapp-auth__heading" id="student-auth-title">${isRegister ? 'Crie sua conta' : 'Bem-vindo de volta'}</h2>
        <p class="sapp-auth__sub">${isRegister
          ? 'Em poucos passos você responde a anamnese e recebe um treino feito para você.'
          : 'Entre para ver seu treino, registrar os treinos e acompanhar sua evolução.'}</p>

        <div class="sapp-tabs" role="tablist" aria-label="Acesso do aluno">
          <button class="${tabClass('login')}" type="button" role="tab" aria-selected="${!isRegister}"
                  data-action="auth-tab" data-tab="login">Entrar</button>
          <button class="${tabClass('register')}" type="button" role="tab" aria-selected="${isRegister}"
                  data-action="auth-tab" data-tab="register">Criar conta</button>
        </div>

        <div class="sapp-error" id="auth-error" role="alert"${notice ? '' : ' hidden'}>${escapeHtml(notice)}</div>

        ${isRegister ? `
          <form id="student-register-form" class="sapp-form" novalidate>
            <div class="field">
              <label class="field__label" for="reg-name">Seu nome</label>
              <input class="input" id="reg-name" name="name" type="text" maxlength="60"
                     autocomplete="name" required placeholder="Ex.: Ana Souza">
            </div>
            <div class="field">
              <label class="field__label" for="reg-user">Usuário</label>
              <input class="input" id="reg-user" name="login" type="text" maxlength="30"
                     autocomplete="username" autocapitalize="none" spellcheck="false"
                     required placeholder="Ex.: ana.souza">
              <p class="field__hint">De 3 a 30 caracteres: letras sem acento, números, ponto, hífen ou _.</p>
            </div>
            <div class="field">
              <label class="field__label" for="reg-email">E-mail <span class="text-muted">(opcional)</span></label>
              <input class="input" id="reg-email" name="email" type="email" maxlength="150"
                     autocomplete="email" placeholder="voce@email.com">
            </div>
            <div class="field">
              <label class="field__label" for="reg-pass">Senha</label>
              <input class="input" id="reg-pass" name="password" type="password" maxlength="100"
                     autocomplete="new-password" required placeholder="Pelo menos 6 caracteres">
            </div>
            <div class="field">
              <label class="field__label" for="reg-confirm">Confirme a senha</label>
              <input class="input" id="reg-confirm" name="confirm" type="password" maxlength="100"
                     autocomplete="new-password" required placeholder="Digite a senha de novo">
            </div>
            <button class="btn btn--primary sapp-submit" type="submit" id="student-register-submit">Criar conta e continuar</button>
          </form>
        ` : `
          <form id="student-login-form" class="sapp-form" novalidate>
            <div class="field">
              <label class="field__label" for="student-login-user">Usuário</label>
              <input class="input" id="student-login-user" name="login" type="text" maxlength="30"
                     autocomplete="username" autocapitalize="none" spellcheck="false"
                     required placeholder="Ex.: ana.souza">
            </div>
            <div class="field">
              <label class="field__label" for="student-login-pass">Senha</label>
              <input class="input" id="student-login-pass" name="password" type="password" maxlength="100"
                     autocomplete="current-password" required placeholder="Sua senha">
            </div>
            <button class="btn btn--primary sapp-submit" type="submit" id="student-login-submit">Entrar</button>
          </form>
        `}

        <p class="sapp-auth__switch">
          ${isRegister
            ? 'Já tem conta? Use a aba "Entrar".'
            : 'Ainda não tem conta? Use a aba "Criar conta" para começar agora.'}
        </p>
      </div>

      <a class="sapp-auth__back" href="/">Voltar para o início</a>
      <p class="sapp-foot">Grimório · treino sob medida</p>
    </section>
  `;
  app.querySelector(isRegister ? '#reg-name' : '#student-login-user')?.focus();
}

function setAuthError(message) {
  const el = app?.querySelector('#auth-error');
  if (!el) return;
  el.textContent = message || '';
  el.hidden = !message;
}

async function onStudentLoginSubmit(form) {
  if (authBusy) return;
  const userInput = form.querySelector('#student-login-user');
  const passInput = form.querySelector('#student-login-pass');
  const submitBtn = form.querySelector('#student-login-submit');
  if (!userInput || !passInput || !submitBtn) return;

  const login = userInput.value.trim();
  const password = passInput.value;

  if (!login) { setAuthError('Informe seu usuário.'); userInput.focus(); return; }
  if (!password) { setAuthError('Informe sua senha.'); passInput.focus(); return; }

  setAuthError('');
  authBusy = true;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Entrando…';
  try {
    loggedStudent = await studentLogin(login, password);
    passInput.value = '';
    authBusy = false;
    await loadArea();
  } catch (err) {
    console.error('[student-view] Falha no login do aluno:', err);
    authBusy = false;
    setAuthError(err?.message || 'Não foi possível entrar. Tente novamente.');
    if (submitBtn.isConnected) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Entrar';
    }
    passInput.focus();
  }
}

async function onStudentRegisterSubmit(form) {
  if (authBusy) return;
  const nameInput = form.querySelector('#reg-name');
  const userInput = form.querySelector('#reg-user');
  const emailInput = form.querySelector('#reg-email');
  const passInput = form.querySelector('#reg-pass');
  const confirmInput = form.querySelector('#reg-confirm');
  const submitBtn = form.querySelector('#student-register-submit');
  if (!nameInput || !userInput || !passInput || !confirmInput || !submitBtn) return;

  const name = nameInput.value.trim();
  const login = userInput.value.trim().toLowerCase();
  const email = emailInput ? emailInput.value.trim() : '';
  const password = passInput.value;
  const confirm = confirmInput.value;

  if (name.length < 2) { setAuthError('Informe seu nome.'); nameInput.focus(); return; }
  if (!STUDENT_LOGIN_RE.test(login)) {
    setAuthError('O usuário deve ter de 3 a 30 caracteres: letras sem acento, números, ponto, hífen ou _.');
    userInput.focus();
    return;
  }
  if (password.length < 6) { setAuthError('A senha deve ter pelo menos 6 caracteres.'); passInput.focus(); return; }
  if (password !== confirm) { setAuthError('As senhas não conferem.'); confirmInput.focus(); return; }

  setAuthError('');
  authBusy = true;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Criando conta…';
  try {
    loggedStudent = await studentRegister({ name, login, email, password, confirm });
    authBusy = false;
    toast({ message: 'Conta criada! Agora vamos montar seu treino.', type: 'success' });
    await loadArea();
  } catch (err) {
    console.error('[student-view] Falha no cadastro do aluno:', err);
    authBusy = false;
    setAuthError(err?.message || 'Não foi possível criar a conta. Tente novamente.');
    if (submitBtn.isConnected) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Criar conta e continuar';
    }
  }
}

async function onLogoutClick() {
  if (logoutBusy) return;
  logoutBusy = true;
  const btn = app.querySelector('[data-action="logout"]');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Saindo…';
  }
  try {
    await studentLogout();
    loggedStudent = null;
    resetAreaState();
    authTab = 'login';
    renderAuth();
  } catch (err) {
    console.error('[student-view] Falha ao sair:', err);
    toast({ message: 'Não foi possível sair. Tente novamente.', type: 'error' });
    if (btn?.isConnected) {
      btn.disabled = false;
      btn.textContent = 'Sair da conta';
    }
  } finally {
    logoutBusy = false;
  }
}

/* ---------- Estado da área ---------- */

function resetAreaState() {
  student = null;
  workout = null;
  logs = [];
  selectedSessionId = null;
  marks = {};
  commentDraft = '';
  isSubmitting = false;
  replyDrafts.clear();
  screen = 'workout';
  openLogIds.clear();
  expandedMenus.clear();
  openLoad.clear();
  openTips.clear();
  pendingFocus = null;
  sheet = null;
  sheetError = '';
  sheetBusy = false;
  alternatives = null;
  alternativesFor = null;
  alternativesError = '';
  options = null;
  optionsLoading = false;
  optionsError = '';
  showOnboarding = false;
  onbStep = 1;
  onbDraft = null;
  onboardingError = '';
  onboardingBusy = false;
  isRegenerating = false;
}

function applyArea(area) {
  student = area.student;
  workout = area.active_workout || null;
  logs = Array.isArray(area.executions) ? area.executions : [];
  selectedSessionId = null;
  marks = {};
  commentDraft = '';
  isSubmitting = false;
  replyDrafts.clear();
  screen = 'workout';
  openLogIds.clear();
  expandedMenus.clear();
  openLoad.clear();
  openTips.clear();
  pendingFocus = null;
  sheet = null;
  sheetError = '';
  sheetBusy = false;
  alternatives = null;
  alternativesFor = null;
  alternativesError = '';
  options = null;
  optionsLoading = false;
  optionsError = '';
  showOnboarding = !student.onboarding_completed && student.status === 'ativo';
  onbStep = 1;
  onbDraft = null;
  onboardingError = '';
  onboardingBusy = false;
  isRegenerating = false;
  if (student.status === 'ativo' && workout?.sessions?.length) {
    selectedSessionId = workout.sessions[0].id;
  }
  renderApp();
}

// Erro 401 no modo sessão → volta para a tela de entrar.
function handleStudentApiError(err) {
  if (authMode !== 'session' || err?.status !== 401) return false;
  loggedStudent = null;
  resetAreaState();
  authTab = 'login';
  renderAuth('Sua sessão expirou. Entre novamente.');
  return true;
}

async function loadArea() {
  if (authMode === 'token' && !token) {
    renderInvalidLink();
    return;
  }

  renderLoading();
  resetAreaState();

  try {
    const area = await fetchArea();
    if (!area || !area.student) {
      if (authMode === 'session') {
        loggedStudent = null;
        authTab = 'login';
        renderAuth('Entre novamente para continuar.');
        return;
      }
      renderInvalidLink();
      return;
    }

    loggedStudent = authMode === 'session' ? (loggedStudent || {}) : null;
    applyArea(area);
  } catch (err) {
    console.error('[student-view] Falha ao carregar área do aluno:', err);
    if (authMode === 'session' && err?.status === 401) {
      loggedStudent = null;
      resetAreaState();
      authTab = 'login';
      renderAuth('Sua sessão expirou. Entre novamente.');
      return;
    }
    renderFatal({
      title: 'Erro ao carregar',
      message: 'Não foi possível carregar sua área agora. Verifique sua conexão e tente novamente.',
      retry: true
    });
  }
}

/* ============================================================
   ANAMNESE — fluxo em 4 passos
   ============================================================ */

function optionCard(name, value, label, checked, hint = '', type = 'radio', disabled = false) {
  return `
    <label class="sapp-option">
      <input type="${type}" name="${name}" value="${escapeHtml(value)}"${checked ? ' checked' : ''}${disabled ? ' disabled' : ''}>
      <span class="sapp-option__body">
        <span class="sapp-option__title">${escapeHtml(label)}</span>
        ${hint ? `<span class="sapp-option__hint">${escapeHtml(hint)}</span>` : ''}
      </span>
    </label>
  `;
}

function renderOnboardingStep(o) {
  if (onbStep === 1) {
    return `
      <fieldset class="sapp-fieldset">
        <legend class="sapp-legend">Objetivo principal</legend>
        <p class="sapp-legend__hint">Escolha o que mais importa para você agora.</p>
        <div class="sapp-options">
          ${GOALS.map((g) => optionCard('goal', g, GOAL_LABELS[g], o.goal === g, GOAL_HINTS[g])).join('')}
        </div>
      </fieldset>
    `;
  }

  if (onbStep === 2) {
    return `
      <fieldset class="sapp-fieldset">
        <legend class="sapp-legend">Experiência com treino de força</legend>
        <div class="sapp-options sapp-options--three">
          ${EXPERIENCES.map((e) => optionCard('experience', e, EXPERIENCE_LABELS[e], o.experience === e)).join('')}
        </div>
      </fieldset>
      <fieldset class="sapp-fieldset">
        <legend class="sapp-legend">Linha de treino</legend>
        <p class="sapp-legend__hint">Como você prefere dividir os treinos da semana?</p>
        <div class="sapp-options">
          ${SPLITS.map((s) => optionCard('split', s, SPLIT_LABELS[s], o.split === s, SPLIT_HINTS[s])).join('')}
        </div>
      </fieldset>
    `;
  }

  if (onbStep === 3) {
    const eqDisabled = o.location === 'academia';
    return `
      <fieldset class="sapp-fieldset">
        <legend class="sapp-legend">Quantos dias por semana?</legend>
        <div class="sapp-days" role="radiogroup" aria-label="Dias de treino por semana">
          ${[1, 2, 3, 4, 5, 6, 7].map((d) => `
            <label class="sapp-day">
              <input type="radio" name="days_per_week" value="${d}"${o.days_per_week === d ? ' checked' : ''}>
              <span>${d}</span>
            </label>
          `).join('')}
        </div>
        <div class="sapp-days__legend"><span>1 dia</span><span>7 dias</span></div>
      </fieldset>

      <fieldset class="sapp-fieldset">
        <legend class="sapp-legend">Onde você vai treinar?</legend>
        <div class="sapp-options sapp-options--three">
          ${LOCATIONS.map((l) => optionCard('location', l, LOCATION_SHORT[l], o.location === l)).join('')}
        </div>
      </fieldset>

      <fieldset class="sapp-fieldset${eqDisabled ? ' is-disabled' : ''}" id="equipment-fieldset">
        <legend class="sapp-legend">Quais equipamentos você tem?</legend>
        <p class="sapp-legend__hint" data-equipment-hint>${escapeHtml(equipmentHint(o.location))}</p>
        <div class="sapp-options sapp-options--grid">
          ${EQUIPMENTS.map((eq) => optionCard('equipment', eq, EQUIPMENT_LABELS[eq], o.equipment.includes(eq), '', 'checkbox', eqDisabled)).join('')}
        </div>
      </fieldset>
    `;
  }

  const limitations = o.limitations || '';
  const limitationsText = limitations.trim();
  return `
    <div class="sapp-field">
      <label class="sapp-field__label" for="onb-limitations">Alguma limitação, dor ou condição de saúde? <span>(opcional)</span></label>
      <p class="sapp-legend__hint">O gerador evita exercícios que conflitem com as palavras que você escrever aqui.</p>
      <textarea class="textarea" id="onb-limitations" name="limitations" maxlength="500" rows="3"
                placeholder="Ex.: dor no joelho direito, hérnia de disco, hipertensão…">${escapeHtml(limitations)}</textarea>
    </div>

    <div>
      <p class="sapp-legend">Resumo das suas respostas</p>
      <dl class="sapp-review">
        <div class="sapp-review__row"><dt>Objetivo</dt><dd>${escapeHtml(GOAL_LABELS[o.goal] || o.goal)}</dd></div>
        <div class="sapp-review__row"><dt>Experiência</dt><dd>${escapeHtml(EXPERIENCE_LABELS[o.experience] || o.experience)}</dd></div>
        <div class="sapp-review__row"><dt>Linha de treino</dt><dd>${escapeHtml(SPLIT_LABELS[o.split] || o.split)}</dd></div>
        <div class="sapp-review__row"><dt>Dias por semana</dt><dd>${o.days_per_week} ${o.days_per_week === 1 ? 'dia' : 'dias'}</dd></div>
        <div class="sapp-review__row"><dt>Local</dt><dd>${escapeHtml(LOCATION_LABELS[o.location] || o.location)}</dd></div>
        <div class="sapp-review__row"><dt>Equipamentos</dt><dd>${escapeHtml(equipmentSummary(o))}</dd></div>
        <div class="sapp-review__row"><dt>Limitações</dt><dd data-review-limitations>${escapeHtml(limitationsText || 'Nenhuma informada')}</dd></div>
      </dl>
    </div>
  `;
}

function renderOnboarding() {
  document.body.classList.remove('sapp-sheet-open');
  app.className = 'sapp';

  if (!onbDraft) onbDraft = onboardingDraftFromStudent();
  const o = onbDraft;
  const editing = Boolean(student?.onboarding_completed);
  const meta = ONB_STEPS[onbStep] || ONB_STEPS[1];
  const pct = Math.round((onbStep / 4) * 100);
  const backHidden = onbStep === 1 && !editing;

  app.innerHTML = `
    <header class="sapp-flowbar">
      <button class="sapp-iconbtn" type="button" data-action="onb-back"
              aria-label="${onbStep === 1 ? 'Cancelar anamnese' : 'Voltar um passo'}"
              ${backHidden ? 'style="visibility:hidden" tabindex="-1" aria-hidden="true"' : ''}>${ICONS.chevronLeft}</button>
      <div class="sapp-flowbar__progress" role="progressbar" aria-valuemin="1" aria-valuemax="4"
           aria-valuenow="${onbStep}" aria-label="Progresso da anamnese">
        <span style="width:${pct}%"></span>
      </div>
      <span class="sapp-flowbar__step" aria-hidden="true">${onbStep}/4</span>
    </header>

    <section class="sapp-onb" aria-labelledby="onboarding-title">
      <p class="sapp-auth__kicker">${editing ? 'Refazer anamnese' : 'Anamnese'}</p>
      <h1 class="sapp-onb__title" id="onboarding-title">${escapeHtml(meta.title)}</h1>
      <p class="sapp-onb__sub">${escapeHtml(meta.sub)}</p>

      <div class="sapp-error" id="onboarding-error" role="alert"${onboardingError ? '' : ' hidden'}>${escapeHtml(onboardingError)}</div>

      <form id="onboarding-form" class="sapp-form" novalidate>
        ${renderOnboardingStep(o)}

        <div class="sapp-onb__footer">
          ${onbStep > 1
            ? '<button class="btn btn--secondary" type="button" data-action="onb-back">Voltar</button>'
            : (editing ? '<button class="btn btn--secondary" type="button" data-action="close-onboarding">Cancelar</button>' : '')}
          ${onbStep < 4
            ? '<button class="btn btn--accent" type="submit" id="onb-next">Continuar</button>'
            : `<button class="btn btn--accent" type="submit" id="onb-submit"${onboardingBusy ? ' disabled' : ''}>${ICONS.sparkle} ${onboardingBusy ? 'Montando seu treino…' : 'Gerar meu treino'}</button>`}
        </div>

        <p class="sapp-onb__note">${onbStep === 4
          ? 'Ao gerar, criamos um treino ativo para você. Você pode ajustar os exercícios ou refazer a anamnese quando quiser.'
          : 'Você pode voltar e mudar suas respostas antes de gerar o treino.'}</p>
      </form>
    </section>
  `;
}

function syncEquipmentAvailability(form) {
  if (!onbDraft) return;
  const disabled = onbDraft.location === 'academia';
  const fieldset = form.querySelector('#equipment-fieldset');
  fieldset?.classList.toggle('is-disabled', disabled);
  form.querySelectorAll('#equipment-fieldset input[type="checkbox"]').forEach((el) => {
    el.disabled = disabled;
  });
  const hint = form.querySelector('[data-equipment-hint]');
  if (hint) hint.textContent = equipmentHint(onbDraft.location);
}

function setOnbError(message) {
  onboardingError = message || '';
  const el = app?.querySelector('#onboarding-error');
  if (el) {
    el.textContent = onboardingError;
    el.hidden = !onboardingError;
    if (onboardingError) el.scrollIntoView({ block: 'center' });
  }
}

function clearOnbErrorDom() {
  if (!onboardingError) return;
  onboardingError = '';
  const el = app?.querySelector('#onboarding-error');
  if (el) {
    el.textContent = '';
    el.hidden = true;
  }
}

function validateOnbStep(step) {
  const o = onbDraft;
  if (!o) return 'Respostas não encontradas. Recarregue a página.';
  if (step === 1) {
    return GOALS.includes(o.goal) ? '' : 'Escolha seu objetivo principal.';
  }
  if (step === 2) {
    if (!EXPERIENCES.includes(o.experience)) return 'Escolha sua experiência com treino.';
    if (!SPLITS.includes(o.split)) return 'Escolha uma linha de treino.';
  }
  if (step === 3) {
    if (!Number.isInteger(o.days_per_week) || o.days_per_week < 1 || o.days_per_week > 7) {
      return 'Escolha quantos dias por semana você quer treinar.';
    }
    if (!LOCATIONS.includes(o.location)) return 'Escolha onde você vai treinar.';
  }
  if (step === 4) {
    if (String(o.limitations || '').length > 500) return 'As limitações devem ter no máximo 500 caracteres.';
  }
  return '';
}

function onboardingPayload() {
  const o = onbDraft;
  return {
    goal: o.goal,
    experience: o.experience,
    split: o.split,
    days_per_week: o.days_per_week,
    location: o.location,
    equipment: o.location === 'academia'
      ? []
      : o.equipment.filter((eq) => EQUIPMENTS.includes(eq)),
    limitations: String(o.limitations || '').trim()
  };
}

function startOnboarding() {
  if (!student) return;
  onbDraft = onboardingDraftFromStudent();
  onbStep = 1;
  onboardingError = '';
  onboardingBusy = false;
  showOnboarding = true;
  pendingFocus = null;
  renderApp();
  window.scrollTo(0, 0);
}

function cancelOnboarding() {
  if (!student?.onboarding_completed) return;
  showOnboarding = false;
  onbDraft = null;
  onboardingError = '';
  onboardingBusy = false;
  onbStep = 1;
  renderApp();
  window.scrollTo(0, 0);
}

async function onOnboardingSubmit(form) {
  if (onboardingBusy || !student) return;

  if (onbStep < 4) {
    const error = validateOnbStep(onbStep);
    if (error) { setOnbError(error); return; }
    onbStep += 1;
    onboardingError = '';
    renderOnboarding();
    window.scrollTo(0, 0);
    return;
  }

  for (let step = 1; step <= 4; step += 1) {
    const error = validateOnbStep(step);
    if (error) { setOnbError(error); return; }
  }

  onboardingError = '';
  onboardingBusy = true;
  renderOnboarding();

  try {
    const result = await saveOnboarding(onboardingPayload());
    onboardingBusy = false;
    if (result?.student) {
      applyArea(result);
      if (result.generated_with === 'ia') {
        toast({ message: 'Treino gerado pela IA! Confira abaixo.', type: 'success' });
      } else {
        toast({ message: 'Treino pronto! Confira abaixo.', type: 'success' });
      }
    } else {
      await loadArea();
    }
  } catch (err) {
    console.error('[student-view] Falha ao gerar treino pela anamnese:', err);
    onboardingBusy = false;
    if (handleStudentApiError(err)) return;
    onboardingError = err?.message || 'Não foi possível gerar o treino agora. Tente novamente.';
    renderOnboarding();
  }
}

/* ============================================================
   SHELL DO APP — barra do topo, navegação inferior, CTA
   ============================================================ */

function renderTopBar() {
  const isActive = student?.status === 'ativo';
  const active = isActive && screen === 'profile';
  return `
    <header class="sapp-bar">
      <div class="sapp-bar__brand">
        <img class="sapp-bar__mark" src="/assets/grimorio.svg" alt="" width="26" height="26">
        <span class="sapp-bar__name">Grimório</span>
      </div>
      ${isActive ? `
        <button class="sapp-avatar" type="button" data-action="nav" data-screen="profile"
                aria-label="Abrir perfil de ${escapeHtml(student?.name || 'aluno')}"${active ? ' aria-current="page"' : ''}>${escapeHtml(initialsOf(student?.name))}</button>
      ` : ''}
    </header>
  `;
}

function renderNav() {
  return `
    <nav class="sapp-nav" aria-label="Navegação principal">
      ${NAV_ITEMS.map((item) => `
        <button class="sapp-nav__item${screen === item.id ? ' is-active' : ''}" type="button"
                data-action="nav" data-screen="${item.id}"${screen === item.id ? ' aria-current="page"' : ''}>
          <span class="sapp-nav__icon" aria-hidden="true">${ICONS[item.icon]}</span>
          <span>${item.label}</span>
        </button>
      `).join('')}
    </nav>
  `;
}

function renderCta() {
  const session = currentSession();
  if (!session) return '';
  const stats = sessionStats(session);
  const disabled = stats.doneEx === 0;
  return `
    <div class="sapp-cta">
      <div class="sapp-cta__info">
        <span class="sapp-cta__count" id="cta-count">${escapeHtml(ctaCountText(stats))}</span>
        <span class="sapp-cta__hint" id="cta-hint">${disabled ? 'Marque as séries feitas' : 'Toque para registrar'}</span>
      </div>
      <button class="btn btn--accent sapp-cta__btn" type="button" id="cta-btn"
              data-action="open-register-sheet"${disabled ? ' disabled' : ''}>Registrar</button>
    </div>
  `;
}

function renderApp() {
  if (!student) {
    renderAuth();
    return;
  }
  if (student.status !== 'ativo') {
    renderPaused();
    return;
  }
  if (showOnboarding) {
    renderOnboarding();
    return;
  }

  app.className = 'sapp';
  const current = screen === 'workout' ? currentSession() : null;
  const showCta = Boolean(current && (current.exercises || []).length > 0);

  let content;
  if (screen === 'history') content = renderHistoryScreen();
  else if (screen === 'progress') content = renderProgressScreen();
  else if (screen === 'profile') content = renderProfileScreen();
  else content = renderWorkoutScreen();

  app.innerHTML = `
    ${renderTopBar()}
    <main class="sapp-main${showCta ? ' sapp-main--cta' : ''}" id="sapp-main">
      <div class="sapp-screen">${content}</div>
    </main>
    ${renderNav()}
    ${showCta ? renderCta() : ''}
    <div id="sapp-sheet-host">${sheet ? renderSheet() : ''}</div>
  `;

  syncSheetLock();

  if (pendingFocus) {
    const selector = pendingFocus;
    pendingFocus = null;
    app.querySelector(selector)?.focus({ preventScroll: true });
  }
}

/* ============================================================
   TELA TREINO
   ============================================================ */

function renderWorkoutScreen() {
  const firstName = (student.name || '').trim().split(/\s+/)[0] || student.name || 'aluno';
  const head = `
    <header class="sapp-head">
      <p class="sapp-head__eyebrow">Seu treino</p>
      <h1 class="sapp-head__title">Olá, ${escapeHtml(firstName)}</h1>
      <p class="sapp-head__sub">${escapeHtml(planBrief())}</p>
    </header>
  `;

  if (!workout) {
    return `${head}
      <div class="sapp-state sapp-state--inline">
        <div class="sapp-state__icon" aria-hidden="true">${ICONS.dumbbell}</div>
        <h2 class="sapp-state__title">Nenhum treino ativo no momento</h2>
        <p class="sapp-state__text">Gere um treino novo pela anamnese ou peça ao admin para montar um para você.</p>
        <div class="sapp-state__actions">
          <button class="btn btn--accent" type="button" data-action="regenerate"${isRegenerating ? ' disabled' : ''}>${isRegenerating ? 'Gerando…' : 'Gerar treino agora'}</button>
          <button class="btn btn--secondary" type="button" data-action="open-onboarding">Responder anamnese</button>
        </div>
      </div>
    `;
  }

  const sessions = workout.sessions || [];
  const totalEx = sessions.reduce((sum, s) => sum + (s.exercises || []).length, 0);
  const hero = `
    <article class="sapp-wcard" aria-label="Treino ativo">
      <div class="sapp-wcard__top">
        <div>
          <p class="sapp-wcard__eyebrow">Treino ativo</p>
          <h2 class="sapp-wcard__name">${escapeHtml(workout.name)}</h2>
        </div>
        <span class="sapp-badge sapp-badge--active">Ativo</span>
      </div>
      <div class="sapp-wcard__badges">${sourceBadges(workout.source, workout.edited_by_student)}</div>
      <p class="sapp-wcard__meta">${sessions.length} ${sessions.length === 1 ? 'treino' : 'treinos'} · ${totalEx} ${totalEx === 1 ? 'exercício' : 'exercícios'}${workout.goal ? ` · Objetivo: ${escapeHtml(workout.goal)}` : ''}</p>
      ${workout.notes ? `<p class="sapp-wcard__note">${ICONS.message}<span>${escapeHtml(workout.notes)}</span></p>` : ''}
    </article>
  `;

  if (!sessions.length) {
    return `${head}${hero}
      <div class="sapp-state sapp-state--inline sapp-state--spaced">
        <div class="sapp-state__icon" aria-hidden="true">${ICONS.dumbbell}</div>
        <h2 class="sapp-state__title">Treino em montagem</h2>
        <p class="sapp-state__text">As sessões deste treino ainda não foram adicionadas. Gere um novo treino ou peça ao admin para montar um para você.</p>
        <div class="sapp-state__actions">
          <button class="btn btn--secondary" type="button" data-action="regenerate"${isRegenerating ? ' disabled' : ''}>${isRegenerating ? 'Gerando…' : 'Gerar novo treino'}</button>
        </div>
      </div>
    `;
  }

  const session = currentSession() || sessions[0];
  const stats = sessionStats(session);
  const pct = stats.n ? Math.round((stats.doneEx / stats.n) * 100) : 0;

  const tabs = sessions.map((s, idx) => {
    const active = s.id === session.id;
    const count = (s.exercises || []).length;
    return `
      <button class="sapp-session-tab${active ? ' is-active' : ''}" type="button" role="tab"
              id="session-tab-${s.id}" aria-selected="${active}" aria-controls="session-panel"
              tabindex="${active ? '0' : '-1'}" data-action="select-session" data-session-id="${s.id}">
        <span class="sapp-session-tab__code" aria-hidden="true">${escapeHtml(sessionCode(s, idx))}</span>
        <span class="sapp-session-tab__text">
          <span class="sapp-session-tab__name">${escapeHtml(s.name)}</span>
          <span class="sapp-session-tab__meta">${count} ${count === 1 ? 'exercício' : 'exercícios'}</span>
        </span>
      </button>
    `;
  }).join('');

  const sessionNote = session.notes
    ? `<p class="sapp-session-note">${escapeHtml(session.notes)}</p>`
    : '';

  const list = (session.exercises || []).length
    ? `<ol class="sapp-exlist" id="session-panel" role="tabpanel" aria-labelledby="session-tab-${session.id}">
        ${session.exercises.map((ex) => renderExerciseCard(session, ex)).join('')}
      </ol>`
    : `
      <div id="session-panel" role="tabpanel" aria-labelledby="session-tab-${session.id}">
        <div class="sapp-state sapp-state--inline sapp-state--spaced">
          <div class="sapp-state__icon" aria-hidden="true">${ICONS.dumbbell}</div>
          <h2 class="sapp-state__title">Nenhum exercício nesta sessão ainda</h2>
          <p class="sapp-state__text">Adicione o primeiro exercício ou gere um treino novo.</p>
        </div>
      </div>
    `;

  return `${head}${hero}
    <div class="sapp-sessions" role="tablist" aria-label="Sessões do treino">${tabs}</div>

    <section class="sapp-session-head" aria-labelledby="session-title">
      <h2 class="sapp-session-head__title" id="session-title">${escapeHtml(session.name)}</h2>
      <p class="sapp-session-head__meta" id="session-meta">${escapeHtml(sessionMetaText(stats))}</p>
      <div class="sapp-progress" id="session-progress" role="progressbar" aria-valuemin="0"
           aria-valuemax="${stats.n}" aria-valuenow="${stats.doneEx}" aria-label="Progresso da sessão">
        <span id="session-progress-fill" style="width:${pct}%"></span>
      </div>
    </section>

    ${sessionNote}
    ${list}
    <button class="sapp-addbtn" type="button" data-action="open-add-sheet" data-session-id="${session.id}">
      ${ICONS.plus} Adicionar exercício
    </button>
  `;
}

function renderExerciseCard(session, ex) {
  const mark = getMark(session.id, ex.id);
  const done = mark.sets.size;
  const allDone = done === ex.sets && done > 0;
  const menuOpen = expandedMenus.has(ex.id);
  const loadOpen = openLoad.has(ex.id);
  const tipOpen = openTips.has(ex.id) && Boolean(ex.notes);
  const loadValue = mark.load.trim();

  const setButtons = Array.from({ length: ex.sets }, (_, idx) => {
    const num = idx + 1;
    const isDone = mark.sets.has(num);
    return `
      <button class="sapp-set${isDone ? ' is-done' : ''}" type="button"
              data-action="toggle-set" data-exercise-id="${ex.id}" data-set="${num}"
              aria-pressed="${isDone}"
              aria-label="Série ${num} de ${ex.sets} — ${escapeHtml(ex.name)}">${num}</button>
    `;
  }).join('');

  const loadPlaceholder = ex.load ? `Ex.: ${ex.load}` : 'Ex.: 20 kg';

  return `
    <li class="sapp-ex${done > 0 ? ' is-done' : ''}" data-exercise-id="${ex.id}">
      <div class="sapp-ex__top">
        <div class="sapp-ex__titlewrap">
          <h3 class="sapp-ex__name">${escapeHtml(ex.name)}</h3>
          <p class="sapp-ex__meta">${ex.sets} × ${escapeHtml(ex.reps)}${ex.load ? ` · carga sugerida ${escapeHtml(ex.load)}` : ''}</p>
        </div>
        <button class="sapp-iconbtn sapp-ex__more" type="button" data-action="toggle-ex-menu"
                data-exercise-id="${ex.id}" aria-label="Ajustes de ${escapeHtml(ex.name)}"
                aria-haspopup="true" aria-expanded="${menuOpen}">${ICONS.dots}</button>
      </div>

      ${menuOpen ? `
        <div class="sapp-ex__menu" role="group" aria-label="Ajustes do exercício">
          <button class="sapp-ex__menubtn" type="button" data-action="open-edit-sheet" data-exercise-id="${ex.id}">${ICONS.edit} Editar</button>
          <button class="sapp-ex__menubtn" type="button" data-action="open-swap-sheet" data-exercise-id="${ex.id}">${ICONS.swap} Trocar</button>
          <button class="sapp-ex__menubtn is-danger" type="button" data-action="open-remove-sheet" data-exercise-id="${ex.id}">${ICONS.trash} Remover</button>
        </div>
      ` : ''}

      <div class="sapp-ex__sets">
        <span class="sapp-ex__sets-label">Séries feitas</span>
        <span class="sapp-ex__count${allDone ? ' is-complete' : ''}" data-count-for="${ex.id}">${done}/${ex.sets} ${ex.sets === 1 ? 'série' : 'séries'}</span>
      </div>
      <div class="sapp-ex__pills" role="group" aria-label="Marcar séries feitas — ${escapeHtml(ex.name)}">
        ${setButtons}
      </div>

      <div class="sapp-ex__tools">
        <button class="sapp-tool" type="button" data-action="toggle-load" data-exercise-id="${ex.id}"
                aria-expanded="${loadOpen}">
          ${ICONS.dumbbell} Carga usada${loadValue ? ` · ${escapeHtml(loadValue)}` : ''}
        </button>
        ${ex.notes ? `
          <button class="sapp-tool" type="button" data-action="toggle-tip" data-exercise-id="${ex.id}"
                  aria-expanded="${tipOpen}">
            ${ICONS.info} Dica do exercício
          </button>
        ` : ''}
      </div>

      ${loadOpen ? `
        <label class="sapp-ex__loadfield">
          <span class="sr-only">Carga usada em ${escapeHtml(ex.name)}</span>
          <input class="input" type="text" maxlength="40" autocomplete="off"
                 data-load-for="${ex.id}" value="${escapeHtml(mark.load)}"
                 placeholder="${escapeHtml(loadPlaceholder)}">
        </label>
      ` : ''}

      ${tipOpen ? `<p class="sapp-ex__tip"><strong>Observação:</strong> ${escapeHtml(ex.notes)}</p>` : ''}
    </li>
  `;
}

function refreshAfterSetToggle(exerciseId, cardEl) {
  const session = currentSession();
  if (!session) return;
  const ex = (session.exercises || []).find((e) => e.id === exerciseId);
  if (!ex) return;

  const mark = getMark(session.id, ex.id);
  const done = mark.sets.size;

  const counter = app.querySelector(`[data-count-for="${ex.id}"]`);
  if (counter) {
    counter.textContent = `${done}/${ex.sets} ${ex.sets === 1 ? 'série' : 'séries'}`;
    counter.classList.toggle('is-complete', done === ex.sets && done > 0);
  }
  cardEl?.classList.toggle('is-done', done > 0);

  const stats = sessionStats(session);
  const pct = stats.n ? Math.round((stats.doneEx / stats.n) * 100) : 0;

  const fill = app.querySelector('#session-progress-fill');
  if (fill) fill.style.width = `${pct}%`;
  const progress = app.querySelector('#session-progress');
  if (progress) progress.setAttribute('aria-valuenow', String(stats.doneEx));
  const meta = app.querySelector('#session-meta');
  if (meta) meta.textContent = sessionMetaText(stats);

  const ctaCount = app.querySelector('#cta-count');
  if (ctaCount) ctaCount.textContent = ctaCountText(stats);
  const ctaHint = app.querySelector('#cta-hint');
  if (ctaHint) ctaHint.textContent = stats.doneEx === 0 ? 'Marque as séries feitas' : 'Toque para registrar';
  const ctaBtn = app.querySelector('#cta-btn');
  if (ctaBtn) ctaBtn.disabled = stats.doneEx === 0;
}

function toggleSet(btn) {
  if (!workout || selectedSessionId == null) return;
  const exerciseId = Number(btn.dataset.exerciseId);
  const setNum = Number(btn.dataset.set);
  const mark = getMark(selectedSessionId, exerciseId);

  if (mark.sets.has(setNum)) mark.sets.delete(setNum);
  else mark.sets.add(setNum);

  const active = mark.sets.has(setNum);
  btn.classList.toggle('is-done', active);
  btn.setAttribute('aria-pressed', String(active));

  refreshAfterSetToggle(exerciseId, btn.closest('.sapp-ex'));
}

function selectSession(sessionId) {
  if (!workout || !workout.sessions.some((s) => s.id === sessionId)) return;
  if (sessionId === selectedSessionId) return;
  selectedSessionId = sessionId;
  expandedMenus.clear();
  openLoad.clear();
  openTips.clear();
  pendingFocus = `#session-tab-${sessionId}`;
  renderApp();
}

function applyWorkoutTree(tree) {
  workout = tree || null;
  const ids = (workout?.sessions || []).map((s) => s.id);
  if (!ids.includes(selectedSessionId)) selectedSessionId = ids[0] ?? null;
  expandedMenus.clear();
  openLoad.clear();
  openTips.clear();
  sheet = null;
  sheetError = '';
  sheetBusy = false;
  alternatives = null;
  alternativesFor = null;
  alternativesError = '';
  renderApp();
}

async function onRegenerateClick() {
  if (isRegenerating || !student) return;
  isRegenerating = true;
  app.querySelectorAll('[data-action="regenerate"]').forEach((btn) => {
    btn.disabled = true;
    btn.textContent = 'Gerando…';
  });
  try {
    const result = await regenerateWorkout();
    isRegenerating = false;
    if (result?.student) {
      applyArea(result);
      if (result.generated_with === 'ia') {
        toast({ message: 'Novo treino gerado pela IA!', type: 'success' });
      } else {
        toast({ message: 'Novo treino gerado!', type: 'success' });
      }
    } else {
      await loadArea();
    }
  } catch (err) {
    console.error('[student-view] Falha ao gerar novo treino:', err);
    isRegenerating = false;
    if (handleStudentApiError(err)) return;
    renderApp();
    toast({ message: err?.message || 'Não foi possível gerar um novo treino.', type: 'error' });
  }
}

/* ============================================================
   FOLHAS INFERIORES — registro e ajustes de exercício
   ============================================================ */

function sheetHead(eyebrow, title) {
  return `
    <div class="sapp-sheet__grab" aria-hidden="true"></div>
    <header class="sapp-sheet__head">
      <div>
        <p class="sapp-sheet__eyebrow">${escapeHtml(eyebrow)}</p>
        <h2 class="sapp-sheet__title" id="sheet-title">${escapeHtml(title)}</h2>
      </div>
      <button class="sapp-iconbtn sapp-sheet__close" type="button" data-action="close-sheet" aria-label="Fechar">${ICONS.x}</button>
    </header>
  `;
}

function renderRegisterSheet() {
  const session = currentSession();
  if (!session) return '';
  const marked = (session.exercises || [])
    .map((ex) => ({ ex, mark: getMark(session.id, ex.id) }))
    .filter(({ mark }) => mark.sets.size > 0);

  const items = marked.map(({ ex, mark }) => {
    const load = mark.load.trim();
    return `
      <div class="sapp-regsummary__item">
        <span class="sapp-regsummary__name">${escapeHtml(ex.name)}</span>
        <span class="sapp-regsummary__meta">${mark.sets.size}/${ex.sets} séries${load ? ` · ${escapeHtml(load)}` : ''}</span>
      </div>
    `;
  }).join('');

  return `
    ${sheetHead(session.name || 'Sessão', 'Registrar treino')}
    <div class="sapp-sheet__body">
      <form class="sapp-sheet-form" data-sheet-form="register" novalidate>
        <div>
          <p class="sapp-sheet__lead">${marked.length
            ? 'Confira o que será registrado hoje e, se quiser, deixe um recado para o admin.'
            : 'Marque ao menos uma série nos exercícios para registrar o treino.'}</p>
          ${marked.length ? `<div class="sapp-regsummary">${items}</div>` : ''}
        </div>
        <div class="sapp-field">
          <label class="sapp-field__label" for="sheet-register-comment">Recado para o admin <span>(opcional)</span></label>
          <textarea class="textarea" id="sheet-register-comment" maxlength="1000"
                    placeholder="Como foi o treino? Alguma dor, dificuldade ou algo que o admin precise saber?">${escapeHtml(commentDraft)}</textarea>
        </div>
        <p class="sapp-sheet__error" data-sheet-error role="alert">${escapeHtml(sheetError)}</p>
        <div class="sapp-sheet__actions">
          <button class="btn btn--secondary" type="button" data-action="close-sheet"${sheetBusy ? ' disabled' : ''}>Cancelar</button>
          <button class="btn btn--accent" type="submit" id="sheet-submit"${!marked.length || sheetBusy ? ' disabled' : ''}>${sheetBusy ? 'Registrando…' : 'Registrar treino'}</button>
        </div>
      </form>
    </div>
  `;
}

function renderEditSheet() {
  const ex = findExercise(sheet.exerciseId);
  if (!ex) return '';
  return `
    ${sheetHead('Ajustar exercício', 'Editar exercício')}
    <div class="sapp-sheet__body">
      <form class="sapp-sheet-form" data-sheet-form="edit" data-exercise-id="${ex.id}" novalidate>
        <p class="sapp-sheet__lead">${escapeHtml(ex.name)}</p>
        <div class="sapp-fields2">
          <label class="sapp-field">
            <span class="sapp-field__label">Séries</span>
            <input class="input" type="number" min="1" max="20" step="1" name="sets"
                   value="${Number(ex.sets) || 1}" required inputmode="numeric">
          </label>
          <label class="sapp-field">
            <span class="sapp-field__label">Repetições</span>
            <input class="input" type="text" maxlength="40" name="reps" value="${escapeHtml(ex.reps || '')}" required>
          </label>
          <label class="sapp-field sapp-field--wide">
            <span class="sapp-field__label">Carga sugerida <span>(opcional)</span></span>
            <input class="input" type="text" maxlength="40" name="load" value="${escapeHtml(ex.load || '')}" placeholder="Ex.: 12 kg">
          </label>
          <label class="sapp-field sapp-field--wide">
            <span class="sapp-field__label">Observação do exercício <span>(opcional)</span></span>
            <input class="input" type="text" maxlength="500" name="notes" value="${escapeHtml(ex.notes || '')}" placeholder="Dica de execução">
          </label>
        </div>
        <p class="sapp-sheet__error" data-sheet-error role="alert">${escapeHtml(sheetError)}</p>
        <div class="sapp-sheet__actions">
          <button class="btn btn--secondary" type="button" data-action="close-sheet"${sheetBusy ? ' disabled' : ''}>Cancelar</button>
          <button class="btn btn--primary" type="submit" id="sheet-submit"${sheetBusy ? ' disabled' : ''}>${sheetBusy ? 'Salvando…' : 'Salvar alterações'}</button>
        </div>
      </form>
    </div>
  `;
}

function renderSwapSheet() {
  const ex = findExercise(sheet.exerciseId);
  if (!ex) return '';

  let content;
  if (alternativesError) {
    content = `
      <p class="sapp-error" role="alert">${escapeHtml(alternativesError)}</p>
      <div class="sapp-sheet__actions">
        <button class="btn btn--secondary" type="button" data-action="close-sheet">Cancelar</button>
        <button class="btn btn--primary" type="button" data-action="retry-swap" data-exercise-id="${ex.id}">Tentar novamente</button>
      </div>
    `;
  } else if (alternativesFor !== ex.id || alternatives === null) {
    content = `
      <p class="sapp-muted">Carregando alternativas compatíveis…</p>
      <div class="sapp-sheet__actions">
        <button class="btn btn--secondary" type="button" data-action="close-sheet">Cancelar</button>
      </div>
    `;
  } else if (!alternatives.length) {
    content = `
      <p class="sapp-muted">Nenhuma alternativa compatível com seu local, equipamentos e limitações.</p>
      <div class="sapp-sheet__actions">
        <button class="btn btn--secondary" type="button" data-action="close-sheet">Cancelar</button>
      </div>
    `;
  } else {
    content = `
      <div class="sapp-alts">
        ${alternatives.map((alt) => `
          <div class="sapp-alt">
            <div class="sapp-alt__info">
              <p class="sapp-alt__name">${escapeHtml(alt.name)}</p>
              <p class="sapp-alt__meta">${escapeHtml([alt.muscle_label, alt.equipment_label].filter(Boolean).join(' · '))}</p>
              ${alt.notes ? `<p class="sapp-alt__notes">${escapeHtml(alt.notes)}</p>` : ''}
            </div>
            <button class="btn btn--primary sapp-alt__btn" type="button" data-action="use-alternative"
                    data-exercise-id="${ex.id}" data-library-key="${escapeHtml(alt.key)}"${sheetBusy ? ' disabled' : ''}>Usar este</button>
          </div>
        `).join('')}
      </div>
      <p class="sapp-sheet__error" data-sheet-error role="alert">${escapeHtml(sheetError)}</p>
      <div class="sapp-sheet__actions">
        <button class="btn btn--secondary" type="button" data-action="close-sheet"${sheetBusy ? ' disabled' : ''}>Cancelar</button>
      </div>
    `;
  }

  return `
    ${sheetHead('Trocar exercício', 'Alternativas compatíveis')}
    <div class="sapp-sheet__body">
      <p class="sapp-sheet__lead">Opções para <strong>${escapeHtml(ex.name)}</strong> compatíveis com seu local, equipamentos e limitações.</p>
      ${content}
    </div>
  `;
}

function renderRemoveSheet() {
  const ex = findExercise(sheet.exerciseId);
  if (!ex) return '';
  return `
    ${sheetHead('Remover exercício', 'Tem certeza?')}
    <div class="sapp-sheet__body">
      <p class="sapp-sheet__question">Remover <strong>${escapeHtml(ex.name)}</strong> deste treino? Os treinos já registrados continuam no histórico.</p>
      <p class="sapp-sheet__error" data-sheet-error role="alert">${escapeHtml(sheetError)}</p>
      <div class="sapp-sheet__actions">
        <button class="btn btn--secondary" type="button" data-action="close-sheet"${sheetBusy ? ' disabled' : ''}>Cancelar</button>
        <button class="btn btn--danger" type="button" id="sheet-submit" data-action="confirm-remove"
                data-exercise-id="${ex.id}"${sheetBusy ? ' disabled' : ''}>${sheetBusy ? 'Removendo…' : 'Remover exercício'}</button>
      </div>
    </div>
  `;
}

function renderAddSheet() {
  const session = (workout?.sessions || []).find((s) => s.id === sheet.sessionId);
  if (!session) return '';

  const loading = optionsLoading || (options === null && !optionsError);
  let content;

  if (loading) {
    content = `
      <p class="sapp-muted">Carregando exercícios compatíveis…</p>
      <div class="sapp-sheet__actions">
        <button class="btn btn--secondary" type="button" data-action="close-sheet">Cancelar</button>
      </div>
    `;
  } else if (optionsError) {
    content = `
      <p class="sapp-error" role="alert">${escapeHtml(optionsError)}</p>
      <div class="sapp-sheet__actions">
        <button class="btn btn--secondary" type="button" data-action="close-sheet">Cancelar</button>
        <button class="btn btn--primary" type="button" data-action="retry-add" data-session-id="${session.id}">Tentar novamente</button>
      </div>
    `;
  } else if (!Array.isArray(options) || !options.length) {
    content = `
      <p class="sapp-muted">Nenhum exercício compatível disponível com seu local, equipamentos e limitações.</p>
      <div class="sapp-sheet__actions">
        <button class="btn btn--secondary" type="button" data-action="close-sheet">Cancelar</button>
      </div>
    `;
  } else {
    const groups = new Map();
    for (const ex of options) {
      const key = ex.muscle_label || ex.muscle_group || 'Outros';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(ex);
    }
    const optGroups = [...groups.entries()].map(([label, items]) => `
      <optgroup label="${escapeHtml(label)}">
        ${items.map((ex) => `<option value="${escapeHtml(ex.key)}">${escapeHtml(ex.name)}</option>`).join('')}
      </optgroup>
    `).join('');

    content = `
      <form class="sapp-sheet-form" data-sheet-form="add" data-session-id="${session.id}" novalidate>
        <div class="sapp-field">
          <label class="sapp-field__label" for="add-exercise-select">Exercício</label>
          <select class="select" id="add-exercise-select" name="library_key" required>${optGroups}</select>
        </div>
        <div class="sapp-fields2">
          <label class="sapp-field">
            <span class="sapp-field__label">Séries</span>
            <input class="input" type="number" min="1" max="20" step="1" name="sets" value="3" required inputmode="numeric">
          </label>
          <label class="sapp-field">
            <span class="sapp-field__label">Repetições</span>
            <input class="input" type="text" maxlength="40" name="reps" value="10–12" required>
          </label>
        </div>
        <p class="sapp-sheet__error" data-sheet-error role="alert">${escapeHtml(sheetError)}</p>
        <div class="sapp-sheet__actions">
          <button class="btn btn--secondary" type="button" data-action="close-sheet"${sheetBusy ? ' disabled' : ''}>Cancelar</button>
          <button class="btn btn--primary" type="submit" id="sheet-submit"${sheetBusy ? ' disabled' : ''}>${sheetBusy ? 'Adicionando…' : 'Adicionar exercício'}</button>
        </div>
      </form>
    `;
  }

  return `
    ${sheetHead('Sessão ' + sessionCode(session, (workout.sessions || []).indexOf(session)), 'Adicionar exercício')}
    <div class="sapp-sheet__body">
      <p class="sapp-sheet__lead">Só aparecem exercícios compatíveis com seu local, equipamentos e limitações.</p>
      ${content}
    </div>
  `;
}

function renderSheet() {
  if (!sheet) return '';
  let inner = '';
  if (sheet.type === 'register') inner = renderRegisterSheet();
  else if (sheet.type === 'edit') inner = renderEditSheet();
  else if (sheet.type === 'swap') inner = renderSwapSheet();
  else if (sheet.type === 'remove') inner = renderRemoveSheet();
  else if (sheet.type === 'add') inner = renderAddSheet();
  else return '';

  return `
    <div class="sapp-sheet-layer">
      <div class="sapp-sheet-backdrop" data-action="close-sheet" aria-hidden="true"></div>
      <div class="sapp-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabindex="-1">
        ${inner}
      </div>
    </div>
  `;
}

function focusSheet() {
  const el = app?.querySelector('.sapp-sheet');
  if (!el) return;
  const field = el.querySelector('select, textarea, input:not([type="hidden"]):not([disabled])');
  if (field) {
    field.focus({ preventScroll: true });
    return;
  }
  const close = el.querySelector('.sapp-sheet__close');
  (close || el).focus({ preventScroll: true });
}

function renderSheetHost() {
  const host = app?.querySelector('#sapp-sheet-host');
  if (!host) return;
  const active = document.activeElement;
  host.innerHTML = sheet ? renderSheet() : '';
  syncSheetLock();
  if (sheet && (!active || active === document.body || !host.contains(active))) {
    focusSheet();
  }
}

function setSheetError(message) {
  sheetError = message || '';
  const el = app?.querySelector('[data-sheet-error]');
  if (el) el.textContent = sheetError;
}

function setSheetSubmitBusy(busy, busyLabel = '…') {
  const btn = app?.querySelector('#sheet-submit');
  if (!btn) return;
  if (busy) {
    if (!btn.dataset.idleLabel) btn.dataset.idleLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = busyLabel;
  } else {
    btn.disabled = false;
    if (btn.dataset.idleLabel) btn.textContent = btn.dataset.idleLabel;
  }
}

function openSheet(next) {
  expandedMenus.clear();
  sheet = next;
  sheetError = '';
  sheetBusy = false;
  alternatives = null;
  alternativesFor = null;
  alternativesError = '';
  if (next.type === 'add') optionsError = '';

  renderApp();
  focusSheet();

  if (next.type === 'swap') loadAlternatives(next.exerciseId);
  else if (next.type === 'add') ensureOptions();
}

function closeSheet() {
  if (!sheet) return;
  if (sheetBusy) return;
  const type = sheet.type;
  sheet = null;
  sheetError = '';
  sheetBusy = false;
  alternatives = null;
  alternativesFor = null;
  alternativesError = '';
  if (type === 'add') optionsError = '';
  renderApp();
}

/* ---------- Carregar alternativas / biblioteca de exercícios ---------- */

async function loadAlternatives(exerciseId) {
  const matches = () => Boolean(sheet && sheet.type === 'swap' && sheet.exerciseId === exerciseId);
  if (!matches()) return;

  alternativesFor = exerciseId;
  alternatives = null;
  alternativesError = '';
  sheetBusy = false;
  renderSheetHost();

  try {
    const res = await fetchAlternatives(exerciseId);
    if (!matches()) return;
    alternatives = Array.isArray(res?.alternatives) ? res.alternatives : [];
  } catch (err) {
    console.error('[student-view] Falha ao carregar alternativas:', err);
    if (!matches()) return;
    if (handleStudentApiError(err)) return;
    alternatives = [];
    alternativesError = err?.message || 'Não foi possível carregar alternativas compatíveis.';
  }

  if (matches()) renderSheetHost();
}

async function ensureOptions(force = false) {
  if (!force && (options !== null || optionsLoading)) return;
  options = null;
  optionsError = '';
  optionsLoading = true;
  renderSheetHost();

  try {
    const res = await fetchExerciseOptions();
    options = Array.isArray(res?.exercises) ? res.exercises : [];
  } catch (err) {
    console.error('[student-view] Falha ao carregar exercícios:', err);
    if (handleStudentApiError(err)) return;
    options = null;
    optionsError = err?.message || 'Não foi possível carregar os exercícios compatíveis.';
  } finally {
    optionsLoading = false;
  }

  if (sheet && sheet.type === 'add') renderSheetHost();
}

/* ---------- Envios das folhas ---------- */

async function onRegisterSubmit() {
  if (isSubmitting || !workout || !student) return;
  const session = currentSession();
  if (!session) return;

  if (student.status !== 'ativo') {
    setSheetError('Sua área está indisponível no momento.');
    return;
  }
  if (!(session.exercises || []).length) {
    setSheetError('Esta sessão ainda não tem exercícios para registrar.');
    return;
  }

  const exercises = [];
  for (const ex of session.exercises) {
    const mark = getMark(session.id, ex.id);
    if (mark.sets.size === 0) continue;

    const load = mark.load.trim();
    if (load.length > 40) {
      setSheetError(`A carga usada em "${ex.name}" é muito longa (máx. 40).`);
      return;
    }
    exercises.push({
      exercise_id: ex.id,
      sets_done: mark.sets.size,
      load_used: load || null
    });
  }

  if (exercises.length === 0) {
    setSheetError('Marque pelo menos uma série feita para registrar o treino.');
    return;
  }

  const comment = commentDraft.trim();
  if (comment.length > 1000) {
    setSheetError('O recado é muito longo (máx. 1000).');
    return;
  }

  setSheetError('');
  isSubmitting = true;
  sheetBusy = true;
  setSheetSubmitBusy(true, 'Registrando…');

  try {
    // O servidor descobre o treino ativo pelo aluno (sessão ou token);
    // o cliente só manda a sessão e os exercícios marcados.
    const log = await saveExecution({
      session_id: session.id,
      exercises
    });

    let commentFailed = false;
    if (!Array.isArray(log.feedback)) log.feedback = [];

    if (comment) {
      try {
        const fb = await saveFeedback({
          execution_log_id: log.id,
          message: comment
        });
        log.feedback = [fb];
        log.awaiting_reply = true;
        log.last_activity_at = fb.created_at;
      } catch (fbErr) {
        // O treino já foi registrado; só o recado falhou. Guarda o texto
        // como rascunho no card do histórico para o aluno reenviar.
        commentFailed = true;
        replyDrafts.set(log.id, comment);
        console.error('[student-view] Falha ao enviar recado:', fbErr);
        toast({
          message: 'Treino registrado, mas o recado não foi enviado. Tente de novo pelo histórico.',
          type: 'warning'
        });
      }
    }

    logs.unshift(log);

    // Limpa as marcações só da sessão registrada; outras abas mantêm.
    for (const ex of session.exercises) delete marks[markKey(session.id, ex.id)];
    commentDraft = '';

    isSubmitting = false;
    sheetBusy = false;
    sheet = null;
    sheetError = '';
    renderApp();

    if (!comment) {
      toast({ message: 'Treino registrado!', type: 'success' });
    } else if (!commentFailed) {
      toast({ message: 'Treino registrado e recado enviado!', type: 'success' });
    }
  } catch (err) {
    console.error('[student-view] Falha ao registrar treino:', err);
    isSubmitting = false;
    sheetBusy = false;
    if (handleStudentApiError(err)) return;
    setSheetSubmitBusy(false);
    setSheetError(err?.message || 'Não foi possível registrar o treino. Tente novamente.');
    toast({ message: err?.message || 'Não foi possível registrar o treino.', type: 'error' });
  }
}

async function onEditSubmit(form) {
  if (sheetBusy || !sheet) return;
  const exerciseId = Number(form.dataset.exerciseId);
  const fd = new FormData(form);
  const sets = Number(fd.get('sets'));
  const reps = String(fd.get('reps') || '').trim();
  const load = String(fd.get('load') || '').trim();
  const notes = String(fd.get('notes') || '').trim();

  if (!Number.isInteger(sets) || sets < 1 || sets > 20) {
    setSheetError('Séries deve ser um número inteiro entre 1 e 20.');
    return;
  }
  if (!reps) {
    setSheetError('Informe as repetições.');
    return;
  }

  setSheetError('');
  sheetBusy = true;
  setSheetSubmitBusy(true, 'Salvando…');

  try {
    const tree = await updateExerciseReq(exerciseId, {
      sets, reps, load: load || null, notes: notes || null
    });
    applyWorkoutTree(tree);
    toast({ message: 'Exercício atualizado.', type: 'success' });
  } catch (err) {
    console.error('[student-view] Falha ao editar exercício:', err);
    sheetBusy = false;
    setSheetSubmitBusy(false);
    if (handleStudentApiError(err)) return;
    setSheetError(err?.message || 'Não foi possível salvar as alterações.');
  }
}

async function onAddSubmit(form) {
  if (sheetBusy || !sheet) return;
  const sessionId = Number(form.dataset.sessionId);
  const fd = new FormData(form);
  const libraryKey = String(fd.get('library_key') || '');
  const sets = Number(fd.get('sets'));
  const reps = String(fd.get('reps') || '').trim();

  if (!libraryKey) {
    setSheetError('Escolha um exercício.');
    return;
  }
  if (!Number.isInteger(sets) || sets < 1 || sets > 20) {
    setSheetError('Séries deve ser um número inteiro entre 1 e 20.');
    return;
  }
  if (!reps) {
    setSheetError('Informe as repetições.');
    return;
  }

  setSheetError('');
  sheetBusy = true;
  setSheetSubmitBusy(true, 'Adicionando…');

  try {
    const tree = await addExerciseReq(sessionId, { library_key: libraryKey, sets, reps });
    applyWorkoutTree(tree);
    toast({ message: 'Exercício adicionado.', type: 'success' });
  } catch (err) {
    console.error('[student-view] Falha ao adicionar exercício:', err);
    sheetBusy = false;
    setSheetSubmitBusy(false);
    if (handleStudentApiError(err)) return;
    setSheetError(err?.message || 'Não foi possível adicionar o exercício.');
  }
}

async function onConfirmRemove(exerciseId) {
  if (sheetBusy || !sheet) return;
  setSheetError('');
  sheetBusy = true;
  setSheetSubmitBusy(true, 'Removendo…');

  try {
    const tree = await deleteExerciseReq(exerciseId);
    applyWorkoutTree(tree);
    toast({ message: 'Exercício removido do treino.', type: 'success' });
  } catch (err) {
    console.error('[student-view] Falha ao remover exercício:', err);
    sheetBusy = false;
    setSheetSubmitBusy(false);
    if (handleStudentApiError(err)) return;
    setSheetError(err?.message || 'Não foi possível remover o exercício.');
  }
}

async function onUseAlternative(exerciseId, libraryKey) {
  if (sheetBusy || !sheet || !libraryKey) return;
  sheetBusy = true;
  setSheetError('');
  renderSheetHost();

  try {
    const tree = await replaceExerciseReq(exerciseId, libraryKey);
    sheetBusy = false;
    applyWorkoutTree(tree);
    toast({ message: 'Exercício trocado.', type: 'success' });
  } catch (err) {
    console.error('[student-view] Falha ao trocar exercício:', err);
    sheetBusy = false;
    if (handleStudentApiError(err)) return;
    setSheetError(err?.message || 'Não foi possível trocar o exercício.');
    renderSheetHost();
  }
}

/* ============================================================
   TELA HISTÓRICO — registros expansíveis + conversa com admin
   ============================================================ */

function renderBubble(fb) {
  const isStaff = fb.author_role !== 'aluno';
  const who = isStaff ? 'Admin' : 'Você';
  return `
    <div class="sapp-bubble${isStaff ? ' sapp-bubble--admin' : ''}">
      <span class="sapp-bubble__who">${who} · ${formatShort(fb.created_at)}</span>
      <p class="sapp-bubble__text">${escapeHtml(fb.message)}</p>
    </div>
  `;
}

function renderLog(log) {
  const open = openLogIds.has(log.id);
  const exercises = Array.isArray(log.exercises) ? log.exercises : [];
  const feedback = Array.isArray(log.feedback) ? log.feedback : [];
  const setsTotal = exercises.reduce((sum, ex) => sum + (Number(ex.sets_done) || 0), 0);
  const awaiting = Boolean(log.awaiting_reply);
  const hasAdmin = feedback.some((fb) => fb.author_role !== 'aluno');
  const status = awaiting
    ? '<span class="sapp-badge sapp-badge--wait">Aguardando admin</span>'
    : hasAdmin
      ? '<span class="sapp-badge sapp-badge--done">Admin respondeu</span>'
      : '';
  const draft = replyDrafts.get(log.id) || '';

  const exRows = exercises.length
    ? exercises.map((ex) => `
        <div class="sapp-log__exrow">
          <span class="sapp-log__exname">${escapeHtml(ex.exercise_name)}</span>
          <span class="sapp-log__exmeta">${ex.sets_done} ${Number(ex.sets_done) === 1 ? 'série' : 'séries'}${ex.load_used ? ` · ${escapeHtml(ex.load_used)}` : ''}</span>
        </div>
      `).join('')
    : '';

  return `
    <article class="sapp-log${open ? ' is-open' : ''}" data-log-id="${log.id}">
      <button class="sapp-log__summary" type="button" data-action="toggle-log" data-log-id="${log.id}"
              aria-expanded="${open}" aria-controls="log-body-${log.id}">
        <span class="sapp-log__icon" aria-hidden="true">${ICONS.dumbbell}</span>
        <span class="sapp-log__main">
          <span class="sapp-log__title">${escapeHtml(log.session_name || 'Sessão')}</span>
          <span class="sapp-log__sub">${escapeHtml(log.workout_name || 'Treino excluído')} · ${formatShort(log.performed_at)}</span>
          <span class="sapp-log__stats">${exercises.length} ${exercises.length === 1 ? 'exercício' : 'exercícios'} · ${setsTotal} ${setsTotal === 1 ? 'série' : 'séries'}</span>
        </span>
        <span class="sapp-log__side">
          ${status}
          <span class="sapp-log__chevron" aria-hidden="true">${ICONS.chevronDown}</span>
        </span>
      </button>

      ${open ? `
        <div class="sapp-log__body" id="log-body-${log.id}">
          ${exRows ? `<div class="sapp-log__ex">${exRows}</div>` : ''}
          <div class="sapp-thread">
            <p class="sapp-thread__title">${ICONS.message} Conversa com o admin</p>
            ${feedback.length
              ? `<div class="sapp-thread__list" role="log" aria-label="Recados deste treino">${feedback.map(renderBubble).join('')}</div>`
              : '<p class="sapp-thread__empty">Sem recados neste treino. Escreva abaixo para o admin.</p>'}
          </div>
          <form class="sapp-reply" data-log-form="${log.id}" novalidate>
            <label class="sr-only" for="log-reply-${log.id}">Escreva um recado para o admin</label>
            <input class="input" id="log-reply-${log.id}" type="text" maxlength="1000" autocomplete="off"
                   data-reply-input="${log.id}" placeholder="Escreva para o admin…" value="${escapeHtml(draft)}">
            <button class="btn btn--primary" type="submit">Enviar</button>
          </form>
          <p class="sapp-reply-error" data-reply-error="${log.id}" role="alert"></p>
        </div>
      ` : ''}
    </article>
  `;
}

function renderHistoryScreen() {
  const head = `
    <header class="sapp-head">
      <p class="sapp-head__eyebrow">Histórico</p>
      <h1 class="sapp-head__title">Seus registros</h1>
      <p class="sapp-head__sub">Treinos concluídos e recados com o admin, do mais recente para o mais antigo.</p>
    </header>
  `;

  if (!logs.length) {
    return `${head}
      <div class="sapp-state sapp-state--inline">
        <div class="sapp-state__icon" aria-hidden="true">${ICONS.history}</div>
        <h2 class="sapp-state__title">Você ainda não registrou nenhum treino</h2>
        <p class="sapp-state__text">Marque as séries feitas na aba Treino e toque em Registrar para começar seu histórico.</p>
        <div class="sapp-state__actions">
          <button class="btn btn--accent" type="button" data-action="nav" data-screen="workout">Ir para o treino</button>
        </div>
      </div>
    `;
  }

  return `${head}
    <div class="sapp-logs">
      ${logs.map(renderLog).join('')}
    </div>
  `;
}

async function onReplySubmit(form) {
  if (!student) return;
  const logId = Number(form.dataset.logForm);
  const log = logs.find((l) => l.id === logId);
  if (!log) return;

  const input = form.querySelector('[data-reply-input]');
  const button = form.querySelector('button[type="submit"]');
  const errorEl = app.querySelector(`[data-reply-error="${logId}"]`);
  if (!input || !button || button.disabled) return;

  const message = (replyDrafts.get(logId) ?? input.value ?? '').trim();
  if (!message) {
    if (errorEl) errorEl.textContent = 'Escreva um recado antes de enviar.';
    input.focus();
    return;
  }
  if (message.length > 1000) {
    if (errorEl) errorEl.textContent = 'O recado é muito longo (máx. 1000).';
    input.focus();
    return;
  }
  if (errorEl) errorEl.textContent = '';

  button.disabled = true;
  const label = button.textContent;
  button.textContent = 'Enviando…';

  try {
    // O papel "aluno" é imposto pelo servidor (sessão ou link).
    const fb = await saveFeedback({
      execution_log_id: log.id,
      message
    });
    if (!Array.isArray(log.feedback)) log.feedback = [];
    log.feedback.push(fb);
    log.awaiting_reply = true;
    log.last_activity_at = fb.created_at;
    replyDrafts.delete(logId);
    toast({ message: 'Recado enviado!', type: 'success' });
    pendingFocus = `#log-reply-${log.id}`;
    renderApp();
  } catch (err) {
    console.error('[student-view] Falha ao enviar recado:', err);
    if (handleStudentApiError(err)) return;
    if (errorEl) errorEl.textContent = err?.message || 'Não foi possível enviar o recado.';
    toast({ message: err?.message || 'Não foi possível enviar o recado.', type: 'error' });
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = label;
    }
    input.focus();
  }
}

/* ============================================================
   TELA PROGRESSO
   ============================================================ */

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function startOfWeekMonday(d) {
  const s = startOfDay(d);
  const offset = (s.getDay() + 6) % 7; // segunda = 0
  s.setDate(s.getDate() - offset);
  return s;
}

function dateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function renderProgressScreen() {
  const head = `
    <header class="sapp-head">
      <p class="sapp-head__eyebrow">Progresso</p>
      <h1 class="sapp-head__title">Sua evolução</h1>
      <p class="sapp-head__sub">Acompanhe constância, volume e como seu treino está distribuído.</p>
    </header>
  `;

  const todayStart = startOfDay(new Date());
  const logsWithDate = logs
    .map((log) => ({ log, date: new Date(log.performed_at) }))
    .filter(({ date }) => !Number.isNaN(date.getTime()));

  const total = logs.length;
  if (total === 0) {
    return `${head}
      <div class="sapp-state sapp-state--inline">
        <div class="sapp-state__icon" aria-hidden="true">${ICONS.chart}</div>
        <h2 class="sapp-state__title">Sem dados de progresso ainda</h2>
        <p class="sapp-state__text">Assim que você registrar seu primeiro treino, seus números e gráficos aparecem aqui.</p>
        <div class="sapp-state__actions">
          <button class="btn btn--accent" type="button" data-action="nav" data-screen="workout">Ir para o treino</button>
        </div>
      </div>
    `;
  }

  const totalSets = logs.reduce(
    (sum, log) => sum + (log.exercises || []).reduce((s, ex) => s + (Number(ex.sets_done) || 0), 0),
    0
  );

  const dayCounts = new Map();
  for (const { date } of logsWithDate) {
    const key = dateKey(date);
    dayCounts.set(key, (dayCounts.get(key) || 0) + 1);
  }

  const days7 = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - i);
    const key = dateKey(d);
    const label = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    days7.push({ key, count: dayCounts.get(key) || 0, label, isToday: i === 0 });
  }
  const last7Count = days7.reduce((sum, d) => sum + d.count, 0);
  const maxDay = Math.max(1, ...days7.map((d) => d.count));

  const weekStart = startOfWeekMonday(new Date());
  const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7);
  const weekCount = logsWithDate.filter(({ date }) => date >= weekStart && date < weekEnd).length;
  const weeksActive = new Set(logsWithDate.map(({ date }) => dateKey(startOfWeekMonday(date)))).size;
  const goalDays = Number(student?.onboarding?.days_per_week) || 0;

  const bars = days7.map((day) => {
    const pct = day.count ? Math.max(16, Math.round((day.count / maxDay) * 100)) : 0;
    return `
      <div class="sapp-week__day${day.count ? ' is-active' : ''}${day.isToday ? ' is-today' : ''}">
        <span class="sapp-week__count">${day.count || ''}</span>
        <div class="sapp-week__bars"><span class="sapp-week__fill" style="height:${pct}%"></span></div>
        <span class="sapp-week__label">${escapeHtml(day.label)}</span>
      </div>
    `;
  }).join('');

  const meter = goalDays
    ? `
      <div class="sapp-meter">
        <div class="sapp-meter__head">
          <span>Meta da semana</span>
          <b>${weekCount} de ${goalDays} ${goalDays === 1 ? 'treino' : 'treinos'}</b>
        </div>
        <div class="sapp-meter__track" role="progressbar" aria-valuemin="0" aria-valuemax="${goalDays}"
             aria-valuenow="${Math.min(weekCount, goalDays)}" aria-label="Meta semanal de treinos">
          <span class="sapp-meter__fill" style="width:${Math.min(100, Math.round((weekCount / goalDays) * 100))}%"></span>
        </div>
      </div>
    `
    : '';

  const sessionCounts = new Map();
  for (const log of logs) {
    const name = log.session_name || 'Sessão';
    sessionCounts.set(name, (sessionCounts.get(name) || 0) + 1);
  }
  const distEntries = [...sessionCounts.entries()].sort((a, b) => b[1] - a[1]);
  const maxDist = Math.max(1, ...distEntries.map((entry) => entry[1]));
  const distRows = distEntries.map(([name, count]) => `
    <div class="sapp-dist__row">
      <div class="sapp-dist__head">
        <span class="sapp-dist__name">${escapeHtml(name)}</span>
        <span class="sapp-dist__count">${count}x</span>
      </div>
      <div class="sapp-dist__track">
        <span class="sapp-dist__fill" style="width:${Math.max(6, Math.round((count / maxDist) * 100))}%"></span>
      </div>
    </div>
  `).join('');

  return `${head}
    <div class="sapp-stats">
      <div class="sapp-stat sapp-stat--accent">
        <span class="sapp-stat__value">${total}</span>
        <span class="sapp-stat__label">Treinos registrados</span>
      </div>
      <div class="sapp-stat">
        <span class="sapp-stat__value">${last7Count}</span>
        <span class="sapp-stat__label">Últimos 7 dias</span>
      </div>
      <div class="sapp-stat">
        <span class="sapp-stat__value">${totalSets}</span>
        <span class="sapp-stat__label">Séries concluídas</span>
      </div>
      <div class="sapp-stat">
        <span class="sapp-stat__value">${weeksActive}</span>
        <span class="sapp-stat__label">Semanas ativas</span>
      </div>
    </div>

    <section class="sapp-card" aria-labelledby="prog-week-title">
      <div class="sapp-card__head">
        <h2 class="sapp-card__title" id="prog-week-title">Últimos 7 dias</h2>
        <span class="sapp-hint">${last7Count} ${last7Count === 1 ? 'treino' : 'treinos'}</span>
      </div>
      <div class="sapp-week" role="img" aria-label="Treinos por dia nos últimos 7 dias: ${days7.map((d) => `${d.label} ${d.count}`).join(', ')}">
        ${bars}
      </div>
      ${meter}
    </section>

    <section class="sapp-card" aria-labelledby="prog-dist-title">
      <div class="sapp-card__head">
        <h2 class="sapp-card__title" id="prog-dist-title">Treinos por sessão</h2>
        <span class="sapp-hint">${total} no total</span>
      </div>
      <div class="sapp-dist">${distRows}</div>
    </section>
  `;
}

/* ============================================================
   TELA PERFIL
   ============================================================ */

function renderProfileScreen() {
  const o = student.onboarding || null;
  const login = loggedStudent?.login || '';
  const sub = authMode === 'session'
    ? (login ? `@${login} · conta do aluno` : 'Conta do aluno')
    : 'Acesso por link individual';

  const planRows = o ? `
    <dl class="sapp-dl">
      <div class="sapp-dl__row"><dt>Objetivo</dt><dd>${escapeHtml(GOAL_LABELS[o.goal] || o.goal || '—')}</dd></div>
      <div class="sapp-dl__row"><dt>Experiência</dt><dd>${escapeHtml(EXPERIENCE_LABELS[o.experience] || o.experience || '—')}</dd></div>
      <div class="sapp-dl__row"><dt>Linha de treino</dt><dd>${escapeHtml(SPLIT_LABELS[o.split] || o.split || '—')}</dd></div>
      <div class="sapp-dl__row"><dt>Dias por semana</dt><dd>${o.days_per_week} ${o.days_per_week === 1 ? 'dia' : 'dias'}</dd></div>
      <div class="sapp-dl__row"><dt>Local</dt><dd>${escapeHtml(LOCATION_LABELS[o.location] || o.location || '—')}</dd></div>
      <div class="sapp-dl__row"><dt>Equipamentos</dt><dd>${escapeHtml(equipmentSummary(o))}</dd></div>
      <div class="sapp-dl__row"><dt>Limitações</dt><dd>${escapeHtml((o.limitations || '').trim() || 'Nenhuma informada')}</dd></div>
    </dl>
  ` : '<p class="sapp-muted">Você ainda não respondeu a anamnese.</p>';

  const sessions = workout?.sessions || [];
  const totalEx = sessions.reduce((sum, s) => sum + (s.exercises || []).length, 0);

  const workoutCard = workout ? `
    <p class="sapp-card__text"><strong>${escapeHtml(workout.name)}</strong></p>
    <div class="sapp-card__badges">
      ${sourceBadges(workout.source, workout.edited_by_student)}
    </div>
    <p class="sapp-hint">${sessions.length} ${sessions.length === 1 ? 'treino' : 'treinos'} · ${totalEx} ${totalEx === 1 ? 'exercício' : 'exercícios'}</p>
  ` : '<p class="sapp-card__text">Nenhum treino ativo no momento. Use “Gerar novo treino” acima para criar uma proposta.</p>';

  return `
    <h1 class="sr-only">Perfil</h1>
    <section class="sapp-profile">
      <span class="sapp-profile__avatar" aria-hidden="true">${escapeHtml(initialsOf(student.name))}</span>
      <div>
        <p class="sapp-profile__name">${escapeHtml(student.name)}</p>
        <p class="sapp-profile__sub">${escapeHtml(sub)}</p>
      </div>
    </section>

    <section class="sapp-card" aria-labelledby="profile-plan-title">
      <div class="sapp-card__head">
        <h2 class="sapp-card__title" id="profile-plan-title">Seu plano</h2>
        ${o ? `<span class="sapp-badge sapp-badge--active">Anamnese</span>` : ''}
      </div>
      ${planRows}
      <div class="sapp-btnrow">
        <button class="btn btn--secondary" type="button" data-action="open-onboarding">Refazer anamnese</button>
        <button class="btn btn--secondary" type="button" data-action="regenerate"${isRegenerating ? ' disabled' : ''}>${isRegenerating ? 'Gerando…' : 'Gerar novo treino'}</button>
      </div>
      <p class="sapp-hint">Refazer a anamnese atualiza suas preferências. Gerar novo treino cria outra proposta com base nelas.</p>
    </section>

    <section class="sapp-card" aria-labelledby="profile-workout-title">
      <div class="sapp-card__head">
        <h2 class="sapp-card__title" id="profile-workout-title">Treino ativo</h2>
        ${workout ? '<span class="sapp-badge sapp-badge--active">Ativo</span>' : ''}
      </div>
      ${workoutCard}
    </section>

    <section class="sapp-card" aria-labelledby="profile-account-title">
      <div class="sapp-card__head">
        <h2 class="sapp-card__title" id="profile-account-title">Conta</h2>
      </div>
      <div class="sapp-account">
        ${authMode === 'session' ? `
          <p class="sapp-account__line">Você entra com o usuário <code>${escapeHtml(login || loggedStudent?.login || '—')}</code> e sua senha.</p>
          <button class="btn btn--secondary sapp-logout" type="button" data-action="logout">Sair da conta</button>
        ` : `
          <p class="sapp-account__line">Este acesso é por <strong>link individual</strong>. Não compartilhe este endereço: ele dá acesso ao seu treino e histórico.</p>
        `}
      </div>
    </section>

    <p class="sapp-foot">Grimório · área do aluno</p>
  `;
}

/* ============================================================
   EVENTOS (delegação no #student-app)
   ============================================================ */

function onAppClick(e) {
  const trigger = e.target && e.target.closest ? e.target.closest('[data-action]') : null;
  if (!trigger || trigger.disabled) return;
  const action = trigger.dataset.action;

  if (action === 'retry-load') {
    loadArea();
    return;
  }

  if (action === 'auth-tab') {
    const tab = trigger.dataset.tab === 'register' ? 'register' : 'login';
    if (tab !== authTab) {
      authTab = tab;
      renderAuth();
    }
    return;
  }

  if (action === 'onb-back') {
    if (onbStep > 1) {
      onbStep -= 1;
      onboardingError = '';
      renderOnboarding();
      window.scrollTo(0, 0);
    } else if (student?.onboarding_completed) {
      cancelOnboarding();
    }
    return;
  }

  if (action === 'close-onboarding') {
    cancelOnboarding();
    return;
  }

  if (action === 'open-onboarding') {
    startOnboarding();
    return;
  }

  if (action === 'logout') {
    onLogoutClick();
    return;
  }

  if (action === 'regenerate') {
    onRegenerateClick();
    return;
  }

  if (action === 'nav') {
    const target = trigger.dataset.screen;
    if (!NAV_ITEMS.some((item) => item.id === target)) return;
    if (target === screen) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    screen = target;
    expandedMenus.clear();
    openLoad.clear();
    openTips.clear();
    sheet = null;
    sheetError = '';
    sheetBusy = false;
    pendingFocus = null;
    renderApp();
    window.scrollTo(0, 0);
    return;
  }

  if (action === 'toggle-set') {
    toggleSet(trigger);
    return;
  }

  if (action === 'select-session') {
    selectSession(Number(trigger.dataset.sessionId));
    return;
  }

  if (action === 'toggle-ex-menu') {
    const id = Number(trigger.dataset.exerciseId);
    if (expandedMenus.has(id)) {
      expandedMenus.delete(id);
    } else {
      expandedMenus.clear();
      expandedMenus.add(id);
    }
    pendingFocus = `.sapp-ex__more[data-exercise-id="${id}"]`;
    renderApp();
    return;
  }

  if (action === 'toggle-load') {
    const id = Number(trigger.dataset.exerciseId);
    const willOpen = !openLoad.has(id);
    if (willOpen) openLoad.add(id);
    else openLoad.delete(id);
    pendingFocus = willOpen
      ? `[data-load-for="${id}"]`
      : `.sapp-tool[data-action="toggle-load"][data-exercise-id="${id}"]`;
    renderApp();
    return;
  }

  if (action === 'toggle-tip') {
    const id = Number(trigger.dataset.exerciseId);
    if (openTips.has(id)) openTips.delete(id);
    else openTips.add(id);
    pendingFocus = `.sapp-tool[data-action="toggle-tip"][data-exercise-id="${id}"]`;
    renderApp();
    return;
  }

  if (action === 'open-edit-sheet') {
    openSheet({ type: 'edit', exerciseId: Number(trigger.dataset.exerciseId) });
    return;
  }

  if (action === 'open-swap-sheet') {
    openSheet({ type: 'swap', exerciseId: Number(trigger.dataset.exerciseId) });
    return;
  }

  if (action === 'open-remove-sheet') {
    openSheet({ type: 'remove', exerciseId: Number(trigger.dataset.exerciseId) });
    return;
  }

  if (action === 'open-add-sheet') {
    openSheet({ type: 'add', sessionId: Number(trigger.dataset.sessionId) });
    return;
  }

  if (action === 'open-register-sheet') {
    openSheet({ type: 'register' });
    return;
  }

  if (action === 'close-sheet') {
    closeSheet();
    return;
  }

  if (action === 'use-alternative') {
    onUseAlternative(Number(trigger.dataset.exerciseId), trigger.dataset.libraryKey || '');
    return;
  }

  if (action === 'retry-swap') {
    loadAlternatives(Number(trigger.dataset.exerciseId));
    return;
  }

  if (action === 'retry-add') {
    ensureOptions(true);
    return;
  }

  if (action === 'confirm-remove') {
    onConfirmRemove(Number(trigger.dataset.exerciseId));
    return;
  }

  if (action === 'toggle-log') {
    const id = Number(trigger.dataset.logId);
    if (openLogIds.has(id)) openLogIds.delete(id);
    else openLogIds.add(id);
    pendingFocus = `.sapp-log__summary[data-log-id="${id}"]`;
    renderApp();
  }
}

function onAppSubmit(e) {
  const form = e.target;
  if (!form || !form.matches) return;

  if (form.id === 'student-login-form') {
    e.preventDefault();
    onStudentLoginSubmit(form);
  } else if (form.id === 'student-register-form') {
    e.preventDefault();
    onStudentRegisterSubmit(form);
  } else if (form.id === 'onboarding-form') {
    e.preventDefault();
    onOnboardingSubmit(form);
  } else if (form.matches('form[data-sheet-form]')) {
    e.preventDefault();
    const kind = form.dataset.sheetForm;
    if (kind === 'register') onRegisterSubmit();
    else if (kind === 'edit') onEditSubmit(form);
    else if (kind === 'add') onAddSubmit(form);
  } else if (form.matches('form[data-log-form]')) {
    e.preventDefault();
    onReplySubmit(form);
  }
}

function onAppInput(e) {
  const t = e.target;
  if (!t || !t.matches) return;

  if (t.closest && t.closest('#student-login-form, #student-register-form')) {
    setAuthError('');
    return;
  }

  if (t.id === 'onb-limitations') {
    if (onbDraft) onbDraft.limitations = t.value;
    const review = app.querySelector('[data-review-limitations]');
    if (review) review.textContent = t.value.trim() || 'Nenhuma informada';
    clearOnbErrorDom();
    return;
  }

  if (t.id === 'sheet-register-comment') {
    commentDraft = t.value;
    if (sheetError) setSheetError('');
    return;
  }

  if (t.matches('[data-load-for]')) {
    const exerciseId = Number(t.dataset.loadFor);
    if (selectedSessionId != null) getMark(selectedSessionId, exerciseId).load = t.value;
    return;
  }

  if (t.matches('[data-reply-input]')) {
    const logId = Number(t.dataset.replyInput);
    replyDrafts.set(logId, t.value);
    const errorEl = app.querySelector(`[data-reply-error="${logId}"]`);
    if (errorEl) errorEl.textContent = '';
    return;
  }

  if (t.closest && t.closest('form[data-sheet-form]') && sheetError) {
    setSheetError('');
  }
}

function onAppChange(e) {
  const t = e.target;
  if (!t || !t.matches) return;

  const onboardingForm = t.closest ? t.closest('#onboarding-form') : null;
  if (onboardingForm) {
    if (!onbDraft) onbDraft = onboardingDraftFromStudent();
    if (t.name === 'goal') onbDraft.goal = t.value;
    else if (t.name === 'experience') onbDraft.experience = t.value;
    else if (t.name === 'split') onbDraft.split = t.value;
    else if (t.name === 'days_per_week') onbDraft.days_per_week = Number(t.value);
    else if (t.name === 'location') {
      onbDraft.location = t.value;
      syncEquipmentAvailability(onboardingForm);
    } else if (t.name === 'equipment') {
      const set = new Set(onbDraft.equipment || []);
      if (t.checked) set.add(t.value);
      else set.delete(t.value);
      onbDraft.equipment = EQUIPMENTS.filter((eq) => set.has(eq));
    } else {
      return;
    }
    clearOnbErrorDom();
    return;
  }

  if (t.id === 'onb-limitations') {
    if (onbDraft) onbDraft.limitations = t.value;
    clearOnbErrorDom();
  }
}

function onAppKeydown(e) {
  if (e.key === 'Escape' && sheet) {
    e.preventDefault();
    closeSheet();
    return;
  }

  if (e.key === 'Tab' && sheet) {
    const dialog = app.querySelector('.sapp-sheet');
    if (!dialog) return;
    const focusables = [...dialog.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )].filter((el) => el.getClientRects().length > 0);
    if (!focusables.length) {
      e.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!dialog.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
      return;
    }
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
    return;
  }

  const tab = e.target?.closest ? e.target.closest('.sapp-session-tab') : null;
  if (!tab) return;
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;

  const tabs = [...app.querySelectorAll('.sapp-session-tab')];
  if (!tabs.length) return;

  e.preventDefault();
  let idx = tabs.indexOf(tab);
  if (e.key === 'Home') idx = 0;
  else if (e.key === 'End') idx = tabs.length - 1;
  else {
    const step = e.key === 'ArrowRight' ? 1 : -1;
    idx = (idx + step + tabs.length) % tabs.length;
  }
  selectSession(Number(tabs[idx].dataset.sessionId));
}

/* ============================================================
   INICIALIZAÇÃO
   ============================================================ */

// Rota pública /aluno/:token — o token é o segundo segmento da URL.
function readToken() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'aluno' || parts.length !== 2) return '';
  try {
    return decodeURIComponent(parts[1]);
  } catch {
    return '';
  }
}

async function start() {
  token = readToken();
  authMode = token ? 'token' : 'session';

  if (authMode === 'token') {
    await loadArea();
    return;
  }

  // /aluno: se já existe sessão de aluno válida, abre a área direto.
  renderLoading();
  try {
    loggedStudent = await getStudentAuthMe();
  } catch {
    loggedStudent = null;
  }

  if (!loggedStudent) {
    authTab = 'login';
    renderAuth();
    return;
  }
  await loadArea();
}

function init() {
  app = document.getElementById('student-app');
  if (!app) return;

  app.addEventListener('click', onAppClick);
  app.addEventListener('submit', onAppSubmit);
  app.addEventListener('input', onAppInput);
  app.addEventListener('change', onAppChange);
  app.addEventListener('keydown', onAppKeydown);

  start();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
