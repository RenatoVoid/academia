// ============================================================
// students.js — controlador da página /students
// ------------------------------------------------------------
// Responsável por: carregar alunos via mock-api, filtrar/buscar,
// renderizar tabela, abrir modais de criar/editar/arquivar.
// ============================================================

import {
  getStudents,
  createStudent,
  updateStudent,
  archiveStudent,
  reactivateStudent
} from './mock-api.js';
import { openModal } from './modal.js';
import { toast } from './toast.js';

/* ---------- Estado ---------- */

let allStudents = [];
let isInitialLoad = true;
const filters = { query: '', status: 'all' }; // status: 'all' | 'ativo' | 'inativo' | 'em-risco'

/* ---------- Refs de DOM ---------- */

let refs = {};

/* ---------- Ícones inline ---------- */

const ICONS = {
  edit: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4z"/></svg>`,
  archive: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>`,
  reactivate: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
  users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>`,
  warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
};

/* ---------- Helpers ---------- */

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPE_MAP[c]);

const normalize = (s) =>
  String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Regra oficial: em risco é DERIVADO — aluno ativo com 7+ dias
// sem treinar. Não é um status armazenado.
function isAtRisk(student) {
  return (
    student.status === 'ativo' &&
    student.last_workout_days_ago != null &&
    student.last_workout_days_ago >= 7
  );
}

function badgeFor(student) {
  if (student.status === 'inativo') return { cls: 'badge--inactive', label: 'Inativo' };
  if (isAtRisk(student)) return { cls: 'badge--at-risk', label: 'Em risco' };
  return { cls: 'badge--active', label: 'Ativo' };
}

function formatLastWorkout(days) {
  if (days == null) return '—';
  if (days === 0) return 'Hoje';
  if (days === 1) return 'Ontem';
  return `Há ${days} dias`;
}

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

/* ---------- Filtro ---------- */

function applyFilters(students) {
  const q = normalize(filters.query);
  return students.filter((s) => {
    if (filters.status === 'ativo' && s.status !== 'ativo') return false;
    if (filters.status === 'inativo' && s.status !== 'inativo') return false;
    if (filters.status === 'em-risco' && !isAtRisk(s)) return false;
    if (q) {
      const hay = `${normalize(s.name)} ${normalize(s.email)}`;
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/* ---------- Render ---------- */

function render() {
  if (isInitialLoad) {
    refs.loading.classList.remove('hidden');
    refs.tableWrapper.classList.add('hidden');
    refs.empty.classList.add('hidden');
    return;
  }

  refs.loading.classList.add('hidden');

  if (allStudents.length === 0) {
    refs.tableWrapper.classList.add('hidden');
    renderEmpty('initial');
    return;
  }

  const filtered = applyFilters(allStudents);
  if (filtered.length === 0) {
    refs.tableWrapper.classList.add('hidden');
    renderEmpty('filtered');
    return;
  }

  refs.empty.classList.add('hidden');
  refs.tableWrapper.classList.remove('hidden');
  renderTable(filtered);
}

function renderTable(students) {
  refs.tableBody.innerHTML = students
    .map((s) => {
      const badge = badgeFor(s);
      const emailCell = s.email
        ? escapeHtml(s.email)
        : '<span class="text-muted">—</span>';
      const goalLine = s.goal
        ? `<div class="text-xs text-muted">${escapeHtml(s.goal)}</div>`
        : '';
      const archiveBtn =
        s.status === 'ativo'
          ? `<button class="btn btn--ghost btn--sm" type="button" data-action="archive" data-id="${s.id}" title="Arquivar" aria-label="Arquivar ${escapeHtml(s.name)}">${ICONS.archive}</button>`
          : `<button class="btn btn--ghost btn--sm" type="button" data-action="reactivate" data-id="${s.id}" title="Reativar" aria-label="Reativar ${escapeHtml(s.name)}">${ICONS.reactivate}</button>`;

      return `
        <tr data-id="${s.id}">
          <td>
            <div class="font-medium">${escapeHtml(s.name)}</div>
            ${goalLine}
          </td>
          <td>${emailCell}</td>
          <td><span class="badge ${badge.cls}">${badge.label}</span></td>
          <td class="text-mono">${formatLastWorkout(s.last_workout_days_ago)}</td>
          <td class="table__actions">
            <button class="btn btn--ghost btn--sm" type="button" data-action="edit" data-id="${s.id}" title="Editar" aria-label="Editar ${escapeHtml(s.name)}">${ICONS.edit}</button>
            ${archiveBtn}
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderEmpty(kind) {
  if (kind === 'initial') {
    refs.empty.innerHTML = `
      <div class="empty-state__icon" aria-hidden="true">${ICONS.users}</div>
      <h2 class="empty-state__title">Nenhum aluno cadastrado</h2>
      <p class="empty-state__text">Clique em <strong>Novo aluno</strong> para adicionar o primeiro.</p>
    `;
  } else {
    refs.empty.innerHTML = `
      <div class="empty-state__icon" aria-hidden="true">${ICONS.search}</div>
      <h2 class="empty-state__title">Nenhum resultado</h2>
      <p class="empty-state__text">Nenhum aluno corresponde à busca ou ao filtro aplicado.</p>
      <button class="btn btn--secondary btn--sm" type="button" id="clear-filters-btn">Limpar filtros</button>
    `;
    document.getElementById('clear-filters-btn').addEventListener('click', () => {
      filters.query = '';
      filters.status = 'all';
      refs.search.value = '';
      refs.filter.value = 'all';
      render();
    });
  }
  refs.empty.classList.remove('hidden');
}

/* ---------- Carregamento ---------- */

async function refresh() {
  try {
    allStudents = await getStudents();
    isInitialLoad = false;
    render();
  } catch (err) {
    console.error('[students] Falha ao carregar:', err);
    isInitialLoad = false;
    allStudents = [];
    refs.loading.classList.add('hidden');
    refs.tableWrapper.classList.add('hidden');
    refs.empty.classList.remove('hidden');
    refs.empty.innerHTML = `
      <div class="empty-state__icon" aria-hidden="true">${ICONS.warning}</div>
      <h2 class="empty-state__title">Erro ao carregar</h2>
      <p class="empty-state__text">Não foi possível carregar os alunos.</p>
      <button class="btn btn--secondary btn--sm" type="button" id="retry-btn">Tentar novamente</button>
    `;
    document.getElementById('retry-btn').addEventListener('click', () => {
      isInitialLoad = true;
      render();
      refresh();
    });
  }
}

/* ---------- Formulário (criar / editar) ---------- */

function readFormData(form) {
  const fd = new FormData(form);
  return {
    name: String(fd.get('name') || '').trim(),
    email: String(fd.get('email') || '').trim(),
    phone: String(fd.get('phone') || '').trim(),
    birth_date: String(fd.get('birth_date') || '').trim(),
    goal: String(fd.get('goal') || '').trim(),
    notes: String(fd.get('notes') || '').trim()
  };
}

function validateStudent(data) {
  const errors = {};

  if (!data.name) errors.name = 'Informe o nome do aluno.';
  else if (data.name.length < 2) errors.name = 'Nome muito curto.';
  else if (data.name.length > 100) errors.name = 'Nome muito longo.';

  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
    errors.email = 'E-mail inválido.';
  }

  if (data.birth_date) {
    const d = new Date(data.birth_date);
    if (Number.isNaN(d.getTime())) {
      errors.birth_date = 'Data inválida.';
    } else if (d > new Date()) {
      errors.birth_date = 'A data não pode ser futura.';
    }
  }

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

function openStudentForm(student) {
  const isEdit = student != null;
  const modal = openModal({ title: isEdit ? 'Editar aluno' : 'Novo aluno', size: 'md' });

  const form = document.createElement('form');
  form.id = 'student-form';
  form.noValidate = true;
  form.innerHTML = `
    <div class="field">
      <label class="field__label" for="student-name">Nome *</label>
      <input class="input" id="student-name" name="name" type="text"
             required maxlength="100" autocomplete="name">
      <div class="field__error" data-error="name"></div>
    </div>

    <div class="field">
      <label class="field__label" for="student-email">E-mail</label>
      <input class="input" id="student-email" name="email" type="email"
             maxlength="150" autocomplete="email" placeholder="aluno@exemplo.com">
      <div class="field__error" data-error="email"></div>
    </div>

    <div class="form-row">
      <div class="field">
        <label class="field__label" for="student-phone">Telefone</label>
        <input class="input" id="student-phone" name="phone" type="tel"
               maxlength="30" autocomplete="tel" placeholder="(11) 99999-9999">
      </div>
      <div class="field">
        <label class="field__label" for="student-birth">Nascimento</label>
        <input class="input" id="student-birth" name="birth_date" type="date">
        <div class="field__error" data-error="birth_date"></div>
      </div>
    </div>

    <div class="field">
      <label class="field__label" for="student-goal">Objetivo</label>
      <input class="input" id="student-goal" name="goal" type="text"
             maxlength="200" placeholder="Ex.: Hipertrofia, emagrecimento…">
    </div>

    <div class="field">
      <label class="field__label" for="student-notes">Observações</label>
      <textarea class="textarea" id="student-notes" name="notes"
                maxlength="2000" placeholder="Lesões, preferências, histórico…"></textarea>
    </div>
  `;
  modal.body.appendChild(form);

  if (isEdit) {
    form.querySelector('#student-name').value = student.name || '';
    form.querySelector('#student-email').value = student.email || '';
    form.querySelector('#student-phone').value = student.phone || '';
    form.querySelector('#student-birth').value = student.birth_date || '';
    form.querySelector('#student-goal').value = student.goal || '';
    form.querySelector('#student-notes').value = student.notes || '';
  }

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn--secondary';
  cancelBtn.textContent = 'Cancelar';
  cancelBtn.addEventListener('click', modal.close);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn btn--primary';
  saveBtn.setAttribute('form', 'student-form');
  const defaultLabel = isEdit ? 'Salvar alterações' : 'Cadastrar aluno';
  saveBtn.textContent = defaultLabel;

  modal.footer.appendChild(cancelBtn);
  modal.footer.appendChild(saveBtn);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = readFormData(form);
    const errors = validateStudent(data);
    displayErrors(form, errors);
    if (Object.keys(errors).length > 0) return;

    saveBtn.disabled = true;
    saveBtn.textContent = 'Salvando…';

    try {
      if (isEdit) {
        await updateStudent(student.id, data);
        toast({ message: 'Aluno atualizado.', type: 'success' });
      } else {
        await createStudent(data);
        toast({ message: 'Aluno cadastrado.', type: 'success' });
      }
      modal.close();
      await refresh();
    } catch (err) {
      console.error('[students] Falha ao salvar:', err);
      saveBtn.disabled = false;
      saveBtn.textContent = defaultLabel;
      toast({ message: err.message || 'Erro ao salvar.', type: 'error' });
    }
  });
}

/* ---------- Arquivar / Reativar ---------- */

function openArchiveConfirm(student) {
  const modal = openModal({ title: 'Arquivar aluno', size: 'sm' });
  modal.body.innerHTML = `
    <p class="text-secondary">
      Ao arquivar <strong class="text-primary">${escapeHtml(student.name)}</strong>,
      o aluno será marcado como <strong>inativo</strong> e não aparecerá mais
      na lista de ativos. Você pode reativá-lo depois.
    </p>
  `;

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn--secondary';
  cancelBtn.textContent = 'Cancelar';
  cancelBtn.addEventListener('click', modal.close);

  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.className = 'btn btn--danger';
  confirmBtn.textContent = 'Arquivar';

  confirmBtn.addEventListener('click', async () => {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Arquivando…';
    try {
      await archiveStudent(student.id);
      modal.close();
      toast({ message: 'Aluno arquivado.', type: 'success' });
      await refresh();
    } catch (err) {
      console.error('[students] Falha ao arquivar:', err);
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Arquivar';
      toast({ message: err.message || 'Erro ao arquivar.', type: 'error' });
    }
  });

  modal.footer.appendChild(cancelBtn);
  modal.footer.appendChild(confirmBtn);
}

async function handleReactivate(student) {
  try {
    await reactivateStudent(student.id);
    toast({ message: 'Aluno reativado.', type: 'success' });
    await refresh();
  } catch (err) {
    console.error('[students] Falha ao reativar:', err);
    toast({ message: err.message || 'Erro ao reativar.', type: 'error' });
  }
}

/* ---------- Delegação de eventos na tabela ---------- */

function onTableClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const id = Number(btn.dataset.id);
  const student = allStudents.find((s) => s.id === id);
  if (!student) return;

  switch (btn.dataset.action) {
    case 'edit':
      openStudentForm(student);
      break;
    case 'archive':
      openArchiveConfirm(student);
      break;
    case 'reactivate':
      handleReactivate(student);
      break;
  }
}

/* ---------- Init ---------- */

function init() {
  refs = {
    newBtn: document.getElementById('new-student-btn'),
    search: document.getElementById('search-input'),
    filter: document.getElementById('status-filter'),
    tableWrapper: document.getElementById('table-wrapper'),
    tableBody: document.getElementById('table-body'),
    empty: document.getElementById('empty-state'),
    loading: document.getElementById('loading-state')
  };

  refs.newBtn.addEventListener('click', () => openStudentForm(null));
  refs.search.addEventListener(
    'input',
    debounce((e) => {
      filters.query = e.target.value;
      render();
    }, 150)
  );
  refs.filter.addEventListener('change', (e) => {
    filters.status = e.target.value;
    render();
  });
  refs.tableBody.addEventListener('click', onTableClick);

  render(); // mostra loading (isInitialLoad === true)
  refresh();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}