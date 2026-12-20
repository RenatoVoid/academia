// ============================================================
// workouts.js — controlador da página /workouts
// ------------------------------------------------------------
// Carrega alunos + treinos do aluno selecionado via mock-api,
// agrupa em Ativos / Rascunhos / Arquivados e trata as ações:
// novo treino, duplicar, ativar (arquivando o ativo anterior),
// arquivar e excluir. "Editar" leva ao editor /workouts/:id.
//
// O aluno selecionado fica no sessionStorage e na query string
// (?student=id), então voltar do editor preserva a escolha.
// ============================================================

import {
  getStudents,
  getWorkouts,
  createWorkout,
  duplicateWorkout,
  activateWorkout,
  archiveWorkout,
  deleteWorkout
} from './mock-api.js';
import { openModal } from './modal.js';
import { openConfirm } from './confirm.js';
import { toast } from './toast.js';

const STORAGE_KEY = 'personalapp.workouts.selectedStudentId';

/* ---------- Estado ---------- */

let allStudents = [];
let selectedStudentId = null;
let workouts = [];          // treinos do aluno selecionado (resumos)
let isInitialLoad = true;   // true até alunos + primeiros treinos chegarem
let isLoadingWorkouts = false;

// Evita corrida quando o usuário troca de aluno rapidamente:
// só a resposta do pedido mais recente é aplicada na tela.
let requestSeq = 0;

/* ---------- Refs de DOM ---------- */

let refs = {};

/* ---------- Ícones inline ---------- */

const ICONS = {
  edit: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4z"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  play: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"/></svg>`,
  archive: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
  dumbbell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11"/><path d="M17.5 6.5v11"/><path d="M3 9v6"/><path d="M21 9v6"/><path d="M6.5 12h11"/></svg>`,
  users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
};

/* ---------- Helpers ---------- */

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPE_MAP[c]);

const STATUS_META = {
  ativo: { label: 'Ativo', cls: 'badge--active' },
  rascunho: { label: 'Rascunho', cls: 'badge--draft' },
  arquivado: { label: 'Arquivado', cls: 'badge--inactive' }
};

const SECTIONS = [
  { status: 'ativo', title: 'Ativos' },
  { status: 'rascunho', title: 'Rascunhos' },
  { status: 'arquivado', title: 'Arquivados' }
];

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/* ---------- Seleção de aluno (URL + sessionStorage) ---------- */

function readInitialStudentId() {
  const param = Number(new URLSearchParams(window.location.search).get('student'));
  if (param && allStudents.some((s) => s.id === param)) return param;

  let stored = null;
  try {
    stored = Number(sessionStorage.getItem(STORAGE_KEY));
  } catch {
    // sessionStorage pode estar bloqueado; segue sem persistência
  }
  if (stored && allStudents.some((s) => s.id === stored)) return stored;

  const firstActive = allStudents.find((s) => s.status === 'ativo');
  return (firstActive || allStudents[0])?.id ?? null;
}

function rememberStudent(id) {
  try {
    sessionStorage.setItem(STORAGE_KEY, String(id));
  } catch {
    // ignora falha de storage
  }
  const url = new URL(window.location.href);
  url.searchParams.set('student', String(id));
  window.history.replaceState(null, '', url);
}

function populateStudentSelect() {
  refs.select.innerHTML = allStudents
    .map((s) => {
      const suffix = s.status === 'inativo' ? ' (inativo)' : '';
      return `<option value="${s.id}">${escapeHtml(s.name)}${suffix}</option>`;
    })
    .join('');
  refs.select.disabled = false;
  if (selectedStudentId != null) refs.select.value = String(selectedStudentId);
}

function renderStudentContext() {
  const student = allStudents.find((s) => s.id === selectedStudentId);
  if (!student) {
    refs.context.innerHTML = '';
    return;
  }

  const badge = student.status === 'inativo'
    ? '<span class="badge badge--inactive">Inativo</span>'
    : '<span class="badge badge--active">Ativo</span>';

  const goal = student.goal
    ? `<span>Objetivo: <strong class="font-medium">${escapeHtml(student.goal)}</strong></span>`
    : '<span class="text-muted">Sem objetivo definido</span>';

  refs.context.innerHTML = `${badge}${goal}`;
}

/* ---------- Render ---------- */

function render() {
  refs.newBtn.disabled = allStudents.length === 0;

  if (isInitialLoad) {
    refs.loading.classList.remove('hidden');
    refs.loadingText.textContent = 'Carregando treinos…';
    refs.root.classList.add('hidden');
    refs.empty.classList.add('hidden');
    return;
  }

  if (allStudents.length === 0) {
    refs.loading.classList.add('hidden');
    refs.root.classList.add('hidden');
    renderEmpty('no-students');
    return;
  }

  if (isLoadingWorkouts) {
    refs.loading.classList.remove('hidden');
    refs.loadingText.textContent = 'Carregando treinos…';
    refs.root.classList.add('hidden');
    refs.empty.classList.add('hidden');
    return;
  }

  refs.loading.classList.add('hidden');

  if (workouts.length === 0) {
    refs.root.classList.add('hidden');
    renderEmpty('no-workouts');
    return;
  }

  refs.empty.classList.add('hidden');
  refs.root.classList.remove('hidden');
  refs.root.innerHTML = SECTIONS.map(({ status, title }) => {
    const list = workouts.filter((w) => w.status === status);
    if (list.length === 0) return '';
    return `
      <section class="workout-section" aria-label="${title}">
        <h2 class="workout-section__title">
          ${title}
          <span class="workout-section__count">${list.length}</span>
        </h2>
        <div class="workout-grid">${list.map(renderCard).join('')}</div>
      </section>
    `;
  }).join('');
}

function renderCard(w) {
  const meta = STATUS_META[w.status] || STATUS_META.rascunho;

  const sessionsHtml = w.sessions.length
    ? w.sessions
        .map(
          (s) =>
            `<span class="chip">${escapeHtml(s.name)}<span class="chip__meta">${s.exercise_count} ex.</span></span>`
        )
        .join('')
    : '<span class="text-xs text-muted">Sem sessões</span>';

  const activateBtn = w.status !== 'ativo'
    ? `<button class="btn btn--accent btn--sm" type="button" data-action="activate" data-id="${w.id}" title="Ativar treino" aria-label="Ativar ${escapeHtml(w.name)}">${ICONS.play} Ativar</button>`
    : '';

  const archiveBtn = w.status === 'ativo'
    ? `<button class="btn btn--ghost btn--sm" type="button" data-action="archive" data-id="${w.id}" title="Arquivar treino" aria-label="Arquivar ${escapeHtml(w.name)}">${ICONS.archive} Arquivar</button>`
    : '';

  const sessionLabel = w.session_count === 1 ? 'sessão' : 'sessões';
  const exerciseLabel = w.exercise_count === 1 ? 'exercício' : 'exercícios';

  return `
    <article class="card workout-card" data-id="${w.id}">
      <div class="workout-card__head">
        <div>
          <h3 class="workout-card__title">${escapeHtml(w.name)}</h3>
          ${w.goal ? `<p class="workout-card__goal">${escapeHtml(w.goal)}</p>` : ''}
        </div>
        <span class="badge ${meta.cls}">${meta.label}</span>
      </div>

      <div class="workout-card__sessions">${sessionsHtml}</div>

      <div class="workout-card__footer">
        <p class="workout-card__meta text-xs text-muted text-mono">
          ${w.session_count} ${sessionLabel} · ${w.exercise_count} ${exerciseLabel} ·
          atualizado em ${formatDate(w.updated_at)}
        </p>
        <div class="workout-card__actions">
          <a class="btn btn--secondary btn--sm" href="/workouts/${w.id}" title="Editar treino" aria-label="Editar ${escapeHtml(w.name)}">${ICONS.edit} Editar</a>
          <button class="btn btn--ghost btn--sm" type="button" data-action="duplicate" data-id="${w.id}" title="Duplicar como rascunho" aria-label="Duplicar ${escapeHtml(w.name)}">${ICONS.copy} Duplicar</button>
          ${activateBtn}
          ${archiveBtn}
          <button class="btn btn--ghost btn--sm btn--delete" type="button" data-action="delete" data-id="${w.id}" title="Excluir treino" aria-label="Excluir ${escapeHtml(w.name)}">${ICONS.trash}<span class="workout-action__label">Excluir</span></button>
        </div>
      </div>
    </article>
  `;
}

function renderEmpty(kind) {
  if (kind === 'no-students') {
    refs.empty.innerHTML = `
      <div class="empty-state__icon" aria-hidden="true">${ICONS.users}</div>
      <h2 class="empty-state__title">Nenhum aluno cadastrado</h2>
      <p class="empty-state__text">Cadastre um aluno antes de prescrever treinos.</p>
      <a class="btn btn--primary btn--sm" href="/students">Ir para Alunos</a>
    `;
  } else {
    const student = allStudents.find((s) => s.id === selectedStudentId);
    const name = student ? escapeHtml(student.name) : 'este aluno';
    refs.empty.innerHTML = `
      <div class="empty-state__icon" aria-hidden="true">${ICONS.dumbbell}</div>
      <h2 class="empty-state__title">Nenhum treino para ${name}</h2>
      <p class="empty-state__text">
        Crie o primeiro treino do aluno. Ele nasce como rascunho e já vem
        com a sessão inicial <strong>Treino A</strong>.
      </p>
      <button class="btn btn--primary btn--sm" type="button" id="empty-new-workout-btn">
        Novo treino
      </button>
    `;
  }
  refs.empty.classList.remove('hidden');
}

function renderError(message, onRetry) {
  refs.loading.classList.add('hidden');
  refs.root.classList.add('hidden');
  refs.empty.classList.remove('hidden');
  refs.empty.innerHTML = `
    <div class="empty-state__icon" aria-hidden="true">${ICONS.warning}</div>
    <h2 class="empty-state__title">Erro ao carregar</h2>
    <p class="empty-state__text">${escapeHtml(message)}</p>
    <button class="btn btn--secondary btn--sm" type="button" id="retry-btn">Tentar novamente</button>
  `;
  refs.empty.querySelector('#retry-btn').addEventListener('click', () => {
    refs.empty.classList.add('hidden');
    refs.empty.innerHTML = '';
    onRetry();
  });
}

/* ---------- Carregamento ---------- */

async function loadInitial() {
  isInitialLoad = true;
  render();

  try {
    allStudents = await getStudents();
  } catch (err) {
    console.error('[workouts] Falha ao carregar alunos:', err);
    isInitialLoad = false;
    allStudents = [];
    refs.select.disabled = true;
    refs.select.innerHTML = '<option value="">Erro ao carregar</option>';
    renderError('Não foi possível carregar os alunos.', loadInitial);
    return;
  }

  isInitialLoad = false;

  if (allStudents.length === 0) {
    selectedStudentId = null;
    workouts = [];
    refs.select.innerHTML = '<option value="">Nenhum aluno cadastrado</option>';
    refs.select.disabled = true;
    refs.context.innerHTML = '';
    render();
    return;
  }

  selectedStudentId = readInitialStudentId();
  populateStudentSelect();
  rememberStudent(selectedStudentId);
  renderStudentContext();

  // Atalho "Criar treino" vindo do dashboard: /workouts?student=4&novo=1
  // Abre o formulário depois que os alunos já foram carregados.
  if (new URLSearchParams(window.location.search).get('novo') === '1') {
    const url = new URL(window.location.href);
    url.searchParams.delete('novo');
    window.history.replaceState(null, '', url);
    openWorkoutForm();
  }

  await loadWorkouts();
}

async function loadWorkouts() {
  if (selectedStudentId == null) return;

  const seq = ++requestSeq;
  isLoadingWorkouts = true;
  render();

  try {
    const data = await getWorkouts(selectedStudentId);
    if (seq !== requestSeq) return; // resposta obsoleta (trocou de aluno)
    workouts = data;
    isLoadingWorkouts = false;
    render();
  } catch (err) {
    if (seq !== requestSeq) return;
    console.error('[workouts] Falha ao carregar treinos:', err);
    isLoadingWorkouts = false;
    workouts = [];
    renderError('Não foi possível carregar os treinos deste aluno.', loadWorkouts);
  }
}

/* ---------- Ações dos cards ---------- */

async function handleDuplicate(workout, btn) {
  btn.disabled = true;
  try {
    await duplicateWorkout(workout.id);
    toast({ message: `"${workout.name}" duplicado como rascunho.`, type: 'success' });
    await loadWorkouts();
  } catch (err) {
    console.error('[workouts] Falha ao duplicar:', err);
    btn.disabled = false;
    toast({ message: err.message || 'Erro ao duplicar treino.', type: 'error' });
  }
}

async function handleActivate(workout, btn) {
  const currentActive = workouts.find((w) => w.status === 'ativo' && w.id !== workout.id);

  // Sem conflito, ativar não destrói nada: faz direto.
  if (!currentActive) {
    btn.disabled = true;
    try {
      await activateWorkout(workout.id);
      toast({ message: 'Treino ativado.', type: 'success' });
      await loadWorkouts();
    } catch (err) {
      console.error('[workouts] Falha ao ativar:', err);
      btn.disabled = false;
      toast({ message: err.message || 'Erro ao ativar treino.', type: 'error' });
    }
    return;
  }

  // Com outro treino ativo, avisa que ele será arquivado automaticamente.
  openConfirm({
    title: 'Ativar treino',
    message: `
      Ao ativar <strong class="text-primary">${escapeHtml(workout.name)}</strong>,
      o treino ativo atual <strong>${escapeHtml(currentActive.name)}</strong> será
      <strong>arquivado automaticamente</strong> — cada aluno pode ter só um
      treino ativo. Você pode reativá-lo depois.
    `,
    confirmLabel: 'Ativar treino',
    loadingLabel: 'Ativando…',
    danger: false,
    onConfirm: async () => {
      await activateWorkout(workout.id);
      toast({
        message: `Treino ativado. "${currentActive.name}" foi arquivado.`,
        type: 'success'
      });
      await loadWorkouts();
    }
  });
}

function handleArchive(workout) {
  openConfirm({
    title: 'Arquivar treino',
    message: `
      O treino <strong class="text-primary">${escapeHtml(workout.name)}</strong>
      será arquivado e deixará de ficar ativo para o aluno. As sessões e os
      exercícios são mantidos — você pode reativá-lo depois.
    `,
    confirmLabel: 'Arquivar',
    loadingLabel: 'Arquivando…',
    danger: true,
    onConfirm: async () => {
      await archiveWorkout(workout.id);
      toast({ message: 'Treino arquivado.', type: 'success' });
      await loadWorkouts();
    }
  });
}

function handleDelete(workout) {
  const sLabel = workout.session_count === 1 ? '1 sessão' : `${workout.session_count} sessões`;
  const eLabel = workout.exercise_count === 1 ? '1 exercício' : `${workout.exercise_count} exercícios`;

  openConfirm({
    title: 'Excluir treino',
    message: `
      Excluir <strong class="text-primary">${escapeHtml(workout.name)}</strong>
      remove também ${sLabel} e ${eLabel}. Essa ação
      <strong>não pode ser desfeita</strong>.
    `,
    confirmLabel: 'Excluir treino',
    loadingLabel: 'Excluindo…',
    danger: true,
    onConfirm: async () => {
      await deleteWorkout(workout.id);
      toast({ message: 'Treino excluído.', type: 'success' });
      await loadWorkouts();
    }
  });
}

function onRootClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;

  const id = Number(btn.dataset.id);
  const workout = workouts.find((w) => w.id === id);
  if (!workout) return;

  switch (btn.dataset.action) {
    case 'duplicate':
      handleDuplicate(workout, btn);
      break;
    case 'activate':
      handleActivate(workout, btn);
      break;
    case 'archive':
      handleArchive(workout);
      break;
    case 'delete':
      handleDelete(workout);
      break;
  }
}

/* ---------- Formulário (novo treino) ---------- */

function readWorkoutForm(form) {
  const fd = new FormData(form);
  return {
    student_id: Number(fd.get('student_id')),
    name: String(fd.get('name') || '').trim(),
    goal: String(fd.get('goal') || '').trim(),
    notes: String(fd.get('notes') || '').trim()
  };
}

function validateWorkout(data) {
  const errors = {};

  if (!data.student_id) errors.student_id = 'Selecione o aluno.';

  if (!data.name) errors.name = 'Informe o nome do treino.';
  else if (data.name.length < 2) errors.name = 'Nome muito curto.';
  else if (data.name.length > 120) errors.name = 'Nome muito longo (máx. 120).';

  return errors;
}

function displayErrors(form, errors) {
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

function openWorkoutForm() {
  if (allStudents.length === 0) return;

  const modal = openModal({ title: 'Novo treino', size: 'md' });

  const form = document.createElement('form');
  form.id = 'workout-form';
  form.noValidate = true;
  form.innerHTML = `
    <div class="field">
      <label class="field__label" for="workout-student">Aluno *</label>
      <select class="select" id="workout-student" name="student_id" required>
        ${allStudents
          .map(
            (s) =>
              `<option value="${s.id}">${escapeHtml(s.name)}${s.status === 'inativo' ? ' (inativo)' : ''}</option>`
          )
          .join('')}
      </select>
      <div class="field__error" data-error="student_id"></div>
    </div>

    <div class="field">
      <label class="field__label" for="workout-name">Nome do treino *</label>
      <input class="input" id="workout-name" name="name" type="text"
             required maxlength="120" autocomplete="off"
             placeholder="Ex.: Hipertrofia — Fase 1">
      <div class="field__error" data-error="name"></div>
    </div>

    <div class="field">
      <label class="field__label" for="workout-goal">Objetivo</label>
      <input class="input" id="workout-goal" name="goal" type="text"
             maxlength="120" autocomplete="off"
             placeholder="Ex.: Hipertrofia, emagrecimento…">
    </div>

    <div class="field">
      <label class="field__label" for="workout-notes">Observações</label>
      <textarea class="textarea" id="workout-notes" name="notes" maxlength="1000"
                placeholder="Orientações gerais, restrições, periodicidade…"></textarea>
      <div class="field__hint">
        O treino nasce como <strong>rascunho</strong> com a sessão inicial
        <strong>Treino A</strong>. Ative depois de montar tudo.
      </div>
    </div>
  `;
  modal.body.appendChild(form);

  if (selectedStudentId != null) {
    form.querySelector('#workout-student').value = String(selectedStudentId);
  }

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn--secondary';
  cancelBtn.textContent = 'Cancelar';
  cancelBtn.addEventListener('click', modal.close);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn btn--primary';
  saveBtn.setAttribute('form', 'workout-form');
  saveBtn.textContent = 'Criar treino';

  modal.footer.appendChild(cancelBtn);
  modal.footer.appendChild(saveBtn);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const data = readWorkoutForm(form);
    const errors = validateWorkout(data);
    displayErrors(form, errors);
    if (Object.keys(errors).length > 0) return;

    saveBtn.disabled = true;
    saveBtn.textContent = 'Criando…';

    try {
      const created = await createWorkout(data);
      modal.close();

      // Criou para outro aluno? Move a seleção para ele antes de sair.
      if (created.student_id !== selectedStudentId) {
        selectedStudentId = created.student_id;
        rememberStudent(created.student_id);
        renderStudentContext();
      }

      // Vai direto para o editor do treino recém-criado; o aviso
      // "criado como rascunho" aparece lá via ?created=1.
      window.location.href = `/workouts/${created.id}?created=1`;
    } catch (err) {
      console.error('[workouts] Falha ao criar treino:', err);
      saveBtn.disabled = false;
      saveBtn.textContent = 'Criar treino';
      toast({ message: err.message || 'Erro ao criar treino.', type: 'error' });
    }
  });
}

/* ---------- Init ---------- */

function onStudentChange(e) {
  const id = Number(e.target.value);
  if (!id) return;

  selectedStudentId = id;
  rememberStudent(id);
  renderStudentContext();
  loadWorkouts();
}

function onEmptyClick(e) {
  if (e.target.closest('#empty-new-workout-btn')) openWorkoutForm();
}

function init() {
  refs = {
    newBtn: document.getElementById('new-workout-btn'),
    select: document.getElementById('student-select'),
    context: document.getElementById('student-context'),
    loading: document.getElementById('loading-state'),
    loadingText: document.getElementById('loading-text'),
    root: document.getElementById('workouts-root'),
    empty: document.getElementById('empty-state')
  };

  refs.newBtn.addEventListener('click', openWorkoutForm);
  refs.select.addEventListener('change', onStudentChange);
  refs.root.addEventListener('click', onRootClick);
  refs.empty.addEventListener('click', onEmptyClick);

  loadInitial();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
