// ============================================================
// workout-print.js — ficha de treino imprimível (/workouts/:id/ficha)
// ------------------------------------------------------------
// Página independente do shell (sem navbar/sidebar): monta uma
// folha limpa com dados do aluno, do treino e de todas as sessões
// e exercícios, e oferece "Imprimir / Salvar PDF".
// ============================================================

import { getWorkout, getStudent, getProfile } from './mock-api.js';

const STATUS_META = {
  ativo: { label: 'Ativo', cls: 'sheet__status--ativo' },
  rascunho: { label: 'Rascunho', cls: '' },
  arquivado: { label: 'Arquivado', cls: 'sheet__status--arquivado' }
};

const root = document.getElementById('sheet-root');
const printBtn = document.getElementById('print-btn');
const backLink = document.getElementById('back-link');
const hint = document.getElementById('print-hint');

/* ---------- Helpers ---------- */

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatDateTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const date = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${date} às ${time}`;
}

// Extrai o id da URL amigável /workouts/:id/ficha (ou ?id= como fallback).
function readWorkoutId() {
  const match = window.location.pathname.match(/^\/workouts\/(\d+)\/ficha\/?$/);
  if (match) return Number(match[1]);
  return Number(new URLSearchParams(window.location.search).get('id'));
}

/* ---------- Render ---------- */

function renderExerciseRows(exercises) {
  return exercises
    .map((ex, index) => {
      const notes = ex.notes
        ? `<span class="sheet-ex__notes">${escapeHtml(ex.notes)}</span>`
        : '';
      return `
        <tr>
          <td class="col-num">${index + 1}</td>
          <td>
            <span class="sheet-ex__name">${escapeHtml(ex.name)}</span>
            ${notes}
          </td>
          <td class="col-center">${escapeHtml(ex.sets)}</td>
          <td class="col-center">${escapeHtml(ex.reps)}</td>
          <td class="col-center col-nowrap">${ex.load ? escapeHtml(ex.load) : '—'}</td>
        </tr>
      `;
    })
    .join('');
}

function renderSession(session) {
  const count = session.exercises.length;
  const countText = count === 1 ? '1 exercício' : `${count} exercícios`;
  const notes = session.notes
    ? `<p class="sheet__session-notes">${escapeHtml(session.notes)}</p>`
    : '';

  let body;
  if (!count) {
    body = '<p class="sheet__empty-session">Nenhum exercício prescrito nesta sessão.</p>';
  } else {
    body = `
      <div class="sheet-table-wrap">
        <table class="sheet-table">
          <thead>
            <tr>
              <th class="col-num" scope="col">#</th>
              <th scope="col">Exercício</th>
              <th class="col-center" scope="col">Séries</th>
              <th class="col-center" scope="col">Repetições</th>
              <th class="col-center" scope="col">Carga</th>
            </tr>
          </thead>
          <tbody>${renderExerciseRows(session.exercises)}</tbody>
        </table>
      </div>
    `;
  }

  return `
    <section class="sheet__session" aria-label="${escapeHtml(session.name)}">
      <div class="sheet__session-head">
        <h2 class="sheet__session-title">${escapeHtml(session.name)}</h2>
        <span class="sheet__session-count">${countText}</span>
      </div>
      ${notes}
      ${body}
    </section>
  `;
}

function renderSheet(workout, student, profile) {
  const status = STATUS_META[workout.status] || STATUS_META.rascunho;
  const studentName = student?.name || 'Aluno não encontrado';
  const totalExercises = workout.sessions.reduce((sum, s) => sum + s.exercises.length, 0);
  const sessionLabel = workout.sessions.length === 1 ? 'sessão' : 'sessões';
  const exerciseLabel = totalExercises === 1 ? 'exercício' : 'exercícios';

  const studentMeta = [];
  if (student?.goal) {
    studentMeta.push(`<span>Objetivo: <strong>${escapeHtml(student.goal)}</strong></span>`);
  }
  if (workout.goal) {
    studentMeta.push(`<span>Foco do treino: <strong>${escapeHtml(workout.goal)}</strong></span>`);
  }

  const workoutNotes = workout.notes
    ? `<div class="sheet__notes"><span class="sheet__notes-title">Observações do treino</span>${escapeHtml(workout.notes)}</div>`
    : '';

  const studentNotes = student?.notes
    ? `<div class="sheet__notes"><span class="sheet__notes-title">Observações do aluno</span>${escapeHtml(student.notes)}</div>`
    : '';

  const sessionsHtml = workout.sessions.length
    ? workout.sessions.map(renderSession).join('')
    : '<p class="sheet__empty-session">Nenhuma sessão cadastrada neste treino.</p>';

  root.innerHTML = `
    <article class="sheet" id="sheet">
      <header class="sheet__head">
        <div class="sheet__brand">
          <img src="/assets/grimorio.svg" alt="" width="40" height="40">
          <div>
            <span class="sheet__brand-name">Grimório</span>
            <span class="sheet__brand-kicker">Ficha de treino</span>
          </div>
        </div>
        <div class="sheet__meta">
          <div>Emitida em ${escapeHtml(formatDateTime(new Date()))}</div>
          <div class="sheet__status ${status.cls}">Treino ${escapeHtml(status.label)}</div>
        </div>
      </header>

      <section class="sheet__hero">
        <p class="sheet__eyebrow">Aluno</p>
        <h1 class="sheet__student">${escapeHtml(studentName)}</h1>
        ${studentMeta.length ? `<p class="sheet__student-meta">${studentMeta.join('')}</p>` : ''}
        <div class="sheet__workout-box">
          <span class="sheet__workout-label">Treino</span>
          <span class="sheet__workout-name">${escapeHtml(workout.name)}</span>
          <span class="sheet__workout-label">
            ${workout.sessions.length} ${sessionLabel} · ${totalExercises} ${exerciseLabel}
          </span>
        </div>
        ${workoutNotes}
        ${studentNotes}
      </section>

      ${sessionsHtml}

      <div class="sheet__sign" aria-hidden="true">
        <div class="sheet__sign-line">Assinatura do aluno</div>
        <div class="sheet__sign-line">Assinatura do personal</div>
      </div>

      <footer class="sheet__foot">
        <span>Prescrito por <strong>${escapeHtml(profile?.name || 'Personal Trainer')}</strong></span>
        <span>Grimório · gerado em ${escapeHtml(formatDate(new Date()))}</span>
      </footer>
    </article>
  `;
}

function renderError(id) {
  if (hint) hint.hidden = true;
  if (printBtn) printBtn.disabled = true;
  if (backLink) backLink.setAttribute('href', '/workouts');
  root.innerHTML = `
    <div class="print-error" role="alert">
      <h1>Ficha não encontrada</h1>
      <p>
        ${Number.isFinite(id) && id > 0 ? `O treino #${id}` : 'A ficha solicitada'} não existe ou foi excluído.
        Volte para a lista de treinos e abra a ficha novamente.
      </p>
      <a href="/workouts">Voltar para Treinos</a>
    </div>
  `;
}

/* ---------- Init ---------- */

async function init() {
  const id = readWorkoutId();
  if (backLink && Number.isFinite(id) && id > 0) {
    backLink.setAttribute('href', `/workouts/${id}`);
  }

  if (printBtn) {
    printBtn.addEventListener('click', () => window.print());
  }

  if (!Number.isFinite(id) || id <= 0) {
    renderError(NaN);
    return;
  }

  try {
    const workout = await getWorkout(id);
    if (!workout) {
      renderError(id);
      return;
    }

    const [student, profile] = await Promise.all([
      workout.student_id ? getStudent(workout.student_id) : Promise.resolve(null),
      getProfile()
    ]);

    document.title = `${workout.name} — Ficha — Grimório`;
    renderSheet(workout, student, profile);

    if (printBtn) printBtn.disabled = false;
  } catch (err) {
    console.error('[workout-print] Falha ao carregar ficha:', err);
    renderError(id);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
