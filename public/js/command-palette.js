// ============================================================
// command-palette.js — busca rápida global (Ctrl/Cmd+K, "/" ou botão)
// ------------------------------------------------------------
// Abre uma paleta com:
//  - ações (novo aluno, novo treino, comentários aguardando…);
//  - páginas do app;
//  - alunos (abre o modal de edição via /students?aluno=ID);
//  - treinos (abre o editor via /workouts/ID).
// Busca sem diferenciar acentos/maiúsculas; teclado: ↑ ↓ Enter Esc.
// Carregada pelo layout.js em todas as páginas do personal.
// ============================================================

import { getStudents, getWorkouts } from './mock-api.js';

const GROUP_ICONS = {
  'Ações': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z"/></svg>`,
  'Alunos': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  'Treinos': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11"/><path d="M17.5 6.5v11"/><path d="M3 9v6"/><path d="M21 9v6"/><path d="M6.5 12h11"/></svg>`,
  'Páginas': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>`
};

const STUDENT_STATUS = { ativo: 'Ativo', inativo: 'Inativo', 'em-risco': 'Em risco' };
const WORKOUT_STATUS = { ativo: 'Ativo', rascunho: 'Rascunho', arquivado: 'Arquivado' };

let initialized = false;
let backdrop = null;
let input = null;
let listEl = null;

let isOpen = false;
let previousFocus = null;
let activeIndex = 0;
let visibleItems = [];

let studentItems = [];
let workoutItems = [];
let dynamicLoaded = false;
let dynamicSeq = 0;

/* ---------- Helpers ---------- */

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Busca tolerante: "joao" acha "João", "treino a" acha "Treino A".
function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/* ---------- Itens estáticos (ações + páginas) ---------- */

const ACTION_ITEMS = [
  {
    group: 'Ações',
    label: 'Novo aluno',
    hint: 'Cadastrar um aluno',
    href: '/students?novo=1',
    keywords: 'novo aluno cadastrar criar adicionar estudante cliente'
  },
  {
    group: 'Ações',
    label: 'Novo treino',
    hint: 'Prescrever um treino',
    href: '/workouts?novo=1',
    keywords: 'novo treino criar prescrever montar ficha'
  },
  {
    group: 'Ações',
    label: 'Comentários aguardando resposta',
    hint: 'Conversas pendentes com alunos',
    href: '/comments?filtro=aguardando',
    keywords: 'comentarios aguardando responder mensagens feedback pendentes'
  },
  {
    group: 'Ações',
    label: 'Área do aluno',
    hint: 'Abrir a visão pública do aluno',
    href: '/student-view',
    keywords: 'area do aluno registrar treino visao publica estudante'
  }
];

const PAGE_ITEMS = [
  {
    group: 'Páginas',
    label: 'Dashboard',
    hint: 'Visão geral dos alunos',
    href: '/dashboard',
    keywords: 'dashboard inicio painel visao geral resumo'
  },
  {
    group: 'Páginas',
    label: 'Alunos',
    hint: 'Gerenciar alunos',
    href: '/students',
    keywords: 'alunos estudantes lista gerenciar'
  },
  {
    group: 'Páginas',
    label: 'Treinos',
    hint: 'Prescrever treinos',
    href: '/workouts',
    keywords: 'treinos fichas exercicios sessoes'
  },
  {
    group: 'Páginas',
    label: 'Comentários',
    hint: 'Conversas com alunos',
    href: '/comments',
    keywords: 'comentarios mensagens feedback conversas'
  },
  {
    group: 'Páginas',
    label: 'Configurações',
    hint: 'Perfil, backup e atalhos',
    href: '/settings',
    keywords: 'configuracoes perfil backup exportar importar restaurar ajustes'
  }
];

/* ---------- Itens dinâmicos (alunos + treinos) ---------- */

async function refreshDynamicItems() {
  const seq = ++dynamicSeq;
  try {
    const [students, workouts] = await Promise.all([getStudents(), getWorkouts()]);
    if (seq !== dynamicSeq) return; // resposta antiga: descarta

    const studentNames = new Map();
    studentItems = students.map((s) => {
      studentNames.set(s.id, s.name);
      const status = STUDENT_STATUS[s.status] || s.status;
      const hintParts = [status];
      if (s.goal) hintParts.push(s.goal);
      if (s.email) hintParts.push(s.email);
      return {
        group: 'Alunos',
        label: s.name,
        hint: hintParts.join(' · '),
        href: `/students?aluno=${s.id}`,
        keywords: `${s.name} ${s.email || ''} ${s.phone || ''} ${s.goal || ''} aluno ${status}`
      };
    });

    workoutItems = workouts.map((w) => {
      const studentName = studentNames.get(w.student_id) || 'Aluno';
      const status = WORKOUT_STATUS[w.status] || w.status;
      const sessionLabel = w.session_count === 1 ? 'sessão' : 'sessões';
      return {
        group: 'Treinos',
        label: w.name,
        hint: `${studentName} · ${status} · ${w.session_count} ${sessionLabel}`,
        href: `/workouts/${w.id}`,
        keywords: `${w.name} ${studentName} ${w.goal || ''} treino ${status}`
      };
    });

    dynamicLoaded = true;
  } catch (err) {
    console.error('[command-palette] Falha ao carregar alunos/treinos:', err);
    dynamicLoaded = true; // evita ficar em "Carregando…" para sempre
  }
  if (isOpen) renderList();
}

/* ---------- Filtro / ordenação ---------- */

function baseItems() {
  // Ordem padrão (busca vazia): ações → alunos → treinos → páginas
  return [...ACTION_ITEMS, ...studentItems, ...workoutItems, ...PAGE_ITEMS];
}

function getMatches(query) {
  const base = baseItems();
  const q = normalize(query).trim();

  if (!q) return base.slice(0, 40);

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored = [];

  base.forEach((item, idx) => {
    const haystack = normalize(`${item.label} ${item.hint || ''} ${item.keywords || ''}`);
    if (!tokens.every((t) => haystack.includes(t))) return;
    const label = normalize(item.label);
    let score = 2;
    if (label.startsWith(q)) score = 0;
    else if (label.includes(q)) score = 1;
    scored.push({ item, score, idx });
  });

  scored.sort((a, b) => a.score - b.score || a.idx - b.idx);
  return scored.map((entry) => entry.item);
}

/* ---------- Render da lista ---------- */

function setActive(index, { scroll = true } = {}) {
  if (!visibleItems.length) return;
  activeIndex = ((index % visibleItems.length) + visibleItems.length) % visibleItems.length;

  listEl.querySelectorAll('.palette__item').forEach((el) => {
    const isActive = Number(el.dataset.index) === activeIndex;
    el.classList.toggle('is-active', isActive);
    el.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  input.setAttribute('aria-activedescendant', `palette-opt-${activeIndex}`);
  if (scroll) {
    listEl
      .querySelector(`.palette__item[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }
}

function renderList() {
  const query = input.value;
  const items = getMatches(query);
  visibleItems = items;

  if (activeIndex >= items.length) activeIndex = Math.max(0, items.length - 1);

  let html = '';
  let lastGroup = '';
  items.forEach((item, index) => {
    if (item.group !== lastGroup) {
      html += `<div class="palette__group" role="presentation">${escapeHtml(item.group)}</div>`;
      lastGroup = item.group;
    }
    const active = index === activeIndex;
    html += `
      <button type="button" class="palette__item${active ? ' is-active' : ''}"
              id="palette-opt-${index}" role="option" aria-selected="${active}"
              data-index="${index}" tabindex="-1">
        <span class="palette__item-icon" aria-hidden="true">${GROUP_ICONS[item.group] || ''}</span>
        <span class="palette__item-text">
          <span class="palette__item-label">${escapeHtml(item.label)}</span>
          ${item.hint ? `<span class="palette__item-hint">${escapeHtml(item.hint)}</span>` : ''}
        </span>
        <svg class="palette__item-enter" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>
        </svg>
      </button>
    `;
  });

  if (!dynamicLoaded) {
    html += '<div class="palette__loading">Carregando alunos e treinos…</div>';
  }

  if (!items.length && dynamicLoaded) {
    html = `
      <div class="palette__empty">
        Nenhum resultado para <strong>“${escapeHtml(query.trim())}”</strong>.<br>
        Tente o nome de um aluno, treino, página ou ação.
      </div>
    `;
  }

  listEl.innerHTML = html;

  if (items.length) {
    input.setAttribute('aria-activedescendant', `palette-opt-${activeIndex}`);
  } else {
    input.removeAttribute('aria-activedescendant');
  }
}

/* ---------- Abrir / fechar ---------- */

function openPalette() {
  if (isOpen) return;
  if (document.querySelector('.modal-backdrop')) return; // não sobrepõe modal

  isOpen = true;
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  input.value = '';
  activeIndex = 0;
  visibleItems = [];

  backdrop.hidden = false;
  document.body.classList.add('palette-open');

  renderList();
  input.focus();
  refreshDynamicItems();
}

function closePalette({ restoreFocus = true } = {}) {
  if (!isOpen) return;
  isOpen = false;
  backdrop.hidden = true;
  document.body.classList.remove('palette-open');

  if (restoreFocus && previousFocus && document.contains(previousFocus)) {
    previousFocus.focus();
  }
}

function goToItem(item) {
  if (!item) return;
  closePalette({ restoreFocus: false });
  window.location.href = item.href;
}

/* ---------- Eventos ---------- */

function onInputKeydown(event) {
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    setActive(activeIndex + 1);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    setActive(activeIndex - 1);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    goToItem(visibleItems[activeIndex]);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closePalette();
  } else if (event.key === 'Tab') {
    // Mantém o foco no campo de busca (paleta é uma camada modal)
    event.preventDefault();
  }
}

function onDocumentKeydown(event) {
  const mod = event.ctrlKey || event.metaKey;

  // Ctrl/Cmd+K alterna a paleta em qualquer página do shell
  if (mod && !event.altKey && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    isOpen ? closePalette() : openPalette();
    return;
  }

  if (isOpen) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
    }
    return;
  }

  // "/" fora de campos de texto (com modal aberto, não interfere)
  if (event.key === '/' && !mod && !event.altKey) {
    const target = event.target;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
    if (document.querySelector('.modal-backdrop')) return;
    event.preventDefault();
    openPalette();
  }
}

/* ---------- Montagem e inicialização ---------- */

function buildDom() {
  backdrop = document.createElement('div');
  backdrop.className = 'palette-backdrop';
  backdrop.hidden = true;
  backdrop.innerHTML = `
    <div class="palette" role="dialog" aria-modal="true" aria-label="Busca rápida">
      <div class="palette__field">
        <svg class="palette__search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/>
        </svg>
        <input class="palette__input" id="palette-input" type="search"
               placeholder="Buscar aluno, treino, página ou ação…"
               aria-label="Buscar aluno, treino, página ou ação"
               aria-controls="command-palette-list" aria-autocomplete="list"
               autocomplete="off" spellcheck="false">
        <kbd class="palette__esc">Esc</kbd>
      </div>
      <div class="palette__list" id="command-palette-list" role="listbox" aria-label="Resultados"></div>
      <div class="palette__footer" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd> navegar</span>
        <span><kbd>Enter</kbd> abrir</span>
        <span><kbd>Esc</kbd> fechar</span>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  input = backdrop.querySelector('#palette-input');
  listEl = backdrop.querySelector('#command-palette-list');

  input.addEventListener('input', () => {
    activeIndex = 0;
    renderList(); // redefine activeIndex para 0 se necessário
  });
  input.addEventListener('keydown', onInputKeydown);

  // Clique fora fecha; clique num item navega
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) {
      event.preventDefault();
      closePalette();
    }
  });
  listEl.addEventListener('click', (event) => {
    const btn = event.target.closest('.palette__item');
    if (!btn) return;
    goToItem(visibleItems[Number(btn.dataset.index)]);
  });
  listEl.addEventListener('pointermove', (event) => {
    const btn = event.target.closest('.palette__item');
    if (!btn) return;
    const index = Number(btn.dataset.index);
    if (Number.isInteger(index) && index !== activeIndex) setActive(index, { scroll: false });
  });

  document.addEventListener('keydown', onDocumentKeydown);

  // O botão "Buscar" da navbar é recriado pelo layout; delegação cobre isso.
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-command-open]');
    if (!trigger) return;
    event.preventDefault();
    openPalette();
  });
}

export function initCommandPalette() {
  if (initialized) return;
  if (!document.body || document.body.dataset.page === 'student-view') return;
  initialized = true;
  buildDom();
}
