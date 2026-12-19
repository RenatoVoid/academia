// ============================================================
// toast.js — notificações efêmeras (canto inferior direito)
// Uso: toast({ message: 'Aluno criado', type: 'success' })
// ============================================================

let container = null;

function ensureContainer() {
  if (container && document.body.contains(container)) return container;
  container = document.createElement('div');
  container.id = 'toast-container';
  container.className = 'toast-container';
  document.body.appendChild(container);
  return container;
}

export function toast({ message, type = 'success', duration = 3200 }) {
  const root = ensureContainer();

  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.textContent = message;
  root.appendChild(el);

  const remove = () => {
    el.classList.add('toast--leaving');
    el.addEventListener('animationend', () => el.remove(), { once: true });
    // Fallback caso o animationend não dispare
    setTimeout(() => el.remove(), 300);
  };

  setTimeout(remove, duration);
}