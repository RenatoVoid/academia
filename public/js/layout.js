// Renderiza navbar + sidebar em qualquer página do personal trainer.
// Cada página define <body data-page="..."> e inclui este módulo.
// A área pública do aluno (data-page="student-view") NÃO usa este shell.

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard',   href: '/dashboard',  icon: 'dashboard' },
  { id: 'students',  label: 'Alunos',      href: '/students',   icon: 'students'  },
  { id: 'workouts',  label: 'Treinos',     href: '/workouts',   icon: 'workouts'  },
  { id: 'comments',  label: 'Comentários', href: '/comments',   icon: 'comments'  }
];

// Ícones inline. O trevo do navbar vem do arquivo SVG (fonte única de verdade).
const ICONS = {
  menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>`,
  dashboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>`,
  students: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  workouts: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11"/><path d="M17.5 6.5v11"/><path d="M3 9v6"/><path d="M21 9v6"/><path d="M6.5 12h11"/></svg>`,
  comments: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`
};

// Placeholder até o auth entrar. Quando entrar, trocar por:
//   const { name } = await getCurrentUser();
const CURRENT_USER_NAME = 'Personal Trainer';

function buildNavbar() {
  return `
    <div class="navbar__brand">
      <button class="navbar__menu-btn" id="menu-toggle" aria-label="Abrir menu" aria-controls="sidebar" aria-expanded="false">
        ${ICONS.menu}
      </button>
      <a href="/dashboard" class="navbar__logo" aria-label="PersonalApp — Dashboard">
        <img src="/assets/clover.svg" alt="" class="navbar__clover" width="28" height="28">
        <span class="navbar__name">PersonalApp</span>
      </a>
    </div>
    <div class="navbar__right">
      <span class="navbar__user">${CURRENT_USER_NAME}</span>
      <button class="btn btn--ghost btn--sm" type="button" disabled title="Disponível em breve">Sair</button>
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
      </a>
    `;
  }).join('');

  return `<nav class="sidebar__nav" aria-label="Navegação principal">${items}</nav>`;
}

function initShell() {
  const pageId = document.body.dataset.page;
  if (!pageId || pageId === 'student-view') return;

  const navbarEl = document.getElementById('navbar');
  const sidebarEl = document.getElementById('sidebar');

  if (navbarEl) navbarEl.innerHTML = buildNavbar();
  if (sidebarEl) sidebarEl.innerHTML = buildSidebarNav(pageId);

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
    };
    const close = () => {
      sidebar.classList.remove('is-open');
      backdrop.classList.remove('is-visible');
      toggle.setAttribute('aria-expanded', 'false');
    };

    toggle.addEventListener('click', () => {
      sidebar.classList.contains('is-open') ? close() : open();
    });

    backdrop.addEventListener('click', close);

    sidebar.addEventListener('click', (e) => {
      if (e.target.closest('a')) close();
    });

    // Fecha ao apertar Esc
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initShell);
} else {
  initShell();
}