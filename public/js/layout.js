// Renderiza navbar + sidebar em qualquer página do personal trainer.
// Cada página define <body data-page="..."> e inclui este módulo.
// A área pública do aluno (data-page="student-view") NÃO usa este shell.

import { getFeedbackThreads, getProfile, logout } from './api.js';
import { initCommandPalette } from './command-palette.js';
import { toast } from './toast.js';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Visão geral', href: '/dashboard',  icon: 'dashboard' },
  { id: 'students',  label: 'Alunos',      href: '/students',   icon: 'students'  },
  { id: 'workouts',  label: 'Treinos',     href: '/workouts',   icon: 'workouts'  },
  { id: 'comments',  label: 'Comentários', href: '/comments',   icon: 'comments'  },
  { id: 'settings',  label: 'Configurações', href: '/settings', icon: 'settings'  }
];

// Ícones inline. O emblema do Grimório vem do arquivo SVG (fonte única de verdade).
const ICONS = {
  menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>`,
  dashboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>`,
  students: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  workouts: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11"/><path d="M17.5 6.5v11"/><path d="M3 9v6"/><path d="M21 9v6"/><path d="M6.5 12h11"/></svg>`,
  comments: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 8.92a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08A1.65 1.65 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`
};

// Iniciais para o avatar do perfil (ex.: "Renato Silva" → "RS").
function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

const LOGOUT_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`;

function buildNavbar() {
  return `
    <div class="navbar__brand">
      <button class="navbar__menu-btn" id="menu-toggle" aria-label="Abrir menu" aria-controls="sidebar" aria-expanded="false">
        ${ICONS.menu}
      </button>
      <a href="/dashboard" class="navbar__logo" aria-label="Grimório — Visão geral">
        <img src="/assets/grimorio.svg" alt="" class="navbar__mark" width="34" height="34">
        <span class="navbar__name">Grimório</span>
      </a>
    </div>
    <div class="navbar__right">
      <button class="navbar__cmd" type="button" data-command-open
              aria-label="Buscar alunos, treinos, páginas e ações (Ctrl+K)"
              title="Buscar — Ctrl+K">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/>
        </svg>
        <span class="navbar__cmd-label">Buscar</span>
        <kbd class="navbar__cmd-kbd">Ctrl K</kbd>
      </button>
      <a class="navbar__profile" href="/settings" title="Perfil e configurações" aria-label="Perfil e configurações">
        <span class="navbar__avatar" data-role="profile-avatar" aria-hidden="true">…</span>
        <span class="navbar__user" data-role="profile-name">Minha conta</span>
      </a>
      <button class="navbar__logout" type="button" id="logout-btn"
              title="Sair da conta" aria-label="Sair da conta">
        ${LOGOUT_ICON}
      </button>
    </div>
  `;
}

function buildSidebarNav(activeId) {
  const items = NAV_ITEMS.map(item => {
    const isActive = item.id === activeId;
    return `
      <a href="${item.href}"
         class="sidebar__item${isActive ? ' is-active' : ''}"
         ${isActive ? 'aria-current="page"' : ''}>
        <span class="sidebar__icon">${ICONS[item.icon]}</span>
        <span class="sidebar__label">${item.label}</span>
        ${item.id === 'comments' ? '<span class="sidebar__badge" data-role="comments-badge" hidden></span>' : ''}
      </a>
    `;
  }).join('');

  return `<nav class="sidebar__nav" aria-label="Navegação principal">${items}</nav>
    <div class="sidebar__foot" aria-hidden="true">
      <span class="sidebar__foot-dot"></span>
      <span class="sidebar__foot-text">Grimório · área do personal</span>
      <span class="sidebar__foot-ver">v0.1</span>
    </div>`;
}

// Mostra no menu lateral quantas conversas estão aguardando resposta.
// Atualiza sozinho quando comments.js avisa que uma thread foi respondida.
async function refreshCommentsBadge() {
  const badge = document.querySelector('[data-role="comments-badge"]');
  if (!badge) return;
  try {
    const threads = await getFeedbackThreads();
    const awaiting = threads.filter((t) => t.awaiting_reply).length;
    if (awaiting === 0) {
      badge.hidden = true;
      badge.textContent = '';
      badge.removeAttribute('aria-label');
      return;
    }
    badge.textContent = awaiting > 99 ? '99+' : String(awaiting);
    badge.hidden = false;
    badge.setAttribute('aria-label', `${awaiting} aguardando resposta`);
  } catch {
    badge.hidden = true;
  }
}

// Nome do perfil no topo (editável em /settings). Mantém o placeholder
// até o perfil carregar e reage a mudanças/importações de backup.
async function refreshProfileName() {
  const el = document.querySelector('[data-role="profile-name"]');
  const avatar = document.querySelector('[data-role="profile-avatar"]');
  if (!el) return;
  try {
    const profile = await getProfile();
    if (profile?.name) {
      el.textContent = profile.name;
      if (avatar) avatar.textContent = initials(profile.name);
    }
  } catch {
    // mantém o nome atual
  }
}

// Sai da conta: apaga a sessão no servidor, limpa o cookie e volta ao login.
async function handleLogout(button) {
  if (!button || button.disabled) return;
  button.disabled = true;
  try {
    await logout();
    window.location.replace('/login');
  } catch (err) {
    console.error('[layout] Falha ao sair:', err);
    button.disabled = false;
    toast({ message: 'Não foi possível sair. Tente novamente.', type: 'error' });
  }
}

function initShell() {
  const pageId = document.body.dataset.page;
  if (!pageId || pageId === 'student-view' || pageId === 'login') return;

  const navbarEl = document.getElementById('navbar');
  const sidebarEl = document.getElementById('sidebar');

  if (navbarEl) navbarEl.innerHTML = buildNavbar();
  if (sidebarEl) sidebarEl.innerHTML = buildSidebarNav(pageId);
  document.getElementById('logout-btn')?.addEventListener('click', (e) => {
    handleLogout(e.currentTarget);
  });
  initCommandPalette();
  refreshProfileName();
  refreshCommentsBadge();
  window.addEventListener('grimorio:threads-updated', refreshCommentsBadge);
  window.addEventListener('grimorio:profile-updated', refreshProfileName);

  // Ao voltar pelo histórico (bfcache do navegador), revalida nome e badge
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    refreshProfileName();
    refreshCommentsBadge();
  });

  // Drawer mobile (toggle + backdrop + fechar ao clicar num link)
  const toggle = document.getElementById('menu-toggle');
  const sidebar = sidebarEl;

  if (toggle && sidebar) {
    const backdrop = document.createElement('div');
    backdrop.className = 'sidebar-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    document.body.appendChild(backdrop);

    const open = () => {
      sidebar.classList.add('is-open');
      backdrop.classList.add('is-visible');
      toggle.setAttribute('aria-expanded', 'true');
      toggle.setAttribute('aria-label', 'Fechar menu');
      document.body.classList.add('nav-open'); // trava o scroll do fundo no mobile
    };
    const close = (restoreFocus = false) => {
      if (!sidebar.classList.contains('is-open')) return;
      sidebar.classList.remove('is-open');
      backdrop.classList.remove('is-visible');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Abrir menu');
      document.body.classList.remove('nav-open');
      if (restoreFocus) toggle.focus();
    };

    toggle.addEventListener('click', () => {
      sidebar.classList.contains('is-open') ? close() : open();
    });

    backdrop.addEventListener('click', () => close(true));

    sidebar.addEventListener('click', (e) => {
      if (e.target.closest('a')) close();
    });

    // Fecha ao apertar Esc (devolvendo o foco ao botão do menu)
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebar.classList.contains('is-open')) {
        close(true);
      }
    });

    // Se a tela crescer (girar tablet / redimensionar), o drawer some
    // e o body volta a rolar normalmente.
    window.addEventListener('resize', () => {
      if (window.innerWidth > 767) close();
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initShell);
} else {
  initShell();
}