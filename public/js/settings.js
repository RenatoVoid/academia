// ============================================================
// settings.js — controlador da página /settings
// ------------------------------------------------------------
// Responsável por:
//  - editar o nome do perfil (exibido no topo do app);
//  - exportar/importar backup em JSON de todos os dados do servidor;
//  - restaurar os dados de demonstração;
//  - mostrar o resumo (alunos, treinos, registros, comentários).
// ============================================================

import {
  getProfile,
  updateProfile,
  logout,
  exportBackup,
  importBackup,
  resetDemoData,
  getStudents,
  getWorkouts,
  getExecutionLogs
} from './api.js';
import { openConfirm } from './confirm.js';
import { toast } from './toast.js';

const LAST_BACKUP_KEY = 'personalapp.lastBackupAt';

let refs = {};
let savedProfileName = '';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function plural(n, singular, pluralForm) {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

// Mesma normalização usada ao salvar (trim + espaços repetidos).
function normalizeName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

/* ---------- Perfil ---------- */

function showProfileError(message) {
  refs.name.classList.add('is-error');
  refs.name.setAttribute('aria-invalid', 'true');
  refs.nameError.textContent = message;
  refs.nameError.hidden = false;
}

function clearProfileError() {
  refs.name.classList.remove('is-error');
  refs.name.removeAttribute('aria-invalid');
  refs.nameError.textContent = '';
  refs.nameError.hidden = true;
}

function updateNameCount() {
  if (!refs.nameCount) return;
  refs.nameCount.textContent = `${refs.name.value.length}/60`;
}

function updateProfileDirty() {
  if (!refs.dirtyState) return;
  const dirty = normalizeName(refs.name.value) !== savedProfileName;
  refs.dirtyState.textContent = dirty ? 'Alterações não salvas' : 'Tudo salvo';
  refs.dirtyState.classList.toggle('settings-state--dirty', dirty);
}

// Mantém o cartão de identidade (avatar, nome, e-mail) em sincronia com o perfil salvo.
function syncHero(profile) {
  const name = profile?.name || '';
  if (refs.avatar) refs.avatar.textContent = initials(name);
  if (refs.displayName) refs.displayName.textContent = name || 'Sem nome';
  if (refs.emailDisplay) {
    refs.emailDisplay.textContent = profile?.email || 'sem e-mail cadastrado';
  }
}

async function handleProfileSubmit(event) {
  event.preventDefault();
  const name = normalizeName(refs.name.value);
  if (!name) {
    showProfileError('Informe seu nome.');
    refs.name.focus();
    return;
  }
  if (name.length > 60) {
    showProfileError('Nome muito longo (máx. 60 caracteres).');
    refs.name.focus();
    return;
  }
  clearProfileError();

  const label = refs.saveBtn.textContent;
  refs.saveBtn.disabled = true;
  refs.saveBtn.textContent = 'Salvando…';

  try {
    const saved = await updateProfile({ name });
    refs.name.value = saved.name;
    savedProfileName = saved.name;
    updateNameCount();
    updateProfileDirty();
    // Avisa o layout (navbar) e qualquer outra parte interessada
    window.dispatchEvent(
      new CustomEvent('grimorio:profile-updated', { detail: { name: saved.name } })
    );
    toast({ message: 'Perfil atualizado.', type: 'success' });
    await refreshAll({ fillForm: false });
  } catch (err) {
    toast({
      message: err?.message || 'Não foi possível salvar o perfil.',
      type: 'error'
    });
  } finally {
    refs.saveBtn.disabled = false;
    refs.saveBtn.textContent = label;
  }
}

/* ---------- Sessão ---------- */

async function handleLogout() {
  if (refs.logoutBtn) refs.logoutBtn.disabled = true;
  try {
    await logout();
    window.location.replace('/login');
  } catch (err) {
    console.error('[settings] Falha ao sair:', err);
    if (refs.logoutBtn) refs.logoutBtn.disabled = false;
    toast({ message: 'Não foi possível sair. Tente novamente.', type: 'error' });
  }
}

/* ---------- Backup ---------- */

function renderBackupMeta() {
  let iso = null;
  try {
    iso = sessionStorage.getItem(LAST_BACKUP_KEY);
  } catch {
    iso = null;
  }
  const setStatus = (hasBackup) => {
    if (!refs.backupChip) return;
    refs.backupChip.textContent = hasBackup
      ? 'Backup exportado nesta sessão'
      : 'Sem backup nesta sessão';
    refs.backupChip.classList.toggle('settings-chip--ok', hasBackup);
    refs.backupChip.classList.toggle('settings-chip--warn', !hasBackup);
  };
  if (!iso) {
    refs.backupMeta.textContent = 'Nenhum backup exportado nesta sessão.';
    setStatus(false);
    return;
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    refs.backupMeta.textContent = 'Nenhum backup exportado nesta sessão.';
    setStatus(false);
    return;
  }
  const when = d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
  refs.backupMeta.textContent = `Último backup exportado em ${when}.`;
  setStatus(true);
}

function notifyDataChanged() {
  window.dispatchEvent(new CustomEvent('grimorio:profile-updated'));
  window.dispatchEvent(new CustomEvent('grimorio:threads-updated'));
}

async function handleExport() {
  const label = refs.exportBtn.querySelector('span');
  refs.exportBtn.disabled = true;
  if (label) label.textContent = 'Exportando…';

  try {
    const payload = await exportBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `grimorio-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    try {
      sessionStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString());
    } catch {
      // sessionStorage indisponível: segue sem registrar a data
    }
    renderBackupMeta();
    toast({ message: 'Backup exportado. Guarde o arquivo .json.', type: 'success' });
  } catch (err) {
    console.error('[settings] Falha ao exportar backup:', err);
    toast({ message: 'Não foi possível exportar o backup.', type: 'error' });
  } finally {
    refs.exportBtn.disabled = false;
    if (label) label.textContent = 'Exportar backup';
  }
}

async function handleImportFile(file) {
  if (!file) return;

  const MAX_BYTES = 5 * 1024 * 1024;
  if (file.size > MAX_BYTES) {
    toast({ message: 'Arquivo muito grande (máx. 5 MB).', type: 'error' });
    return;
  }

  let text;
  try {
    text = await file.text();
  } catch {
    toast({ message: 'Não foi possível ler o arquivo.', type: 'error' });
    return;
  }

  openConfirm({
    title: 'Importar backup',
    message:
      'Importar <strong>' + escapeHtml(file.name) + '</strong> substitui todos os dados ' +
      'atuais da sua conta (alunos, treinos, registros e comentários) — os dados de ' +
      'outras contas de admin neste servidor não mudam. Deseja continuar?',
    confirmLabel: 'Importar backup',
    loadingLabel: 'Importando…',
    danger: false,
    onConfirm: async () => {
      const result = await importBackup(text);
      toast({
        message:
          `Backup importado: ${plural(result.students, 'aluno', 'alunos')}, ` +
          `${plural(result.workouts, 'treino', 'treinos')}, ` +
          `${plural(result.executions, 'registro', 'registros')} e ` +
          `${plural(result.comments, 'comentário', 'comentários')}.`,
        type: 'success'
      });
      await refreshAll();
      notifyDataChanged();
    }
  });
}

function handleResetDemo() {
  openConfirm({
    title: 'Restaurar demonstração',
    message:
      'Todos os dados atuais da sua conta serão substituídos pelos exemplos ' +
      'originais (alunos, treinos, registros, comentários e nome do perfil). ' +
      'Outras contas neste servidor não são afetadas. ' +
      '<strong>Essa ação não pode ser desfeita.</strong>',
    confirmLabel: 'Restaurar demonstração',
    loadingLabel: 'Restaurando…',
    danger: true,
    onConfirm: async () => {
      await resetDemoData();
      try {
        sessionStorage.removeItem(LAST_BACKUP_KEY);
      } catch {
        // ignora storage indisponível
      }
      renderBackupMeta();
      await refreshAll();
      notifyDataChanged();
      toast({ message: 'Dados de demonstração restaurados.', type: 'success' });
    }
  });
}

/* ---------- Resumo + carga inicial ---------- */

async function refreshAll({ fillForm = true } = {}) {
  const [profile, students, workouts, logs] = await Promise.all([
    getProfile(),
    getStudents(),
    getWorkouts(),
    getExecutionLogs()
  ]);

  savedProfileName = profile?.name || '';
  syncHero(profile);

  if (fillForm) {
    refs.name.value = profile?.name || '';
    refs.email.value = profile?.email || '';
  }
  updateNameCount();
  updateProfileDirty();

  const comments = logs.reduce(
    (total, log) => total + (Array.isArray(log.feedback) ? log.feedback.length : 0),
    0
  );
  refs.countStudents.textContent = String(students.length);
  refs.countWorkouts.textContent = String(workouts.length);
  refs.countLogs.textContent = String(logs.length);
  refs.countComments.textContent = String(comments);

  // Resumo de quantos alunos já preencheram a anamnese.
  if (refs.accessChip) {
    const withOnboarding = students.filter((s) => s.onboarding_completed).length;
    refs.accessChip.textContent = `${withOnboarding} de ${plural(students.length, 'aluno', 'alunos')} com anamnese`;
    refs.accessChip.classList.toggle('settings-chip--ok', withOnboarding > 0);
  }
}

function cacheRefs() {
  refs = {
    root: document.getElementById('settings-root'),
    loading: document.getElementById('loading-state'),
    form: document.getElementById('profile-form'),
    name: document.getElementById('profile-name'),
    email: document.getElementById('profile-email'),
    nameError: document.getElementById('profile-name-error'),
    saveBtn: document.getElementById('profile-save'),
    logoutBtn: document.getElementById('logout-btn'),
    exportBtn: document.getElementById('export-backup'),
    importBtn: document.getElementById('import-backup'),
    importFile: document.getElementById('import-file'),
    resetBtn: document.getElementById('reset-demo'),
    backupMeta: document.getElementById('backup-meta'),
    backupChip: document.getElementById('backup-status-chip'),
    accessChip: document.getElementById('students-access-chip'),
    avatar: document.getElementById('profile-avatar'),
    displayName: document.getElementById('profile-display-name'),
    emailDisplay: document.getElementById('profile-email-display'),
    nameCount: document.getElementById('profile-name-count'),
    dirtyState: document.getElementById('profile-dirty-state'),
    countStudents: document.getElementById('count-students'),
    countWorkouts: document.getElementById('count-workouts'),
    countLogs: document.getElementById('count-logs'),
    countComments: document.getElementById('count-comments')
  };
}

async function init() {
  cacheRefs();
  if (!refs.root) return;

  refs.name.addEventListener('input', () => {
    clearProfileError();
    updateNameCount();
    updateProfileDirty();
  });
  refs.form.addEventListener('submit', handleProfileSubmit);
  refs.logoutBtn?.addEventListener('click', handleLogout);
  refs.exportBtn.addEventListener('click', handleExport);
  refs.importBtn.addEventListener('click', () => refs.importFile.click());
  refs.importFile.addEventListener('change', async () => {
    const file = refs.importFile.files?.[0];
    refs.importFile.value = ''; // permite escolher o mesmo arquivo de novo
    await handleImportFile(file);
  });
  refs.resetBtn.addEventListener('click', handleResetDemo);

  // Voltar para esta página pelo histórico (bfcache) pode restaurar o HTML
  // antigo; recarrega perfil e contadores para não ficar desatualizado.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    refreshAll().catch(() => {});
    renderBackupMeta();
  });

  renderBackupMeta();

  try {
    await refreshAll();
    refs.loading.classList.add('hidden');
    refs.root.classList.remove('hidden');
  } catch (err) {
    console.error('[settings] Falha ao carregar configurações:', err);
    refs.loading.innerHTML =
      '<p class="text-muted">Não foi possível carregar as configurações. Recarregue a página.</p>';
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
