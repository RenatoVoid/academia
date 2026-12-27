// ============================================================
// student-view.js — área do aluno (/aluno e /aluno/:token)
// ------------------------------------------------------------
// Dois modos de entrada:
//  - 'session' → /aluno: o aluno cria a própria conta (autocadastro)
//    ou entra com login + senha; a sessão fica em cookie próprio.
//  - 'token'   → /aluno/:token: link individual gerado pelo admin.
//
// Fluxo:
//  1) sem conta/sessão → tela de entrar ou criar conta;
//  2) sem anamnese → questionário (objetivo, nível, linha de treino,
//     dias/semana, local, equipamentos, limitações) que gera o treino
//     ativo (IA quando configurada no servidor ou gerador local);
//  3) área do aluno: treino ativo com abas de sessão, marcação de
//     séries + carga usada, comentário ao registrar, histórico com
//     conversa aluno ⇄ admin, e ajustes de exercícios (editar séries/
//     repetições/carga, trocar por alternativa compatível, remover e
//     adicionar exercício). Também pode refazer a anamnese ou pedir
//     um novo treino a qualquer momento.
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

const EQUIPMENTS = ['halteres', 'barra', 'elastico', 'kettlebell'];
const EQUIPMENT_LABELS = {
  halteres: 'Halteres',
  barra: 'Barra',
  elastico: 'Elástico',
  kettlebell: 'Kettlebell'
};

const STUDENT_LOGIN_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;

/* ---------- Estado ---------- */

let authMode = 'token';      // 'token' | 'session'
let authTab = 'login';       // 'login' | 'register' (modo sessão sem login)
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

// Anamnese
let showOnboarding = false;
let onboardingError = '';
let onboardingBusy = false;
let isRegenerating = false;

// Ajustes de exercícios no treino ativo
let adjust = null;           // { type: 'edit'|'swap'|'remove'|'add', exerciseId?, sessionId? }
let adjustError = '';
let adjustBusy = false;
let alternatives = null;     // lista da troca (null = carregando/inexistente)
let alternativesFor = null;  // exerciseId dono da lista atual
let alternativesError = '';
let options = null;          // biblioteca liberada para "adicionar exercício"
let optionsLoading = false;
let optionsError = '';

/* ---------- Refs de DOM ---------- */

let refs = {};

/* ---------- Ícones inline ---------- */

const ICONS = {
  dumbbell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11"/><path d="M17.5 6.5v11"/><path d="M3 9v6"/><path d="M21 9v6"/><path d="M6.5 12h11"/></svg>`,
  warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  archive: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  history: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  sparkle: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/></svg>`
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

const markKey = (sessionId, exerciseId) => `${sessionId}:${exerciseId}`;

function getMark(sessionId, exerciseId) {
  const key = markKey(sessionId, exerciseId);
  if (!marks[key]) marks[key] = { sets: new Set(), load: '' };
  return marks[key];
}

function currentSession() {
  if (!workout) return null;
  return workout.sessions.find((s) => s.id === selectedSessionId) || null;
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

function onboardingSummary() {
  const o = student?.onboarding;
  if (!o) return '';
  const parts = [];
  if (o.goal) parts.push(GOAL_LABELS[o.goal] || o.goal);
  if (o.experience) parts.push(EXPERIENCE_LABELS[o.experience] || o.experience);
  if (o.split) parts.push(SPLIT_SHORT[o.split] || o.split);
  if (o.days_per_week) parts.push(`${o.days_per_week}x/semana`);
  if (o.location) parts.push(LOCATION_LABELS[o.location] || o.location);
  return parts.join(' · ');
}

function sourceBadge(source, edited) {
  const badge = source === 'ia'
    ? `<span class="badge badge--ia">${ICONS.sparkle} Gerado por IA</span>`
    : source === 'local'
      ? '<span class="badge badge--local">Gerado automaticamente</span>'
      : '<span class="badge badge--info">Montado pelo admin</span>';
  return `${badge}${edited ? '<span class="badge badge--edited">Ajustado por você</span>' : ''}`;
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

/* ---------- Render: erros / chrome ---------- */

function renderError({ title, message, retry }) {
  refs.loading.classList.add('hidden');
  refs.root.classList.add('hidden');
  refs.error.innerHTML = `
    <div class="empty-state__icon" aria-hidden="true">${ICONS.warning}</div>
    <h2 class="empty-state__title">${escapeHtml(title)}</h2>
    <p class="empty-state__text">${escapeHtml(message)}</p>
    ${retry ? '<button class="btn btn--secondary btn--sm" type="button" id="retry-btn">Tentar novamente</button>' : ''}
  `;
  refs.error.classList.remove('hidden');
  if (retry) refs.error.querySelector('#retry-btn').addEventListener('click', retry);
}

function syncChrome() {
  const logged = authMode === 'session' && Boolean(loggedStudent);
  refs.logoutBtn?.classList.toggle('hidden', !logged);
  if (refs.footer) {
    refs.footer.textContent = authMode === 'session'
      ? 'Sua conta do Grimório · área do aluno.'
      : 'Este é um link individual e seguro. Não compartilhe com outras pessoas.';
  }
}

/* ---------- Tela de entrar / criar conta (modo sessão) ---------- */

function renderAuth(notice = '') {
  refs.loading.classList.add('hidden');
  refs.error.classList.add('hidden');
  refs.header?.classList.add('hidden');
  refs.root.classList.remove('hidden');

  const isRegister = authTab === 'register';
  const tabClass = (tab) => `auth-tab${authTab === tab ? ' is-active' : ''}`;

  refs.root.innerHTML = `
    <section class="student-login" aria-labelledby="student-auth-title">
      <div class="card auth-card student-login__card">
        <header class="auth-head">
          <p class="auth-eyebrow">Área do aluno</p>
          <h2 class="auth-title" id="student-auth-title">${isRegister ? 'Crie sua conta' : 'Bem-vindo de volta'}</h2>
          <p class="auth-subtitle">${isRegister
            ? 'Em poucos passos você responde a anamnese e recebe um treino feito para você.'
            : 'Entre para ver seu treino, registrar os treinos e acompanhar sua evolução.'}</p>
        </header>

        <div class="auth-tabs" role="tablist" aria-label="Acesso do aluno">
          <button class="${tabClass('login')}" type="button" role="tab" aria-selected="${!isRegister}"
                  data-action="auth-tab" data-tab="login">Entrar</button>
          <button class="${tabClass('register')}" type="button" role="tab" aria-selected="${isRegister}"
                  data-action="auth-tab" data-tab="register">Criar conta</button>
        </div>

        <div class="auth-error" id="auth-error" role="alert"${notice ? '' : ' hidden'}>${escapeHtml(notice)}</div>

        ${isRegister ? `
          <form id="student-register-form" class="auth-form" novalidate>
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
            <button class="btn btn--primary auth-submit" type="submit" id="student-register-submit">Criar conta e continuar</button>
          </form>
        ` : `
          <form id="student-login-form" class="auth-form" novalidate>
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
            <button class="btn btn--primary auth-submit" type="submit" id="student-login-submit">Entrar</button>
          </form>
        `}

        <p class="student-login__hint">
          ${isRegister
            ? 'Já tem conta? Use a aba "Entrar".'
            : 'Ainda não tem conta? Use a aba "Criar conta" para começar agora.'}
        </p>
      </div>
    </section>
  `;
  refs.root.querySelector(isRegister ? '#reg-name' : '#student-login-user')?.focus();
  syncChrome();
}

function setAuthError(message) {
  const el = document.getElementById('auth-error');
  if (!el) return;
  el.textContent = message || '';
  el.hidden = !message;
}

async function onStudentLoginSubmit(form) {
  const userInput = form.querySelector('#student-login-user');
  const passInput = form.querySelector('#student-login-pass');
  const submitBtn = form.querySelector('#student-login-submit');
  if (!userInput || !passInput || !submitBtn) return;

  const login = userInput.value.trim();
  const password = passInput.value;

  if (!login) { setAuthError('Informe seu usuário.'); userInput.focus(); return; }
  if (!password) { setAuthError('Informe sua senha.'); passInput.focus(); return; }

  setAuthError('');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Entrando…';
  try {
    loggedStudent = await studentLogin(login, password);
    passInput.value = '';
    await loadArea();
  } catch (err) {
    console.error('[student-view] Falha no login do aluno:', err);
    setAuthError(err?.message || 'Não foi possível entrar. Tente novamente.');
    submitBtn.disabled = false;
    submitBtn.textContent = 'Entrar';
    passInput.focus();
  }
}

async function onStudentRegisterSubmit(form) {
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
  submitBtn.disabled = true;
  submitBtn.textContent = 'Criando conta…';
  try {
    loggedStudent = await studentRegister({ name, login, email, password, confirm });
    toast({ message: 'Conta criada! Agora vamos montar seu treino.', type: 'success' });
    await loadArea();
  } catch (err) {
    console.error('[student-view] Falha no cadastro do aluno:', err);
    setAuthError(err?.message || 'Não foi possível criar a conta. Tente novamente.');
    submitBtn.disabled = false;
    submitBtn.textContent = 'Criar conta e continuar';
  }
}

async function onLogoutClick() {
  if (refs.logoutBtn?.disabled) return;
  if (refs.logoutBtn) refs.logoutBtn.disabled = true;
  try {
    await studentLogout();
    loggedStudent = null;
    resetAreaState();
    authTab = 'login';
    renderAuth();
  } catch (err) {
    console.error('[student-view] Falha ao sair:', err);
    toast({ message: 'Não foi possível sair. Tente novamente.', type: 'error' });
  } finally {
    if (refs.logoutBtn) refs.logoutBtn.disabled = false;
  }
}

/* ---------- Anamnese ---------- */

function choiceCard(name, value, label, checked, hint = '', type = 'radio') {
  return `
    <label class="choice-card">
      <input type="${type}" name="${name}" value="${escapeHtml(value)}"${checked ? ' checked' : ''}>
      <span class="choice-card__body">
        <span class="choice-card__title">${escapeHtml(label)}</span>
        ${hint ? `<span class="choice-card__hint">${escapeHtml(hint)}</span>` : ''}
      </span>
    </label>
  `;
}

function equipmentHint(location) {
  if (location === 'academia') return 'Na academia, todos os equipamentos estão disponíveis.';
  if (location === 'ar_livre') return 'Ao ar livre, o elástico é sempre liberado. Marque o que você costuma levar.';
  return 'Marque os equipamentos que você tem em casa.';
}

function renderOnboarding() {
  const o = onboardingDraftFromStudent();
  const editing = Boolean(student.onboarding_completed);
  const eqDisabled = o.location === 'academia';

  refs.loading.classList.add('hidden');
  refs.error.classList.add('hidden');
  refs.header?.classList.remove('hidden');
  refs.root.classList.remove('hidden');

  refs.root.innerHTML = `
    <section class="onboarding" aria-labelledby="onboarding-title">
      <div class="card onboarding__card">
        <header class="onboarding__head">
          <p class="auth-eyebrow">${editing ? 'Refazer anamnese' : 'Anamnese'}</p>
          <h2 class="onboarding__title" id="onboarding-title">Vamos montar o seu treino</h2>
          <p class="onboarding__subtitle">
            Responda rapidinho. O Grimório gera um plano de treino com base nas suas respostas
            e você pode ajustar os exercícios depois.
          </p>
        </header>

        <div class="auth-error" id="onboarding-error" role="alert"${onboardingError ? '' : ' hidden'}>${escapeHtml(onboardingError)}</div>

        <form id="onboarding-form" class="onboarding-form" novalidate>
          <fieldset class="onboarding__group">
            <legend class="onboarding__legend">Qual é o seu objetivo principal?</legend>
            <div class="choice-grid">
              ${GOALS.map((g) => choiceCard('goal', g, GOAL_LABELS[g], o.goal === g, GOAL_HINTS[g])).join('')}
            </div>
          </fieldset>

          <fieldset class="onboarding__group">
            <legend class="onboarding__legend">Qual a sua experiência com treino de força?</legend>
            <div class="choice-grid">
              ${EXPERIENCES.map((e) => choiceCard('experience', e, EXPERIENCE_LABELS[e], o.experience === e)).join('')}
            </div>
          </fieldset>

          <fieldset class="onboarding__group">
            <legend class="onboarding__legend">Qual linha de treino você prefere?</legend>
            <div class="choice-grid choice-grid--split">
              ${SPLITS.map((s) => choiceCard('split', s, SPLIT_LABELS[s], o.split === s, SPLIT_HINTS[s])).join('')}
            </div>
          </fieldset>

          <div class="onboarding__row">
            <div class="field">
              <label class="field__label" for="onb-days">Quantos dias por semana você quer treinar?</label>
              <select class="select" id="onb-days" name="days_per_week">
                ${[1, 2, 3, 4, 5, 6, 7].map((d) => `<option value="${d}"${o.days_per_week === d ? ' selected' : ''}>${d} ${d === 1 ? 'dia' : 'dias'}</option>`).join('')}
              </select>
            </div>
            <fieldset class="onboarding__group onboarding__group--inline">
              <legend class="onboarding__legend">Onde você vai treinar?</legend>
              <div class="choice-grid">
                ${LOCATIONS.map((l) => choiceCard('location', l, LOCATION_LABELS[l], o.location === l)).join('')}
              </div>
            </fieldset>
          </div>

          <fieldset class="onboarding__group onboarding__group--equipment${eqDisabled ? ' is-disabled' : ''}" id="equipment-fieldset">
            <legend class="onboarding__legend">Quais equipamentos você tem disponíveis?</legend>
            <p class="field__hint" data-equipment-hint>${escapeHtml(equipmentHint(o.location))}</p>
            <div class="choice-grid choice-grid--checks">
              ${EQUIPMENTS.map((eq) => choiceCard(
                'equipment', eq, EQUIPMENT_LABELS[eq], o.equipment.includes(eq), '', 'checkbox'
              )).join('')}
            </div>
          </fieldset>

          <div class="field">
            <label class="field__label" for="onb-limitations">Alguma limitação, dor ou condição de saúde?</label>
            <textarea class="textarea" id="onb-limitations" name="limitations" maxlength="500"
                      placeholder="Opcional. Ex.: dor no joelho direito, hérnia de disco, hipertensão…">${escapeHtml(o.limitations)}</textarea>
            <p class="field__hint">O gerador evita exercícios que conflitem com as palavras que você escrever aqui.</p>
          </div>

          <div class="onboarding__footer">
            ${editing ? '<button class="btn btn--secondary" type="button" data-action="cancel-onboarding">Cancelar</button>' : ''}
            <button class="btn btn--accent" type="submit" id="onboarding-submit">${ICONS.sparkle} ${onboardingBusy ? 'Montando seu treino…' : 'Gerar meu treino'}</button>
          </div>
          <p class="onboarding__hint">Ao gerar, criamos um treino ativo para você. Você pode ajustar os exercícios ou refazer a anamnese quando quiser.</p>
        </form>
      </div>
    </section>
  `;

  // Equipamentos desabilitados na academia (o servidor ignora de qualquer forma).
  if (eqDisabled) {
    refs.root.querySelectorAll('#equipment-fieldset input[type="checkbox"]').forEach((el) => {
      el.disabled = true;
    });
  }
  if (onboardingBusy) {
    const btn = refs.root.querySelector('#onboarding-submit');
    if (btn) btn.disabled = true;
  }
}

function syncEquipmentAvailability(form) {
  const location = form.querySelector('input[name="location"]:checked')?.value || 'academia';
  const disabled = location === 'academia';
  const fieldset = form.querySelector('#equipment-fieldset');
  fieldset?.classList.toggle('is-disabled', disabled);
  form.querySelectorAll('#equipment-fieldset input[type="checkbox"]').forEach((el) => {
    el.disabled = disabled;
  });
  const hint = form.querySelector('[data-equipment-hint]');
  if (hint) hint.textContent = equipmentHint(location);
}

async function onOnboardingSubmit(form) {
  if (onboardingBusy) return;
  const errEl = form.querySelector('#onboarding-error');
  const submitBtn = form.querySelector('#onboarding-submit');
  const showError = (message) => {
    onboardingError = message || '';
    if (errEl) {
      errEl.textContent = onboardingError;
      errEl.hidden = !onboardingError;
    }
  };

  const fd = new FormData(form);
  const goal = String(fd.get('goal') || '');
  const experience = String(fd.get('experience') || '');
  const split = String(fd.get('split') || '');
  const location = String(fd.get('location') || '');
  const days = Number(fd.get('days_per_week'));
  const equipment = fd.getAll('equipment').map((v) => String(v)).filter((v) => EQUIPMENTS.includes(v));
  const limitations = String(fd.get('limitations') || '').trim();

  if (!GOALS.includes(goal)) { showError('Escolha seu objetivo principal.'); return; }
  if (!EXPERIENCES.includes(experience)) { showError('Escolha sua experiência com treino.'); return; }
  if (!SPLITS.includes(split)) { showError('Escolha uma linha de treino.'); return; }
  if (!Number.isInteger(days) || days < 1 || days > 7) { showError('Informe quantos dias por semana você quer treinar.'); return; }
  if (!LOCATIONS.includes(location)) { showError('Escolha onde você vai treinar.'); return; }

  showError('');
  onboardingBusy = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Montando seu treino…';
  }

  try {
    const result = await saveOnboarding({
      goal, experience, split, days_per_week: days, location, equipment, limitations
    });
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
    showError(err?.message || 'Não foi possível gerar o treino agora. Tente novamente.');
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Gerar meu treino';
    }
  }
}

/* ---------- Área do aluno ---------- */

function resetAreaState() {
  student = null;
  workout = null;
  logs = [];
  selectedSessionId = null;
  marks = {};
  commentDraft = '';
  replyDrafts.clear();
  showOnboarding = false;
  onboardingError = '';
  onboardingBusy = false;
  isRegenerating = false;
  adjust = null;
  adjustError = '';
  adjustBusy = false;
  alternatives = null;
  alternativesFor = null;
  alternativesError = '';
  options = null;
  optionsLoading = false;
  optionsError = '';
}

function applyArea(area) {
  student = area.student;
  workout = area.active_workout || null;
  logs = Array.isArray(area.executions) ? area.executions : [];
  selectedSessionId = null;
  marks = {};
  commentDraft = '';
  replyDrafts.clear();
  showOnboarding = !student.onboarding_completed && student.status === 'ativo';
  onboardingError = '';
  onboardingBusy = false;
  isRegenerating = false;
  adjust = null;
  adjustError = '';
  adjustBusy = false;
  alternatives = null;
  alternativesFor = null;
  alternativesError = '';
  options = null;
  optionsLoading = false;
  optionsError = '';
  if (student.status === 'ativo' && workout?.sessions?.length) {
    selectedSessionId = workout.sessions[0].id;
  }
  refs.loading.classList.add('hidden');
  refs.error.classList.add('hidden');
  renderAll();
}

function renderAll() {
  refs.header?.classList.remove('hidden');
  refs.root.classList.remove('hidden');

  if (student.status !== 'ativo') {
    refs.root.innerHTML = `
      <div class="card empty-state student-empty">
        <div class="empty-state__icon" aria-hidden="true">${ICONS.archive}</div>
        <h2 class="empty-state__title">Acompanhamento pausado</h2>
        <p class="empty-state__text">
          Sua área está indisponível no momento. Fale com o admin do Grimório para reativar o acompanhamento.
        </p>
      </div>
    `;
    syncChrome();
    return;
  }

  if (showOnboarding) {
    renderOnboarding();
    syncChrome();
    return;
  }

  const firstName = student.name.trim().split(/\s+/)[0] || student.name;
  const summary = onboardingSummary();
  const heroSubtitle = summary
    ? `${summary}. Seu treino ativo está aqui embaixo.`
    : 'Seu treino ativo está aqui embaixo.';

  refs.root.innerHTML = `
    <section class="student-hero">
      <div>
        <h2 class="student-hero__title">Olá, ${escapeHtml(firstName)}</h2>
        <p class="student-hero__subtitle">${escapeHtml(heroSubtitle)}</p>
      </div>
      <div class="student-hero__actions">
        <button class="btn btn--secondary btn--sm" type="button" data-action="open-onboarding">Refazer anamnese</button>
        <button class="btn btn--secondary btn--sm" type="button" data-action="regenerate" id="regenerate-btn"${isRegenerating ? ' disabled' : ''}>${isRegenerating ? 'Gerando…' : 'Gerar novo treino'}</button>
      </div>
    </section>

    <section id="workout-section" aria-label="Treino ativo"></section>
    <section id="history-section" class="student-history" aria-label="Seus registros"></section>
  `;

  renderWorkout();
  renderHistory();
  syncChrome();
}

async function onRegenerateClick() {
  if (isRegenerating || !student) return;
  isRegenerating = true;
  const btn = document.getElementById('regenerate-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Gerando…';
  }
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
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Gerar novo treino';
    }
    toast({ message: err?.message || 'Não foi possível gerar um novo treino.', type: 'error' });
  }
}

async function onReplaceClick(exerciseId, libraryKey) {
  if (adjustBusy) return;
  adjustBusy = true;
  adjustError = '';
  renderSessionPanel();
  try {
    const tree = await replaceExerciseReq(exerciseId, libraryKey);
    applyWorkoutTree(tree);
    toast({ message: 'Exercício trocado.', type: 'success' });
  } catch (err) {
    console.error('[student-view] Falha ao trocar exercício:', err);
    adjustBusy = false;
    if (handleStudentApiError(err)) return;
    adjustError = err?.message || 'Não foi possível trocar o exercício.';
    renderSessionPanel();
  }
}

async function onRemoveClick(exerciseId) {
  if (adjustBusy) return;
  adjustBusy = true;
  adjustError = '';
  renderSessionPanel();
  try {
    const tree = await deleteExerciseReq(exerciseId);
    applyWorkoutTree(tree);
    toast({ message: 'Exercício removido do treino.', type: 'success' });
  } catch (err) {
    console.error('[student-view] Falha ao remover exercício:', err);
    adjustBusy = false;
    if (handleStudentApiError(err)) return;
    adjustError = err?.message || 'Não foi possível remover o exercício.';
    renderSessionPanel();
  }
}

async function onUpdateExerciseSubmit(form) {
  if (adjustBusy || !adjust) return;
  const exerciseId = Number(form.dataset.exerciseId);
  const fd = new FormData(form);
  const sets = Number(fd.get('sets'));
  const reps = String(fd.get('reps') || '').trim();
  const load = String(fd.get('load') || '').trim();
  const notes = String(fd.get('notes') || '').trim();

  if (!Number.isInteger(sets) || sets < 1 || sets > 20) {
    adjustError = 'Séries deve ser um número inteiro entre 1 e 20.';
    renderSessionPanel();
    return;
  }
  if (!reps) {
    adjustError = 'Informe as repetições.';
    renderSessionPanel();
    return;
  }

  adjustBusy = true;
  adjustError = '';
  try {
    const tree = await updateExerciseReq(exerciseId, {
      sets, reps, load: load || null, notes: notes || null
    });
    applyWorkoutTree(tree);
    toast({ message: 'Exercício atualizado.', type: 'success' });
  } catch (err) {
    console.error('[student-view] Falha ao editar exercício:', err);
    adjustBusy = false;
    if (handleStudentApiError(err)) return;
    adjustError = err?.message || 'Não foi possível salvar as alterações.';
    renderSessionPanel();
  }
}

async function onAddExerciseSubmit(form) {
  if (adjustBusy || !adjust) return;
  const sessionId = Number(form.dataset.sessionId);
  const fd = new FormData(form);
  const libraryKey = String(fd.get('library_key') || '');
  const sets = Number(fd.get('sets'));
  const reps = String(fd.get('reps') || '').trim();

  if (!libraryKey) {
    adjustError = 'Escolha um exercício.';
    renderSessionPanel();
    return;
  }
  if (!Number.isInteger(sets) || sets < 1 || sets > 20) {
    adjustError = 'Séries deve ser um número inteiro entre 1 e 20.';
    renderSessionPanel();
    return;
  }
  if (!reps) {
    adjustError = 'Informe as repetições.';
    renderSessionPanel();
    return;
  }

  adjustBusy = true;
  adjustError = '';
  try {
    const tree = await addExerciseReq(sessionId, { library_key: libraryKey, sets, reps });
    applyWorkoutTree(tree);
    toast({ message: 'Exercício adicionado.', type: 'success' });
  } catch (err) {
    console.error('[student-view] Falha ao adicionar exercício:', err);
    adjustBusy = false;
    if (handleStudentApiError(err)) return;
    adjustError = err?.message || 'Não foi possível adicionar o exercício.';
    renderSessionPanel();
  }
}

/* ---------- Treino ativo + sessões + exercícios ---------- */

function applyWorkoutTree(tree) {
  workout = tree || null;
  const ids = (workout?.sessions || []).map((s) => s.id);
  if (!ids.includes(selectedSessionId)) selectedSessionId = ids[0] ?? null;
  adjust = null;
  adjustError = '';
  adjustBusy = false;
  alternatives = null;
  alternativesFor = null;
  alternativesError = '';
  renderWorkout();
}

function renderWorkout() {
  const host = document.getElementById('workout-section');
  if (!host) return;

  if (!workout) {
    host.innerHTML = `
      <div class="card empty-state student-empty">
        <div class="empty-state__icon" aria-hidden="true">${ICONS.dumbbell}</div>
        <h2 class="empty-state__title">Nenhum treino ativo no momento</h2>
        <p class="empty-state__text">
          Gere um treino novo pela anamnese ou peça ao admin para montar um treino para você.
        </p>
        <button class="btn btn--secondary btn--sm" type="button" data-action="regenerate">Gerar treino agora</button>
      </div>
    `;
    return;
  }

  const hasSessions = workout.sessions.length > 0;

  host.innerHTML = `
    <div class="card student-workout">
      <div class="student-workout__head">
        <div class="student-workout__info">
          <span class="student-workout__eyebrow">Treino ativo</span>
          <h2 class="student-workout__name">${escapeHtml(workout.name)}</h2>
          ${workout.goal ? `<p class="student-workout__goal">Objetivo: ${escapeHtml(workout.goal)}</p>` : ''}
        </div>
        <div class="student-workout__badges">
          ${sourceBadge(workout.source, workout.edited_by_student)}
          <span class="badge badge--active">Ativo</span>
        </div>
      </div>
      ${workout.notes ? `<p class="student-workout__notes">${escapeHtml(workout.notes)}</p>` : ''}
      ${hasSessions ? `
        <div class="student-tabs" role="tablist" aria-label="Sessões do treino">
          ${workout.sessions.map(renderTab).join('')}
        </div>
        <!-- Fora do <form id="execution-form">: os painéis de ajuste de exercício
             têm <form> próprio e não podem ficar aninhados no formulário de registro. -->
        <div id="session-panel" class="student-session" role="tabpanel"></div>

        <form id="execution-form" novalidate>
          <div class="field student-comment">
            <label class="field__label" for="execution-comment">Comentário (opcional)</label>
            <textarea class="textarea" id="execution-comment" maxlength="1000"
                      placeholder="Como foi o treino? Conte se sentiu dor, dificuldade ou se bateu um recorde…">${escapeHtml(commentDraft)}</textarea>
          </div>

          <div class="student-register">
            <p class="student-register__error" id="execution-error" role="alert"></p>
            <div class="student-register__footer">
              <span class="student-register__summary" id="execution-summary" aria-live="polite"></span>
              <button class="btn btn--accent" type="submit" id="execution-submit">${ICONS.check} Registrar treino</button>
            </div>
          </div>
        </form>
      ` : `
        <div class="empty-state student-workout__building">
          <div class="empty-state__icon" aria-hidden="true">${ICONS.dumbbell}</div>
          <h3 class="empty-state__title">Treino em montagem</h3>
          <p class="empty-state__text">As sessões deste treino ainda não foram adicionadas. Peça um novo treino ao admin.</p>
        </div>
      `}
  `;

  if (hasSessions) {
    renderSessionPanel();
    updateSummary();
  }
}

function renderTab(session) {
  const active = session.id === selectedSessionId;
  const n = session.exercises.length;
  return `
    <button class="student-tab${active ? ' is-active' : ''}" type="button" role="tab"
            id="tab-${session.id}" aria-controls="session-panel"
            aria-selected="${active}" tabindex="${active ? '0' : '-1'}"
            data-action="select-session" data-session-id="${session.id}">
      <span class="student-tab__name">${escapeHtml(session.name)}</span>
      <span class="student-tab__count">${n} ${n === 1 ? 'exercício' : 'exercícios'}</span>
    </button>
  `;
}

function renderEditPanel(ex) {
  return `
    <form class="student-adjust" data-adjust-form="edit" data-exercise-id="${ex.id}" novalidate>
      <div class="student-adjust__grid">
        <label class="mini-field">
          <span class="mini-field__label">Séries</span>
          <input class="input" type="number" min="1" max="20" step="1" name="sets"
                 value="${Number(ex.sets) || 1}" required>
        </label>
        <label class="mini-field">
          <span class="mini-field__label">Repetições</span>
          <input class="input" type="text" maxlength="40" name="reps"
                 value="${escapeHtml(ex.reps || '')}" required>
        </label>
        <label class="mini-field">
          <span class="mini-field__label">Carga sugerida (opcional)</span>
          <input class="input" type="text" maxlength="40" name="load"
                 value="${escapeHtml(ex.load || '')}" placeholder="Ex.: 12 kg">
        </label>
        <label class="mini-field student-adjust__notes">
          <span class="mini-field__label">Observações (opcional)</span>
          <input class="input" type="text" maxlength="500" name="notes"
                 value="${escapeHtml(ex.notes || '')}" placeholder="Dica de execução">
        </label>
      </div>
      <div class="student-adjust__footer">
        <p class="student-adjust__error" data-adjust-error role="alert">${escapeHtml(adjustError)}</p>
        <button class="btn btn--secondary btn--sm" type="button" data-action="cancel-adjust"${adjustBusy ? ' disabled' : ''}>Cancelar</button>
        <button class="btn btn--primary btn--sm" type="submit"${adjustBusy ? ' disabled' : ''}>${adjustBusy ? 'Salvando…' : 'Salvar alterações'}</button>
      </div>
    </form>
  `;
}

function renderSwapPanel(ex) {
  if (alternativesError) {
    return `
      <div class="student-adjust">
        <p class="student-adjust__error" role="alert">${escapeHtml(alternativesError)}</p>
        <div class="student-adjust__footer">
          <button class="btn btn--secondary btn--sm" type="button" data-action="cancel-adjust">Cancelar</button>
          <button class="btn btn--primary btn--sm" type="button" data-action="retry-swap" data-exercise-id="${ex.id}">Tentar novamente</button>
        </div>
      </div>
    `;
  }
  if (alternativesFor !== ex.id || alternatives === null) {
    return `
      <div class="student-adjust">
        <p class="student-adjust__hint">Carregando alternativas compatíveis…</p>
        <div class="student-adjust__footer">
          <button class="btn btn--secondary btn--sm" type="button" data-action="cancel-adjust">Cancelar</button>
        </div>
      </div>
    `;
  }
  const list = alternatives.length
    ? `<ul class="alt-list">
        ${alternatives.map((alt) => `
          <li class="alt-item">
            <div class="alt-item__info">
              <p class="alt-item__name">${escapeHtml(alt.name)}</p>
              <p class="alt-item__meta">${escapeHtml([alt.muscle_label, alt.equipment_label].filter(Boolean).join(' · '))}</p>
              ${alt.notes ? `<p class="alt-item__notes">${escapeHtml(alt.notes)}</p>` : ''}
            </div>
            <button class="btn btn--secondary btn--sm" type="button" data-action="use-alternative"
                    data-exercise-id="${ex.id}" data-library-key="${escapeHtml(alt.key)}"${adjustBusy ? ' disabled' : ''}>
              Usar este
            </button>
          </li>`).join('')}
      </ul>`
    : '<p class="student-adjust__hint">Nenhuma alternativa compatível com seu local, equipamentos e limitações.</p>';

  return `
    <div class="student-adjust">
      ${list}
      <div class="student-adjust__footer">
        <p class="student-adjust__error" data-adjust-error role="alert">${escapeHtml(adjustError)}</p>
        <button class="btn btn--secondary btn--sm" type="button" data-action="cancel-adjust"${adjustBusy ? ' disabled' : ''}>Cancelar</button>
      </div>
    </div>
  `;
}

function renderRemovePanel(ex) {
  return `
    <div class="student-adjust">
      <p class="student-adjust__question">Remover <strong>${escapeHtml(ex.name)}</strong> deste treino?</p>
      <div class="student-adjust__footer">
        <p class="student-adjust__error" data-adjust-error role="alert">${escapeHtml(adjustError)}</p>
        <button class="btn btn--secondary btn--sm" type="button" data-action="cancel-adjust"${adjustBusy ? ' disabled' : ''}>Cancelar</button>
        <button class="btn btn--danger btn--sm" type="button" data-action="confirm-remove"
                data-exercise-id="${ex.id}"${adjustBusy ? ' disabled' : ''}>${adjustBusy ? 'Removendo…' : 'Remover exercício'}</button>
      </div>
    </div>
  `;
}

function renderAddExercise(session) {
  const isAdding = adjust && adjust.type === 'add' && adjust.sessionId === session.id;
  if (!isAdding) {
    return `
      <div class="student-add-exercise">
        <button class="btn btn--secondary btn--sm" type="button" data-action="add-exercise"
                data-session-id="${session.id}">${ICONS.plus} Adicionar exercício</button>
      </div>
    `;
  }
  if (optionsLoading && !options) {
    return `
      <div class="student-adjust">
        <p class="student-adjust__hint">Carregando exercícios compatíveis…</p>
        <div class="student-adjust__footer">
          <button class="btn btn--secondary btn--sm" type="button" data-action="cancel-adjust">Cancelar</button>
        </div>
      </div>
    `;
  }
  if (optionsError) {
    return `
      <div class="student-adjust">
        <p class="student-adjust__error" role="alert">${escapeHtml(optionsError)}</p>
        <div class="student-adjust__footer">
          <button class="btn btn--secondary btn--sm" type="button" data-action="cancel-adjust">Cancelar</button>
          <button class="btn btn--primary btn--sm" type="button" data-action="add-exercise"
                  data-session-id="${session.id}">Tentar novamente</button>
        </div>
      </div>
    `;
  }

  const list = Array.isArray(options) ? options : [];
  const groups = new Map();
  for (const ex of list) {
    const key = ex.muscle_label || ex.muscle_group || 'Outros';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(ex);
  }
  const optGroups = [...groups.entries()].map(([label, items]) => `
    <optgroup label="${escapeHtml(label)}">
      ${items.map((ex) => `<option value="${escapeHtml(ex.key)}">${escapeHtml(ex.name)}</option>`).join('')}
    </optgroup>
  `).join('');

  return `
    <form class="student-adjust" data-adjust-form="add" data-session-id="${session.id}" novalidate>
      <div class="student-adjust__grid">
        <label class="mini-field student-adjust__exercise">
          <span class="mini-field__label">Exercício</span>
          <select class="select" name="library_key" required>
            ${list.length ? optGroups : '<option value="">Nenhum exercício compatível</option>'}
          </select>
        </label>
        <label class="mini-field">
          <span class="mini-field__label">Séries</span>
          <input class="input" type="number" min="1" max="20" step="1" name="sets" value="3" required>
        </label>
        <label class="mini-field">
          <span class="mini-field__label">Repetições</span>
          <input class="input" type="text" maxlength="40" name="reps" value="10–12" required>
        </label>
      </div>
      <div class="student-adjust__footer">
        <p class="student-adjust__error" data-adjust-error role="alert">${escapeHtml(adjustError)}</p>
        <button class="btn btn--secondary btn--sm" type="button" data-action="cancel-adjust"${adjustBusy ? ' disabled' : ''}>Cancelar</button>
        <button class="btn btn--primary btn--sm" type="submit"${adjustBusy || !list.length ? ' disabled' : ''}>${adjustBusy ? 'Adicionando…' : 'Adicionar exercício'}</button>
      </div>
    </form>
  `;
}

function renderStudentExercise(session, ex) {
  const mark = getMark(session.id, ex.id);
  const done = mark.sets.size;
  const isEditing = adjust && adjust.type === 'edit' && adjust.exerciseId === ex.id;
  const isSwapping = adjust && adjust.type === 'swap' && adjust.exerciseId === ex.id;
  const isRemoving = adjust && adjust.type === 'remove' && adjust.exerciseId === ex.id;

  const setButtons = Array.from({ length: ex.sets }, (_, idx) => {
    const num = idx + 1;
    const isDone = mark.sets.has(num);
    return `<button class="set-pill${isDone ? ' is-done' : ''}" type="button"
              data-action="toggle-set" data-exercise-id="${ex.id}" data-set="${num}"
              aria-pressed="${isDone}"
              aria-label="Série ${num} de ${ex.sets} — ${escapeHtml(ex.name)}"
              title="Série ${num}">${num}</button>`;
  }).join('');

  const loadPlaceholder = ex.load ? `Ex.: ${ex.load}` : 'Ex.: 20 kg';

  return `
    <li class="student-exercise" data-exercise-id="${ex.id}">
      <div class="student-exercise__head">
        <h3 class="student-exercise__name">${escapeHtml(ex.name)}</h3>
        <span class="student-exercise__count${done === ex.sets && done > 0 ? ' is-complete' : ''}"
              data-count-for="${ex.id}">${done}/${ex.sets} ${ex.sets === 1 ? 'série' : 'séries'}</span>
      </div>

      <div class="student-exercise__prescription">
        <span class="chip">${ex.sets} × ${escapeHtml(ex.reps)}</span>
        ${ex.load ? `<span class="chip">Carga sugerida <span class="chip__meta">${escapeHtml(ex.load)}</span></span>` : ''}
        <span class="student-exercise__actions">
          <button class="btn btn--ghost btn--sm" type="button" data-action="edit-exercise" data-exercise-id="${ex.id}">Editar</button>
          <button class="btn btn--ghost btn--sm" type="button" data-action="swap-exercise" data-exercise-id="${ex.id}">Trocar</button>
          <button class="btn btn--ghost btn--sm" type="button" data-action="remove-exercise" data-exercise-id="${ex.id}">Remover</button>
        </span>
      </div>

      ${ex.notes ? `<p class="student-exercise__notes"><span class="student-exercise__notes-label">Obs.:</span> ${escapeHtml(ex.notes)}</p>` : ''}

      ${isEditing ? renderEditPanel(ex) : ''}
      ${isSwapping ? renderSwapPanel(ex) : ''}
      ${isRemoving ? renderRemovePanel(ex) : ''}

      <div class="student-exercise__log">
        <div class="student-sets" role="group" aria-label="Séries feitas — ${escapeHtml(ex.name)}">
          <span class="mini-field__label">Marque as séries que você fez</span>
          <div class="student-sets__pills">${setButtons}</div>
        </div>
        <label class="mini-field student-load">
          <span class="mini-field__label">Carga usada (opcional)</span>
          <input class="input" type="text" maxlength="40" autocomplete="off"
                 data-load-for="${ex.id}" value="${escapeHtml(mark.load)}"
                 placeholder="${escapeHtml(loadPlaceholder)}">
        </label>
      </div>
    </li>
  `;
}

function renderSessionPanel() {
  const panel = document.getElementById('session-panel');
  if (!panel) return;

  // Mantém as abas sincronizadas com a sessão selecionada.
  document.querySelectorAll('.student-tab').forEach((tab) => {
    const active = Number(tab.dataset.sessionId) === selectedSessionId;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  });

  const session = currentSession();
  if (!session) {
    panel.innerHTML = '';
    return;
  }

  panel.setAttribute('aria-labelledby', `tab-${session.id}`);

  const body = session.exercises.length
    ? `<ol class="student-exercise-list">
        ${session.exercises.map((ex) => renderStudentExercise(session, ex)).join('')}
      </ol>`
    : `
      <div class="empty-state student-workout__building">
        <div class="empty-state__icon" aria-hidden="true">${ICONS.dumbbell}</div>
        <h3 class="empty-state__title">Nenhum exercício nesta sessão ainda</h3>
        <p class="empty-state__text">Use o botão abaixo para adicionar o primeiro exercício ou gere um treino novo.</p>
      </div>
    `;

  panel.innerHTML = `
    ${session.notes ? `<p class="student-session__notes">${escapeHtml(session.notes)}</p>` : ''}
    ${body}
    ${renderAddExercise(session)}
  `;
}

/* ---------- Interações do treino ---------- */

function selectSession(sessionId) {
  if (!workout || !workout.sessions.some((s) => s.id === sessionId)) return;
  if (sessionId === selectedSessionId) return;
  selectedSessionId = sessionId;
  adjust = null;
  adjustError = '';
  alternatives = null;
  alternativesFor = null;
  alternativesError = '';
  renderSessionPanel();
  clearRegisterError();
  updateSummary();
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

  // Atualiza o contador do exercício sem re-renderizar (preserva o foco).
  const exercise = currentSession()?.exercises.find((e) => e.id === exerciseId);
  const counter = document.querySelector(`[data-count-for="${exerciseId}"]`);
  if (exercise && counter) {
    const n = mark.sets.size;
    counter.textContent = `${n}/${exercise.sets} ${exercise.sets === 1 ? 'série' : 'séries'}`;
    counter.classList.toggle('is-complete', n === exercise.sets && n > 0);
  }

  clearRegisterError();
  updateSummary();
}

function updateSummary() {
  const summary = document.getElementById('execution-summary');
  const session = currentSession();
  if (!summary || !session) return;

  if (session.exercises.length === 0) {
    summary.textContent = '';
    return;
  }
  const done = session.exercises.filter(
    (ex) => getMark(session.id, ex.id).sets.size > 0
  ).length;
  if (done === 0) {
    summary.textContent = 'Marque pelo menos uma série para registrar.';
  } else {
    const total = session.exercises.length;
    summary.textContent = `${done} de ${total} ${total === 1 ? 'exercício marcado' : 'exercícios marcados'}`;
  }
}

function clearRegisterError() {
  const el = document.getElementById('execution-error');
  if (el) el.textContent = '';
}

function showRegisterError(message) {
  const el = document.getElementById('execution-error');
  if (el) el.textContent = message;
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

async function onRegisterSubmit() {
  if (isSubmitting || !workout || !student) return;
  const session = currentSession();
  if (!session) return;

  if (student.status !== 'ativo') {
    showRegisterError('Sua área está indisponível no momento.');
    return;
  }
  if (session.exercises.length === 0) {
    showRegisterError('Esta sessão ainda não tem exercícios para registrar.');
    return;
  }

  const exercises = [];
  for (const ex of session.exercises) {
    const mark = getMark(session.id, ex.id);
    if (mark.sets.size === 0) continue;

    const load = mark.load.trim();
    if (load.length > 40) {
      showRegisterError(`A carga usada em "${ex.name}" é muito longa (máx. 40).`);
      return;
    }
    exercises.push({
      exercise_id: ex.id,
      sets_done: mark.sets.size,
      load_used: load || null
    });
  }

  if (exercises.length === 0) {
    showRegisterError('Marque pelo menos uma série feita para registrar o treino.');
    document.querySelector('.set-pill')?.focus();
    return;
  }

  const comment = commentDraft.trim();
  if (comment.length > 1000) {
    showRegisterError('Comentário é muito longo (máx. 1000).');
    return;
  }

  clearRegisterError();
  isSubmitting = true;
  const submitBtn = document.getElementById('execution-submit');
  const submitHtml = submitBtn ? submitBtn.innerHTML : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Registrando…';
  }

  let succeeded = false;
  let commentFailed = false;
  try {
    // O servidor descobre o treino ativo pelo aluno (sessão ou token);
    // o cliente só manda a sessão e os exercícios marcados.
    const log = await saveExecution({
      session_id: session.id,
      exercises
    });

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
        // O treino já foi registrado; só o comentário falhou. Guarda o
        // texto como rascunho no card do histórico para o aluno reenviar.
        commentFailed = true;
        replyDrafts.set(log.id, comment);
        console.error('[student-view] Falha ao enviar comentário:', fbErr);
        toast({
          message: 'Treino registrado, mas o comentário não foi enviado. Tente de novo pelo histórico.',
          type: 'warning'
        });
      }
    }

    logs.unshift(log);

    // Limpa as marcações só da sessão registrada; outras abas mantêm.
    for (const ex of session.exercises) delete marks[markKey(session.id, ex.id)];
    commentDraft = '';
    const commentEl = document.getElementById('execution-comment');
    if (commentEl) commentEl.value = '';

    renderSessionPanel();
    updateSummary();
    renderHistory();
    succeeded = true;

    if (!comment) {
      toast({ message: 'Treino registrado!', type: 'success' });
    } else if (!commentFailed) {
      toast({ message: 'Treino registrado e comentário enviado!', type: 'success' });
    }
  } catch (err) {
    console.error('[student-view] Falha ao registrar treino:', err);
    if (handleStudentApiError(err)) return;
    showRegisterError(err?.message || 'Não foi possível registrar o treino. Tente novamente.');
    toast({ message: err?.message || 'Não foi possível registrar o treino.', type: 'error' });
  } finally {
    isSubmitting = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = submitHtml;
    }
    if (succeeded && submitBtn) submitBtn.focus();
  }
}

/* ---------- Carregar alternativas / biblioteca de exercícios ---------- */

async function ensureOptions() {
  if (options || optionsLoading) return;
  optionsLoading = true;
  optionsError = '';
  renderSessionPanel();
  try {
    const res = await fetchExerciseOptions();
    options = Array.isArray(res?.exercises) ? res.exercises : [];
  } catch (err) {
    console.error('[student-view] Falha ao carregar exercícios:', err);
    if (handleStudentApiError(err)) {
      optionsLoading = false;
      return;
    }
    options = null;
    optionsError = err?.message || 'Não foi possível carregar os exercícios compatíveis.';
  } finally {
    optionsLoading = false;
  }
  if (adjust && adjust.type === 'add') renderSessionPanel();
}

async function loadAlternatives(exerciseId) {
  alternativesFor = exerciseId;
  alternatives = null;
  alternativesError = '';
  renderSessionPanel();
  try {
    const res = await fetchAlternatives(exerciseId);
    if (adjust && adjust.type === 'swap' && adjust.exerciseId === exerciseId) {
      alternatives = Array.isArray(res?.alternatives) ? res.alternatives : [];
    }
  } catch (err) {
    console.error('[student-view] Falha ao carregar alternativas:', err);
    if (handleStudentApiError(err)) return;
    if (adjust && adjust.type === 'swap' && adjust.exerciseId === exerciseId) {
      alternatives = [];
      alternativesError = err?.message || 'Não foi possível carregar alternativas compatíveis.';
    }
  }
  if (adjust && adjust.type === 'swap' && adjust.exerciseId === exerciseId) {
    renderSessionPanel();
  }
}

/* ---------- Histórico de registros + conversa ---------- */

function renderBubble(fb) {
  const isStaff = fb.author_role !== 'aluno';
  const who = isStaff ? 'Admin' : 'Você';
  return `
    <div class="feedback-msg feedback-msg--${isStaff ? 'personal' : 'aluno'}">
      <div class="feedback-msg__meta">${who} · ${formatShort(fb.created_at)}</div>
      <p class="feedback-msg__text">${escapeHtml(fb.message)}</p>
    </div>
  `;
}

function renderLogCard(log) {
  const draft = replyDrafts.get(log.id) || '';

  const exercises = log.exercises.length
    ? `<ul class="student-log__exercises">
        ${log.exercises.map((ex) => `
          <li class="student-log__exercise">
            <span class="student-log__exercise-name">${escapeHtml(ex.exercise_name)}</span>
            <span class="student-log__exercise-meta text-mono text-xs text-muted">${ex.sets_done} ${ex.sets_done === 1 ? 'série' : 'séries'}${ex.load_used ? ` · ${escapeHtml(ex.load_used)}` : ''}</span>
          </li>`).join('')}
      </ul>`
    : '';

  const messages = log.feedback.length
    ? `<div class="feedback-thread" role="log" aria-label="Mensagens do treino">${log.feedback.map(renderBubble).join('')}</div>`
    : '';

  return `
    <article class="card student-log" data-log-id="${log.id}">
      <header class="student-log__head">
        <div>
          <h3 class="student-log__title">${escapeHtml(log.session_name || 'Sessão')}
            <span class="student-log__workout">· ${escapeHtml(log.workout_name || 'Treino excluído')}</span>
          </h3>
          <p class="student-log__date text-xs text-muted">Registrado em ${formatDateTime(log.performed_at)}</p>
        </div>
        <span class="badge badge--active">Registrado</span>
      </header>
      ${exercises}
      ${messages}
      <form class="student-log__form" data-log-form="${log.id}" novalidate>
        <label class="sr-only" for="log-comment-${log.id}">Adicionar comentário</label>
        <input class="input" id="log-comment-${log.id}" type="text" maxlength="1000" autocomplete="off"
               data-reply-input="${log.id}" placeholder="Adicionar comentário…" value="${escapeHtml(draft)}">
        <button class="btn btn--secondary btn--sm" type="submit">Enviar</button>
      </form>
      <p class="thread-error" data-reply-error="${log.id}" role="alert"></p>
    </article>
  `;
}

function renderHistory() {
  const host = document.getElementById('history-section');
  if (!host) return;

  // Sem treino ativo e sem histórico: não mostra um segundo card vazio.
  if (!workout && logs.length === 0) {
    host.innerHTML = '';
    host.classList.add('hidden');
    return;
  }
  host.classList.remove('hidden');

  const count = logs.length;
  host.innerHTML = `
    <div class="editor-sessions__head">
      <div>
        <h2 class="editor-section-title">Seus registros</h2>
        <p class="text-sm text-secondary">Treinos que você registrou e as conversas com o admin</p>
      </div>
      ${count ? `<span class="workout-section__count">${count} ${count === 1 ? 'registro' : 'registros'}</span>` : ''}
    </div>
    ${count
      ? `<div class="student-history__list">${logs.map(renderLogCard).join('')}</div>`
      : `
        <div class="card empty-state student-empty">
          <div class="empty-state__icon" aria-hidden="true">${ICONS.history}</div>
          <h3 class="empty-state__title">Você ainda não registrou nenhum treino</h3>
          <p class="empty-state__text">Quando você marcar as séries feitas e clicar em “Registrar treino”, o histórico aparece aqui.</p>
        </div>
      `}
  `;
}

async function onReplySubmit(form) {
  if (!student) return;
  const logId = Number(form.dataset.logForm);
  const log = logs.find((l) => l.id === logId);
  if (!log) return;

  const input = form.querySelector('[data-reply-input]');
  const button = form.querySelector('button[type="submit"]');
  const errorEl = document.querySelector(`[data-reply-error="${logId}"]`);
  if (!input || !button || button.disabled) return;

  const message = (replyDrafts.get(logId) ?? input.value ?? '').trim();
  if (!message) {
    if (errorEl) errorEl.textContent = 'Escreva um comentário antes de enviar.';
    input.focus();
    return;
  }
  if (message.length > 1000) {
    if (errorEl) errorEl.textContent = 'Comentário é muito longo (máx. 1000).';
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
    log.feedback.push(fb);
    log.awaiting_reply = true;
    log.last_activity_at = fb.created_at;
    replyDrafts.delete(logId);
    toast({ message: 'Comentário enviado!', type: 'success' });

    // Re-renderiza só o card afetado (outros rascunhos ficam intactos).
    const oldCard = form.closest('.student-log');
    if (oldCard) {
      oldCard.insertAdjacentHTML('afterend', renderLogCard(log));
      const newCard = oldCard.nextElementSibling;
      oldCard.remove();
      newCard?.querySelector('[data-reply-input]')?.focus();
    }
  } catch (err) {
    console.error('[student-view] Falha ao enviar comentário:', err);
    if (handleStudentApiError(err)) return;
    if (errorEl) errorEl.textContent = err?.message || 'Não foi possível enviar o comentário.';
    toast({ message: err?.message || 'Não foi possível enviar o comentário.', type: 'error' });
    button.disabled = false;
    button.textContent = label;
    input.focus();
  }
}

/* ---------- Delegação de eventos no #student-root ---------- */

function onRootClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn || btn.disabled) return;
  const action = btn.dataset.action;

  if (action === 'toggle-set') {
    toggleSet(btn);
  } else if (action === 'select-session') {
    selectSession(Number(btn.dataset.sessionId));
  } else if (action === 'auth-tab') {
    const tab = btn.dataset.tab === 'register' ? 'register' : 'login';
    if (tab !== authTab) {
      authTab = tab;
      renderAuth();
    }
  } else if (action === 'open-onboarding') {
    showOnboarding = true;
    onboardingError = '';
    onboardingBusy = false;
    adjust = null;
    renderAll();
  } else if (action === 'cancel-onboarding') {
    showOnboarding = false;
    onboardingError = '';
    renderAll();
  } else if (action === 'regenerate') {
    onRegenerateClick();
  } else if (action === 'edit-exercise') {
    const exerciseId = Number(btn.dataset.exerciseId);
    adjust = (adjust && adjust.type === 'edit' && adjust.exerciseId === exerciseId)
      ? null
      : { type: 'edit', exerciseId };
    adjustError = '';
    adjustBusy = false;
    alternatives = null;
    alternativesFor = null;
    alternativesError = '';
    renderSessionPanel();
  } else if (action === 'swap-exercise') {
    const exerciseId = Number(btn.dataset.exerciseId);
    const same = adjust && adjust.type === 'swap' && adjust.exerciseId === exerciseId;
    if (same) {
      adjust = null;
      adjustError = '';
      alternatives = null;
      alternativesFor = null;
      renderSessionPanel();
    } else {
      adjust = { type: 'swap', exerciseId };
      adjustError = '';
      adjustBusy = false;
      alternatives = null;
      alternativesFor = null;
      alternativesError = '';
      loadAlternatives(exerciseId);
    }
  } else if (action === 'retry-swap') {
    const exerciseId = Number(btn.dataset.exerciseId);
    adjustError = '';
    loadAlternatives(exerciseId);
  } else if (action === 'remove-exercise') {
    const exerciseId = Number(btn.dataset.exerciseId);
    adjust = (adjust && adjust.type === 'remove' && adjust.exerciseId === exerciseId)
      ? null
      : { type: 'remove', exerciseId };
    adjustError = '';
    adjustBusy = false;
    renderSessionPanel();
  } else if (action === 'confirm-remove') {
    onRemoveClick(Number(btn.dataset.exerciseId));
  } else if (action === 'use-alternative') {
    const exerciseId = Number(btn.dataset.exerciseId);
    const libraryKey = btn.dataset.libraryKey;
    if (libraryKey) onReplaceClick(exerciseId, libraryKey);
  } else if (action === 'cancel-adjust') {
    adjust = null;
    adjustError = '';
    adjustBusy = false;
    alternatives = null;
    alternativesFor = null;
    alternativesError = '';
    optionsError = '';
    renderSessionPanel();
  } else if (action === 'add-exercise') {
    const sessionId = Number(btn.dataset.sessionId);
    const same = adjust && adjust.type === 'add' && adjust.sessionId === sessionId;
    if (same && !optionsError) {
      adjust = null;
      renderSessionPanel();
      return;
    }
    adjust = { type: 'add', sessionId };
    adjustError = '';
    adjustBusy = false;
    optionsError = '';
    renderSessionPanel();
    ensureOptions();
  }
}

function onRootSubmit(e) {
  const form = e.target;
  if (form.id === 'student-login-form') {
    e.preventDefault();
    onStudentLoginSubmit(form);
  } else if (form.id === 'student-register-form') {
    e.preventDefault();
    onStudentRegisterSubmit(form);
  } else if (form.id === 'onboarding-form') {
    e.preventDefault();
    onOnboardingSubmit(form);
  } else if (form.id === 'execution-form') {
    e.preventDefault();
    onRegisterSubmit();
  } else if (form.matches && form.matches('form[data-adjust-form]')) {
    e.preventDefault();
    const kind = form.dataset.adjustForm;
    if (kind === 'edit') onUpdateExerciseSubmit(form);
    else if (kind === 'add') onAddExerciseSubmit(form);
  } else if (form.matches && form.matches('form[data-log-form]')) {
    e.preventDefault();
    onReplySubmit(form);
  }
}

function onRootChange(e) {
  const t = e.target;
  if (!t || !t.matches) return;
  if (t.name === 'location' && t.form && t.form.id === 'onboarding-form') {
    syncEquipmentAvailability(t.form);
  }
}

function onRootInput(e) {
  const t = e.target;
  if (!t || !t.matches) return;

  if (t.closest && t.closest('#student-login-form, #student-register-form')) {
    setAuthError('');
    return;
  }
  if (t.closest && t.closest('#onboarding-form')) {
    if (onboardingError) {
      onboardingError = '';
      const errEl = document.getElementById('onboarding-error');
      if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
    }
    return;
  }
  if (t.closest && t.closest('form[data-adjust-form]')) {
    if (adjustError) {
      adjustError = '';
      const errEl = t.closest('form[data-adjust-form]').querySelector('[data-adjust-error]');
      if (errEl) errEl.textContent = '';
    }
    return;
  }

  if (t.id === 'execution-comment') {
    commentDraft = t.value;
    if (document.getElementById('execution-error')?.textContent) clearRegisterError();
    return;
  }

  if (t.matches('[data-load-for]')) {
    const exerciseId = Number(t.dataset.loadFor);
    if (selectedSessionId != null) getMark(selectedSessionId, exerciseId).load = t.value;
    if (document.getElementById('execution-error')?.textContent) clearRegisterError();
    return;
  }

  if (t.matches('[data-reply-input]')) {
    const logId = Number(t.dataset.replyInput);
    replyDrafts.set(logId, t.value);
    const errorEl = document.querySelector(`[data-reply-error="${logId}"]`);
    if (errorEl) errorEl.textContent = '';
  }
}

function onRootKeydown(e) {
  const tab = e.target.closest ? e.target.closest('.student-tab') : null;
  if (!tab) return;
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;

  const tabs = [...document.querySelectorAll('.student-tab')];
  if (!tabs.length) return;

  e.preventDefault();
  let idx = tabs.indexOf(tab);
  if (e.key === 'Home') idx = 0;
  else if (e.key === 'End') idx = tabs.length - 1;
  else {
    const step = e.key === 'ArrowRight' ? 1 : -1;
    idx = (idx + step + tabs.length) % tabs.length;
  }
  const next = tabs[idx];
  selectSession(Number(next.dataset.sessionId));
  next.focus();
}

/* ---------- Carregamento ---------- */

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

function renderInvalidLink() {
  refs.loading.classList.add('hidden');
  refs.root.classList.add('hidden');
  renderError({
    title: 'Link inválido ou expirado',
    message: 'Este link não está mais ativo. Peça um novo link ao admin do Grimório.'
  });
}

async function loadArea() {
  if (authMode === 'token' && !token) {
    renderInvalidLink();
    return;
  }

  refs.error.classList.add('hidden');
  refs.root.classList.add('hidden');
  refs.loading.classList.remove('hidden');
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
    renderError({
      title: 'Erro ao carregar',
      message: 'Não foi possível carregar sua área agora. Verifique sua conexão e tente novamente.',
      retry: loadArea
    });
  }
}

/* ---------- Init ---------- */

async function start() {
  token = readToken();
  authMode = token ? 'token' : 'session';
  syncChrome();

  if (authMode === 'token') {
    await loadArea();
    return;
  }

  // /aluno: se já existe sessão de aluno válida, abre a área direto.
  refs.loading.classList.remove('hidden');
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
  refs = {
    loading: document.getElementById('loading-state'),
    error: document.getElementById('error-state'),
    root: document.getElementById('student-root'),
    header: document.getElementById('student-header'),
    footer: document.getElementById('student-view-foot'),
    logoutBtn: document.getElementById('student-logout')
  };

  refs.root.addEventListener('click', onRootClick);
  refs.root.addEventListener('submit', onRootSubmit);
  refs.root.addEventListener('input', onRootInput);
  refs.root.addEventListener('change', onRootChange);
  refs.root.addEventListener('keydown', onRootKeydown);
  refs.logoutBtn?.addEventListener('click', onLogoutClick);

  start();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
