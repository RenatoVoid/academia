// ============================================================
// login.js — controlador de /login e /register
// ------------------------------------------------------------
// A mesma página serve para entrar e criar conta:
//  - /login abre no modo "entrar"; /register no modo "criar conta";
//  - no primeiro acesso a um servidor novo (ou banco da fase sem
//    login), o modo vira "criar conta" e assume a conta existente,
//    preservando os dados de demonstração;
//  - depois de autenticar, volta para o ?next= seguro (mesma origem,
//    sem /login, /register, /api ou /aluno) ou para /dashboard.
// ============================================================

import { getAuthStatus, login, register } from './api.js';

let mode = 'login';
let authStatus = { has_users: false, can_claim: false, legacy_email: null, legacy_name: null };

let refs = {};

function showError(message) {
  if (!refs.error) return;
  refs.error.textContent = message || '';
  refs.error.hidden = !message;
}

function clearFieldError() {
  for (const input of [refs.name, refs.email, refs.password, refs.confirm]) {
    input?.classList.remove('is-error');
    input?.removeAttribute('aria-invalid');
  }
}

function fieldError(input, message) {
  showError(message);
  if (!input) return;
  input.classList.add('is-error');
  input.setAttribute('aria-invalid', 'true');
  input.focus();
}

// Só aceita caminhos internos; evita open redirect via ?next=//site.com.
function safeNext() {
  const raw = new URLSearchParams(window.location.search).get('next');
  if (!raw) return '/dashboard';
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return '/dashboard';
    const blocked = ['/login', '/register', '/api', '/aluno'];
    if (blocked.some((p) => url.pathname === p || url.pathname.startsWith(`${p}/`))) {
      return '/dashboard';
    }
    return url.pathname + url.search + url.hash;
  } catch {
    return '/dashboard';
  }
}

/* ---------- Modos (entrar × criar conta) ---------- */

function applyMode(nextMode) {
  mode = nextMode === 'register' ? 'register' : 'login';
  const isRegister = mode === 'register';
  const firstRun = isRegister && !authStatus.has_users && authStatus.can_claim;

  refs.nameField.hidden = !isRegister;
  refs.name.required = isRegister;
  refs.confirmField.hidden = !isRegister;
  refs.confirm.required = isRegister;
  refs.passwordHint.hidden = !isRegister;
  refs.password.autocomplete = isRegister ? 'new-password' : 'current-password';

  refs.eyebrow.textContent = isRegister ? 'Primeiro acesso' : 'Acesso do admin';
  refs.title.textContent = isRegister
    ? (firstRun ? 'Crie a conta de admin' : 'Criar conta')
    : 'Entrar na sua conta';
  refs.subtitle.textContent = isRegister
    ? (firstRun
      ? 'Este cadastro assume a conta e os dados de demonstração já existentes no servidor.'
      : 'A conta de admin gerencia o Grimório; os alunos criam as próprias contas em /aluno.')
    : 'Gerencie alunos, treinos e comentários.';
  refs.submit.textContent = isRegister ? 'Criar conta' : 'Entrar';

  if (firstRun) {
    refs.note.textContent =
      'Os dados de demonstração (alunos, treinos e registros) continuam aqui depois do cadastro. ' +
      'Você pode restaurá-los ou limpar tudo importando um backup nas Configurações.';
    refs.note.hidden = false;
    if (refs.name && !refs.name.value) refs.name.value = authStatus.legacy_name || '';
    if (refs.email && !refs.email.value) refs.email.value = authStatus.legacy_email || '';
  } else {
    refs.note.hidden = true;
    refs.note.textContent = '';
  }

  refs.switchEl.hidden = false;
  if (!authStatus.has_users) {
    // Sem contas ainda: só faz sentido criar a primeira.
    refs.switchEl.hidden = true;
    refs.switchEl.innerHTML = '';
  } else if (isRegister) {
    refs.switchEl.innerHTML =
      'Já tem uma conta? <button type="button" class="auth-link" data-mode="login">Entrar</button>';
  } else {
    refs.switchEl.innerHTML =
      'Ainda não tem conta? <button type="button" class="auth-link" data-mode="register">Criar conta</button>';
  }

  document.title = `${isRegister ? 'Criar conta' : 'Entrar'} — Grimório`;
  showError('');
  clearFieldError();
}

/* ---------- Envio ---------- */

function validate() {
  clearFieldError();
  const isRegister = mode === 'register';
  const name = refs.name.value.trim();
  const email = refs.email.value.trim();
  const password = refs.password.value;
  const confirm = refs.confirm.value;

  if (isRegister) {
    if (!name) return fieldError(refs.name, 'Informe seu nome.');
    if (name.length > 60) return fieldError(refs.name, 'Nome muito longo (máx. 60).');
  }
  if (!email) return fieldError(refs.email, 'Informe seu e-mail.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return fieldError(refs.email, 'Informe um e-mail válido.');
  }
  if (!password) return fieldError(refs.password, 'Informe sua senha.');
  if (isRegister) {
    if (password.length < 8) {
      return fieldError(refs.password, 'A senha deve ter pelo menos 8 caracteres.');
    }
    if (password.length > 200) return fieldError(refs.password, 'Senha muito longa (máx. 200).');
    if (confirm !== password) return fieldError(refs.confirm, 'As senhas não conferem.');
  }
  return { name, email, password };
}

async function onSubmit(event) {
  event.preventDefault();
  if (refs.submit.disabled) return;

  const data = validate();
  if (!data) return;

  const isRegister = mode === 'register';
  const label = refs.submit.textContent;
  refs.submit.disabled = true;
  refs.submit.textContent = isRegister ? 'Criando conta…' : 'Entrando…';
  showError('');

  try {
    if (isRegister) {
      await register({ name: data.name, email: data.email, password: data.password });
    } else {
      await login(data.email, data.password);
    }
    window.location.replace(safeNext());
  } catch (err) {
    showError(err?.message || 'Não foi possível concluir. Tente novamente.');
    refs.submit.disabled = false;
    refs.submit.textContent = label;
  }
}

/* ---------- Init ---------- */

async function init() {
  refs = {
    form: document.getElementById('auth-form'),
    nameField: document.getElementById('name-field'),
    confirmField: document.getElementById('confirm-field'),
    name: document.getElementById('auth-name'),
    email: document.getElementById('auth-email'),
    password: document.getElementById('auth-password'),
    confirm: document.getElementById('auth-confirm'),
    passwordHint: document.getElementById('password-hint'),
    note: document.getElementById('auth-note'),
    error: document.getElementById('auth-error'),
    submit: document.getElementById('auth-submit'),
    eyebrow: document.getElementById('auth-eyebrow'),
    title: document.getElementById('auth-title'),
    subtitle: document.getElementById('auth-subtitle'),
    switchEl: document.getElementById('auth-switch')
  };

  refs.form.addEventListener('submit', onSubmit);
  refs.switchEl.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-mode]');
    if (!btn) return;
    applyMode(btn.dataset.mode);
  });
  for (const input of [refs.name, refs.email, refs.password, refs.confirm]) {
    input.addEventListener('input', () => {
      input.classList.remove('is-error');
      input.removeAttribute('aria-invalid');
      if (refs.error.textContent) showError('');
    });
  }

  const preferred = window.location.pathname === '/register' ? 'register' : 'login';
  try {
    authStatus = await getAuthStatus();
  } catch {
    // Sem status do servidor, segue no modo pedido pela URL; o envio mostra o erro real.
  }

  // Sem contas ainda, só faz sentido criar a primeira (que assume os dados demo).
  const initial = authStatus.has_users ? preferred : 'register';
  applyMode(initial);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
