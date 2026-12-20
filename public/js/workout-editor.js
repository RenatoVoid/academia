// ============================================================
// workout-editor.js — controlador do editor /workouts/:id
// ------------------------------------------------------------
// Carrega o treino (workout → sessions → exercises) via mock-api
// e permite:
//  - editar nome/objetivo/observações do treino (form com salvar);
//  - accordions de sessão (Treino A, B, C…) com nome/observações
//    salvos automaticamente no change;
//  - exercícios inline (nome, séries, repetições, carga,
//    observações) com auto-save no change;
//  - adicionar exercício (form inline) e sessão (+ Nova sessão);
//  - reordenar sessões e exercícios com ↑ ↓;
//  - excluir exercício, sessão e treino (sempre com confirmação);
//  - duplicar, ativar (arquiva o ativo anterior com aviso) e arquivar.
//
// Listeners ficam no container #editor-root (delegação de eventos);
// nas mudanças estruturais só a região de sessões é re-renderizada,
// preservando o formulário de informações do treino.
// ============================================================

import {
  getWorkout,
  getStudent,
  getWorkouts,
  updateWorkout,
  duplicateWorkout,
  activateWorkout,
  archiveWorkout,
  deleteWorkout,
  createSession,
  updateSession,
  deleteSession,
  reorderSessions,
  createExercise,
  updateExercise,
  deleteExercise,
  reorderExercises
} from './mock-api.js';
import { openConfirm } from './confirm.js';
import { toast } from './toast.js';

// Mesma chave usada em workouts.js: ao voltar para a lista, o aluno
// do treino continua selecionado.
const STORAGE_KEY = 'personalapp.workouts.selectedStudentId';

/* ---------- Estado ---------- */

let workoutId = null;
let workout = null;            // árvore completa: sessions[].exercises[]
let student = null;            // aluno dono do treino
let openSessions = new Set();  // ids das sessões expandidas
let addingForSession = null;   // id da sessão com o form de exercício aberto
let busy = false;              // evita ações estruturais simultâneas

/* ---------- Refs de DOM ---------- */

let refs = {};

/* ---------- Helpers ---------- */

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPE_MAP[c]);

const STATUS_META = {
  ativo: { label: 'Ativo', cls: 'badge--active' },
  rascunho: { label: 'Rascunho', cls: 'badge--draft' },
  arquivado: { label: 'Arquivado', cls: 'badge--inactive' }
};

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

const inputValue = (v) => (v == null ? '' : String(v));

function findSession(sessionId) {
  return workout?.sessions.find((s) => s.id === sessionId) || null;
}

function findExercise(session, exerciseId) {
  return session?.exercises.find((e) => e.id === exerciseId) || null;
}

function rememberStudent(id) {
  try {
    sessionStorage.setItem(STORAGE_KEY, String(id));
  } catch {
    // sessionStorage pode estar bloqueado; o link de volta ainda leva ?student=
  }
}

// Atualiza updated_at local + topo da página (título, badge, ações e data).
function touchWorkout() {
  workout.updated_at = new Date().toISOString();
  renderTop();
}

/* ---------- Ícones inline ---------- */

const ICONS = {
  chevron: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`,
  up: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>`,
  down: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="M19 12l-7 7-7-7"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  play: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"/></svg>`,
  archive: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
  printer: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
  dumbbell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11"/><path d="M17.5 6.5v11"/><path d="M3 9v6"/><path d="M21 9v6"/><path d="M6.5 12h11"/></svg>`,
  warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
};

/* ---------- Topo do editor (título, aluno, status e ações) ---------- */

function renderTop() {
  const meta = STATUS_META[workout.status] || STATUS_META.rascunho;
  const studentName = student ? escapeHtml(student.name) : 'Aluno não encontrado';
  const studentBadge = student && student.status === 'inativo'
    ? ' <span class="badge badge--inactive">Aluno inativo</span>'
    : '';

  const activateBtn = workout.status !== 'ativo'
    ? `<button class="btn btn--accent btn--sm" type="button" data-action="activate" title="Ativar treino">${ICONS.play} Ativar</button>`
    : '';

  const archiveBtn = workout.status === 'ativo'
    ? `<button class="btn btn--ghost btn--sm" type="button" data-action="archive" title="Arquivar treino">${ICONS.archive} Arquivar</button>`
    : '';

  refs.top.innerHTML = `
    <div class="editor-head">
      <div class="editor-head__info">
        <div class="editor-head__title-row">
          <h1 class="content__title">${escapeHtml(workout.name)}</h1>
          <span class="badge ${meta.cls}">${meta.label}</span>
        </div>
        <p class="content__subtitle">
          Aluno: <strong class="font-medium">${studentName}</strong>${studentBadge}
          · atualizado em ${formatDate(workout.updated_at)}
        </p>
      </div>
      <div class="editor-head__actions">
        <button class="btn btn--ghost btn--sm" type="button" data-action="duplicate" title="Duplicar como rascunho">${ICONS.copy} Duplicar</button>
        ${activateBtn}
        ${archiveBtn}
        <a class="btn btn--ghost btn--sm" href="/workouts/${workout.id}/ficha" target="_blank" rel="noopener" title="Abrir ficha imprimível (imprimir ou salvar PDF)" aria-label="Abrir ficha imprimível do treino">${ICONS.printer} Imprimir</a>
        <button class="icon-btn icon-btn--danger" type="button" data-action="delete" title="Excluir treino" aria-label="Excluir treino">${ICONS.trash}</button>
      </div>
    </div>
  `;

  document.title = `${workout.name} — Grimório`;
}

/* ---------- Formulário de informações do treino ---------- */

function mountMetaForm() {
  refs.meta.innerHTML = `
    <div class="card__header">
      <div>
        <h2 class="card__title">Informações do treino</h2>
        <p class="card__subtitle">Nome, objetivo e observações gerais</p>
      </div>
      <span class="editor-meta__state text-xs" id="meta-state">Tudo salvo</span>
    </div>
    <form id="meta-form" novalidate>
      <div class="form-row">
        <div class="field">
          <label class="field__label" for="meta-name">Nome do treino *</label>
          <input class="input" id="meta-name" name="name" type="text" maxlength="120" required autocomplete="off">
          <div class="field__error" data-error="name"></div>
        </div>
        <div class="field">
          <label class="field__label" for="meta-goal">Objetivo</label>
          <input class="input" id="meta-goal" name="goal" type="text" maxlength="120" autocomplete="off"
                 placeholder="Ex.: Hipertrofia, emagrecimento…">
        </div>
      </div>
      <div class="field">
        <label class="field__label" for="meta-notes">Observações</label>
        <textarea class="textarea" id="meta-notes" name="notes" maxlength="1000"
                  placeholder="Orientações gerais, restrições, periodicidade…"></textarea>
      </div>
      <div class="editor-meta__footer">
        <button class="btn btn--primary btn--sm" type="submit" id="meta-save">Salvar informações</button>
      </div>
    </form>
  `;
}

// Preenche o form com o que está salvo no modelo local e limpa erros.
function fillMetaForm() {
  const form = refs.meta.querySelector('#meta-form');
  if (!form) return;
  form.querySelector('#meta-name').value = workout.name || '';
  form.querySelector('#meta-goal').value = workout.goal || '';
  form.querySelector('#meta-notes').value = workout.notes || '';
  form.querySelector('#meta-name').classList.remove('is-error');
  form.querySelector('[data-error="name"]').textContent = '';
  const saveBtn = form.querySelector('#meta-save');
  saveBtn.disabled = false;
  saveBtn.textContent = 'Salvar informações';
  updateMetaDirty();
}

function updateMetaDirty() {
  const form = refs.meta.querySelector('#meta-form');
  const state = refs.meta.querySelector('#meta-state');
  if (!form || !state || !workout) return;

  const dirty =
    form.querySelector('#meta-name').value.trim() !== (workout.name || '') ||
    form.querySelector('#meta-goal').value.trim() !== (workout.goal || '') ||
    form.querySelector('#meta-notes').value.trim() !== (workout.notes || '');

  state.textContent = dirty ? 'Alterações não salvas' : 'Tudo salvo';
  state.classList.toggle('editor-meta__state--dirty', dirty);
}

/* ---------- Montagem do editor ---------- */

function mountEditor() {
  refs.root.innerHTML = `
    <div id="editor-top"></div>
    <section class="card editor-meta" aria-label="Informações do treino"></section>
    <div id="sessions-root"></div>
  `;
  refs.top = refs.root.querySelector('#editor-top');
  refs.meta = refs.root.querySelector('.editor-meta');
  refs.sessions = refs.root.querySelector('#sessions-root');

  mountMetaForm();
  fillMetaForm();
  renderTop();
  renderSessions();
  refs.root.classList.remove('hidden');
}

/* ---------- Sessões e exercícios ---------- */

const countLabel = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

function renderSessions() {
  if (!workout.sessions.length) {
    refs.sessions.innerHTML = `
      <div class="empty-state editor-sessions-empty">
        <div class="empty-state__icon" aria-hidden="true">${ICONS.dumbbell}</div>
        <h2 class="empty-state__title">Nenhuma sessão neste treino</h2>
        <p class="empty-state__text">
          Adicione uma sessão (Treino A, B, C…) para começar a montar os exercícios.
        </p>
        <button class="btn btn--primary btn--sm" type="button" data-action="add-session">
          ${ICONS.plus} Nova sessão
        </button>
      </div>
    `;
    return;
  }

  const sessionCount = workout.sessions.length;
  const exerciseCount = workout.sessions.reduce((sum, s) => sum + s.exercises.length, 0);

  refs.sessions.innerHTML = `
    <div class="editor-sessions__head">
      <div>
        <h2 class="editor-section-title">Sessões e exercícios</h2>
        <p class="text-xs text-muted">
          ${countLabel(sessionCount, 'sessão', 'sessões')} ·
          ${countLabel(exerciseCount, 'exercício', 'exercícios')} ·
          as edições são salvas automaticamente
        </p>
      </div>
      <button class="btn btn--secondary btn--sm" type="button" data-action="add-session">
        ${ICONS.plus} Nova sessão
      </button>
    </div>
    <div class="session-list">
      ${workout.sessions.map((s, i) => renderSession(s, i)).join('')}
    </div>
  `;
}

function renderSession(session, index) {
  const isOpen = openSessions.has(session.id);
  const total = workout.sessions.length;
  const count = session.exercises.length;
  const bodyId = `session-body-${session.id}`;

  const exercisesHtml = count
    ? session.exercises.map((ex, i) => renderExercise(session, ex, i)).join('')
    : '<p class="session-card__empty text-sm text-muted">Nenhum exercício nesta sessão ainda.</p>';

  const addArea = addingForSession === session.id
    ? renderExerciseForm(session)
    : `
      <button class="btn btn--secondary btn--sm session-card__add" type="button"
              data-action="open-add-exercise" data-session-id="${session.id}">
        ${ICONS.plus} Adicionar exercício
      </button>
    `;

  return `
    <section class="session-card card${isOpen ? ' is-open' : ''}" data-session-id="${session.id}">
      <div class="session-card__head">
        <button class="session-card__toggle" type="button"
                data-action="toggle-session" data-session-id="${session.id}"
                aria-expanded="${isOpen}" aria-controls="${bodyId}">
          ${ICONS.chevron}
          <span class="session-card__index" aria-hidden="true">${index + 1}</span>
          <span class="session-card__name">${escapeHtml(session.name)}</span>
          <span class="session-card__meta">${countLabel(count, 'exercício', 'exercícios')}</span>
        </button>
        <div class="session-card__actions">
          <button class="icon-btn" type="button" data-action="move-session-up" data-session-id="${session.id}"
                  title="Mover sessão para cima" aria-label="Mover sessão ${escapeHtml(session.name)} para cima"${index === 0 ? ' disabled' : ''}>${ICONS.up}</button>
          <button class="icon-btn" type="button" data-action="move-session-down" data-session-id="${session.id}"
                  title="Mover sessão para baixo" aria-label="Mover sessão ${escapeHtml(session.name)} para baixo"${index === total - 1 ? ' disabled' : ''}>${ICONS.down}</button>
          <button class="icon-btn icon-btn--danger" type="button" data-action="delete-session" data-session-id="${session.id}"
                  title="Excluir sessão" aria-label="Excluir sessão ${escapeHtml(session.name)}">${ICONS.trash}</button>
        </div>
      </div>

      <div class="session-card__body" id="${bodyId}"${isOpen ? '' : ' hidden'}>
        <div class="session-card__fields">
          <div class="field">
            <label class="field__label" for="session-name-${session.id}">Nome da sessão</label>
            <input class="input" id="session-name-${session.id}" type="text" maxlength="80"
                   autocomplete="off" data-session-field="name"
                   value="${escapeHtml(session.name)}">
          </div>
          <div class="field">
            <label class="field__label" for="session-notes-${session.id}">Observações da sessão</label>
            <input class="input" id="session-notes-${session.id}" type="text" maxlength="500"
                   autocomplete="off" data-session-field="notes"
                   placeholder="Ex.: aquecimento 10 min, foco em posterior…"
                   value="${escapeHtml(inputValue(session.notes))}">
          </div>
        </div>
        <div class="session-card__error field__error" role="alert"></div>

        <div class="exercise-list">${exercisesHtml}</div>

        ${addArea}
      </div>
    </section>
  `;
}

function renderExercise(session, ex, exIndex) {
  const total = session.exercises.length;
  const num = String(exIndex + 1).padStart(2, '0');
  const nameEsc = escapeHtml(ex.name);

  return `
    <article class="exercise-item" data-session-id="${session.id}" data-exercise-id="${ex.id}">
      <div class="exercise-item__head">
        <span class="exercise-item__num text-mono" aria-hidden="true">${num}</span>
        <div class="exercise-item__name-field">
          <label class="sr-only" for="ex-name-${ex.id}">Nome do exercício ${exIndex + 1}</label>
          <input class="input" id="ex-name-${ex.id}" type="text" maxlength="120"
                 autocomplete="off" data-exercise-field="name"
                 value="${nameEsc}" placeholder="Nome do exercício">
        </div>
        <div class="exercise-item__tools">
          <button class="icon-btn" type="button" data-action="move-exercise-up"
                  data-session-id="${session.id}" data-exercise-id="${ex.id}"
                  title="Mover exercício para cima" aria-label="Mover ${nameEsc} para cima"${exIndex === 0 ? ' disabled' : ''}>${ICONS.up}</button>
          <button class="icon-btn" type="button" data-action="move-exercise-down"
                  data-session-id="${session.id}" data-exercise-id="${ex.id}"
                  title="Mover exercício para baixo" aria-label="Mover ${nameEsc} para baixo"${exIndex === total - 1 ? ' disabled' : ''}>${ICONS.down}</button>
          <button class="icon-btn icon-btn--danger" type="button" data-action="delete-exercise"
                  data-session-id="${session.id}" data-exercise-id="${ex.id}"
                  title="Excluir exercício" aria-label="Excluir ${nameEsc}">${ICONS.trash}</button>
        </div>
      </div>

      <div class="exercise-item__fields">
        <label class="mini-field mini-field--sets">
          <span class="mini-field__label">Séries</span>
          <input class="input" type="number" min="1" max="20" step="1" inputmode="numeric"
                 data-exercise-field="sets" value="${escapeHtml(inputValue(ex.sets))}">
        </label>
        <label class="mini-field mini-field--reps">
          <span class="mini-field__label">Repetições</span>
          <input class="input" type="text" maxlength="40" data-exercise-field="reps"
                 value="${escapeHtml(inputValue(ex.reps))}" placeholder="8–12">
        </label>
        <label class="mini-field mini-field--load">
          <span class="mini-field__label">Carga</span>
          <input class="input" type="text" maxlength="40" data-exercise-field="load"
                 value="${escapeHtml(inputValue(ex.load))}" placeholder="20 kg">
        </label>
        <label class="mini-field mini-field--notes">
          <span class="mini-field__label">Observações</span>
          <input class="input" type="text" maxlength="500" data-exercise-field="notes"
                 value="${escapeHtml(inputValue(ex.notes))}" placeholder="Ex.: cadência controlada">
        </label>
      </div>
      <div class="exercise-item__error field__error" role="alert"></div>
    </article>
  `;
}

function renderExerciseForm(session) {
  const sid = session.id;
  return `
    <form class="exercise-form" data-session-id="${sid}" novalidate>
      <h3 class="exercise-form__title">Novo exercício em ${escapeHtml(session.name)}</h3>

      <div class="field">
        <label class="field__label" for="new-ex-name-${sid}">Nome do exercício *</label>
        <input class="input" id="new-ex-name-${sid}" name="name" type="text" maxlength="120"
               autocomplete="off" placeholder="Ex.: Supino reto com barra">
        <div class="field__error" data-error="name"></div>
      </div>

      <div class="exercise-form__row">
        <div class="field">
          <label class="field__label" for="new-ex-sets-${sid}">Séries *</label>
          <input class="input" id="new-ex-sets-${sid}" name="sets" type="number" min="1" max="20"
                 step="1" inputmode="numeric" value="3">
          <div class="field__error" data-error="sets"></div>
        </div>
        <div class="field">
          <label class="field__label" for="new-ex-reps-${sid}">Repetições *</label>
          <input class="input" id="new-ex-reps-${sid}" name="reps" type="text" maxlength="40"
                 autocomplete="off" placeholder="8–12">
          <div class="field__error" data-error="reps"></div>
        </div>
        <div class="field">
          <label class="field__label" for="new-ex-load-${sid}">Carga</label>
          <input class="input" id="new-ex-load-${sid}" name="load" type="text" maxlength="40"
                 autocomplete="off" placeholder="20 kg">
          <div class="field__error" data-error="load"></div>
        </div>
      </div>

      <div class="field">
        <label class="field__label" for="new-ex-notes-${sid}">Observações</label>
        <input class="input" id="new-ex-notes-${sid}" name="notes" type="text" maxlength="500"
               autocomplete="off" placeholder="Ex.: cadência controlada, pausa no pico…">
        <div class="field__error" data-error="notes"></div>
      </div>

      <div class="exercise-form__actions">
        <button class="btn btn--secondary btn--sm" type="button"
                data-action="cancel-add-exercise" data-session-id="${sid}">Cancelar</button>
        <button class="btn btn--primary btn--sm" type="submit">${ICONS.plus} Adicionar</button>
      </div>
    </form>
  `;
}

/* ---------- Salvar informações do treino ---------- */

async function onMetaSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const nameEl = form.querySelector('#meta-name');
  const goalEl = form.querySelector('#meta-goal');
  const notesEl = form.querySelector('#meta-notes');
  const errEl = form.querySelector('[data-error="name"]');
  const saveBtn = form.querySelector('#meta-save');

  const data = {
    name: nameEl.value.trim(),
    goal: goalEl.value.trim(),
    notes: notesEl.value.trim()
  };

  let error = '';
  if (!data.name) error = 'Informe o nome do treino.';
  else if (data.name.length < 2) error = 'Nome muito curto.';
  else if (data.name.length > 120) error = 'Nome muito longo (máx. 120).';

  errEl.textContent = error;
  nameEl.classList.toggle('is-error', !!error);
  if (error) {
    nameEl.focus();
    return;
  }

  saveBtn.disabled = true;
  saveBtn.textContent = 'Salvando…';

  try {
    const updated = await updateWorkout(workout.id, data);
    workout.name = updated.name;
    workout.goal = updated.goal;
    workout.notes = updated.notes;
    workout.updated_at = updated.updated_at;
    fillMetaForm(); // normaliza os valores (trim), limpa erro e volta o botão
    renderTop();
    toast({ message: 'Informações salvas.', type: 'success' });
  } catch (err) {
    console.error('[workout-editor] Falha ao salvar informações:', err);
    saveBtn.disabled = false;
    saveBtn.textContent = 'Salvar informações';
    errEl.textContent = err.message || 'Erro ao salvar informações.';
    nameEl.classList.add('is-error');
    toast({ message: err.message || 'Erro ao salvar informações.', type: 'error' });
  }
}

/* ---------- Adicionar exercício (form inline) ---------- */

function validateNewExercise(data) {
  const errors = {};

  if (!data.name) errors.name = 'Informe o nome do exercício.';
  else if (data.name.length > 120) errors.name = 'Nome muito longo (máx. 120).';

  const sets = Number(data.sets);
  if (data.sets === '' || !Number.isInteger(sets) || sets < 1 || sets > 20) {
    errors.sets = 'Número inteiro de 1 a 20.';
  }

  if (!data.reps) errors.reps = 'Informe as repetições.';
  else if (data.reps.length > 40) errors.reps = 'Máximo de 40 caracteres.';

  if (data.load.length > 40) errors.load = 'Máximo de 40 caracteres.';

  if (data.notes.length > 500) errors.notes = 'Máximo de 500 caracteres.';

  return errors;
}

function displayFormErrors(form, errors) {
  form.querySelectorAll('.field__error').forEach((el) => (el.textContent = ''));
  form.querySelectorAll('.is-error').forEach((el) => el.classList.remove('is-error'));

  for (const [field, msg] of Object.entries(errors)) {
    const errEl = form.querySelector(`[data-error="${field}"]`);
    if (errEl) errEl.textContent = msg;
    const input = form.querySelector(`[name="${field}"]`);
    if (input) input.classList.add('is-error');
  }

  const first = form.querySelector('.is-error');
  if (first) first.focus();
}

async function onSubmitAddExercise(form) {
  if (busy) return;

  const fd = new FormData(form);
  const data = {
    name: String(fd.get('name') || '').trim(),
    sets: String(fd.get('sets') || '').trim(),
    reps: String(fd.get('reps') || '').trim(),
    load: String(fd.get('load') || '').trim(),
    notes: String(fd.get('notes') || '').trim()
  };

  const errors = validateNewExercise(data);
  displayFormErrors(form, errors);
  if (Object.keys(errors).length > 0) return;

  const sessionId = Number(form.dataset.sessionId);
  const session = findSession(sessionId);
  if (!session) return;

  const submitBtn = form.querySelector('button[type="submit"]');
  busy = true;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Adicionando…';

  try {
    const created = await createExercise({
      session_id: sessionId,
      name: data.name,
      sets: Number(data.sets),
      reps: data.reps,
      load: data.load,
      notes: data.notes
    });
    session.exercises.push(created);
    addingForSession = null;
    touchWorkout();
    renderSessions();
    toast({ message: 'Exercício adicionado.', type: 'success' });
  } catch (err) {
    console.error('[workout-editor] Falha ao adicionar exercício:', err);
    submitBtn.disabled = false;
    submitBtn.textContent = 'Adicionar';
    toast({ message: err.message || 'Erro ao adicionar exercício.', type: 'error' });
  } finally {
    busy = false;
  }
}

/* ---------- Auto-save: exercícios inline ---------- */

async function onExerciseFieldChange(input) {
  const item = input.closest('.exercise-item');
  if (!item) return;

  const session = findSession(Number(item.dataset.sessionId));
  const ex = findExercise(session, Number(item.dataset.exerciseId));
  if (!session || !ex) return;

  const field = input.dataset.exerciseField; // name|sets|reps|load|notes
  const raw = input.value;
  const errEl = item.querySelector('.exercise-item__error');
  errEl.textContent = '';
  input.classList.remove('is-error');

  let value;
  if (field === 'sets') {
    value = raw.trim() === '' ? NaN : Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > 20) {
      errEl.textContent = 'Séries deve ser um número inteiro de 1 a 20.';
      input.classList.add('is-error');
      input.value = inputValue(ex.sets);
      return;
    }
  } else if (field === 'name') {
    value = raw.trim();
    if (!value) {
      errEl.textContent = 'Nome do exercício é obrigatório.';
      input.classList.add('is-error');
      input.value = inputValue(ex.name);
      return;
    }
  } else {
    value = raw.trim();
  }

  const previous = ex[field];

  // Sem mudança real: só normaliza o texto (trim) sem chamar a API.
  if (inputValue(value) === inputValue(previous)) {
    input.value = inputValue(value);
    return;
  }

  try {
    const updated = await updateExercise(ex.id, { [field]: value });
    Object.assign(ex, updated);
    if (input.value === raw) input.value = inputValue(updated[field]);

    if (field === 'name') {
      const nameEsc = updated.name;
      const upBtn = item.querySelector('[data-action="move-exercise-up"]');
      const downBtn = item.querySelector('[data-action="move-exercise-down"]');
      const delBtn = item.querySelector('[data-action="delete-exercise"]');
      if (upBtn) upBtn.setAttribute('aria-label', `Mover ${nameEsc} para cima`);
      if (downBtn) downBtn.setAttribute('aria-label', `Mover ${nameEsc} para baixo`);
      if (delBtn) delBtn.setAttribute('aria-label', `Excluir ${nameEsc}`);
    }

    touchWorkout();
  } catch (err) {
    console.error('[workout-editor] Falha ao salvar exercício:', err);
    if (input.value === raw) input.value = inputValue(previous);
    errEl.textContent = err.message || 'Erro ao salvar o exercício.';
    input.classList.add('is-error');
    toast({ message: err.message || 'Erro ao salvar o exercício.', type: 'error' });
  }
}

/* ---------- Auto-save: nome/observações da sessão ---------- */

async function onSessionFieldChange(input) {
  const card = input.closest('.session-card');
  if (!card) return;

  const session = findSession(Number(card.dataset.sessionId));
  if (!session) return;

  const field = input.dataset.sessionField; // name|notes
  const raw = input.value;
  const value = raw.trim();
  const errEl = card.querySelector('.session-card__error');
  errEl.textContent = '';
  input.classList.remove('is-error');

  if (field === 'name' && !value) {
    errEl.textContent = 'Nome da sessão é obrigatório.';
    input.classList.add('is-error');
    input.value = inputValue(session.name);
    return;
  }

  const previous = session[field];

  // Sem mudança real: só normaliza o texto (trim) sem chamar a API.
  if (value === inputValue(previous)) {
    input.value = value;
    return;
  }

  try {
    const updated = await updateSession(session.id, { [field]: value });
    Object.assign(session, updated);
    if (input.value === raw) input.value = inputValue(updated[field]);

    if (field === 'name') {
      const nameEl = card.querySelector('.session-card__name');
      if (nameEl) nameEl.textContent = updated.name;
      const toggle = card.querySelector('.session-card__toggle');
      if (toggle) toggle.setAttribute('aria-label', `Abrir ou fechar sessão ${updated.name}`);
    }

    touchWorkout();
  } catch (err) {
    console.error('[workout-editor] Falha ao salvar sessão:', err);
    if (input.value === raw) input.value = inputValue(previous);
    errEl.textContent = err.message || 'Erro ao salvar a sessão.';
    input.classList.add('is-error');
    toast({ message: err.message || 'Erro ao salvar a sessão.', type: 'error' });
  }
}

/* ---------- Sessões: abrir/fechar, adicionar, reordenar, excluir ---------- */

function toggleSession(sessionId) {
  if (openSessions.has(sessionId)) openSessions.delete(sessionId);
  else openSessions.add(sessionId);
  renderSessions();
  // O re-render troca o DOM: devolve o foco ao botão da sessão.
  refs.root
    .querySelector(`.session-card[data-session-id="${sessionId}"] .session-card__toggle`)
    ?.focus();
}

async function handleAddSession() {
  if (busy) return;
  busy = true;
  try {
    const created = await createSession({ workout_id: workout.id });
    workout.sessions.push(created);
    openSessions.add(created.id);
    addingForSession = null;
    touchWorkout();
    renderSessions();

    const card = refs.root.querySelector(`.session-card[data-session-id="${created.id}"]`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      card.querySelector('.session-card__toggle')?.focus();
    }
    toast({ message: `Sessão "${created.name}" criada.`, type: 'success' });
  } catch (err) {
    console.error('[workout-editor] Falha ao criar sessão:', err);
    toast({ message: err.message || 'Erro ao criar sessão.', type: 'error' });
  } finally {
    busy = false;
  }
}

function handleDeleteSession(sessionId) {
  const session = findSession(sessionId);
  if (!session) return;

  const count = session.exercises.length;
  const message = count > 0
    ? `Excluir <strong>${escapeHtml(session.name)}</strong> remove também ${countLabel(count, 'exercício', 'exercícios')}. Essa ação <strong>não pode ser desfeita</strong>.`
    : `<strong>${escapeHtml(session.name)}</strong> está vazia. Excluir a sessão <strong>não pode ser desfeito</strong>.`;

  openConfirm({
    title: 'Excluir sessão',
    message,
    confirmLabel: 'Excluir sessão',
    loadingLabel: 'Excluindo…',
    danger: true,
    onConfirm: async () => {
      await deleteSession(sessionId);
      workout.sessions = workout.sessions.filter((s) => s.id !== sessionId);
      openSessions.delete(sessionId);
      if (addingForSession === sessionId) addingForSession = null;
      touchWorkout();
      renderSessions();
      toast({ message: 'Sessão excluída.', type: 'success' });
    }
  });
}

async function moveSession(sessionId, delta) {
  if (busy) return;
  const index = workout.sessions.findIndex((s) => s.id === sessionId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= workout.sessions.length) return;

  const reordered = [...workout.sessions];
  [reordered[index], reordered[target]] = [reordered[target], reordered[index]];

  busy = true;
  try {
    await reorderSessions(workout.id, reordered.map((s) => s.id));
    workout.sessions = reordered;
    touchWorkout();
    renderSessions();
    refs.root
      .querySelector(`.session-card[data-session-id="${sessionId}"] .session-card__toggle`)
      ?.focus();
  } catch (err) {
    console.error('[workout-editor] Falha ao reordenar sessões:', err);
    toast({ message: err.message || 'Erro ao reordenar sessões.', type: 'error' });
  } finally {
    busy = false;
  }
}

/* ---------- Exercícios: adicionar, reordenar, excluir ---------- */

function handleOpenAddExercise(sessionId) {
  const session = findSession(sessionId);
  if (!session) return;
  addingForSession = sessionId;
  openSessions.add(sessionId);
  renderSessions();
  refs.root.querySelector('.exercise-form input[name="name"]')?.focus();
}

function handleCancelAddExercise(sessionId) {
  addingForSession = null;
  renderSessions();
  refs.root
    .querySelector(`[data-action="open-add-exercise"][data-session-id="${sessionId}"]`)
    ?.focus();
}

async function moveExercise(sessionId, exerciseId, delta) {
  if (busy) return;
  const session = findSession(sessionId);
  if (!session) return;

  const index = session.exercises.findIndex((e) => e.id === exerciseId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= session.exercises.length) return;

  const reordered = [...session.exercises];
  [reordered[index], reordered[target]] = [reordered[target], reordered[index]];

  busy = true;
  try {
    await reorderExercises(session.id, reordered.map((e) => e.id));
    session.exercises = reordered;
    touchWorkout();
    renderSessions();
    // Devolve o foco ao exercício movido (primeiro botão de ordem habilitado).
    const item = refs.root.querySelector(
      `.exercise-item[data-session-id="${session.id}"][data-exercise-id="${exerciseId}"]`
    );
    const btn = item?.querySelector('.exercise-item__tools .icon-btn:not(:disabled)');
    (btn || item?.querySelector('.exercise-item__name-field .input'))?.focus();
  } catch (err) {
    console.error('[workout-editor] Falha ao reordenar exercícios:', err);
    toast({ message: err.message || 'Erro ao reordenar exercícios.', type: 'error' });
  } finally {
    busy = false;
  }
}

function handleDeleteExercise(sessionId, exerciseId) {
  const session = findSession(sessionId);
  const ex = findExercise(session, exerciseId);
  if (!session || !ex) return;

  openConfirm({
    title: 'Excluir exercício',
    message: `
      O exercício <strong>${escapeHtml(ex.name)}</strong> será removido de
      <strong>${escapeHtml(session.name)}</strong>. Essa ação
      <strong>não pode ser desfeita</strong>.
    `,
    confirmLabel: 'Excluir exercício',
    loadingLabel: 'Excluindo…',
    danger: true,
    onConfirm: async () => {
      await deleteExercise(exerciseId);
      session.exercises = session.exercises.filter((e) => e.id !== exerciseId);
      touchWorkout();
      renderSessions();
      toast({ message: 'Exercício excluído.', type: 'success' });
    }
  });
}

/* ---------- Ações do treino (topo) ---------- */

async function handleDuplicate(btn) {
  if (busy) return;
  busy = true;
  btn.disabled = true;
  try {
    const copy = await duplicateWorkout(workout.id);
    rememberStudent(workout.student_id);
    window.location.href = `/workouts/${copy.id}?duplicated=1`;
  } catch (err) {
    console.error('[workout-editor] Falha ao duplicar:', err);
    busy = false;
    btn.disabled = false;
    toast({ message: err.message || 'Erro ao duplicar treino.', type: 'error' });
  }
}

async function handleActivate(btn) {
  if (busy) return;

  // Verifica se há outro treino ativo do aluno — se houver, confirma
  // avisando que ele será arquivado automaticamente.
  let currentActive = null;
  try {
    const list = await getWorkouts(workout.student_id);
    currentActive = list.find((w) => w.status === 'ativo' && w.id !== workout.id) || null;
  } catch (err) {
    console.error('[workout-editor] Falha ao verificar treino ativo:', err);
    toast({ message: err.message || 'Não foi possível verificar o treino ativo.', type: 'error' });
    return;
  }

  const finish = async () => {
    const updated = await activateWorkout(workout.id);
    workout.status = updated.status;
    touchWorkout();
    toast({
      message: currentActive
        ? `Treino ativado. "${currentActive.name}" foi arquivado.`
        : 'Treino ativado.',
      type: 'success'
    });
  };

  if (!currentActive) {
    busy = true;
    btn.disabled = true;
    try {
      await finish();
    } catch (err) {
      console.error('[workout-editor] Falha ao ativar:', err);
      toast({ message: err.message || 'Erro ao ativar treino.', type: 'error' });
    } finally {
      busy = false;
    }
    return;
  }

  openConfirm({
    title: 'Ativar treino',
    message: `
      Ao ativar <strong>${escapeHtml(workout.name)}</strong>, o treino ativo atual
      <strong>${escapeHtml(currentActive.name)}</strong> será
      <strong>arquivado automaticamente</strong> — cada aluno pode ter só um
      treino ativo. Você pode reativá-lo depois.
    `,
    confirmLabel: 'Ativar treino',
    loadingLabel: 'Ativando…',
    danger: false,
    onConfirm: finish
  });
}

function handleArchive() {
  openConfirm({
    title: 'Arquivar treino',
    message: `
      O treino <strong>${escapeHtml(workout.name)}</strong> será arquivado e
      deixará de ficar ativo para o aluno. As sessões e os exercícios são
      mantidos — você pode reativá-lo depois.
    `,
    confirmLabel: 'Arquivar',
    loadingLabel: 'Arquivando…',
    danger: true,
    onConfirm: async () => {
      const updated = await archiveWorkout(workout.id);
      workout.status = updated.status;
      touchWorkout();
      toast({ message: 'Treino arquivado.', type: 'success' });
    }
  });
}

function handleDeleteWorkout() {
  const sessionCount = workout.sessions.length;
  const exerciseCount = workout.sessions.reduce((sum, s) => sum + s.exercises.length, 0);

  openConfirm({
    title: 'Excluir treino',
    message: `
      Excluir <strong>${escapeHtml(workout.name)}</strong> remove também
      ${countLabel(sessionCount, 'sessão', 'sessões')} e
      ${countLabel(exerciseCount, 'exercício', 'exercícios')}. Essa ação
      <strong>não pode ser desfeita</strong>.
    `,
    confirmLabel: 'Excluir treino',
    loadingLabel: 'Excluindo…',
    danger: true,
    onConfirm: async () => {
      const studentId = workout.student_id;
      await deleteWorkout(workout.id);
      rememberStudent(studentId);
      window.location.href = `/workouts?student=${studentId}`;
    }
  });
}

/* ---------- Delegação de eventos no #editor-root ---------- */

function onRootClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn || btn.disabled) return;

  const action = btn.dataset.action;
  const sessionId = Number(btn.dataset.sessionId);
  const exerciseId = Number(btn.dataset.exerciseId);

  switch (action) {
    case 'toggle-session':
      toggleSession(sessionId);
      break;
    case 'move-session-up':
      moveSession(sessionId, -1);
      break;
    case 'move-session-down':
      moveSession(sessionId, 1);
      break;
    case 'delete-session':
      handleDeleteSession(sessionId);
      break;
    case 'add-session':
      handleAddSession();
      break;
    case 'open-add-exercise':
      handleOpenAddExercise(sessionId);
      break;
    case 'cancel-add-exercise':
      handleCancelAddExercise(sessionId);
      break;
    case 'move-exercise-up':
      moveExercise(sessionId, exerciseId, -1);
      break;
    case 'move-exercise-down':
      moveExercise(sessionId, exerciseId, 1);
      break;
    case 'delete-exercise':
      handleDeleteExercise(sessionId, exerciseId);
      break;
    case 'duplicate':
      handleDuplicate(btn);
      break;
    case 'activate':
      handleActivate(btn);
      break;
    case 'archive':
      handleArchive();
      break;
    case 'delete':
      handleDeleteWorkout();
      break;
  }
}

function onRootChange(e) {
  const t = e.target;
  if (!t || !t.matches) return;
  if (t.matches('[data-exercise-field]')) {
    onExerciseFieldChange(t);
  } else if (t.matches('[data-session-field]')) {
    onSessionFieldChange(t);
  }
}

function onRootInput(e) {
  const t = e.target;
  if (!t || !t.matches) return;

  if (t.closest('#meta-form')) {
    updateMetaDirty();
    return;
  }

  if (t.matches('[data-exercise-field]')) {
    t.classList.remove('is-error');
    const err = t.closest('.exercise-item')?.querySelector('.exercise-item__error');
    if (err) err.textContent = '';
  } else if (t.matches('[data-session-field]')) {
    t.classList.remove('is-error');
    const err = t.closest('.session-card')?.querySelector('.session-card__error');
    if (err) err.textContent = '';
  }
}

function onRootSubmit(e) {
  if (e.target.id === 'meta-form') {
    onMetaSubmit(e);
  } else if (e.target.classList.contains('exercise-form')) {
    e.preventDefault();
    onSubmitAddExercise(e.target);
  }
}

/* ---------- Carregamento e erro ---------- */

function renderError({ title, message, retry }) {
  refs.loading.classList.add('hidden');
  refs.root.classList.add('hidden');
  refs.error.innerHTML = `
    <div class="empty-state__icon" aria-hidden="true">${ICONS.warning}</div>
    <h2 class="empty-state__title">${escapeHtml(title)}</h2>
    <p class="empty-state__text">${escapeHtml(message)}</p>
    <div class="editor-error__actions">
      ${retry ? '<button class="btn btn--secondary btn--sm" type="button" id="retry-btn">Tentar novamente</button>' : ''}
      <a class="btn btn--secondary btn--sm" href="/workouts">Voltar para Treinos</a>
    </div>
  `;
  refs.error.classList.remove('hidden');
  if (retry) refs.error.querySelector('#retry-btn').addEventListener('click', retry);
}

function parseWorkoutId() {
  // URL amigável: /workouts/:id
  const parts = window.location.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'workouts' || parts.length < 2) return null;
  const id = Number(parts[1]);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function loadWorkout() {
  refs.error.classList.add('hidden');
  refs.root.classList.add('hidden');
  refs.loading.classList.remove('hidden');

  if (!workoutId) {
    renderError({
      title: 'Treino não encontrado',
      message: 'O endereço não indica um treino válido.'
    });
    return;
  }

  try {
    const data = await getWorkout(workoutId);
    if (!data) {
      renderError({
        title: 'Treino não encontrado',
        message: 'Esse treino não existe ou foi excluído.'
      });
      return;
    }
    workout = data;

    try {
      student = await getStudent(workout.student_id);
    } catch (err) {
      console.error('[workout-editor] Falha ao carregar aluno:', err);
      student = null;
    }

    // O aluno do treino passa a ser o selecionado ao voltar para a lista.
    rememberStudent(workout.student_id);
    if (refs.back) refs.back.href = `/workouts?student=${workout.student_id}`;

    openSessions = new Set();
    if (workout.sessions.length > 0) openSessions.add(workout.sessions[0].id);
    addingForSession = null;

    refs.loading.classList.add('hidden');
    mountEditor();

    // Aviso de origem (veio de "Novo treino" ou "Duplicar") e limpa a query.
    const params = new URLSearchParams(window.location.search);
    if (params.get('created') === '1') {
      toast({ message: 'Treino criado como rascunho.', type: 'success' });
      window.history.replaceState(null, '', window.location.pathname);
    } else if (params.get('duplicated') === '1') {
      toast({ message: 'Cópia criada como rascunho.', type: 'success' });
      window.history.replaceState(null, '', window.location.pathname);
    }
  } catch (err) {
    console.error('[workout-editor] Falha ao carregar treino:', err);
    renderError({
      title: 'Erro ao carregar',
      message: 'Não foi possível carregar o treino. Tente novamente.',
      retry: loadWorkout
    });
  }
}

/* ---------- Init ---------- */

function init() {
  refs = {
    back: document.getElementById('back-link'),
    loading: document.getElementById('loading-state'),
    error: document.getElementById('error-state'),
    root: document.getElementById('editor-root')
  };

  refs.root.addEventListener('click', onRootClick);
  refs.root.addEventListener('change', onRootChange);
  refs.root.addEventListener('input', onRootInput);
  refs.root.addEventListener('submit', onRootSubmit);

  workoutId = parseWorkoutId();
  loadWorkout();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
