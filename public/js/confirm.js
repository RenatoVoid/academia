// ============================================================
// confirm.js — modal de confirmação reutilizável
// ------------------------------------------------------------
// Uso:
//   openConfirm({
//     title: 'Excluir treino',
//     message: 'Texto ou <strong>HTML</strong> da consequência.',
//     confirmLabel: 'Excluir',
//     loadingLabel: 'Excluindo…',
//     danger: true, // false → botão primário (ação não destrutiva)
//     onConfirm: async () => {
//       await algumaAcao();
//       toast({ message: 'Feito.', type: 'success' });
//       await refresh();
//     }
//   });
//
// Responsabilidades:
//  - abre o modal já com Cancelar + Confirmar no rodapé;
//  - durante o onConfirm desabilita os botões e troca o rótulo
//    pelo loadingLabel;
//  - se o onConfirm resolver, fecha o modal na hora;
//  - se o onConfirm lançar erro, restaura os botões e mostra um
//    toast de erro com err.message (o chamador NÃO precisa de try/catch).
//
// IMPORTANTE: `message` aceita HTML. Dados dinâmicos (nomes de
// aluno/treino etc.) devem chegar já escapados pelo chamador.
// ============================================================

import { openModal } from './modal.js';
import { toast } from './toast.js';

export function openConfirm({
  title = 'Confirmar',
  message = '',
  confirmLabel = 'Confirmar',
  loadingLabel = 'Aguarde…',
  cancelLabel = 'Cancelar',
  danger = true,
  onConfirm
} = {}) {
  const modal = openModal({ title, size: 'sm' });
  modal.body.innerHTML = `<p class="text-secondary">${message}</p>`;

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn--secondary';
  cancelBtn.textContent = cancelLabel;
  cancelBtn.addEventListener('click', modal.close);

  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.className = `btn ${danger ? 'btn--danger' : 'btn--primary'}`;
  confirmBtn.textContent = confirmLabel;

  confirmBtn.addEventListener('click', async () => {
    if (typeof onConfirm !== 'function') {
      modal.close();
      return;
    }

    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    confirmBtn.textContent = loadingLabel;

    try {
      await onConfirm();
      modal.close();
    } catch (err) {
      console.error('[confirm] Falha ao confirmar:', err);
      confirmBtn.disabled = false;
      cancelBtn.disabled = false;
      confirmBtn.textContent = confirmLabel;
      toast({
        message: err?.message || 'Não foi possível concluir a ação.',
        type: 'error'
      });
    }
  });

  modal.footer.appendChild(cancelBtn);
  modal.footer.appendChild(confirmBtn);

  return modal;
}
