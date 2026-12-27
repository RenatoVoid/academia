// ============================================================
// students.js — controlador da página /students
// ------------------------------------------------------------
// Responsável por: carregar alunos via API, filtrar/buscar,
// renderizar tabela, abrir modais de criar/editar/arquivar.
// ============================================================

import {
  getStudents,
  createStudent,
  updateStudent,
  archiveStudent,
  reactivateStudent,
  rotateStudentToken,
  generateStudentWorkout
} from './api.js';
import { openModal } from './modal.js';
import { openConfirm } from './confirm.js';
import { toast } from './toast.js';

/* ---------- Estado ---------- */

let allStudents = [];
let isInitialLoad = true;
let pendingEditId = null; // ?aluno=ID (busca rápida): abre o modal de edição após carregar
const filters = { query: '', status: 'all' }; // status: 'all' | 'ativo' | 'inativo' | 'em-risco'

/* ---------- Refs de DOM ---------- */

let refs = {};

/* ---------- Ícones inline ---------- */

const ICONS = {
  edit: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4z"/></svg>`,
  archive: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>`,
  reactivate: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
  eye: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`,
  users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>`,
  warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
};

/* ---------- Helpers ---------- */

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPE_MAP[c]);

const normalize = (s) =>
  String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Link público individual do aluno (o token é a credencial de acesso).
function areaHref(student) {
  return student?.access_token ? `/aluno/${encodeURIComponent(student.access_token)}` : '/students';
}
function areaUrl(student) {
  return `${window.location.origin}${areaHref(student)}`;
}

// Copia texto com fallback para navegadores sem Clipboard API (ex.: HTTP na LAN).
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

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
      const hay = `${normalize(s.name)} ${normalize(s.email)} ${normalize(s.login)}`;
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
      const onboardingCell = s.onboarding_completed
        ? `<span class="badge badge--active">Anamnese feita</span>${s.login ? `<div class="text-xs text-muted text-mono student-login-cell">${escapeHtml(s.login)}</div>` : ''}`
        : `<span class="badge badge--draft">Sem anamnese</span>${s.login ? `<div class="text-xs text-muted text-mono student-login-cell">${escapeHtml(s.login)}</div>` : ''}`;
      const archiveBtn =
        s.status === 'ativo'
          ? `<button class="btn btn--ghost btn--sm" type="button" data-action="archive" data-id="${s.id}" title="Arquivar" aria-label="Arquivar ${escapeHtml(s.name)}">${ICONS.archive}<span class="table-action__label">Arquivar</span></button>`
          : `<button class="btn btn--ghost btn--sm" type="button" data-action="reactivate" data-id="${s.id}" title="Reativar" aria-label="Reativar ${escapeHtml(s.name)}">${ICONS.reactivate}<span class="table-action__label">Reativar</span></button>`;

      return `
        <tr data-id="${s.id}">
          <td class="student-cell-main">
            <div class="student-name-cell">
              <span class="avatar avatar--sm" aria-hidden="true">${escapeHtml(initials(s.name))}</span>
              <div class="student-name-cell__text">
                <div class="font-medium">${escapeHtml(s.name)}</div>
                ${goalLine}
              </div>
            </div>
          </td>
          <td data-label="E-mail">${emailCell}</td>
          <td data-label="Status"><span class="badge ${badge.cls}">${badge.label}</span></td>
          <td data-label="Anamnese" class="student-access-cell">${onboardingCell}</td>
          <td data-label="Último treino" class="text-mono">${formatLastWorkout(s.last_workout_days_ago)}</td>
          <td class="table__actions">
            <a class="btn btn--ghost btn--sm" href="${areaHref(s)}" target="_blank" rel="noopener" title="Abrir área do aluno pelo link individual" aria-label="Abrir área do aluno de ${escapeHtml(s.name)}">${ICONS.eye}<span class="table-action__label">Área</span></a>
            <button class="btn btn--ghost btn--sm" type="button" data-action="edit" data-id="${s.id}" title="Editar" aria-label="Editar ${escapeHtml(s.name)}">${ICONS.edit}<span class="table-action__label">Editar</span></button>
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
      <p class="empty-state__text">Cadastre o primeiro aluno para montar treinos, acompanhar registros e responder comentários.</p>
      <button class="btn btn--primary btn--sm" type="button" id="empty-new-student-btn">Cadastrar primeiro aluno</button>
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
      syncStatusUrl();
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

    // Deep link da busca rápida: /students?aluno=3 abre o aluno para editar.
    if (pendingEditId != null) {
      const id = pendingEditId;
      pendingEditId = null;
      const target = allStudents.find((s) => s.id === id);
      if (target) openStudentForm(target);
    }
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

const ONBOARDING_LABELS = {
  goal: {
    hipertrofia: 'Hipertrofia', emagrecimento: 'Emagrecimento',
    condicionamento: 'Condicionamento físico', forca: 'Força', saude: 'Saúde e bem-estar'
  },
  experience: { iniciante: 'Iniciante', intermediario: 'Intermediário', avancado: 'Avançado' },
  split: {
    full_body: 'Full body', abc: 'ABC (Empurrar / Puxar / Pernas)',
    upper_lower: 'Upper / Lower', abcd: 'ABCD (4 dias)'
  },
  location: { academia: 'Academia completa', casa: 'Em casa', ar_livre: 'Ao ar livre' },
  equipment: { halteres: 'Halteres', barra: 'Barra', elastico: 'Elástico', kettlebell: 'Kettlebell' }
};

const labelFor = (group, value) => ONBOARDING_LABELS[group]?.[value] || value || '—';

// Status da anamnese + botão para gerar/regenerar o treino do aluno.
function buildStudentOnboardingBlock(student) {
  const block = document.createElement('div');
  block.className = 'field student-access student-onboarding';
  const completed = Boolean(student.onboarding_completed);
  const o = student.onboarding || {};
  const details = completed
    ? `
      <dl class="student-onboarding__summary">
        <div><dt>Objetivo</dt><dd>${escapeHtml(labelFor('goal', o.goal))}</dd></div>
        <div><dt>Experiência</dt><dd>${escapeHtml(labelFor('experience', o.experience))}</dd></div>
        <div><dt>Linha de treino</dt><dd>${escapeHtml(labelFor('split', o.split))}</dd></div>
        <div><dt>Dias por semana</dt><dd>${escapeHtml(o.days_per_week ?? '—')}</dd></div>
        <div><dt>Local</dt><dd>${escapeHtml(labelFor('location', o.location))}</dd></div>
        <div><dt>Equipamentos</dt><dd>${escapeHtml(
          o.location === 'academia'
            ? 'Todos (academia)'
            : ((o.equipment || []).map((eq) => labelFor('equipment', eq)).join(', ') || 'Somente peso corporal')
        )}</dd></div>
        ${o.limitations ? `<div class="student-onboarding__wide"><dt>Limitações</dt><dd>${escapeHtml(o.limitations)}</dd></div>` : ''}
      </dl>
    `
    : `<p class="field__hint">O aluno ainda não preencheu a anamnese. Peça para ele entrar em <strong>/aluno</strong> e responder o questionário; o treino é gerado na hora.</p>`;

  block.innerHTML = `
    <div class="student-access__head">
      <span class="field__label">Anamnese e treino gerado</span>
      <span class="badge ${completed ? 'badge--active' : 'badge--draft'}">${completed ? 'Anamnese feita' : 'Sem anamnese'}</span>
    </div>
    ${details}
    ${completed ? `
      <div class="student-access__actions">
        <button class="btn btn--secondary btn--sm" type="button" id="generate-student-workout">
          Gerar novo treino
        </button>
      </div>
      <p class="field__hint">
        Gera a partir da anamnese salva: usa a IA quando configurada no servidor
        ou o gerador local. O treino ativo atual é arquivado.
      </p>` : ''}
    ${student.has_access
      ? `<p class="field__hint">Login do aluno: <span class="text-mono">${escapeHtml(student.login)}</span></p>`
      : `<p class="field__hint">O aluno cria a própria conta com usuário e senha em <strong>/aluno</strong>, ou entra pelo link individual.</p>`}
  `;

  const generateBtn = block.querySelector('#generate-student-workout');
  if (generateBtn) {
    generateBtn.addEventListener('click', async () => {
      if (generateBtn.disabled) return;
      generateBtn.disabled = true;
      const label = generateBtn.textContent;
      generateBtn.textContent = 'Gerando…';
      try {
        const res = await generateStudentWorkout(student.id);
        toast({
          message: res?.generated_with === 'ia'
            ? 'Novo treino gerado pela IA.'
            : 'Novo treino gerado e ativado.',
          type: 'success'
        });
        await refresh();
      } catch (err) {
        console.error('[students] Falha ao gerar treino:', err);
        toast({ message: err?.message || 'Não foi possível gerar o treino.', type: 'error' });
      } finally {
        generateBtn.disabled = false;
        generateBtn.textContent = label;
      }
    });
  }

  return block;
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
      ${isEdit ? '' : '<p class="field__hint">O aluno cria a própria conta em <strong>/aluno</strong>, responde a anamnese e recebe o treino gerado. Você também pode enviar o link individual depois de cadastrar.</p>'}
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

    // Anamnese respondida pelo aluno + geração/regeneração do treino.
    form.appendChild(buildStudentOnboardingBlock(student));

    // Link individual da área do aluno: copiar ou invalidar/gerar outro.
    const linkBlock = document.createElement('div');
    linkBlock.className = 'field student-link';
    linkBlock.innerHTML = `
      <label class="field__label" for="student-link-url">Link alternativo (entra sem login)</label>
      <div class="student-link__row">
        <input class="input student-link__input" id="student-link-url" type="text"
               readonly value="${escapeHtml(areaUrl(student))}"
               aria-label="Link individual da área do aluno">
        <button class="btn btn--secondary btn--sm" type="button" id="copy-student-link">Copiar</button>
      </div>
      <p class="field__hint">
        Quem abrir este link entra direto na área do aluno, sem usuário e senha.
        Gere um novo link para invalidar o antigo (útil se o link vazou).
      </p>
      <button class="btn btn--ghost btn--sm student-link__rotate" type="button" id="rotate-student-link">
        Gerar novo link
      </button>
    `;
    form.appendChild(linkBlock);

    const linkInput = linkBlock.querySelector('#student-link-url');
    const copyBtn = linkBlock.querySelector('#copy-student-link');
    const rotateBtn = linkBlock.querySelector('#rotate-student-link');
    linkInput.addEventListener('focus', () => linkInput.select());

    copyBtn.addEventListener('click', async () => {
      const ok = await copyText(linkInput.value);
      toast({
        message: ok ? 'Link copiado.' : 'Não foi possível copiar. Selecione o texto e copie manualmente.',
        type: ok ? 'success' : 'error'
      });
      if (ok) {
        copyBtn.textContent = 'Copiado!';
        setTimeout(() => { copyBtn.textContent = 'Copiar'; }, 1600);
      } else {
        linkInput.focus();
        linkInput.select();
      }
    });

    // Confirmação em dois cliques dentro do próprio modal (o modal.js só
    // permite um modal aberto por vez, então não abre outro por cima).
    let rotateArmed = false;
    let rotateTimer = null;
    rotateBtn.addEventListener('click', async () => {
      if (!rotateArmed) {
        rotateArmed = true;
        rotateBtn.textContent = 'Confirmar: gerar novo link (invalida o atual)';
        rotateTimer = setTimeout(() => {
          rotateArmed = false;
          rotateBtn.textContent = 'Gerar novo link';
        }, 5000);
        return;
      }
      clearTimeout(rotateTimer);
      rotateArmed = false;
      rotateBtn.disabled = true;
      rotateBtn.textContent = 'Gerando…';
      try {
        const updated = await rotateStudentToken(student.id);
        student.access_token = updated.access_token;
        linkInput.value = areaUrl(updated);
        toast({ message: 'Novo link gerado. O link antigo deixou de funcionar.', type: 'success' });
        await refresh();
      } catch (err) {
        console.error('[students] Falha ao gerar novo link:', err);
        toast({ message: err?.message || 'Não foi possível gerar um novo link.', type: 'error' });
      } finally {
        rotateBtn.disabled = false;
        rotateBtn.textContent = 'Gerar novo link';
      }
    });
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
        toast({
          message: 'Aluno cadastrado. Ele já pode criar a conta em /aluno.',
          type: 'success'
        });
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

// A confirmação em si (modal, loading, erro, fechar) vem de confirm.js.
function openArchiveConfirm(student) {
  openConfirm({
    title: 'Arquivar aluno',
    message: `
      Ao arquivar <strong class="text-primary">${escapeHtml(student.name)}</strong>,
      o aluno será marcado como <strong>inativo</strong> e não aparecerá mais
      na lista de ativos. Você pode reativá-lo depois.
    `,
    confirmLabel: 'Arquivar',
    loadingLabel: 'Arquivando…',
    danger: true,
    onConfirm: async () => {
      await archiveStudent(student.id);
      toast({ message: 'Aluno arquivado.', type: 'success' });
      await refresh();
    }
  });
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

/* ---------- Deep link do filtro (?status=em-risco) ---------- */

function syncStatusUrl() {
  const url = new URL(window.location.href);
  if (filters.status === 'all') url.searchParams.delete('status');
  else url.searchParams.set('status', filters.status);
  window.history.replaceState(null, '', url);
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

  const params = new URLSearchParams(window.location.search);
  const initialStatus = params.get('status');
  if (['ativo', 'inativo', 'em-risco'].includes(initialStatus)) {
    filters.status = initialStatus;
    refs.filter.value = initialStatus;
  }

  // Deep links da busca rápida:
  //   ?buscar=Ana   → pré-preenche a busca
  //   ?aluno=3      → abre o modal de edição do aluno após carregar
  //   ?novo=1       → abre o modal de novo aluno
  const initialQuery = params.get('buscar') || params.get('q');
  if (initialQuery) {
    filters.query = initialQuery;
    refs.search.value = initialQuery;
  }
  const editId = Number(params.get('aluno'));
  const wantsNew = params.get('novo') === '1';
  let cleanUrl = false;

  if (Number.isInteger(editId) && editId > 0) {
    pendingEditId = editId;
    params.delete('aluno');
    cleanUrl = true;
  }
  if (wantsNew) {
    params.delete('novo');
    cleanUrl = true;
  }
  if (cleanUrl) {
    const qs = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    if (wantsNew) openStudentForm(null);
  }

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
    syncStatusUrl();
    render();
  });
  refs.tableBody.addEventListener('click', onTableClick);
  refs.empty.addEventListener('click', (e) => {
    if (e.target.closest('#empty-new-student-btn')) openStudentForm(null);
  });

  render(); // mostra loading (isInitialLoad === true)
  refresh();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}