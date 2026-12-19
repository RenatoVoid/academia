// ============================================================
// modal.js — modal reutilizável
// ------------------------------------------------------------
// Uso:
//   const m = openModal({ title: 'Novo aluno', size: 'md' });
//   m.body.appendChild(formEl);
//   m.footer.appendChild(cancelBtn);
//   m.footer.appendChild(saveBtn);
//   // ...
//   m.close();
//
// Recursos: click no backdrop fecha, Esc fecha, foco inicial no
// primeiro campo, retorno de foco ao fechar, scroll do body
// travado, focus trap básico (Tab/Shift+Tab).
// ============================================================

const SIZE_CLASSES = { sm: 'modal--sm', md: 'modal--md', lg: 'modal--lg' };

let activeModalClose = null;

export function openModal({ title = '', size = 'md' } = {}) {
  // Garante que só existe um modal por vez
  if (activeModalClose) activeModalClose();

  const previouslyFocused = document.activeElement;

  const root = document.createElement('div');
  root.className = 'modal-backdrop';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.innerHTML = `
    <div class="modal ${SIZE_CLASSES[size] || SIZE_CLASSES.md}" role="document">
      <header class="modal__header">
        <h2 class="modal__title"></h2>
        <button class="modal__close" type="button" aria-label="Fechar">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
               stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6L6 18M6 6l12 12"/>
          </svg>
        </button>
      </header>
      <div class="modal__body"></div>
      <footer class="modal__footer"></footer>
    </div>
  `;

  root.querySelector('.modal__title').textContent = title;

  const dialog = root.querySelector('.modal');
  const closeBtn = root.querySelector('.modal__close');
  const body = root.querySelector('.modal__body');
  const footer = root.querySelector('.modal__footer');

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    root.remove();
    document.body.classList.remove('modal-open');
    activeModalClose = null;
    if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
      previouslyFocused.focus();
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'Tab') {
      // Focus trap básico
      const focusable = root.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), ' +
        'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  closeBtn.addEventListener('click', close);
  root.addEventListener('click', (e) => {
    // Só fecha se o clique foi no backdrop (não no dialog)
    if (e.target === root) close();
  });
  document.addEventListener('keydown', onKeyDown);

  document.body.appendChild(root);
  document.body.classList.add('modal-open');
  activeModalClose = close;

  // Foco inicial: primeiro input do body, senão o botão fechar
  requestAnimationFrame(() => {
    const firstField = body.querySelector('input, textarea, select, button');
    (firstField || closeBtn).focus();
  });

  return { root, dialog, body, footer, close };
}

export function closeModal() {
  if (activeModalClose) activeModalClose();
}