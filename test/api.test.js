// ============================================================
// test/api.test.js — Testes de integração da API real
// ------------------------------------------------------------
// Roda com `npm test` (node:test). Cada teste sobe um servidor
// Express com banco SQLite em memória e conversa via HTTP, então
// cobre rotas + store + regras de negócio de ponta a ponta.
// ============================================================

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const { createStore } = require('../server/store');
const { createApp } = require('../server/app');
const { generateWorkoutPlan, buildLocalPlan, normalizeAiPlan, getAiConfig } = require('../server/workout-generator');
const { getExerciseByKey, isExerciseAllowed } = require('../server/exercise-library');

async function startApp(options = {}) {
  const store = createStore({ filename: ':memory:', ...options });
  const app = createApp({ store });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Cliente HTTP com "cookie jar": guarda/limpa cookies de sessão
  // (cookie do personal e cookie separado do aluno).
  function makeClient() {
    const jar = new Map();
    const cookieHeader = () => [...jar].map(([name, value]) => `${name}=${value}`).join('; ') || null;
    const call = async (method, apiPath, body, extraHeaders = {}) => {
      const headers = { ...extraHeaders };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const cookie = cookieHeader();
      if (cookie) headers.Cookie = cookie;
      const res = await fetch(baseUrl + '/api' + apiPath, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      });

      const setCookies = typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [];
      for (const raw of setCookies) {
        const [pair, ...attrs] = raw.split(';');
        const idx = pair.indexOf('=');
        if (idx < 0) continue;
        const name = pair.slice(0, idx).trim();
        const value = pair.slice(idx + 1).trim();
        if (name !== 'grimorio_session' && name !== 'grimorio_aluno_session') continue;
        const expired =
          /max-age=0\b/i.test(raw) || /expires=thu,\s*01\s*jan\s*1970/i.test(raw) || !value;
        if (expired) jar.delete(name);
        else jar.set(name, value);
      }

      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      return { status: res.status, data, headers: res.headers, setCookies };
    };
    // Compatibilidade: getCookie() devolve o cookie do personal; getCookies() o jar cru.
    call.getCookie = () => (jar.has('grimorio_session') ? `grimorio_session=${jar.get('grimorio_session')}` : null);
    call.getStudentCookie = () => (jar.has('grimorio_aluno_session') ? `grimorio_aluno_session=${jar.get('grimorio_aluno_session')}` : null);
    call.getCookies = () => Object.fromEntries(jar);
    return call;
  }

  const close = async () => {
    await new Promise((resolve) => server.close(resolve));
    store.close();
  };

  return { store, app, server, baseUrl, anon: makeClient(), makeClient, close };
}

const ACCOUNT = {
  name: 'Personal Trainer',
  email: 'personal@example.com',
  password: 'senha-de-teste-123'
};

// Sobe um app sem sessão (para testar login/401 e área pública).
async function withAnonApp(fn, options) {
  const ctx = await startApp(options);
  try {
    await fn(ctx);
  } finally {
    await ctx.close();
  }
}

// Sobe um app e registra/loga a conta padrão (que assume os dados demo).
async function withApp(fn, options) {
  const ctx = await startApp(options);
  try {
    const call = ctx.makeClient();
    const res = await call('POST', '/auth/register', ACCOUNT);
    assert.equal(res.status, 200);
    await fn({ ...ctx, call });
  } finally {
    await ctx.close();
  }
}

const FIXED_NOW = () => new Date('2026-12-20T12:00:00.000Z');

test('seed, dashboard, leituras básicas e rotas estáticas', async () => {
  await withApp(async ({ call, baseUrl, store }) => {
    const students = await call('GET', '/students');
    assert.equal(students.status, 200);
    assert.equal(students.data.length, 7);
    assert.deepEqual(Object.keys(students.data[0]).sort(), [
      'access_token', 'birth_date', 'email', 'goal', 'has_access', 'id', 'last_workout_days_ago',
      'login', 'name', 'notes', 'onboarding', 'onboarding_completed', 'owner_id', 'phone', 'status'
    ]);
    // Seed já traz a anamnese respondida (para o admin ver o novo fluxo).
    assert.equal(students.data[0].onboarding_completed, true);
    assert.equal(students.data[0].onboarding.goal, 'hipertrofia');
    assert.equal(students.data[0].onboarding.location, 'academia');
    // Seed não cria login de aluno: as credenciais são criadas pelo próprio aluno.
    assert.equal(students.data[0].login, null);
    assert.equal(students.data[0].has_access, false);
    assert.equal(typeof students.data[0].access_token, 'string');
    assert.ok(students.data[0].access_token.length >= 16);

    const dash = await call('GET', '/dashboard');
    assert.deepEqual(dash.data, {
      total_students: 7,
      active_students: 5,
      students_at_risk: 2,
      recent_comments: 3
    });

    const workouts = await call('GET', '/workouts');
    assert.equal(workouts.data.length, 5);
    assert.equal(workouts.data[0].session_count, 2);
    assert.equal(workouts.data[0].exercise_count, 8);
    assert.equal(workouts.data[0].sessions.length, 2);
    assert.deepEqual(Object.keys(workouts.data[0].sessions[0]).sort(), ['exercise_count', 'id', 'name']);

    const tree = await call('GET', '/workouts/1');
    assert.equal(tree.data.sessions.length, 2);
    assert.equal(tree.data.sessions[0].exercises.length, 4);
    assert.equal(tree.data.sessions[0].exercises[0].name, 'Supino reto com halteres');
    assert.equal(JSON.stringify(tree.data).includes('rest_seconds'), false);

    assert.equal((await call('GET', '/students/999')).data, null);
    assert.equal((await call('GET', '/workouts/999')).data, null);

    // Treino ativo do aluno 4 (Diego não tem treino) e id inválido.
    assert.equal((await call('GET', '/students/4/active-workout')).data, null);
    assert.equal((await call('GET', '/students/abc/active-workout')).data, null);
    const active = await call('GET', '/students/1/active-workout');
    assert.equal(active.data.id, 1);

    // Rotas amigáveis continuam servindo as páginas (com sessão) e
    // redirecionam para o login sem sessão.
    const page = await fetch(baseUrl + '/dashboard', {
      headers: { Cookie: call.getCookie() }
    });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Grimório/);
    const anonPage = await fetch(baseUrl + '/dashboard', { redirect: 'manual' });
    assert.equal(anonPage.status, 302);
    assert.equal(anonPage.headers.get('location'), '/login?next=%2Fdashboard');
    const script = await fetch(baseUrl + '/js/api.js');
    assert.equal(script.status, 200);
    const fallback = await fetch(baseUrl + '/rota-que-nao-existe');
    assert.equal(fallback.status, 200);
    assert.match(await fallback.text(), /\/dashboard/);
    // Arquivo estático inexistente devolve 404 de verdade (não o index.html).
    const missingAsset = await fetch(baseUrl + '/js/mock-api.js');
    assert.equal(missingAsset.status, 404);

    // Rota de API inexistente devolve JSON 404 (não cai no fallback HTML).
    const unknown = await call('GET', '/nao-existe');
    assert.equal(unknown.status, 404);
    assert.equal(unknown.data.error, 'Rota da API não encontrada.');

    // JSON malformado no corpo → 400 amigável.
    const badJson = await fetch(baseUrl + '/api/students', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: call.getCookie() },
      body: '{'
    });
    assert.equal(badJson.status, 400);
    assert.equal((await badJson.json()).error, 'JSON inválido no corpo da requisição.');

    // Filtro por aluno direto no escopo do dono também funciona.
    const scope = store.forOwner(1);
    assert.equal(scope.getWorkouts(1).length, 2);
    assert.equal(scope.getWorkouts('3').length, 2);
    assert.deepEqual(scope.getWorkouts('abc'), []);
  }, { now: FIXED_NOW });
});

test('alunos: criar, editar, arquivar, reativar e erros', async () => {
  await withApp(async ({ call }) => {
    const empty = await call('POST', '/students', {});
    assert.equal(empty.status, 400);
    assert.equal(empty.data.error, 'Nome é obrigatório.');

    const created = await call('POST', '/students', {
      name: '  Novo Aluno  ',
      email: '  novo@example.com ',
      phone: '(11) 90000-0000',
      goal: 'Saúde'
    });
    assert.equal(created.status, 200);
    assert.equal(created.data.id, 8);
    assert.equal(created.data.name, 'Novo Aluno');
    assert.equal(created.data.email, 'novo@example.com');
    assert.equal(created.data.status, 'ativo');
    assert.equal(created.data.last_workout_days_ago, null);

    // updateStudent é substituição completa dos campos editáveis.
    const updated = await call('PUT', '/students/8', { name: 'Editado' });
    assert.equal(updated.data.name, 'Editado');
    assert.equal(updated.data.email, null);
    assert.equal(updated.data.goal, null);
    assert.equal(updated.data.status, 'ativo');

    const noName = await call('PUT', '/students/8', {});
    assert.equal(noName.status, 400);
    assert.equal(noName.data.error, 'Nome é obrigatório.');

    const missing = await call('PUT', '/students/999', { name: 'X' });
    assert.equal(missing.status, 404);
    assert.equal(missing.data.error, 'Aluno não encontrado.');

    const archived = await call('POST', '/students/8/archive');
    assert.equal(archived.data.status, 'inativo');
    const reactivated = await call('POST', '/students/8/reactivate');
    assert.equal(reactivated.data.status, 'ativo');

    const missingArchive = await call('POST', '/students/999/archive');
    assert.equal(missingArchive.status, 404);
    assert.equal(missingArchive.data.error, 'Aluno não encontrado.');
  });
});

test('treinos, sessões e exercícios: regras, cascatas e validações', async () => {
  await withApp(async ({ call }) => {
    // --- Criação de treino ---
    let r = await call('POST', '/workouts', { student_id: 1 });
    assert.equal(r.data.error, 'Nome do treino é obrigatório.');
    r = await call('POST', '/workouts', { name: 'Oi' });
    assert.equal(r.status, 404);
    assert.equal(r.data.error, 'Aluno não encontrado.');
    r = await call('POST', '/workouts', { student_id: 1, name: 'X' });
    assert.equal(r.data.error, 'Nome do treino é muito curto.');
    r = await call('POST', '/workouts', { student_id: 1, name: 'X'.repeat(121) });
    assert.equal(r.data.error, 'Nome do treino é muito longo (máx. 120).');

    // Nascer "ativo" já arquiva os outros ativos do mesmo aluno.
    const created = await call('POST', '/workouts', {
      student_id: 1,
      name: '  Novo Ativo  ',
      goal: 'Força',
      status: 'ativo'
    });
    assert.equal(created.data.name, 'Novo Ativo');
    assert.equal(created.data.status, 'ativo');
    assert.equal(created.data.sessions.length, 1);
    assert.equal(created.data.sessions[0].name, 'Treino A');
    assert.deepEqual(created.data.sessions[0].exercises, []);
    const workoutId = created.data.id;
    const sessionA = created.data.sessions[0];

    const oldActive = await call('GET', '/workouts/1');
    assert.equal(oldActive.data.status, 'arquivado');

    // Qualquer status diferente de "ativo" vira rascunho.
    const draft = await call('POST', '/workouts', {
      student_id: 1, name: 'Rascunho X', status: 'arquivado'
    });
    assert.equal(draft.data.status, 'rascunho');

    // --- Edição parcial ---
    const renamed = await call('PUT', `/workouts/${workoutId}`, { name: 'Novo Ativo 2' });
    assert.equal(renamed.data.name, 'Novo Ativo 2');
    assert.equal(renamed.data.goal, 'Força');
    assert.equal((await call('PUT', `/workouts/${workoutId}`, { name: 'X' })).data.error,
      'Nome do treino é muito curto.');
    assert.equal((await call('PUT', '/workouts/999', { name: 'Ok' })).status, 404);
    const clearGoal = await call('PUT', `/workouts/${workoutId}`, { goal: '' });
    assert.equal(clearGoal.data.goal, null);

    // --- Duplicação ---
    const copy = await call('POST', '/workouts/3/duplicate');
    assert.equal(copy.data.status, 'rascunho');
    assert.equal(copy.data.name, 'Circuito metabólico (cópia)');
    assert.equal(copy.data.sessions.length, 2);
    assert.equal(copy.data.sessions[0].exercises.length, 4);
    assert.notEqual(copy.data.sessions[0].id, 4);
    assert.equal((await call('GET', '/workouts/3')).data.status, 'ativo');

    // --- Sessões ---
    const sessionB = await call('POST', '/sessions', { workout_id: workoutId });
    assert.equal(sessionB.data.name, 'Treino B');
    assert.equal(sessionB.data.order_index, 2);
    assert.deepEqual(sessionB.data.exercises, []);
    const sessionC = await call('POST', '/sessions', { workout_id: workoutId, name: 'Aquecimento' });
    assert.equal(sessionC.data.order_index, 3);
    assert.equal((await call('POST', '/sessions', { workout_id: workoutId, name: 'X'.repeat(81) })).data.error,
      'Nome da sessão é muito longo (máx. 80).');
    assert.equal((await call('POST', '/sessions', { workout_id: 999 })).status, 404);

    assert.equal((await call('PUT', `/sessions/${sessionB.data.id}`, { name: '' })).data.error,
      'Nome da sessão é obrigatório.');
    const renamedSession = await call('PUT', `/sessions/${sessionB.data.id}`, {
      name: 'Treino B — Costas', notes: 'Foco em puxada'
    });
    assert.equal(renamedSession.data.name, 'Treino B — Costas');
    assert.equal(renamedSession.data.notes, 'Foco em puxada');

    // Reordenação de sessões
    const ids = [sessionA.id, sessionB.data.id, sessionC.data.id];
    assert.equal((await call('POST', `/workouts/${workoutId}/sessions/reorder`, { ordered_ids: [ids[0], ids[1]] })).data.error,
      'Lista de sessões inválida para reordenação.');
    assert.equal((await call('POST', `/workouts/${workoutId}/sessions/reorder`, { ordered_ids: [ids[0], ids[0], ids[1]] })).data.error,
      'Lista de sessões inválida para reordenação.');
    const reordered = await call('POST', `/workouts/${workoutId}/sessions/reorder`, {
      ordered_ids: [ids[2], ids[0], ids[1]]
    });
    assert.deepEqual(reordered.data.map((s) => [s.id, s.order_index]), [
      [ids[2], 1], [ids[0], 2], [ids[1], 3]
    ]);

    // --- Exercícios ---
    const exPath = '/exercises';
    const base = { session_id: sessionA.id, name: 'Supino', sets: 3, reps: '10', load: '20 kg' };
    assert.equal((await call('POST', exPath, { ...base, name: '  ' })).data.error,
      'Nome do exercício é obrigatório.');
    for (const badSets of [0, 21, 1.5, 'abc']) {
      assert.equal((await call('POST', exPath, { ...base, sets: badSets })).data.error,
        'Séries deve ser um número inteiro entre 1 e 20.');
    }
    assert.equal((await call('POST', exPath, { ...base, reps: '' })).data.error,
      'Repetições é obrigatório.');
    assert.equal((await call('POST', exPath, { ...base, load: 'X'.repeat(41) })).data.error,
      'Carga é muito longa (máx. 40).');
    assert.equal((await call('POST', exPath, { ...base, notes: 'X'.repeat(501) })).data.error,
      'Observações é muito longa (máx. 500).');
    assert.equal((await call('POST', exPath, { ...base, session_id: 999 })).status, 404);

    const ex1 = await call('POST', exPath, { ...base, name: '  Supino reto  ' });
    assert.equal(ex1.data.name, 'Supino reto');
    assert.equal(ex1.data.order_index, 1);
    const ex2 = await call('POST', exPath, { ...base, name: 'Remada', sets: 4 });
    assert.equal(ex2.data.order_index, 2);

    // Update parcial mantém os campos não enviados.
    const updatedEx = await call('PUT', `/exercises/${ex1.data.id}`, { sets: 5 });
    assert.equal(updatedEx.data.sets, 5);
    assert.equal(updatedEx.data.name, 'Supino reto');
    assert.equal(updatedEx.data.reps, '10');
    assert.equal(updatedEx.data.load, '20 kg');
    assert.equal((await call('PUT', `/exercises/${ex1.data.id}`, { reps: null })).data.error,
      'Repetições é obrigatório.');
    assert.equal((await call('PUT', '/exercises/999', { sets: 3 })).data.error,
      'Exercício não encontrado.');

    assert.equal((await call('POST', `/sessions/${sessionA.id}/exercises/reorder`, { ordered_ids: [ex1.data.id] })).data.error,
      'Lista de exercícios inválida para reordenação.');
    const reorderedEx = await call('POST', `/sessions/${sessionA.id}/exercises/reorder`, {
      ordered_ids: [ex2.data.id, ex1.data.id]
    });
    assert.deepEqual(reorderedEx.data.map((e) => [e.id, e.order_index]), [
      [ex2.data.id, 1], [ex1.data.id, 2]
    ]);

    assert.equal((await call('DELETE', `/exercises/${ex1.data.id}`)).data, true);
    assert.equal((await call('DELETE', `/exercises/${ex1.data.id}`)).data.error,
      'Exercício não encontrado.');
    const afterExDelete = await call('GET', `/workouts/${workoutId}`);
    const sessionAState = afterExDelete.data.sessions.find((s) => s.id === sessionA.id);
    assert.equal(sessionAState.exercises.length, 1);
    assert.equal(sessionAState.exercises[0].id, ex2.data.id);

    // Delete de sessão remove os exercícios dela em cascata.
    await call('POST', '/exercises', { ...base, session_id: sessionC.data.id, name: 'Mobilidade' });
    assert.equal((await call('DELETE', `/sessions/${sessionC.data.id}`)).data, true);
    assert.equal((await call('DELETE', `/sessions/${sessionC.data.id}`)).data.error,
      'Sessão não encontrada.');
    const afterSessionDelete = await call('GET', `/workouts/${workoutId}`);
    assert.equal(afterSessionDelete.data.sessions.length, 2);

    // Ativar/arquivar
    const activated = await call('POST', '/workouts/1/activate');
    assert.equal(activated.data.status, 'ativo');
    assert.equal((await call('GET', `/workouts/${workoutId}`)).data.status, 'arquivado');
    const archived = await call('POST', `/workouts/${workoutId}/archive`);
    assert.equal(archived.data.status, 'arquivado');
    assert.equal((await call('POST', '/workouts/999/activate')).status, 404);

    // Excluir treino com histórico: execuções continuam, sem nome de treino/sessão.
    const beforeLogs = await call('GET', '/execution-logs?student_id=2');
    assert.equal(beforeLogs.data.length, 1);
    assert.equal(beforeLogs.data[0].workout_name, 'Circuito metabólico');
    assert.equal((await call('DELETE', '/workouts/3')).data, true);
    assert.equal((await call('GET', '/workouts/3')).data, null);
    const afterLogs = await call('GET', '/execution-logs?student_id=2');
    assert.equal(afterLogs.data.length, 1);
    assert.equal(afterLogs.data[0].workout_name, null);
    assert.equal(afterLogs.data[0].session_name, null);
    assert.equal(afterLogs.data[0].student_name, 'Bruno Carvalho');
    assert.equal((await call('DELETE', '/workouts/3')).status, 404);
  });
});

test('execuções e feedback: validações, registro, thread e filtros', async () => {
  await withApp(async ({ call, store }) => {
    // --- Validações de submitExecution ---
    let r = await call('POST', '/execution-logs', {});
    assert.equal(r.status, 404);
    assert.equal(r.data.error, 'Treino não encontrado.');

    r = await call('POST', '/execution-logs', { workout_id: 2, session_id: 1, exercises: [] });
    assert.equal(r.data.error, 'Só é possível registrar o treino ativo.');

    const w1 = (await call('GET', '/workouts/1')).data;
    const s1 = w1.sessions[0];
    const s2 = w1.sessions[1];
    const ex1 = s1.exercises[0];
    const ex2 = s1.exercises[1];
    const ex3 = s1.exercises[2];
    const exOther = s2.exercises[0];

    r = await call('POST', '/execution-logs', { workout_id: 1, session_id: 999, exercises: [] });
    assert.equal(r.data.error, 'Sessão não encontrada neste treino.');
    const emptySession = (await call('POST', '/sessions', { workout_id: 1, name: 'Sessão vazia' })).data;
    r = await call('POST', '/execution-logs', { workout_id: 1, session_id: emptySession.id, exercises: [] });
    assert.equal(r.data.error, 'Esta sessão ainda não tem exercícios.');

    const validPayload = { exercise_id: ex1.id, sets_done: 3, load_used: '26 kg' };
    r = await call('POST', '/execution-logs', {
      workout_id: 1, session_id: s1.id,
      exercises: [{ exercise_id: exOther.id, sets_done: 3, load_used: null }]
    });
    assert.equal(r.data.error, 'Exercício não pertence a esta sessão.');
    r = await call('POST', '/execution-logs', {
      workout_id: 1, session_id: s1.id,
      exercises: [validPayload, { ...validPayload, sets_done: 2 }]
    });
    assert.equal(r.data.error, 'Exercício repetido no registro.');
    for (const badSets of [21, -1, 1.5]) {
      r = await call('POST', '/execution-logs', {
        workout_id: 1, session_id: s1.id,
        exercises: [{ ...validPayload, sets_done: badSets }]
      });
      assert.equal(r.data.error, 'Séries feitas deve ser um número inteiro entre 0 e 20.');
    }
    r = await call('POST', '/execution-logs', {
      workout_id: 1, session_id: s1.id,
      exercises: [{ ...validPayload, load_used: 'X'.repeat(41) }]
    });
    assert.equal(r.data.error, 'Carga usada é muito longa (máx. 40).');
    r = await call('POST', '/execution-logs', {
      workout_id: 1, session_id: s1.id,
      exercises: [{ exercise_id: ex1.id, sets_done: 0 }]
    });
    assert.equal(r.data.error, 'Marque pelo menos uma série feita para registrar o treino.');

    // Aluno inativo não registra.
    const w3 = (await call('GET', '/workouts/3')).data;
    await call('POST', '/students/2/archive');
    r = await call('POST', '/execution-logs', {
      workout_id: 3, session_id: w3.sessions[0].id,
      exercises: [{ exercise_id: w3.sessions[0].exercises[0].id, sets_done: 3 }]
    });
    assert.equal(r.data.error, 'A área do aluno está indisponível (aluno inativo).');
    await call('POST', '/students/2/reactivate');

    // --- Registro válido ---
    const submitted = await call('POST', '/execution-logs', {
      workout_id: 1,
      session_id: s1.id,
      exercises: [
        { exercise_id: ex1.id, sets_done: 4, load_used: ' 26 kg ' },
        { exercise_id: ex2.id, sets_done: 0, load_used: 'ignorado' },
        { exercise_id: ex3.id, sets_done: 3 }
      ]
    });
    assert.equal(submitted.status, 200);
    assert.equal(submitted.data.id, 5);
    assert.deepEqual(submitted.data.exercises, [
      { exercise_id: ex1.id, exercise_name: ex1.name, sets_done: 4, load_used: '26 kg' },
      { exercise_id: ex3.id, exercise_name: ex3.name, sets_done: 3, load_used: null }
    ]);
    assert.equal(submitted.data.student_name, 'Ana Beatriz Souza');
    assert.equal(submitted.data.workout_name, 'Hipertrofia — Fase 1');
    assert.equal(submitted.data.session_name, 'Treino A');
    assert.deepEqual(submitted.data.feedback, []);
    assert.equal(submitted.data.awaiting_reply, false);
    assert.equal(submitted.data.last_activity_at, submitted.data.performed_at);
    assert.equal((await call('GET', '/students/1')).data.last_workout_days_ago, 0);

    // --- Feedback ---
    assert.deepEqual((await call('GET', '/execution-logs/5/feedback')).data, []);
    assert.deepEqual((await call('GET', '/execution-logs/999/feedback')).data, []);

    r = await call('POST', '/feedback', { execution_log_id: 999, message: 'Oi' });
    assert.equal(r.status, 404);
    assert.equal(r.data.error, 'Registro de treino não encontrado.');
    r = await call('POST', '/feedback', { execution_log_id: 5, message: 'Oi', author_role: 'instrutor' });
    assert.equal(r.data.error, 'Autor do comentário inválido.');
    r = await call('POST', '/feedback', { execution_log_id: 5, message: '   ' });
    assert.equal(r.data.error, 'Escreva um comentário antes de enviar.');
    r = await call('POST', '/feedback', { execution_log_id: 5, message: 'X'.repeat(1001) });
    assert.equal(r.data.error, 'Comentário é muito longo (máx. 1000).');

    const fb1 = await call('POST', '/feedback', { execution_log_id: 5, message: '  Muito bom  ' });
    assert.equal(fb1.data.id, 6);
    assert.equal(fb1.data.author_role, 'aluno');
    assert.equal(fb1.data.message, 'Muito bom');

    let thread = (await call('GET', '/feedback-threads')).data.find((t) => t.id === 5);
    assert.equal(thread.awaiting_reply, true);
    assert.equal(thread.feedback.length, 1);
    assert.equal(thread.last_activity_at, fb1.data.created_at);

    const fb2 = await call('POST', '/feedback', {
      execution_log_id: 5, message: 'Excelente!', author_role: 'admin'
    });
    assert.equal(fb2.data.id, 7);
    assert.equal(fb2.data.author_role, 'admin');
    thread = (await call('GET', '/feedback-threads')).data.find((t) => t.id === 5);
    assert.equal(thread.awaiting_reply, false);
    assert.deepEqual(thread.feedback.map((f) => f.id), [6, 7]);

    // --- Filtros de histórico ---
    const byStudent = await call('GET', '/execution-logs?student_id=1');
    assert.deepEqual(byStudent.data.map((l) => l.id), [5, 1, 4]);
    const byWorkout = await call('GET', '/execution-logs?workout_id=1');
    assert.deepEqual(byWorkout.data.map((l) => l.id), [5, 1, 4]);
    // Compatibilidade: número solto é tratado como workout_id.
    assert.deepEqual(store.forOwner(1).getExecutionLogs(1).map((l) => l.id), [5, 1, 4]);
    assert.deepEqual((await call('GET', '/execution-logs?student_id=2')).data.map((l) => l.id), [2]);
    assert.deepEqual((await call('GET', '/execution-logs?student_id=abc')).data, []);
  }, { now: FIXED_NOW });
});

test('perfil, backup, importação validada e restauração da demonstração', async () => {
  await withApp(async ({ call }) => {
    // --- Perfil ---
    assert.deepEqual((await call('GET', '/profile')).data, {
      name: 'Personal Trainer', email: 'personal@example.com'
    });
    assert.equal((await call('PUT', '/profile', {})).data.error, 'Nome é obrigatório.');
    assert.equal((await call('PUT', '/profile', { name: 'X'.repeat(61) })).data.error,
      'Nome muito longo (máx. 60).');
    const savedProfile = await call('PUT', '/profile', { name: '  Renato  ' });
    assert.equal(savedProfile.data.name, 'Renato');

    // --- Exportação ---
    const backup = (await call('GET', '/backup')).data;
    assert.equal(backup.app, 'grimorio');
    assert.equal(backup.kind, 'backup');
    assert.equal(backup.version, 2);
    assert.ok(!Number.isNaN(new Date(backup.exported_at).getTime()));
    assert.equal(backup.data.v, 2);
    assert.equal(backup.data.students.length, 7);
    assert.equal(backup.data.workouts.length, 5);
    assert.equal(backup.data.workoutSessions.length, 8);
    assert.equal(backup.data.exercises.length, 28);
    assert.equal(backup.data.executions.length, 4);
    assert.equal(backup.data.feedback.length, 5);
    assert.equal(backup.data.studentsSeq, 8);
    assert.equal(backup.data.workoutsSeq, 6);
    assert.equal(backup.data.sessionsSeq, 9);
    assert.equal(backup.data.exercisesSeq, 29);
    assert.equal(backup.data.executionsSeq, 5);
    assert.equal(backup.data.feedbackSeq, 6);
    assert.deepEqual(backup.data.profile, { name: 'Renato', email: 'personal@example.com' });
    assert.equal(JSON.stringify(backup).includes('rest_seconds'), false);

    // --- Validações da importação (nada muda quando falha) ---
    let r = await call('POST', '/backup/import', { payload: '{invalido' });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Arquivo inválido: não é um JSON válido.');

    r = await call('POST', '/backup/import', { payload: { app: 'grimorio', version: 1, data: {} } });
    assert.equal(r.data.error, 'Backup de uma versão diferente do Grimório.');
    r = await call('POST', '/backup/import', { payload: { v: 2 } });
    assert.equal(r.data.error, 'Arquivo não é um backup válido do Grimório.');

    const clone = () => JSON.parse(JSON.stringify(backup.data));

    let bad = clone();
    bad.students[0] = { id: 'abc', name: 5 };
    r = await call('POST', '/backup/import', { payload: JSON.stringify(bad) });
    assert.equal(r.data.error, 'Backup com dados de alunos inválidos.');

    bad = clone();
    bad.workouts[0] = { name: 'sem id' };
    r = await call('POST', '/backup/import', { payload: bad });
    assert.equal(r.data.error, 'Backup com treinos inválidos.');

    bad = clone();
    bad.exercises = [{}];
    r = await call('POST', '/backup/import', { payload: bad });
    assert.equal(r.data.error, 'Backup com exercícios inválidos.');

    // Após todas as falhas, os dados continuam intactos.
    assert.equal((await call('GET', '/students')).data.length, 7);
    assert.equal((await call('GET', '/profile')).data.name, 'Renato');

    // --- Importação de backup legado (com rest_seconds) e contadores ---
    const legacy = clone();
    legacy.exercises[0].rest_seconds = 60;
    legacy.profile.name = 'Importado';
    legacy.studentsSeq = 50;
    legacy.students.push({
      id: 42, owner_id: 1, name: 'Aluno Importado', email: null, phone: null,
      birth_date: null, goal: null, notes: null, status: 'ativo', last_workout_days_ago: 5
    });

    r = await call('POST', '/backup/import', {
      payload: JSON.stringify({ app: 'grimorio', kind: 'backup', version: 2, data: legacy })
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { students: 8, workouts: 5, executions: 4, comments: 5 });

    const importedStudents = (await call('GET', '/students')).data;
    assert.equal(importedStudents.length, 8);
    assert.equal(importedStudents.find((s) => s.id === 42).name, 'Aluno Importado');
    assert.deepEqual((await call('GET', '/profile')).data, {
      name: 'Importado', email: 'personal@example.com'
    });
    const importedTree = (await call('GET', '/workouts/1')).data;
    assert.equal('rest_seconds' in importedTree.sessions[0].exercises[0], false);

    // Próximo id respeita o contador do snapshot (50).
    const afterImport = await call('POST', '/students', { name: 'Depois do Import' });
    assert.equal(afterImport.data.id, 50);

    // --- Importação com payload objeto e snapshot v2 cru ---
    r = await call('POST', '/backup/import', { payload: backup.data });
    assert.deepEqual(r.data, { students: 7, workouts: 5, executions: 4, comments: 5 });
    assert.equal((await call('GET', '/profile')).data.name, 'Renato');

    // --- Restaurar demonstração ---
    const reset = await call('POST', '/demo/reset');
    assert.equal(reset.data, true);
    assert.equal((await call('GET', '/students')).data.length, 7);
    assert.equal((await call('GET', '/profile')).data.name, 'Admin');
    assert.equal((await call('GET', '/workouts/1')).data.status, 'ativo');
    assert.equal((await call('POST', '/students', { name: 'Pós Reset' })).data.id, 8);
  });
});

test('persistência em arquivo SQLite entre reinícios do servidor', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimorio-test-'));
  const filename = path.join(dir, 'test.sqlite');

  try {
    const store1 = createStore({ filename });
    const user = store1.createUser(ACCOUNT);
    assert.equal(user.id, 1);
    const scope1 = store1.forOwner(user.id);
    assert.equal(scope1.getStudents().length, 7); // banco novo nasce com a demo
    scope1.updateProfile({ name: 'Persistente' });
    const created = scope1.createStudent({ name: 'Aluno Persistente' });
    assert.equal(created.id, 8);
    assert.ok(created.access_token);
    const session = store1.createSession(user.id);
    store1.close();

    const store2 = createStore({ filename });
    // Senha (scrypt), sessão e token do aluno sobrevivem ao reinício.
    assert.equal(store2.authenticate(ACCOUNT.email, ACCOUNT.password).id, 1);
    assert.equal(store2.getUserBySession(session.token).email, ACCOUNT.email);
    const scope2 = store2.forOwner(1);
    assert.equal(scope2.getProfile().name, 'Persistente');
    const students = scope2.getStudents();
    assert.equal(students.length, 8);
    assert.equal(students[7].name, 'Aluno Persistente');
    assert.equal(students[7].access_token, created.access_token);
    assert.equal(scope2.getWorkouts(1).length, 2);
    store2.close();

    // Reabrir de novo não reaplica o seed nem perde alterações.
    const store3 = createStore({ filename });
    assert.equal(store3.getUserBySession(session.token).id, 1);
    assert.equal(store3.getAuthStatus().has_users, true);
    assert.equal(store3.getAuthStatus().can_claim, false);
    assert.equal(store3.forOwner(1).getStudents().length, 8);
    assert.equal(store3.forOwner(1).getProfile().name, 'Persistente');
    assert.equal(store3.authenticate(ACCOUNT.email, ACCOUNT.password).id, 1);
    store3.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('migração de banco antigo (sem login/token) preserva dados e gera links', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimorio-legacy-'));
  const filename = path.join(dir, 'legacy.sqlite');

  try {
    // Schema da fase anterior: users sem password_hash, students sem access_token.
    const oldDb = new DatabaseSync(filename);
    oldDb.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        cref TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE students (
        id INTEGER PRIMARY KEY,
        owner_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        email TEXT,
        phone TEXT,
        birth_date TEXT,
        goal TEXT,
        notes TEXT,
        status TEXT NOT NULL DEFAULT 'ativo',
        last_workout_days_ago INTEGER
      );
      INSERT INTO users (id, email, name, cref, created_at)
        VALUES (1, 'antigo@example.com', 'Conta Antiga', NULL, '2024-01-01T00:00:00Z');
      INSERT INTO students (id, owner_id, name, status)
        VALUES (1, 1, 'Aluna Antiga', 'ativo');
    `);
    oldDb.close();

    const store = createStore({ filename });
    try {
      // Backfill de token + status de primeiro acesso.
      const legacy = store.forOwner(1).getStudents();
      assert.equal(legacy.length, 1);
      assert.equal(legacy[0].name, 'Aluna Antiga');
      assert.equal(typeof legacy[0].access_token, 'string');
      assert.ok(legacy[0].access_token.length >= 16);
      const previousToken = legacy[0].access_token;

      const status = store.getAuthStatus();
      assert.deepEqual(status, {
        has_users: false,
        can_claim: true,
        legacy_email: 'antigo@example.com',
        legacy_name: 'Conta Antiga'
      });

      // Primeiro cadastro assume a conta legada (mesmo com outro e-mail).
      const user = store.createUser({
        name: 'Nova Personal',
        email: 'nova@example.com',
        password: 'senha-forte-456'
      });
      assert.equal(user.id, 1);
      assert.equal(user.email, 'nova@example.com');
      assert.equal(store.authenticate('nova@example.com', 'senha-forte-456').id, 1);
      assert.deepEqual(store.getAuthStatus(), {
        has_users: true,
        can_claim: false,
        legacy_email: null,
        legacy_name: null
      });

      // Dados antigos continuam com o mesmo dono e o link segue o mesmo.
      const after = store.forOwner(1).getStudents();
      assert.equal(after.length, 1);
      assert.equal(after[0].name, 'Aluna Antiga');
      assert.equal(after[0].access_token, previousToken);
      assert.deepEqual(store.getProfile ? {} : {}, {});
      assert.equal(store.forOwner(1).getProfile().name, 'Nova Personal');
      assert.equal(store.forOwner(1).getProfile().email, 'nova@example.com');
    } finally {
      store.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('trava opcional de acesso por senha (HTTP Basic)', async () => {
  process.env.GRIMORIO_ACCESS_PASSWORD = 'segredo';
  process.env.GRIMORIO_ACCESS_USER = 'renato';
  let ctx;
  try {
    ctx = await startApp();
    const noAuth = await fetch(ctx.baseUrl + '/api/students');
    assert.equal(noAuth.status, 401);

    const wrong = await fetch(ctx.baseUrl + '/api/students', {
      headers: { Authorization: 'Basic ' + Buffer.from('renato:errado').toString('base64') }
    });
    assert.equal(wrong.status, 401);

    const basic = 'Basic ' + Buffer.from('renato:segredo').toString('base64');
    // Basic Auth não substitui o login: a API continua exigindo sessão.
    const basicOnly = await fetch(ctx.baseUrl + '/api/students', {
      headers: { Authorization: basic }
    });
    assert.equal(basicOnly.status, 401);
    assert.equal((await basicOnly.json()).error, 'Faça login para continuar.');

    const reg = await fetch(ctx.baseUrl + '/api/auth/register', {
      method: 'POST',
      headers: { Authorization: basic, 'Content-Type': 'application/json' },
      body: JSON.stringify(ACCOUNT)
    });
    assert.equal(reg.status, 200);
    const cookie = reg.headers.getSetCookie()[0].split(';')[0];

    const right = await fetch(ctx.baseUrl + '/api/students', {
      headers: { Authorization: basic, Cookie: cookie }
    });
    assert.equal(right.status, 200);
    assert.equal((await right.json()).length, 7);
  } finally {
    if (ctx) await ctx.close();
    delete process.env.GRIMORIO_ACCESS_PASSWORD;
    delete process.env.GRIMORIO_ACCESS_USER;
  }
});

test('contas: primeiro acesso assume a demo, cadastro, login, logout e proteção', async () => {
  await withAnonApp(async ({ anon, makeClient, store, baseUrl }) => {
    // API protegida sem sessão.
    let r = await anon('GET', '/students');
    assert.equal(r.status, 401);
    assert.equal(r.data.error, 'Faça login para continuar.');
    assert.equal((await anon('GET', '/auth/me')).status, 200);
    assert.equal((await anon('GET', '/auth/me')).data, null);

    // Banco novo: conta legada de demonstração pronta para ser assumida.
    r = await anon('GET', '/auth/status');
    assert.deepEqual(r.data, {
      has_users: false,
      can_claim: true,
      legacy_email: 'admin@example.com',
      legacy_name: 'Admin'
    });
    assert.equal(store.forOwner(1).getStudents().length, 7);
    assert.ok(store.forOwner(1).getWorkouts().length === 5);

    // Validações do cadastro (e nenhuma sessão é criada em erro).
    const badAccounts = [
      [{}, 'Nome é obrigatório.'],
      [{ name: 'Ana', email: '', password: '12345678' }, 'E-mail é obrigatório.'],
      [{ name: 'Ana', email: 'invalido', password: '12345678' }, 'Informe um e-mail válido.'],
      [{ name: 'Ana', email: 'ana@example.com', password: '1234567' }, 'A senha deve ter pelo menos 8 caracteres.'],
      [{ name: 'X'.repeat(61), email: 'ana@example.com', password: '12345678' }, 'Nome muito longo (máx. 60).'],
      [{ name: 'Ana', email: `${'a'.repeat(145)}@x.com`, password: '12345678' }, 'E-mail muito longo (máx. 150).'],
      [{ name: 'Ana', email: 'ana@example.com', password: 'x'.repeat(201) }, 'Senha muito longa (máx. 200).']
    ];
    for (const [payload, message] of badAccounts) {
      r = await anon('POST', '/auth/register', payload);
      assert.equal(r.status, 400);
      assert.equal(r.data.error, message);
    }
    assert.equal((await anon('GET', '/auth/me')).data, null);

    // Primeiro cadastro assume a conta legada e preserva os dados demo.
    const client = makeClient();
    r = await client('POST', '/auth/register', {
      name: 'Renato Personal',
      email: 'PERSONAL@EXAMPLE.COM',
      password: ACCOUNT.password
    });
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.data).sort(), ['created_at', 'cref', 'email', 'id', 'name']);
    assert.equal(r.data.id, 1);
    assert.equal(r.data.name, 'Renato Personal');
    assert.equal(r.data.email, 'personal@example.com');
    assert.equal(JSON.stringify(r.data).includes('password'), false);
    assert.match(r.setCookies[0], /HttpOnly/i);
    assert.match(r.setCookies[0], /SameSite=Lax/i);
    assert.match(r.setCookies[0], /Path=\//);
    assert.ok(client.getCookie().startsWith('grimorio_session='));

    assert.equal((await client('GET', '/students')).data.length, 7);
    assert.equal((await client('GET', '/profile')).data.name, 'Renato Personal');
    assert.equal((await client('GET', '/auth/me')).data.id, 1);
    assert.deepEqual((await anon('GET', '/auth/status')).data, {
      has_users: true,
      can_claim: false,
      legacy_email: null,
      legacy_name: null
    });

    // E-mail duplicado (independente de maiúsculas).
    r = await anon('POST', '/auth/register', {
      name: 'Outra', email: 'Personal@Example.com', password: 'outra-senha-123'
    });
    assert.equal(r.status, 409);
    assert.equal(r.data.error, 'Este e-mail já está cadastrado. Faça login ou use outro e-mail.');

    // Login errado (senha ou e-mail desconhecido) → mesma mensagem.
    const login = makeClient();
    r = await login('POST', '/auth/login', { email: ACCOUNT.email, password: 'senha-errada' });
    assert.equal(r.status, 401);
    assert.equal(r.data.error, 'E-mail ou senha inválidos.');
    assert.equal(login.getCookie(), null);
    r = await login('POST', '/auth/login', { email: 'ninguem@example.com', password: 'senha-errada' });
    assert.equal(r.status, 401);
    assert.equal(r.data.error, 'E-mail ou senha inválidos.');

    // Login certo aceita e-mail com outra caixa.
    r = await login('POST', '/auth/login', { email: 'PERSONAL@EXAMPLE.COM', password: ACCOUNT.password });
    assert.equal(r.status, 200);
    assert.equal(r.data.id, 1);
    assert.ok(login.getCookie());
    assert.equal((await login('GET', '/auth/me')).data.email, 'personal@example.com');

    // Sessões são independentes: a do cliente original continua válida.
    assert.equal((await client('GET', '/auth/me')).data.id, 1);

    // Logout apaga a sessão no servidor e limpa o cookie.
    const oldCookie = login.getCookie();
    r = await login('POST', '/auth/logout');
    assert.equal(r.data, true);
    assert.equal(login.getCookie(), null);
    assert.equal((await login('GET', '/auth/me')).data, null);
    const withOld = await fetch(baseUrl + '/api/students', {
      headers: { Cookie: oldCookie }
    });
    assert.equal(withOld.status, 401);
    assert.equal((await client('GET', '/students')).status, 200);

    // Páginas protegidas redirecionam para o login com ?next=.
    const anonDash = await fetch(baseUrl + '/dashboard', { redirect: 'manual' });
    assert.equal(anonDash.status, 302);
    assert.equal(anonDash.headers.get('location'), '/login?next=%2Fdashboard');
    const anonWorkout = await fetch(baseUrl + '/workouts/1', { redirect: 'manual' });
    assert.equal(anonWorkout.status, 302);
    assert.equal(anonWorkout.headers.get('location'), '/login?next=%2Fworkouts%2F1');
    const anonPrint = await fetch(baseUrl + '/workouts/1/ficha', { redirect: 'manual' });
    assert.equal(anonPrint.status, 302);

    const anonLogin = await fetch(baseUrl + '/login');
    assert.equal(anonLogin.status, 200);
    assert.match(await anonLogin.text(), /id="auth-form"/);
    assert.equal((await fetch(baseUrl + '/register')).status, 200);
    const studentPage = await fetch(baseUrl + '/aluno/qualquer-token');
    assert.equal(studentPage.status, 200);
    assert.match(await studentPage.text(), /Área do aluno/);

    const loggedLogin = await fetch(baseUrl + '/login', {
      redirect: 'manual',
      headers: { Cookie: client.getCookie() }
    });
    assert.equal(loggedLogin.status, 302);
    assert.equal(loggedLogin.headers.get('location'), '/dashboard');
    const dashPage = await fetch(baseUrl + '/dashboard', {
      headers: { Cookie: client.getCookie() }
    });
    assert.equal(dashPage.status, 200);
    assert.match(await dashPage.text(), /Grimório/);

    // Muitas tentativas erradas → 429 (por IP + e-mail, sem bloquear outros).
    const brute = makeClient();
    for (let i = 0; i < 10; i++) {
      const bad = await brute('POST', '/auth/login', {
        email: 'bloqueio@example.com', password: 'errada-errada'
      });
      assert.equal(bad.status, 401);
    }
    const blocked = await brute('POST', '/auth/login', {
      email: 'BLOQUEIO@example.com', password: 'errada-errada'
    });
    assert.equal(blocked.status, 429);
    assert.match(blocked.data.error, /Muitas tentativas/);
  });
});

test('multi-tenant: cada conta só vê os próprios dados', async () => {
  await withAnonApp(async ({ makeClient, store }) => {
    const clientA = makeClient();
    let r = await clientA('POST', '/auth/register', { ...ACCOUNT, name: 'Personal A' });
    assert.equal(r.status, 200);
    assert.equal(r.data.id, 1);
    assert.equal((await clientA('GET', '/students')).data.length, 7);

    const clientB = makeClient();
    r = await clientB('POST', '/auth/register', {
      name: 'Personal B', email: 'b@example.com', password: 'outra-senha-123'
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.id, 2);

    // Conta nova começa vazia (inclusive perfil e dashboard).
    assert.deepEqual((await clientB('GET', '/students')).data, []);
    assert.deepEqual((await clientB('GET', '/workouts')).data, []);
    assert.deepEqual((await clientB('GET', '/execution-logs')).data, []);
    assert.deepEqual((await clientB('GET', '/feedback-threads')).data, []);
    assert.deepEqual((await clientB('GET', '/dashboard')).data, {
      total_students: 0, active_students: 0, students_at_risk: 0, recent_comments: 0
    });
    assert.deepEqual((await clientB('GET', '/profile')).data, {
      name: 'Personal B', email: 'b@example.com'
    });

    // B não enxerga nem altera nada do A.
    assert.equal((await clientB('GET', '/students/1')).data, null);
    assert.equal((await clientB('PUT', '/students/1', { name: 'Hack' })).status, 404);
    assert.equal((await clientB('POST', '/students/1/archive')).status, 404);
    assert.equal((await clientB('POST', '/students/1/rotate-token')).status, 404);
    assert.equal((await clientB('GET', '/workouts/1')).data, null);
    assert.equal((await clientB('PUT', '/workouts/1', { name: 'Hack' })).status, 404);
    assert.equal((await clientB('POST', '/workouts/1/activate')).status, 404);
    assert.equal((await clientB('DELETE', '/workouts/1')).status, 404);
    assert.equal((await clientB('GET', '/students/1/active-workout')).data, null);
    assert.deepEqual((await clientB('GET', '/execution-logs/1/feedback')).data, []);
    assert.equal((await clientB('POST', '/feedback', { execution_log_id: 1, message: 'oi' })).status, 404);
    assert.equal((await clientB('POST', '/execution-logs', { workout_id: 1, session_id: 1, exercises: [] })).status, 404);

    // A continua intacto.
    assert.equal((await clientA('GET', '/students')).data.length, 7);
    assert.equal((await clientA('GET', '/students/1')).data.name, 'Ana Beatriz Souza');

    // IDs são globais: B cria o id 8, A cria o id 9.
    const bStudent = await clientB('POST', '/students', { name: 'Aluno B' });
    assert.equal(bStudent.data.id, 8);
    assert.ok(bStudent.data.access_token);
    const aStudent = await clientA('POST', '/students', { name: 'Aluno A' });
    assert.equal(aStudent.data.id, 9);
    assert.equal((await clientB('GET', `/students/${aStudent.data.id}`)).data, null);
    assert.equal((await clientA('GET', `/students/${bStudent.data.id}`)).data, null);
    assert.equal((await clientA('GET', '/students')).data.length, 8);

    // Backup do B contém só os dados do B.
    const bBackup = (await clientB('GET', '/backup')).data;
    assert.equal(bBackup.data.students.length, 1);
    assert.equal(bBackup.data.students[0].name, 'Aluno B');
    assert.deepEqual(bBackup.data.profile, { name: 'Personal B', email: 'b@example.com' });

    // B importa o backup do A: ids colidem e são realocados; os dados do
    // A não são tocados e o backup continua coerente dentro da conta do B.
    const aBackup = (await clientA('GET', '/backup')).data;
    r = await clientB('POST', '/backup/import', { payload: aBackup });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { students: 8, workouts: 5, executions: 4, comments: 5 });

    const aStudents = (await clientA('GET', '/students')).data;
    const aIds = new Set(aStudents.map((s) => s.id));
    const aTokens = new Set(aStudents.map((s) => s.access_token));
    const bAfterImport = (await clientB('GET', '/students')).data;
    assert.equal(bAfterImport.length, 8);
    assert.equal(bAfterImport.some((s) => s.name === 'Ana Beatriz Souza'), true);
    assert.equal(bAfterImport.some((s) => aIds.has(s.id)), false);
    assert.equal(bAfterImport.some((s) => aTokens.has(s.access_token)), false);

    // O link da Ana no A continua abrindo a Ana do A (não a cópia do B).
    const anaA = aStudents.find((s) => s.name === 'Ana Beatriz Souza');
    const areaA = (await makeClient()('GET', `/student-area/${anaA.access_token}`)).data;
    assert.equal(areaA.student.name, 'Ana Beatriz Souza');
    assert.equal(areaA.active_workout.name, 'Hipertrofia — Fase 1');
    const bAna = bAfterImport.find((s) => s.name === 'Ana Beatriz Souza');
    const areaB = (await makeClient()('GET', `/student-area/${bAna.access_token}`)).data;
    assert.equal(areaB.active_workout.name, 'Hipertrofia — Fase 1');
    assert.notEqual(bAna.access_token, anaA.access_token);

    // Referências internas do backup importado apontam para ids do B.
    const bWorkout = (await clientB('GET', '/workouts')).data
      .find((w) => w.name === 'Hipertrofia — Fase 1' && w.status === 'ativo');
    assert.ok(bWorkout);
    // A anamnese e a origem do treino viajam no backup.
    assert.equal(bAna.onboarding_completed, true);
    assert.equal(bAna.onboarding.goal, 'hipertrofia');
    assert.equal(bWorkout.source, 'seed');
    const bTree = (await clientB('GET', `/workouts/${bWorkout.id}`)).data;
    assert.equal(bTree.sessions.length, 2);
    assert.equal(bTree.sessions[0].exercises.length, 4);
    assert.equal(aIds.has(bWorkout.student_id), false);
    const bLogs = (await clientB('GET', '/execution-logs')).data;
    assert.equal(bLogs.length, 4);
    assert.equal(bLogs.some((l) => l.student_name === 'Ana Beatriz Souza'), true);
    const bIds = new Set(bAfterImport.map((s) => s.id));
    assert.equal(bLogs.every((l) => bIds.has(l.student_id)), true);
    assert.equal(aIds.has(bLogs[0].student_id), false);
    assert.equal((await clientB('GET', '/feedback-threads')).data.length, 3);
    // O A segue com 8 alunos.
    assert.deepEqual((await clientA('GET', '/students')).data, aStudents);

    // Reset da demo do B substitui só os dados do B; A fica igual.
    const aSnapshot = JSON.stringify(aStudents);
    r = await clientB('POST', '/demo/reset');
    assert.equal(r.data, true);
    assert.equal((await clientB('GET', '/students')).data.length, 7);
    assert.deepEqual((await clientB('GET', '/profile')).data, {
      name: 'Admin', email: 'b@example.com'
    });
    assert.equal(JSON.stringify((await clientA('GET', '/students')).data), aSnapshot);
    // B não herdou sessões nem contas do A; store continua com 2 contas.
    assert.equal(store.getUserBySession('token-invalido'), null);
  });
});

test('área pública do aluno: link por token, registro, feedback e revogação', async () => {
  await withApp(async ({ call, makeClient }) => {
    const students = (await call('GET', '/students')).data;
    const ana = students.find((s) => s.name === 'Ana Beatriz Souza');
    const bruno = students.find((s) => s.name === 'Bruno Carvalho');
    const diego = students.find((s) => s.name === 'Diego Farias');
    const publicClient = makeClient();

    // Link inválido/inexistente.
    let r = await publicClient('GET', '/student-area/token-invalido-123456');
    assert.equal(r.status, 200);
    assert.equal(r.data, null);
    r = await publicClient('POST', '/student-area/token-invalido-123456/executions', {});
    assert.equal(r.status, 404);
    assert.equal(r.data.error, 'Link inválido ou expirado. Peça um novo link ao suporte.');
    r = await publicClient('POST', '/student-area/token-invalido-123456/feedback', {});
    assert.equal(r.status, 404);

    // Área da Ana: só dados dela; token e owner_id não aparecem no JSON.
    r = await publicClient('GET', `/student-area/${ana.access_token}`);
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.data).sort(), ['active_workout', 'executions', 'student']);
    assert.deepEqual(Object.keys(r.data.student).sort(), ['goal', 'name', 'onboarding', 'onboarding_completed', 'status']);
    assert.equal(r.data.student.name, 'Ana Beatriz Souza');
    assert.equal(r.data.active_workout.name, 'Hipertrofia — Fase 1');
    assert.equal(r.data.executions.length, 2);
    const areaJson = JSON.stringify(r.data);
    assert.equal(areaJson.includes(ana.access_token), false);
    assert.equal(areaJson.includes('owner_id'), false);
    assert.equal(areaJson.includes('access_token'), false);

    // Registra treino usando a sessão do treino ativo (o cliente não escolhe
    // aluno nem treino; workout_id no corpo é ignorado).
    const session = r.data.active_workout.sessions[0];
    const ex1 = session.exercises[0];
    const exOther = r.data.active_workout.sessions[1].exercises[0];
    r = await publicClient('POST', `/student-area/${ana.access_token}/executions`, {
      session_id: session.id,
      exercises: [{ exercise_id: exOther.id, sets_done: 2 }]
    });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Exercício não pertence a esta sessão.');
    r = await publicClient('POST', `/student-area/${ana.access_token}/executions`, {
      workout_id: 999,
      session_id: session.id,
      exercises: [{ exercise_id: ex1.id, sets_done: 3, load_used: '30 kg' }]
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.student_name, 'Ana Beatriz Souza');
    assert.equal(r.data.workout_name, 'Hipertrofia — Fase 1');
    assert.equal(r.data.session_name, session.name);
    assert.equal(r.data.exercises.length, 1);
    assert.equal(r.data.owner_id, undefined);
    const newLogId = r.data.id;
    assert.equal((await call('GET', `/students/${ana.id}`)).data.last_workout_days_ago, 0);

    // Feedback pela área pública entra sempre como aluno (papel forçado).
    r = await publicClient('POST', `/student-area/${ana.access_token}/feedback`, {
      execution_log_id: newLogId,
      author_role: 'personal',
      message: '  Me senti forte  '
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.author_role, 'aluno');
    assert.equal(r.data.message, 'Me senti forte');
    assert.equal(r.data.owner_id, undefined);

    // Não pode comentar em registro de outro aluno.
    const brunoArea = (await publicClient('GET', `/student-area/${bruno.access_token}`)).data;
    const brunoLogId = brunoArea.executions[0].id;
    r = await publicClient('POST', `/student-area/${ana.access_token}/feedback`, {
      execution_log_id: brunoLogId, message: 'oi'
    });
    assert.equal(r.status, 404);
    assert.equal(r.data.error, 'Registro de treino não encontrado.');

    // O registro e o comentário aparecem no histórico e para o personal.
    const after = (await publicClient('GET', `/student-area/${ana.access_token}`)).data;
    const newLog = after.executions.find((l) => l.id === newLogId);
    assert.equal(newLog.feedback.length, 1);
    assert.equal(newLog.awaiting_reply, true);
    const thread = (await call('GET', '/feedback-threads')).data.find((t) => t.id === newLogId);
    assert.equal(thread.student_name, 'Ana Beatriz Souza');
    assert.equal(thread.feedback[0].message, 'Me senti forte');

    // Aluno inativo: vê só o aviso de pausa; não registra nem comenta.
    await call('POST', `/students/${ana.id}/archive`);
    r = await publicClient('GET', `/student-area/${ana.access_token}`);
    assert.deepEqual(r.data, {
      student: {
        name: 'Ana Beatriz Souza', goal: 'Hipertrofia', status: 'inativo',
        onboarding: {
          goal: 'hipertrofia', experience: 'intermediario', split: 'abc',
          days_per_week: 4, location: 'academia', equipment: [], limitations: null
        },
        onboarding_completed: true
      },
      active_workout: null,
      executions: []
    });
    r = await publicClient('POST', `/student-area/${ana.access_token}/executions`, {
      session_id: session.id,
      exercises: [{ exercise_id: ex1.id, sets_done: 1 }]
    });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'A área do aluno está indisponível (aluno inativo).');
    r = await publicClient('POST', `/student-area/${ana.access_token}/feedback`, {
      execution_log_id: newLogId, message: 'oi'
    });
    assert.equal(r.status, 400);
    await call('POST', `/students/${ana.id}/reactivate`);

    // Aluno sem treino ativo.
    const diegoArea = (await publicClient('GET', `/student-area/${diego.access_token}`)).data;
    assert.equal(diegoArea.active_workout, null);
    r = await publicClient('POST', `/student-area/${diego.access_token}/executions`, {
      session_id: 1, exercises: [{ exercise_id: 1, sets_done: 1 }]
    });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Nenhum treino ativo no momento.');

    // Gerar novo link revoga o antigo imediatamente.
    const rotated = await call('POST', `/students/${ana.id}/rotate-token`);
    assert.equal(rotated.status, 200);
    assert.notEqual(rotated.data.access_token, ana.access_token);
    assert.equal((await publicClient('GET', `/student-area/${ana.access_token}`)).data, null);
    assert.equal(
      (await publicClient('GET', `/student-area/${rotated.data.access_token}`)).data.student.name,
      'Ana Beatriz Souza'
    );
    // O link antigo não registra mais nada.
    r = await publicClient('POST', `/student-area/${ana.access_token}/executions`, {
      session_id: session.id,
      exercises: [{ exercise_id: ex1.id, sets_done: 1 }]
    });
    assert.equal(r.status, 404);
  });
});

test('login do aluno: professor cria/edita acesso, sessão própria, área e revogação', async () => {
  await withAnonApp(async ({ makeClient, baseUrl, store }) => {
    const anonCall = makeClient();
    // Conta do personal (dona dos dados demo).
    const personalA = makeClient();
    let r = await personalA('POST', '/auth/register', ACCOUNT);
    assert.equal(r.status, 200);

    const students = (await personalA('GET', '/students')).data;
    const ana = students.find((s) => s.name === 'Ana Beatriz Souza');
    const bruno = students.find((s) => s.name === 'Bruno Carvalho');

    // Antes de configurar: sem login, /student-auth/me devolve null.
    assert.equal((await anonCall('GET', '/student-auth/me')).data, null);
    assert.equal((await personalA('GET', '/student-auth/me')).data, null);

    // Validações do acesso (definido pelo personal no escopo dele).
    r = await personalA('PUT', `/students/${ana.id}/access`, { login: 'ab', password: '1234' });
    assert.equal(r.status, 400);
    r = await personalA('PUT', `/students/${ana.id}/access`, { login: 'ana souza', password: '1234' });
    assert.equal(r.status, 400);
    r = await personalA('PUT', `/students/${ana.id}/access`, { login: 'ana.souza', password: '' });
    assert.equal(r.status, 400);
    r = await personalA('PUT', `/students/${ana.id}/access`, { login: 'ana.souza', password: '123' });
    assert.equal(r.status, 400);

    // Cria o acesso (login normalizado para minúsculas).
    r = await personalA('PUT', `/students/${ana.id}/access`, {
      login: 'Ana.Souza', password: 'treino123'
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.id, ana.id);
    assert.equal(r.data.login, 'ana.souza');
    assert.equal(r.data.has_access, true);
    const anaJson = JSON.stringify(r.data);
    assert.equal(anaJson.includes('password_hash'), false);
    assert.equal(anaJson.includes('treino123'), false);
    assert.equal((await personalA('GET', `/students/${ana.id}`)).data.login, 'ana.souza');

    // Login é único no servidor inteiro (sem diferenciar maiúsculas).
    r = await personalA('PUT', `/students/${bruno.id}/access`, {
      login: 'ANA.SOUZA', password: 'outra123'
    });
    assert.equal(r.status, 409);
    assert.equal(r.data.error, 'Este login já está em uso. Escolha outro.');

    // Login errado/senha errada → 401 com mensagem genérica.
    const studentAna = makeClient();
    r = await studentAna('POST', '/student-auth/login', { login: 'ana.souza', password: 'errada' });
    assert.equal(r.status, 401);
    assert.equal(r.data.error, 'Usuário ou senha inválidos.');
    r = await studentAna('POST', '/student-auth/login', { login: 'nao.existe', password: 'treino123' });
    assert.equal(r.status, 401);
    assert.equal(r.data.error, 'Usuário ou senha inválidos.');

    // Login certo: cookie próprio do aluno, distinto do cookie do personal.
    r = await studentAna('POST', '/student-auth/login', { login: 'ANA.SOUZA', password: 'treino123' });
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.data).sort(), ['goal', 'has_onboarding', 'id', 'login', 'name', 'status']);
    assert.equal(r.data.id, ana.id);
    assert.equal(r.data.login, 'ana.souza');
    assert.equal(r.data.owner_id, undefined);
    assert.equal(r.data.access_token, undefined);
    assert.equal(r.data.password_hash, undefined);
    assert.equal(studentAna.getCookie(), null);
    assert.ok(studentAna.getStudentCookie());
    assert.ok(studentAna.getStudentCookie().includes('grimorio_aluno_session='));

    // /student-auth/me identifica o aluno logado; sem cookie, null.
    r = await studentAna('GET', '/student-auth/me');
    assert.deepEqual(r.data, {
      name: 'Ana Beatriz Souza', login: 'ana.souza', status: 'ativo',
      goal: 'Hipertrofia', has_onboarding: true
    });
    assert.equal((await makeClient()('GET', '/student-auth/me')).data, null);

    // Cookie do personal sozinho não abre a área do aluno por sessão.
    r = await personalA('GET', '/student-area');
    assert.equal(r.status, 401);
    // Cookie do aluno não abre a API do personal.
    r = await studentAna('GET', '/students');
    assert.equal(r.status, 401);
    assert.equal((await makeClient()('GET', '/student-area')).status, 401);

    // Área do aluno autenticada: mesmos dados do link por token, sem vazamentos.
    r = await studentAna('GET', '/student-area');
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.data).sort(), ['active_workout', 'executions', 'student']);
    assert.deepEqual(Object.keys(r.data.student).sort(), ['goal', 'name', 'onboarding', 'onboarding_completed', 'status']);
    assert.equal(r.data.student.name, 'Ana Beatriz Souza');
    assert.equal(r.data.active_workout.name, 'Hipertrofia — Fase 1');
    const areaJson = JSON.stringify(r.data);
    assert.equal(areaJson.includes(ana.access_token), false);
    assert.equal(areaJson.includes('owner_id'), false);
    assert.equal(areaJson.includes('access_token'), false);
    assert.equal(areaJson.includes('password_hash'), false);
    assert.deepEqual(
      r.data,
      (await anonCall('GET', `/student-area/${ana.access_token}`)).data
    );

    // Registra treino e comentário pela sessão; papel é sempre do aluno.
    const session = r.data.active_workout.sessions[0];
    const ex1 = session.exercises[0];
    r = await studentAna('POST', '/student-area/executions', {
      session_id: session.id,
      exercises: [{ exercise_id: ex1.id, sets_done: 3, load_used: '32 kg' }]
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.student_name, 'Ana Beatriz Souza');
    assert.equal(r.data.owner_id, undefined);
    const newLogId = r.data.id;
    r = await studentAna('POST', '/student-area/feedback', {
      execution_log_id: newLogId,
      author_role: 'personal',
      message: 'Treino bom demais'
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.author_role, 'aluno');
    assert.equal(r.data.owner_id, undefined);

    // Sessão de aluno não comenta em registro de outro aluno.
    const brunoArea = (await anonCall('GET', `/student-area/${bruno.access_token}`)).data;
    r = await studentAna('POST', '/student-area/feedback', {
      execution_log_id: brunoArea.executions[0].id, message: 'oi'
    });
    assert.equal(r.status, 404);

    // Outro aluno com login próprio enxerga só a própria área.
    await personalA('PUT', `/students/${bruno.id}/access`, {
      login: 'bruno.carvalho', password: 'senha-bruno'
    });
    const studentBruno = makeClient();
    r = await studentBruno('POST', '/student-auth/login', {
      login: 'bruno.carvalho', password: 'senha-bruno'
    });
    assert.equal(r.status, 200);
    r = await studentBruno('GET', '/student-area');
    assert.equal(r.data.student.name, 'Bruno Carvalho');
    const brunoJson = JSON.stringify(r.data);
    assert.equal(brunoJson.includes('Ana Beatriz Souza'), false);

    // Atualizar só o login (senha em branco) mantém a senha e a sessão.
    r = await personalA('PUT', `/students/${ana.id}/access`, { login: 'ana.b', password: '' });
    assert.equal(r.status, 200);
    assert.equal(r.data.login, 'ana.b');
    assert.equal(r.data.has_access, true);
    assert.equal((await studentAna('GET', '/student-area')).status, 200);

    // Trocar a senha derruba as sessões abertas do aluno.
    r = await personalA('PUT', `/students/${ana.id}/access`, { login: 'ana.b', password: 'nova-senha' });
    assert.equal(r.status, 200);
    assert.equal((await studentAna('GET', '/student-area')).status, 401);
    r = await studentAna('POST', '/student-auth/login', { login: 'ana.b', password: 'treino123' });
    assert.equal(r.status, 401);
    r = await studentAna('POST', '/student-auth/login', { login: 'ana.b', password: 'nova-senha' });
    assert.equal(r.status, 200);
    assert.equal((await studentAna('GET', '/student-area')).status, 200);

    // Logout encerra a sessão e limpa o cookie.
    r = await studentAna('POST', '/student-auth/logout');
    assert.equal(r.data, true);
    assert.equal(studentAna.getStudentCookie(), null);
    assert.equal((await studentAna('GET', '/student-area')).status, 401);
    assert.equal((await studentAna('GET', '/student-auth/me')).data, null);
    // O cookie antigo não volta a funcionar.
    const oldCookie = r.setCookies;
    assert.ok(oldCookie.length > 0);

    // Arquivar o aluno derruba a sessão; reativado, exige novo login.
    r = await studentBruno('GET', '/student-area');
    assert.equal(r.status, 200);
    await personalA('POST', `/students/${bruno.id}/archive`);
    assert.equal((await studentBruno('GET', '/student-area')).status, 401);
    r = await studentBruno('POST', '/student-auth/login', {
      login: 'bruno.carvalho', password: 'senha-bruno'
    });
    assert.equal(r.status, 200);
    assert.equal((await studentBruno('GET', '/student-area')).data.active_workout, null);
    await personalA('POST', `/students/${bruno.id}/reactivate`);

    // Backup não guarda login nem senha; importar/restaurar limpa o acesso.
    const backup = (await personalA('GET', '/backup')).data;
    const backupJson = JSON.stringify(backup);
    assert.equal(backupJson.includes('nova-senha'), false);
    assert.equal(backupJson.includes('senha-bruno'), false);
    assert.equal(backupJson.includes('ana.b'), false);
    assert.equal(backupJson.includes('password_hash'), false);
    assert.equal(Object.keys(backup.data.students[0]).includes('login'), false);
    r = await personalA('POST', '/backup/import', { payload: backup });
    assert.equal(r.status, 200);
    const afterImport = (await personalA('GET', '/students')).data;
    assert.equal(afterImport.every((s) => s.login === null && s.has_access === false), true);
    r = await studentAna('POST', '/student-auth/login', { login: 'ana.b', password: 'nova-senha' });
    assert.equal(r.status, 401);
    r = await studentAna('POST', '/student-auth/login', { login: 'bruno.carvalho', password: 'senha-bruno' });
    assert.equal(r.status, 401);

    // Remover o acesso invalida login e sessões, mas mantém o link por token.
    const anaNow = afterImport.find((s) => s.name === 'Ana Beatriz Souza');
    await personalA('PUT', `/students/${anaNow.id}/access`, {
      login: 'ana.souza', password: 'treino123'
    });
    const anaAgain = makeClient();
    await anaAgain('POST', '/student-auth/login', { login: 'ana.souza', password: 'treino123' });
    assert.equal((await anaAgain('GET', '/student-area')).status, 200);
    r = await personalA('DELETE', `/students/${anaNow.id}/access`);
    assert.equal(r.status, 200);
    assert.equal(r.data.login, null);
    assert.equal(r.data.has_access, false);
    assert.equal((await anaAgain('GET', '/student-area')).status, 401);
    assert.equal((await anaAgain('POST', '/student-auth/login', {
      login: 'ana.souza', password: 'treino123'
    })).status, 401);
    assert.equal((await anonCall('GET', `/student-area/${anaNow.access_token}`)).data.student.name, 'Ana Beatriz Souza');

    // Outro personal não altera/remove acesso de aluno do A e não repete login global.
    const personalB = makeClient();
    r = await personalB('POST', '/auth/register', {
      name: 'Personal B', email: 'b@example.com', password: 'outra-senha-123'
    });
    assert.equal(r.status, 200);
    assert.equal((await personalB('PUT', `/students/${anaNow.id}/access`, {
      login: 'hack', password: '1234'
    })).status, 404);
    assert.equal((await personalB('DELETE', `/students/${anaNow.id}/access`)).status, 404);
    r = await personalB('PUT', `/students/${anaNow.id}/access`, { login: 'hack', password: '1234' });
    assert.equal(r.status, 404);
    const bStudent = (await personalB('POST', '/students', { name: 'Aluno B' })).data;
    // Aluno do A usa login que já pertence a aluno do B? Bruno não tem login
    // após importar; configure um login no B e tente repetir no A.
    r = await personalB('PUT', `/students/${bStudent.id}/access`, { login: 'unico.login', password: 'senha123' });
    assert.equal(r.status, 200);
    r = await personalB('PUT', `/students/${anaNow.id}/access`, { login: 'unico.login', password: 'senha123' });
    assert.equal(r.status, 404);
    r = await personalA('PUT', `/students/${anaNow.id}/access`, { login: 'unico.login', password: 'senha123' });
    assert.equal(r.status, 409);
    // O login do aluno do B funciona no login público, isolado no escopo do B.
    const bAluno = makeClient();
    r = await bAluno('POST', '/student-auth/login', { login: 'unico.login', password: 'senha123' });
    assert.equal(r.status, 200);
    r = await bAluno('GET', '/student-area');
    assert.equal(r.status, 200);
    assert.equal(r.data.student.name, 'Aluno B');
    assert.equal(r.data.active_workout, null);
    assert.deepEqual(r.data.executions, []);
    assert.equal((await personalA('GET', '/students')).data.some((s) => s.login === 'unico.login'), false);
    assert.equal(store.getStudentBySession('token-invalido-000000'), null);

    // Limite de tentativas de login do aluno (mesmo padrão do personal).
    const brute = makeClient();
    for (let i = 0; i < 10; i++) {
      r = await brute('POST', '/student-auth/login', { login: 'unico.login', password: 'errada' });
      assert.equal(r.status, 401);
    }
    r = await brute('POST', '/student-auth/login', { login: 'unico.login', password: 'senha123' });
    assert.equal(r.status, 429);
    assert.match(r.data.error, /Muitas tentativas/);
    // O bloqueio é por (IP + login): outro login do mesmo IP segue entrando.
    r = await brute('POST', '/student-auth/login', { login: 'nao-existe', password: 'errada' });
    assert.equal(r.status, 401);

    // Páginas públicas: landing com as duas portas, /aluno e /aluno/:token.
    const home = await fetch(`${baseUrl}/`);
    assert.equal(home.status, 200);
    const homeHtml = await home.text();
    assert.match(homeHtml, /href="\/aluno"/);
    assert.match(homeHtml, /href="\/login"/);
    assert.match(homeHtml, /Sou aluno/i);
    assert.match(homeHtml, /Sou admin/i);

    const alunoPage = await fetch(`${baseUrl}/aluno`, { redirect: 'manual' });
    assert.equal(alunoPage.status, 200);
    const alunoHtml = await alunoPage.text();
    assert.match(alunoHtml, /student-view\.js/);
    assert.match(alunoHtml, /id="student-app"/);
    assert.match(alunoHtml, /student-app\.css/);

    const tokenPage = await fetch(`${baseUrl}/aluno/${anaNow.access_token}`, { redirect: 'manual' });
    assert.equal(tokenPage.status, 200);
    assert.match(await tokenPage.text(), /student-view\.js/);

    // Páginas do admin continuam exigindo login (aluno não entra nelas).
    const dash = await fetch(`${baseUrl}/dashboard`, { redirect: 'manual' });
    assert.equal(dash.status, 302);
    assert.match(dash.headers.get('location'), /^\/login\?next=/);
  });
});

test('autocadastro do aluno: conta própria, anamnese gera treino local e admin acompanha', async () => {
  await withAnonApp(async ({ makeClient }) => {
    const aluno = makeClient();

    // Validações do autocadastro.
    let r = await aluno('POST', '/student-auth/register', {});
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Nome é obrigatório.');
    r = await aluno('POST', '/student-auth/register', { name: 'Ana', login: 'ab', password: 'senha123' });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /3 a 30 caracteres/);
    r = await aluno('POST', '/student-auth/register', { name: 'Ana', login: 'ana.nova', password: '12345' });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'A senha deve ter pelo menos 6 caracteres.');
    r = await aluno('POST', '/student-auth/register', {
      name: 'Ana', login: 'ana.nova', password: 'senha123', confirm: 'outra123'
    });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'As senhas não conferem.');

    // Autocadastro válido: o aluno já entra com cookie próprio.
    r = await aluno('POST', '/student-auth/register', {
      name: '  Aluno Novo  ', login: 'Aluno.Novo', password: 'senha123', confirm: 'senha123'
    });
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.data).sort(), ['goal', 'has_onboarding', 'id', 'login', 'name', 'status']);
    assert.equal(r.data.name, 'Aluno Novo');
    assert.equal(r.data.login, 'aluno.novo');
    assert.equal(r.data.status, 'ativo');
    assert.equal(r.data.goal, null);
    assert.equal(r.data.has_onboarding, false);
    assert.equal(r.data.id, 8);
    assert.ok(aluno.getStudentCookie()?.startsWith('grimorio_aluno_session='));
    assert.equal(aluno.getCookie(), null);
    const registerJson = JSON.stringify(r.data);
    assert.equal(registerJson.includes('senha123'), false);
    assert.equal(registerJson.includes('password_hash'), false);
    assert.equal(registerJson.includes('access_token'), false);
    assert.equal(registerJson.includes('owner_id'), false);

    // Login único global (normalizado em minúsculas).
    r = await makeClient()('POST', '/student-auth/register', {
      name: 'Outro', login: 'ALUNO.NOVO', password: 'senha123'
    });
    assert.equal(r.status, 409);
    assert.equal(r.data.error, 'Este login já está em uso. Escolha outro.');

    // Sessão do aluno identifica a conta; área inicial sem anamnese/treino.
    r = await aluno('GET', '/student-auth/me');
    assert.deepEqual(r.data, {
      name: 'Aluno Novo', login: 'aluno.novo', status: 'ativo', goal: null, has_onboarding: false
    });
    r = await aluno('GET', '/student-area');
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.student, {
      name: 'Aluno Novo', goal: null, status: 'ativo', onboarding: null, onboarding_completed: false
    });
    assert.equal(r.data.active_workout, null);
    assert.deepEqual(r.data.executions, []);
    r = await aluno('POST', '/student-area/regenerate');
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Preencha sua anamnese antes de gerar o treino.');
    r = await aluno('POST', '/student-area/onboarding', { goal: 'invalido' });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Escolha um objetivo válido.');
    assert.equal((await makeClient()('GET', '/student-area')).status, 401);

    // Anamnese válida: gera o treino local na hora e já ativa.
    r = await aluno('POST', '/student-area/onboarding', {
      goal: 'emagrecimento',
      experience: 'iniciante',
      split: 'full_body',
      days_per_week: 3,
      location: 'casa',
      equipment: ['halteres', 'elastico', 'inexistente'],
      limitations: 'Dor no joelho'
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.generated_with, 'local');
    assert.equal(r.data.student.goal, 'Emagrecimento');
    assert.equal(r.data.student.onboarding_completed, true);
    assert.deepEqual(r.data.student.onboarding, {
      goal: 'emagrecimento',
      experience: 'iniciante',
      split: 'full_body',
      days_per_week: 3,
      location: 'casa',
      equipment: ['halteres', 'elastico'],
      limitations: 'Dor no joelho'
    });
    const plan = r.data.active_workout;
    assert.equal(plan.source, 'local');
    assert.equal(plan.status, 'ativo');
    assert.equal(plan.edited_by_student, false);
    assert.equal(plan.name, 'Emagrecimento · Full body');
    assert.equal(plan.goal, 'Emagrecimento');
    assert.match(plan.notes, /Cuidados: Dor no joelho/);
    assert.equal(plan.sessions.length, 3);

    const intake = r.data.student.onboarding;
    for (const session of plan.sessions) {
      assert.ok(session.exercises.length > 0);
      const keys = new Set();
      for (const ex of session.exercises) {
        assert.ok(ex.library_key);
        keys.add(ex.library_key);
        const lib = getExerciseByKey(ex.library_key);
        assert.ok(lib);
        assert.equal(isExerciseAllowed(lib, intake), true);
        assert.equal(ex.pattern, lib.pattern);
        assert.equal(ex.muscle_group, lib.muscle_group);
        assert.ok(ex.sets >= 1 && ex.sets <= 20);
      }
      assert.equal(keys.size, session.exercises.length);
    }
    // Nada de barra/máquina/polia/kettlebell: o aluno só tem halteres e elástico.
    const usedEquip = plan.sessions
      .flatMap((s) => s.exercises)
      .map((e) => getExerciseByKey(e.library_key).equipment);
    assert.equal(usedEquip.some((eq) => ['barra', 'maquinas', 'polia', 'kettlebell'].includes(eq)), false);

    // Regenerar arquiva o treino ativo anterior e cria outro local.
    r = await aluno('POST', '/student-area/regenerate');
    assert.equal(r.status, 200);
    assert.equal(r.data.generated_with, 'local');
    assert.notEqual(r.data.active_workout.id, plan.id);
    assert.equal(r.data.active_workout.sessions.length, 3);
    assert.equal(r.data.active_workout.source, 'local');

    // O admin (que assume a conta legada) enxerga o aluno, a anamnese e o treino.
    const admin = makeClient();
    r = await admin('POST', '/auth/register', ACCOUNT);
    assert.equal(r.status, 200);
    const adminStudents = (await admin('GET', '/students')).data;
    const found = adminStudents.find((s) => s.login === 'aluno.novo');
    assert.ok(found);
    assert.equal(found.onboarding_completed, true);
    assert.equal(found.onboarding.goal, 'emagrecimento');
    assert.equal(found.has_access, true);

    r = await admin('POST', `/students/${found.id}/generate-workout`);
    assert.equal(r.status, 200);
    assert.equal(r.data.generated_with, 'local');
    assert.equal(r.data.workout.source, 'local');
    assert.equal(r.data.workout.status, 'ativo');
    assert.equal(r.data.workout.sessions.length, 3);

    const aiStatus = await admin('GET', '/ai/status');
    assert.equal(aiStatus.status, 200);
    assert.equal(aiStatus.data.provider, 'openai-compatible');
    assert.equal(typeof aiStatus.data.configured, 'boolean');
    assert.equal(typeof aiStatus.data.model, 'string');

    // Aluno cadastrado pelo admin sem anamnese: gerar pelo painel falha,
    // mas o link individual permite responder a anamnese.
    const plain = (await admin('POST', '/students', { name: 'Sem Anamnese' })).data;
    r = await admin('POST', `/students/${plain.id}/generate-workout`);
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Aluno ainda não preencheu a anamnese.');
    r = await makeClient()('POST', '/student-area/token-invalido-123456/onboarding', {
      goal: 'saude', experience: 'iniciante', split: 'full_body',
      days_per_week: 2, location: 'academia'
    });
    assert.equal(r.status, 404);
    assert.equal(r.data.error, 'Link inválido ou expirado. Peça um novo link ao suporte.');
    r = await makeClient()('POST', `/student-area/${plain.access_token}/onboarding`, {
      goal: 'saude', experience: 'iniciante', split: 'full_body',
      days_per_week: 2, location: 'academia', equipment: [], limitations: ''
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.generated_with, 'local');
    assert.equal(r.data.student.onboarding_completed, true);
    assert.equal(r.data.active_workout.source, 'local');
    assert.equal(r.data.active_workout.sessions.length, 2);

    // Backup guarda anamnese e origem do treino, sem credenciais do aluno.
    const backup = (await admin('GET', '/backup')).data;
    const bStudent = backup.data.students.find((s) => s.name === 'Aluno Novo');
    assert.ok(bStudent);
    assert.equal(bStudent.onboarding_completed, true);
    assert.equal(bStudent.onboarding.goal, 'emagrecimento');
    assert.equal(Object.keys(bStudent).includes('login'), false);
    const backupJson = JSON.stringify(backup);
    assert.equal(backupJson.includes('senha123'), false);
    const generatedBackup = backup.data.workouts.filter(
      (w) => w.student_id === found.id && w.source === 'local'
    );
    assert.ok(generatedBackup.length >= 1);

    // Logout encerra a sessão do aluno.
    r = await aluno('POST', '/student-auth/logout');
    assert.equal(r.data, true);
    assert.equal(aluno.getStudentCookie(), null);
    assert.equal((await aluno('GET', '/student-area')).status, 401);
    assert.equal((await aluno('GET', '/student-auth/me')).data, null);
  });
});

test('aluno ajusta o próprio treino: alternativas, edição, troca, remoção, adição e comentários', async () => {
  await withAnonApp(async ({ makeClient }) => {
    const aluno = makeClient();
    let r = await aluno('POST', '/student-auth/register', {
      name: 'Aluno Ajustes', login: 'aluno.ajustes', password: 'senha123'
    });
    assert.equal(r.status, 200);
    const intake = {
      goal: 'emagrecimento', experience: 'iniciante', split: 'full_body', days_per_week: 3,
      location: 'casa', equipment: ['halteres', 'elastico'], limitations: 'Dor no joelho'
    };
    r = await aluno('POST', '/student-area/onboarding', intake);
    assert.equal(r.status, 200);
    const plan = r.data.active_workout;
    const session = plan.sessions[0];
    const target = session.exercises[0];

    // Opções liberadas para "adicionar exercício".
    r = await aluno('GET', '/student-area/exercise-options');
    assert.equal(r.status, 200);
    assert.ok(r.data.exercises.length > 5);
    assert.deepEqual(Object.keys(r.data.exercises[0]).sort(), [
      'equipment', 'equipment_label', 'key', 'level', 'muscle_group',
      'muscle_label', 'name', 'notes', 'pattern', 'pattern_label'
    ]);
    for (const ex of r.data.exercises) {
      const lib = getExerciseByKey(ex.key);
      assert.ok(lib);
      assert.equal(isExerciseAllowed(lib, intake), true);
      assert.ok(ex.pattern_label && ex.muscle_label && ex.equipment_label);
    }

    // Alternativas compatíveis para trocar o exercício.
    r = await aluno('GET', `/student-area/exercises/${target.id}/alternatives`);
    assert.equal(r.status, 200);
    assert.equal(r.data.exercise.id, target.id);
    assert.ok(r.data.alternatives.length > 0);
    const alt = r.data.alternatives[0];
    assert.notEqual(alt.key, target.library_key);
    assert.ok(alt.pattern_label && alt.muscle_label && alt.equipment_label);
    const altLib = getExerciseByKey(alt.key);
    assert.ok(altLib && isExerciseAllowed(altLib, intake));

    // Editar séries/repetições/carga/observações do exercício.
    r = await aluno('PUT', `/student-area/exercises/${target.id}`, {
      sets: 4, reps: '8–10', load: '10 kg', notes: 'Execução controlada'
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.edited_by_student, true);
    const edited = r.data.sessions.find((s) => s.id === session.id)
      .exercises.find((e) => e.id === target.id);
    assert.equal(edited.sets, 4);
    assert.equal(edited.reps, '8–10');
    assert.equal(edited.load, '10 kg');
    assert.equal(edited.notes, 'Execução controlada');
    assert.equal(edited.name, target.name);
    r = await aluno('PUT', `/student-area/exercises/${target.id}`, { sets: 0 });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Séries deve ser um número inteiro entre 1 e 20.');

    // Trocar por um exercício da biblioteca compatível.
    r = await aluno('POST', `/student-area/exercises/${target.id}/replace`, { library_key: alt.key });
    assert.equal(r.status, 200);
    const replaced = r.data.sessions.find((s) => s.id === session.id)
      .exercises.find((e) => e.id === target.id);
    assert.equal(replaced.library_key, alt.key);
    assert.equal(replaced.name, alt.name);
    assert.equal(replaced.load, null);
    assert.equal(r.data.edited_by_student, true);
    r = await aluno('POST', `/student-area/exercises/${target.id}/replace`, { library_key: 'nao-existe' });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Exercício inválido.');
    r = await aluno('POST', `/student-area/exercises/${target.id}/replace`, { library_key: 'supino-reto-barra' });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Este exercício não é compatível com seu local, equipamentos ou limitações.');

    // Adicionar um exercício extra na sessão.
    const areaNow = (await aluno('GET', '/student-area')).data;
    const usedKeys = new Set(
      areaNow.active_workout.sessions.find((s) => s.id === session.id).exercises.map((e) => e.library_key)
    );
    const options = (await aluno('GET', '/student-area/exercise-options')).data.exercises;
    const addOption = options.find((e) => !usedKeys.has(e.key));
    assert.ok(addOption);
    r = await aluno('POST', `/student-area/sessions/${session.id}/exercises`, {
      library_key: addOption.key, sets: 2, reps: '12', load: '4 kg', notes: 'Extra'
    });
    assert.equal(r.status, 200);
    let sessionState = r.data.sessions.find((s) => s.id === session.id);
    const added = sessionState.exercises[sessionState.exercises.length - 1];
    assert.equal(added.library_key, addOption.key);
    assert.equal(added.name, addOption.name);
    assert.equal(added.sets, 2);
    assert.equal(added.reps, '12');
    assert.equal(added.load, '4 kg');
    assert.equal(r.data.edited_by_student, true);
    r = await aluno('POST', `/student-area/sessions/${session.id}/exercises`, { library_key: 'nao-existe' });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Escolha um exercício válido.');
    r = await aluno('POST', `/student-area/sessions/${session.id}/exercises`, { library_key: 'supino-reto-barra' });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Este exercício não é compatível com seu local, equipamentos ou limitações.');

    // Remover o exercício extra.
    r = await aluno('DELETE', `/student-area/exercises/${added.id}`);
    assert.equal(r.status, 200);
    sessionState = r.data.sessions.find((s) => s.id === session.id);
    assert.equal(sessionState.exercises.some((e) => e.id === added.id), false);
    assert.equal(r.data.edited_by_student, true);
    r = await aluno('DELETE', `/student-area/exercises/${added.id}`);
    assert.equal(r.status, 404);
    assert.equal(r.data.error, 'Exercício não encontrado.');

    // Outro aluno não mexe nos exercícios do treino dele.
    const outro = makeClient();
    r = await outro('POST', '/student-auth/register', {
      name: 'Outro Aluno', login: 'outro.aluno', password: 'senha123'
    });
    assert.equal(r.status, 200);
    const remaining = sessionState.exercises[0];
    r = await outro('PUT', `/student-area/exercises/${remaining.id}`, { sets: 2 });
    assert.equal(r.status, 404);
    assert.equal(r.data.error, 'Exercício não encontrado no treino ativo do aluno.');

    // Registra o treino e comenta; o papel do aluno é sempre forçado.
    r = await aluno('POST', '/student-area/executions', {
      session_id: session.id,
      exercises: [{ exercise_id: remaining.id, sets_done: 2, load_used: '10 kg' }]
    });
    assert.equal(r.status, 200);
    const logId = r.data.id;
    assert.equal(r.data.student_name, 'Aluno Ajustes');
    r = await aluno('POST', '/student-area/feedback', {
      execution_log_id: logId, author_role: 'admin', message: 'Me senti bem'
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.author_role, 'aluno');

    // Admin vê a conversa e responde como 'admin' (papel legado normalizado).
    const admin = makeClient();
    r = await admin('POST', '/auth/register', ACCOUNT);
    assert.equal(r.status, 200);
    let thread = (await admin('GET', '/feedback-threads')).data.find((t) => t.id === logId);
    assert.ok(thread);
    assert.equal(thread.awaiting_reply, true);
    assert.equal(thread.student_name, 'Aluno Ajustes');
    r = await admin('POST', '/feedback', {
      execution_log_id: logId, author_role: 'admin', message: 'Ótimo trabalho!'
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.author_role, 'admin');
    thread = (await admin('GET', '/feedback-threads')).data.find((t) => t.id === logId);
    assert.equal(thread.awaiting_reply, false);
    assert.equal(thread.feedback[1].author_role, 'admin');
    r = await admin('POST', '/feedback', {
      execution_log_id: logId, author_role: 'personal', message: 'Mensagem legada'
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.author_role, 'admin');

    // O aluno vê as respostas no histórico da própria área.
    r = await aluno('GET', '/student-area');
    assert.equal(r.status, 200);
    const log = r.data.executions.find((l) => l.id === logId);
    assert.ok(log);
    assert.equal(log.awaiting_reply, false);
    assert.deepEqual(log.feedback.map((f) => f.author_role), ['aluno', 'admin', 'admin']);
    assert.equal(r.data.active_workout.edited_by_student, true);
  });
});

test('gerador de treino: provedor de IA compatível, validação e fallback local', async () => {
  const intake = {
    goal: 'hipertrofia', experience: 'intermediario', split: 'abc',
    days_per_week: 4, location: 'academia', equipment: [], limitations: null
  };

  // Sem chave configurada: gerador local, sem tocar na rede.
  let called = 0;
  let res = await generateWorkoutPlan(intake, {
    env: {},
    fetchImpl: async () => { called += 1; throw new Error('não deveria chamar'); }
  });
  assert.equal(res.source, 'local');
  assert.equal(called, 0);
  assert.equal(res.fallback_reason, undefined);
  assert.ok(res.plan.sessions.length >= 3);

  // Com chave: chama /chat/completions e aceita JSON dentro de bloco markdown.
  const env = {
    GRIMORIO_AI_API_KEY: 'sk-teste',
    GRIMORIO_AI_BASE_URL: 'https://ia.exemplo/v1/',
    GRIMORIO_AI_MODEL: 'modelo-teste'
  };
  const aiPlan = {
    name: 'Plano IA Teste',
    notes: 'Gerado pela IA',
    sessions: [
      {
        name: 'Treino A · Peito',
        notes: 'Empurrar',
        exercises: [
          { name: 'Supino reto com barra', sets: 4, reps: '8–10', load: null, notes: 'Controlar descida' },
          { name: 'Supino inclinado com halteres', sets: 3, reps: '10–12' },
          { name: 'Crucifixo na polia', sets: 3, reps: '12–15' },
          { name: 'Tríceps na corda', sets: 3, reps: '12' }
        ]
      },
      {
        name: 'Treino B · Costas',
        exercises: [
          { name: 'Puxada frontal na polia', sets: 4, reps: '8–12' },
          { name: 'Remada curvada com barra', sets: 3, reps: '8–10' },
          { name: 'Rosca direta com halteres', sets: 3, reps: '10–12' },
          { name: 'Rosca martelo', sets: 3, reps: '12' }
        ]
      }
    ]
  };
  let captured = null;
  const fetchMock = async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) };
    return {
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '```json\n' + JSON.stringify(aiPlan) + '\n```' } }]
      })
    };
  };
  res = await generateWorkoutPlan(intake, { env, fetchImpl: fetchMock });
  assert.equal(res.source, 'ia');
  assert.equal(res.model, 'modelo-teste');
  assert.equal(captured.url, 'https://ia.exemplo/v1/chat/completions');
  assert.equal(captured.options.headers.Authorization, 'Bearer sk-teste');
  assert.equal(captured.body.model, 'modelo-teste');
  assert.match(captured.body.messages[1].content, /biblioteca_permitida/);
  assert.equal(res.plan.name, 'Plano IA Teste');
  assert.equal(res.plan.sessions.length, 2);
  assert.equal(res.plan.sessions[0].exercises[0].library_key, 'supino-reto-barra');
  assert.equal(res.plan.sessions[0].exercises[0].notes, 'Controlar descida');
  assert.equal(res.plan.sessions[0].exercises[1].sets, 3);

  // Exercício fora do permitido (barra em casa sem barra) → fallback local.
  const homeIntake = {
    goal: 'emagrecimento', experience: 'iniciante', split: 'full_body',
    days_per_week: 3, location: 'casa', equipment: ['elastico'], limitations: null
  };
  const invalidAi = {
    name: 'IA inválida',
    sessions: [{
      name: 'A',
      exercises: [
        { name: 'Supino reto com barra', sets: 3, reps: '10' },
        { name: 'Flexão inclinada (mãos no banco)', sets: 3, reps: '12' }
      ]
    }]
  };
  res = await generateWorkoutPlan(homeIntake, {
    env,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: JSON.stringify(invalidAi) } }] })
    })
  });
  assert.equal(res.source, 'local');
  assert.match(res.fallback_reason, /não é compatível/);
  assert.equal(
    res.plan.sessions.every((s) => s.exercises.every((e) => {
      const lib = getExerciseByKey(e.library_key);
      return lib && isExerciseAllowed(lib, homeIntake);
    })),
    true
  );

  // Erro HTTP do provedor → fallback local.
  res = await generateWorkoutPlan(intake, {
    env,
    fetchImpl: async () => ({ ok: false, status: 503, text: async () => 'fora do ar' })
  });
  assert.equal(res.source, 'local');
  assert.match(res.fallback_reason, /503/);

  // Conteúdo sem JSON válido → fallback local.
  res = await generateWorkoutPlan(intake, {
    env,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'não é json' } }] })
    })
  });
  assert.equal(res.source, 'local');
  assert.match(res.fallback_reason, /JSON inválido/);

  // Validação da resposta da IA.
  assert.throws(
    () => normalizeAiPlan({
      sessions: [{ name: 'A', exercises: [{ name: 'Supino reto com barra', sets: 0, reps: '10' }] }]
    }, intake),
    /Séries inválidas/
  );
  assert.deepEqual(getAiConfig({}), {
    apiKey: '', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', timeoutMs: 20000
  });
  assert.equal(getAiConfig({ GRIMORIO_AI_API_KEY: '  k  ', GRIMORIO_AI_TIMEOUT_MS: '1500' }).apiKey, 'k');
  assert.equal(getAiConfig({ GRIMORIO_AI_TIMEOUT_MS: '0' }).timeoutMs, 20000);

  // Gerador local respeita local, equipamentos, limitações e nível em várias combinações.
  const combos = [
    { goal: 'hipertrofia', experience: 'iniciante', split: 'abc', days_per_week: 3, location: 'academia', equipment: [], limitations: null },
    { goal: 'forca', experience: 'avancado', split: 'upper_lower', days_per_week: 4, location: 'academia', equipment: [], limitations: null },
    { goal: 'saude', experience: 'iniciante', split: 'full_body', days_per_week: 2, location: 'casa', equipment: ['elastico'], limitations: 'Dor lombar' },
    { goal: 'condicionamento', experience: 'intermediario', split: 'abcd', days_per_week: 4, location: 'ar_livre', equipment: [], limitations: 'Dor no joelho' }
  ];
  for (const combo of combos) {
    const local = buildLocalPlan(combo);
    assert.ok(local.sessions.length >= 2);
    for (const session of local.sessions) {
      assert.ok(session.exercises.length >= 1);
      for (const ex of session.exercises) {
        const lib = getExerciseByKey(ex.library_key);
        assert.ok(lib);
        assert.equal(isExerciseAllowed(lib, combo), true);
        assert.ok(ex.sets >= 1 && ex.sets <= 20);
      }
    }
  }
});
