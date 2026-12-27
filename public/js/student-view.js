// ============================================================
// student-view.js — área pública do aluno (/aluno/:token)
// ------------------------------------------------------------
// O aluno entra por um link individual (token na URL) e enxerga
// SOMENTE o próprio acompanhamento:
//  - saudação + treino ativo (nome, objetivo, observações);
//  - abas de sessão (Treino A, B, C…) com os exercícios prescritos;
//  - em cada exercício: marca as séries feitas (1..N) e informa a
//    carga usada (opcional);
//  - comentário opcional para o personal ao registrar o treino;
//  - histórico de execuções com a thread aluno ⇄ personal e campo
//    para adicionar novos comentários em cada registro.
//
// Regras de acesso (token válido, aluno ativo, treino ativo) são
// reforçadas no servidor (student-area); o token nunca é exibido
// no conteúdo. Aluno inativo vê apenas o aviso de acompanhamento
// pausado; link inválido/substituído vê a mensagem de link expirado.
// ============================================================

import {
  getStudentArea,
  submitExecutionByToken,
  addFeedbackByToken,
  getStudentAuthMe,
  studentLogin,
  studentLogout,
  getMyStudentArea,
  submitMyExecution,
  addMyFeedback
} from './api.js';
import { toast } from './toast.js';

/* ---------- Estado ---------- */

// Dois modos de entrada:
//  - 'token'   → /aluno/:token (link individual enviado pelo personal);
//  - 'session' → /aluno (login com usuário + senha definidos pelo personal).
let authMode = 'token';
let loggedStudent = null;  // resposta de /student-auth/me no modo sessão
let token = '';
let student = null;
let workout = null;        // árvore do treino ativo (ou null)
let logs = [];             // execuções do aluno (mais recente primeiro)
let selectedSessionId = null;
let marks = {};            // "sessionId:exerciseId" -> { sets: Set<number>, load: string }
let commentDraft = '';
let isSubmitting = false;
const replyDrafts = new Map(); // execution_log_id -> texto digitado no histórico

/* ---------- Refs de DOM ---------- */

let refs = {};

/* ---------- Ícones inline ---------- */

const ICONS = {
  dumbbell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11"/><path d="M17.5 6.5v11"/><path d="M3 9v6"/><path d="M21 9v6"/><path d="M6.5 12h11"/></svg>`,
  warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  archive: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  history: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>`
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

/* ---------- Render ---------- */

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

/* ---------- Login do aluno (modo sessão em /aluno) ---------- */

function syncChrome() {
  const logged = authMode === 'session' && Boolean(loggedStudent);
  if (refs.logoutBtn) refs.logoutBtn.classList.toggle('hidden', !logged);
  if (refs.footer) {
    refs.footer.textContent = authMode === 'session'
      ? 'Acesso com o usuário e senha definidos pelo seu personal trainer.'
      : 'Este é um link individual e seguro. Não compartilhe com outras pessoas.';
  }
}

function renderLogin(notice = '') {
  refs.loading.classList.add('hidden');
  refs.error.classList.add('hidden');
  refs.header?.classList.add('hidden');
  refs.root.classList.remove('hidden');
  refs.root.innerHTML = `
    <section class="student-login" aria-labelledby="student-login-title">
      <div class="card auth-card student-login__card">
        <header class="auth-head">
          <p class="auth-eyebrow">Área do aluno</p>
          <h2 class="auth-title" id="student-login-title">Bem-vindo de volta</h2>
          <p class="auth-subtitle">Entre com o usuário e a senha que seu personal trainer te passou.</p>
        </header>

        <div class="auth-error" id="student-login-error" role="alert"${notice ? '' : ' hidden'}>${escapeHtml(notice)}</div>

        <form id="student-login-form" class="auth-form" novalidate>
          <div class="field">
            <label class="field__label" for="student-login-user">Usuário</label>
            <input class="input" id="student-login-user" name="login" type="text"
                   maxlength="30" autocomplete="username" autocapitalize="none"
                   spellcheck="false" required placeholder="Ex.: ana.souza">
          </div>
          <div class="field">
            <label class="field__label" for="student-login-pass">Senha</label>
            <input class="input" id="student-login-pass" name="password" type="password"
                   maxlength="100" autocomplete="current-password" required placeholder="Sua senha">
          </div>
          <button class="btn btn--primary auth-submit" type="submit" id="student-login-submit">Entrar</button>
        </form>

        <p class="student-login__hint">
          Esqueceu ou ainda não tem acesso? Fale com seu personal trainer.
        </p>
      </div>
    </section>
  `;
  refs.root.querySelector('#student-login-user')?.focus();
  syncChrome();
}

async function onStudentLoginSubmit(form) {
  const userInput = form.querySelector('#student-login-user');
  const passInput = form.querySelector('#student-login-pass');
  const errorEl = form.querySelector('#student-login-error');
  const submitBtn = form.querySelector('#student-login-submit');
  if (!userInput || !passInput || !submitBtn) return;

  const login = userInput.value.trim();
  const password = passInput.value;
  const showLoginError = (message) => {
    if (!errorEl) return;
    errorEl.textContent = message || '';
    errorEl.hidden = !message;
  };

  if (!login) {
    showLoginError('Informe seu usuário.');
    userInput.focus();
    return;
  }
  if (!password) {
    showLoginError('Informe sua senha.');
    passInput.focus();
    return;
  }

  showLoginError('');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Entrando…';

  try {
    loggedStudent = await studentLogin(login, password);
    passInput.value = '';
    await loadArea();
  } catch (err) {
    console.error('[student-view] Falha no login do aluno:', err);
    showLoginError(err?.message || 'Não foi possível entrar. Tente novamente.');
    submitBtn.disabled = false;
    submitBtn.textContent = 'Entrar';
    passInput.focus();
  }
}

async function onLogoutClick() {
  if (refs.logoutBtn?.disabled) return;
  if (refs.logoutBtn) refs.logoutBtn.disabled = true;
  try {
    await studentLogout();
    loggedStudent = null;
    student = null;
    workout = null;
    logs = [];
    selectedSessionId = null;
    marks = {};
    commentDraft = '';
    replyDrafts.clear();
    renderLogin();
  } catch (err) {
    console.error('[student-view] Falha ao sair:', err);
    toast({ message: 'Não foi possível sair. Tente novamente.', type: 'error' });
  } finally {
    if (refs.logoutBtn) refs.logoutBtn.disabled = false;
  }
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

function renderAll() {
  refs.header?.classList.remove('hidden');
  if (student.status !== 'ativo') {
    refs.root.innerHTML = `
      <div class="card empty-state student-empty">
        <div class="empty-state__icon" aria-hidden="true">${ICONS.archive}</div>
        <h2 class="empty-state__title">Acompanhamento pausado</h2>
        <p class="empty-state__text">
          Sua área está indisponível no momento. Fale com seu personal trainer para reativar o acompanhamento.
        </p>
      </div>
    `;
    refs.root.classList.remove('hidden');
    return;
  }

  const firstName = student.name.trim().split(/\s+/)[0] || student.name;
  const heroSubtitle = student.goal
    ? `Objetivo: ${escapeHtml(student.goal)} · seu treino ativo está aqui embaixo.`
    : 'Seu treino ativo está aqui embaixo.';

  refs.root.innerHTML = `
    <section class="student-hero">
      <div>
        <h2 class="student-hero__title">Olá, ${escapeHtml(firstName)}</h2>
        <p class="student-hero__subtitle">${heroSubtitle}</p>
      </div>
      <span class="badge badge--active">Aluno ativo</span>
    </section>

    <section id="workout-section" aria-label="Treino ativo"></section>
    <section id="history-section" class="student-history" aria-label="Seus registros"></section>
  `;

  renderWorkout();
  renderHistory();
  syncChrome();
  refs.root.classList.remove('hidden');
}

/* ---------- Treino ativo + sessões + exercícios ---------- */

function renderWorkout() {
  const host = document.getElementById('workout-section');
  if (!host) return;

  if (!workout) {
    host.innerHTML = `
      <div class="card empty-state student-empty">
        <div class="empty-state__icon" aria-hidden="true">${ICONS.dumbbell}</div>
        <h2 class="empty-state__title">Nenhum treino ativo no momento</h2>
        <p class="empty-state__text">
          Assim que seu personal ativar um treino, ele aparece aqui para você marcar as séries e registrar.
        </p>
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
        <span class="badge badge--active">Ativo</span>
      </div>
      ${workout.notes ? `<p class="student-workout__notes">${escapeHtml(workout.notes)}</p>` : ''}
      ${hasSessions ? `
        <div class="student-tabs" role="tablist" aria-label="Sessões do treino">
          ${workout.sessions.map(renderTab).join('')}
        </div>
        <form id="execution-form" novalidate>
          <div id="session-panel" class="student-session" role="tabpanel"></div>

          <div class="field student-comment">
            <label class="field__label" for="execution-comment">Comentário para seu personal (opcional)</label>
            <textarea class="textarea" id="execution-comment" maxlength="1000"
                      placeholder="Como foi o treino? Conte se sentiu dor, dificuldade ou se bateu recorde…">${escapeHtml(commentDraft)}</textarea>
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
          <p class="empty-state__text">Seu personal ainda está preparando as sessões. Assim que elas forem adicionadas, aparecem aqui.</p>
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

function renderStudentExercise(session, ex) {
  const mark = getMark(session.id, ex.id);
  const done = mark.sets.size;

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
      </div>

      ${ex.notes ? `<p class="student-exercise__notes"><span class="student-exercise__notes-label">Obs.:</span> ${escapeHtml(ex.notes)}</p>` : ''}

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
        <p class="empty-state__text">Seu personal ainda está montando os exercícios. Volte em breve.</p>
      </div>
    `;

  panel.innerHTML = `
    ${session.notes ? `<p class="student-session__notes">${escapeHtml(session.notes)}</p>` : ''}
    ${body}
  `;
}

/* ---------- Interações do treino ---------- */

function selectSession(sessionId) {
  if (!workout || !workout.sessions.some((s) => s.id === sessionId)) return;
  if (sessionId === selectedSessionId) return;
  selectedSessionId = sessionId;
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
  // No modo sessão o servidor descobre o treino ativo pelo aluno logado;
  // no modo link, pelo token. Em ambos o cliente só manda a sessão.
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
    if (authMode === 'session' && err?.status === 401) {
      renderLogin('Sua sessão expirou. Entre novamente.');
      return;
    }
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

/* ---------- Histórico de registros + conversa ---------- */

function renderBubble(fb) {
  const isPersonal = fb.author_role === 'personal';
  const who = isPersonal ? 'Seu personal' : 'Você';
  return `
    <div class="feedback-msg feedback-msg--${isPersonal ? 'personal' : 'aluno'}">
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
        <p class="text-sm text-secondary">Treinos que você registrou e as conversas com seu personal</p>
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
    toast({ message: 'Comentário enviado ao seu personal.', type: 'success' });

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
    if (authMode === 'session' && err?.status === 401) {
      renderLogin('Sua sessão expirou. Entre novamente.');
      return;
    }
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

  if (btn.dataset.action === 'toggle-set') {
    toggleSet(btn);
  } else if (btn.dataset.action === 'select-session') {
    selectSession(Number(btn.dataset.sessionId));
  }
}

function onRootSubmit(e) {
  const form = e.target;
  if (form.id === 'student-login-form') {
    e.preventDefault();
    onStudentLoginSubmit(form);
  } else if (form.id === 'execution-form') {
    e.preventDefault();
    onRegisterSubmit();
  } else if (form.matches && form.matches('form[data-log-form]')) {
    e.preventDefault();
    onReplySubmit(form);
  }
}

function onRootInput(e) {
  const t = e.target;
  if (!t || !t.matches) return;

  if (t.id === 'student-login-user' || t.id === 'student-login-pass') {
    const errEl = document.getElementById('student-login-error');
    if (errEl) {
      errEl.textContent = '';
      errEl.hidden = true;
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
    message: 'Este link não está mais ativo. Peça um novo link ao seu personal trainer.'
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

  // Limpa dados anteriores antes de buscar (não pisca conteúdo antigo).
  student = null;
  workout = null;
  logs = [];
  selectedSessionId = null;
  marks = {};
  commentDraft = '';
  replyDrafts.clear();

  try {
    const area = await fetchArea();
    if (!area || !area.student) {
      if (authMode === 'session') {
        loggedStudent = null;
        renderLogin('Entre novamente para continuar.');
        return;
      }
      renderInvalidLink();
      return;
    }

    student = area.student;
    loggedStudent = authMode === 'session' ? (loggedStudent || {}) : null;
    workout = area.active_workout || null;
    logs = Array.isArray(area.executions) ? area.executions : [];
    if (student.status === 'ativo' && workout?.sessions?.length) {
      selectedSessionId = workout.sessions[0].id;
    }

    refs.loading.classList.add('hidden');
    renderAll();
  } catch (err) {
    console.error('[student-view] Falha ao carregar área do aluno:', err);
    if (authMode === 'session' && err?.status === 401) {
      loggedStudent = null;
      renderLogin('Sua sessão expirou. Entre novamente.');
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
    renderLogin();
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
  refs.root.addEventListener('keydown', onRootKeydown);
  refs.logoutBtn?.addEventListener('click', onLogoutClick);

  start();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
