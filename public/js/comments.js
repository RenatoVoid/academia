// ============================================================
// comments.js — controlador da página /comments
// ------------------------------------------------------------
// O admin vê as conversas deixadas pelos alunos ao registrar
// treinos (threads aluno ⇄ admin) e responde direto no card.
//
//  - agrupa por thread (um execution_log com feedback = um card);
//  - destaca as que estão "Aguardando resposta" (última mensagem
//    é do aluno) — awaiting_reply vem calculado pela API;
//  - busca por aluno/treino/sessão/exercício/mensagem + filtro
//    por situação;
//  - rascunhos de resposta ficam em memória (Map) e sobrevivem a
//    re-renderizações causadas por busca/filtro/resposta.
// ============================================================

import { getFeedbackThreads, addFeedback } from './api.js';
import { toast } from './toast.js';

/* ---------- Estado ---------- */

let threads = [];          // execuções enriquecidas com feedback
const filters = { query: '', status: 'all' }; // all | awaiting | replied
const drafts = new Map();  // execution_log_id -> texto digitado na resposta
let focusThreadId = null;  // ?thread=ID — rola até o card e foca a resposta

/* ---------- Refs de DOM ---------- */

let refs = {};

/* ---------- Ícones inline ---------- */

const ICONS = {
  comments: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>`,
  warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  send: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg>`
};

/* ---------- Helpers ---------- */

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPE_MAP[c]);

const normalize = (s) =>
  String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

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

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

/* ---------- Filtro ---------- */

function applyFilters(list) {
  const q = normalize(filters.query);
  return list.filter((t) => {
    if (filters.status === 'awaiting' && !t.awaiting_reply) return false;
    if (filters.status === 'replied' && t.awaiting_reply) return false;
    if (!q) return true;

    const hay = normalize(
      [
        t.student_name,
        t.workout_name,
        t.session_name,
        ...(t.feedback || []).map((f) => f.message),
        ...(t.exercises || []).map((e) => e.exercise_name)
      ]
        .filter(Boolean)
        .join(' ')
    );
    return hay.includes(q);
  });
}

function updateFilterOptions() {
  const opts = refs.filter.options;
  if (opts.length < 3) return;
  const total = threads.length;
  const awaiting = threads.filter((t) => t.awaiting_reply).length;
  opts[0].textContent = `Todos (${total})`;
  opts[1].textContent = `Aguardando resposta (${awaiting})`;
  opts[2].textContent = `Respondidos (${total - awaiting})`;
}

// Mantém o filtro na URL (?filtro=aguardando|respondidos) para o
// dashboard poder mandar direto para a fila certa e o reload preservar.
function syncFilterUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete('status');
  url.searchParams.delete('thread');
  if (filters.status === 'all') {
    url.searchParams.delete('filtro');
  } else {
    url.searchParams.set('filtro', filters.status === 'awaiting' ? 'aguardando' : 'respondidos');
  }
  window.history.replaceState(null, '', url);
}

// Deep link do dashboard (/comments?thread=5): destaca o card e
// coloca o cursor direto na resposta daquela conversa.
function focusThread(threadId) {
  const card = refs.threadsRoot.querySelector(`.thread-card[data-log-id="${threadId}"]`);
  if (!card) return;
  card.classList.add('is-highlight');
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const input = card.querySelector('[data-reply-input]');
  if (input) input.focus({ preventScroll: true });
  card.addEventListener('animationend', () => card.classList.remove('is-highlight'), { once: true });
}

/* ---------- Render ---------- */

function emptyMarkup(icon, title, text, extra = '') {
  return `
    <div class="empty-state__icon" aria-hidden="true">${icon}</div>
    <h2 class="empty-state__title">${escapeHtml(title)}</h2>
    <p class="empty-state__text">${escapeHtml(text)}</p>
    ${extra}
  `;
}

function renderBubble(fb) {
  // Qualquer autor que não seja o aluno é o admin (inclui registros antigos 'personal').
  const isStaff = fb.author_role !== 'aluno';
  const who = isStaff ? 'Você (admin)' : 'Aluno';
  return `
    <div class="feedback-msg feedback-msg--${isStaff ? 'personal' : 'aluno'}">
      <div class="feedback-msg__meta">${who} · ${formatShort(fb.created_at)}</div>
      <p class="feedback-msg__text">${escapeHtml(fb.message)}</p>
    </div>
  `;
}

function renderThreadCard(t) {
  const awaiting = t.awaiting_reply;
  const draft = drafts.get(t.id) || '';
  const studentName = t.student_name || 'Aluno removido';

  const exercises = t.exercises.length
    ? `<div class="thread-card__exercises" aria-label="Exercícios registrados">
        ${t.exercises
          .map(
            (ex) => `
          <span class="chip">${escapeHtml(ex.exercise_name)}
            <span class="chip__meta">${ex.sets_done} ${ex.sets_done === 1 ? 'série' : 'séries'}${ex.load_used ? ` · ${escapeHtml(ex.load_used)}` : ''}</span>
          </span>`
          )
          .join('')}
      </div>`
    : '';

  const badge = awaiting
    ? '<span class="badge badge--at-risk">Aguardando resposta</span>'
    : '<span class="badge badge--active">Respondido</span>';

  return `
    <article class="card thread-card" data-log-id="${t.id}">
      <header class="thread-card__head">
        <div class="thread-card__who">
          <span class="avatar" aria-hidden="true">${escapeHtml(initials(t.student_name))}</span>
          <div class="thread-card__who-text">
            <h2 class="thread-card__name">${escapeHtml(studentName)}</h2>
            <p class="thread-card__meta text-xs text-muted">
              ${escapeHtml(t.workout_name || 'Treino excluído')} · ${escapeHtml(t.session_name || 'Sessão')}
              · treinou em ${formatDateTime(t.performed_at)}
            </p>
          </div>
        </div>
        ${badge}
      </header>

      ${exercises}

      <div class="feedback-thread" role="log" aria-label="Mensagens com ${escapeHtml(studentName)}">
        ${t.feedback.map(renderBubble).join('')}
      </div>

      <form class="thread-card__form" data-reply-form="${t.id}" novalidate>
        <label class="sr-only" for="reply-${t.id}">Responder ${escapeHtml(studentName)}</label>
        <textarea class="textarea thread-card__input" id="reply-${t.id}" rows="2" maxlength="1000"
                  placeholder="${awaiting ? 'Responder ao aluno…' : 'Adicionar outra mensagem…'}"
                  data-reply-input="${t.id}">${escapeHtml(draft)}</textarea>
        <div class="thread-card__form-footer">
          <p class="thread-error" data-reply-error="${t.id}" role="alert"></p>
          <button class="btn btn--primary btn--sm" type="submit">${ICONS.send} ${awaiting ? 'Responder' : 'Enviar mensagem'}</button>
        </div>
      </form>
    </article>
  `;
}

function render() {
  refs.loading.classList.add('hidden');
  refs.error.classList.add('hidden');

  if (threads.length === 0) {
    refs.root.classList.add('hidden');
    refs.emptyGlobal.innerHTML = emptyMarkup(
      ICONS.comments,
      'Nenhum comentário ainda',
      'Quando um aluno registrar um treino e deixar um comentário, ele aparece aqui para você responder.'
    );
    refs.emptyGlobal.classList.remove('hidden');
    return;
  }

  refs.emptyGlobal.classList.add('hidden');
  refs.root.classList.remove('hidden');
  updateFilterOptions();

  const filtered = applyFilters(threads);
  if (filtered.length === 0) {
    refs.threadsRoot.innerHTML = '';
    refs.emptyFiltered.innerHTML = emptyMarkup(
      ICONS.search,
      'Nenhum comentário encontrado',
      'Ajuste a busca ou o filtro para ver outras conversas.',
      '<button class="btn btn--secondary btn--sm" type="button" data-action="clear-filters">Limpar filtros</button>'
    );
    refs.emptyFiltered.classList.remove('hidden');
    return;
  }

  refs.emptyFiltered.classList.add('hidden');
  refs.threadsRoot.innerHTML = `<div class="thread-list">
    ${filtered.map(renderThreadCard).join('')}
  </div>`;
}

function renderError() {
  refs.loading.classList.add('hidden');
  refs.root.classList.add('hidden');
  refs.emptyGlobal.classList.add('hidden');
  refs.error.innerHTML = `
    <div class="empty-state__icon" aria-hidden="true">${ICONS.warning}</div>
    <h2 class="empty-state__title">Erro ao carregar</h2>
    <p class="empty-state__text">Não foi possível carregar os comentários. Tente novamente.</p>
    <button class="btn btn--secondary btn--sm" type="button" id="retry-btn">Tentar novamente</button>
  `;
  refs.error.classList.remove('hidden');
  refs.error.querySelector('#retry-btn').addEventListener('click', loadThreads);
}

/* ---------- Ações ---------- */

async function loadThreads() {
  refs.error.classList.add('hidden');
  refs.root.classList.add('hidden');
  refs.emptyGlobal.classList.add('hidden');
  refs.loading.classList.remove('hidden');
  drafts.clear();

  try {
    threads = await getFeedbackThreads();
    render();
    if (focusThreadId != null) {
      const target = focusThreadId;
      focusThreadId = null;
      requestAnimationFrame(() => focusThread(target));
    }
  } catch (err) {
    console.error('[comments] Falha ao carregar comentários:', err);
    renderError();
  }
}

async function onReplySubmit(form) {
  const threadId = Number(form.dataset.replyForm);
  const thread = threads.find((t) => t.id === threadId);
  if (!thread) return;

  const input = form.querySelector('[data-reply-input]');
  const button = form.querySelector('button[type="submit"]');
  const errorEl = form.querySelector('[data-reply-error]');
  if (!input || !button || button.disabled) return;

  const message = (drafts.get(threadId) ?? input.value ?? '').trim();
  if (!message) {
    if (errorEl) errorEl.textContent = 'Escreva uma resposta antes de enviar.';
    input.focus();
    return;
  }
  if (message.length > 1000) {
    if (errorEl) errorEl.textContent = 'Resposta é muito longa (máx. 1000).';
    input.focus();
    return;
  }
  if (errorEl) errorEl.textContent = '';

  button.disabled = true;
  const originalHtml = button.innerHTML;
  button.textContent = 'Enviando…';
  input.disabled = true;

  try {
    const fb = await addFeedback({
      execution_log_id: thread.id,
      author_role: 'admin',
      message
    });

    thread.feedback.push(fb);
    thread.awaiting_reply = false;
    thread.last_activity_at = fb.created_at;

    // Mesma ordenação do GET: última atividade da thread primeiro.
    threads.sort(
      (a, b) =>
        (new Date(b.last_activity_at) - new Date(a.last_activity_at)) || b.id - a.id
    );

    drafts.delete(threadId);
    toast({ message: 'Resposta enviada.', type: 'success' });
    // Atualiza o badge de "aguardando resposta" no menu lateral.
    window.dispatchEvent(new CustomEvent('grimorio:threads-updated'));

    // Re-render completo preserva os rascunhos das outras threads (Map).
    render();

    // Se a thread continua visível (o filtro pode tê-la escondido ao
    // deixar de aguardar resposta), devolve o foco para a resposta.
    const newInput = document.getElementById(`reply-${thread.id}`);
    if (newInput) newInput.focus();
    else refs.filter.focus();
  } catch (err) {
    console.error('[comments] Falha ao responder:', err);
    if (errorEl) errorEl.textContent = err?.message || 'Não foi possível enviar a resposta.';
    toast({ message: err?.message || 'Não foi possível enviar a resposta.', type: 'error' });
    button.disabled = false;
    button.innerHTML = originalHtml;
    input.disabled = false;
    input.focus();
  }
}

/* ---------- Eventos ---------- */

function onSearchInput() {
  filters.query = refs.search.value;
  render();
}

function onFilterChange() {
  filters.status = refs.filter.value;
  syncFilterUrl();
  render();
}

function onRootClick(e) {
  const btn = e.target.closest('button[data-action="clear-filters"]');
  if (!btn) return;
  filters.query = '';
  filters.status = 'all';
  refs.search.value = '';
  refs.filter.value = 'all';
  syncFilterUrl();
  render();
  refs.search.focus();
}

function onRootSubmit(e) {
  const form = e.target;
  if (!form.matches || !form.matches('form[data-reply-form]')) return;
  e.preventDefault();
  onReplySubmit(form);
}

function onRootInput(e) {
  const t = e.target;
  if (!t || !t.matches || !t.matches('[data-reply-input]')) return;
  const threadId = Number(t.dataset.replyInput);
  drafts.set(threadId, t.value);
  const errorEl = t.closest('form')?.querySelector('[data-reply-error]');
  if (errorEl) errorEl.textContent = '';
}

/* ---------- Init ---------- */

function init() {
  refs = {
    loading: document.getElementById('loading-state'),
    error: document.getElementById('error-state'),
    emptyGlobal: document.getElementById('empty-global'),
    root: document.getElementById('comments-root'),
    search: document.getElementById('comments-search'),
    filter: document.getElementById('comments-filter'),
    threadsRoot: document.getElementById('threads-root'),
    emptyFiltered: document.getElementById('empty-filtered')
  };

  // Deep links: ?filtro=aguardando|respondidos e ?thread=ID
  const params = new URLSearchParams(window.location.search);
  const filtro = params.get('filtro') || params.get('status');
  const statusMap = {
    aguardando: 'awaiting',
    awaiting: 'awaiting',
    respondidos: 'replied',
    replied: 'replied'
  };
  if (statusMap[filtro]) {
    filters.status = statusMap[filtro];
    refs.filter.value = filters.status;
  }
  const threadParam = Number(params.get('thread'));
  if (threadParam > 0) focusThreadId = threadParam;

  refs.search.addEventListener('input', onSearchInput);
  refs.filter.addEventListener('change', onFilterChange);
  refs.root.addEventListener('click', onRootClick);
  refs.root.addEventListener('submit', onRootSubmit);
  refs.root.addEventListener('input', onRootInput);

  loadThreads();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
