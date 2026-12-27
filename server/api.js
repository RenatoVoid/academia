// ============================================================
// api.js — Rotas REST da API do Grimório
// ------------------------------------------------------------
// Públicas:
//  - /api/auth/status|register|login|logout|me          (admin)
//  - /api/student-auth/register|login|logout|me         (aluno — autocadastro)
//  - /api/student-area/:token ...                       (link individual)
//  - /api/student-area ...                              (sessão do aluno)
//    → anamnese, geração do treino (IA/fallback), registro,
//      comentários e ajustes de exercícios.
// Todo o resto exige sessão do admin (cookie httpOnly); cada
// requisição autenticada usa o escopo do próprio dono (req.scope).
//
// Erros de regra viram { error: "mensagem" } com 400/401/404/409
// e 429 (muitas tentativas de login); falhas inesperadas → 500.
// ============================================================

const express = require('express');
const {
  getSessionToken,
  setSessionCookie,
  clearSessionCookie,
  getStudentSessionToken,
  setStudentSessionCookie,
  clearStudentSessionCookie
} = require('./session');
const { StoreError } = require('./store');
const { generateWorkoutPlan, getAiConfig } = require('./workout-generator');
const { listAllowedExercises } = require('./exercise-library');
const {
  PATTERN_LABELS,
  MUSCLE_LABELS,
  EQUIPMENT_LABELS
} = require('./options');

const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const LINK_INVALID_MESSAGE = 'Link inválido ou expirado. Peça um novo link ao suporte.';
const INACTIVE_MESSAGE = 'A área do aluno está indisponível (aluno inativo).';

// Express 4 não captura rejeições de handlers async sozinho.
const asyncRoute = (fn) => (req, res, next) => {
  Promise.resolve()
    .then(() => fn(req, res, next))
    .catch(next);
};

const labelAlternative = (alt) => ({
  ...alt,
  pattern_label: PATTERN_LABELS[alt.pattern] || alt.pattern || null,
  muscle_label: MUSCLE_LABELS[alt.muscle_group] || alt.muscle_group || null,
  equipment_label: EQUIPMENT_LABELS[alt.equipment] || alt.equipment || null
});

function exerciseOptionsFor(student) {
  return listAllowedExercises(student.onboarding || {}).map((ex) => ({
    key: ex.key,
    name: ex.name,
    pattern: ex.pattern,
    muscle_group: ex.muscle_group,
    equipment: ex.equipment,
    level: ex.level,
    pattern_label: PATTERN_LABELS[ex.pattern] || ex.pattern,
    muscle_label: MUSCLE_LABELS[ex.muscle_group] || ex.muscle_group,
    equipment_label: EQUIPMENT_LABELS[ex.equipment] || ex.equipment,
    notes: ex.notes || null
  }));
}

function createApiRouter(store) {
  const router = express.Router();

  const body = (req) => (req.body && typeof req.body === 'object' ? req.body : {});

  /* ---------- Autenticação do admin (públicas) ---------- */

  // Limite simples de tentativas de login por IP + e-mail/login (em memória).
  const loginAttempts = new Map();
  const attemptKey = (req, key) => `${req.ip}|${String(key || '').trim().toLowerCase()}`;

  function registerLoginFailure(key) {
    const current = Date.now();
    const rec = loginAttempts.get(key);
    if (!rec || current > rec.resetAt) {
      loginAttempts.set(key, { count: 1, resetAt: current + LOGIN_WINDOW_MS });
    } else {
      rec.count += 1;
    }
    if (loginAttempts.size > 500) {
      for (const [k, v] of loginAttempts) {
        if (current > v.resetAt) loginAttempts.delete(k);
      }
    }
  }

  function isLoginBlocked(key) {
    const rec = loginAttempts.get(key);
    if (!rec) return false;
    if (Date.now() > rec.resetAt) {
      loginAttempts.delete(key);
      return false;
    }
    return rec.count >= LOGIN_MAX_FAILURES;
  }

  router.get('/auth/status', (req, res) => res.json(store.getAuthStatus()));

  router.post('/auth/register', (req, res) => {
    const user = store.createUser(body(req));
    const session = store.createSession(user.id);
    setSessionCookie(res, req, session.token, session.maxAgeMs);
    res.json(user);
  });

  router.post('/auth/login', (req, res) => {
    const { email, password } = body(req);
    const key = attemptKey(req, email);
    if (isLoginBlocked(key)) {
      return res.status(429).json({
        error: 'Muitas tentativas de login. Aguarde alguns minutos e tente de novo.'
      });
    }

    let user;
    try {
      user = store.authenticate(email, password);
    } catch (err) {
      if (err && err.status === 401) registerLoginFailure(key);
      throw err;
    }

    loginAttempts.delete(key);
    const session = store.createSession(user.id);
    setSessionCookie(res, req, session.token, session.maxAgeMs);
    res.json(user);
  });

  router.post('/auth/logout', (req, res) => {
    const token = getSessionToken(req);
    if (token) store.deleteSession(token);
    clearSessionCookie(res, req);
    res.json(true);
  });

  router.get('/auth/me', (req, res) => {
    const token = getSessionToken(req);
    res.json(token ? store.getUserBySession(token) : null);
  });

  /* ---------- Conta do aluno (autocadastro + login, cookie próprio) ---------- */

  router.get('/student-auth/me', (req, res) => {
    const token = getStudentSessionToken(req);
    res.json(token ? store.getStudentBySession(token) : null);
  });

  // Autocadastro: o aluno cria a própria conta (nome, login, senha) e já entra.
  router.post('/student-auth/register', (req, res) => {
    const student = store.registerStudent(body(req));
    const session = store.createStudentSession(student.id);
    setStudentSessionCookie(res, req, session.token, session.maxAgeMs);
    res.json(student);
  });

  router.post('/student-auth/login', (req, res) => {
    const { login, password } = body(req);
    // Mesmo limite do login do admin, em chave própria (não mistura).
    const key = attemptKey(req, `aluno:${login}`);
    if (isLoginBlocked(key)) {
      return res.status(429).json({
        error: 'Muitas tentativas de login. Aguarde alguns minutos e tente de novo.'
      });
    }

    let student;
    try {
      student = store.studentAuthenticate(login, password);
    } catch (err) {
      if (err && err.status === 401) registerLoginFailure(key);
      throw err;
    }

    loginAttempts.delete(key);
    const session = store.createStudentSession(student.id);
    setStudentSessionCookie(res, req, session.token, session.maxAgeMs);
    res.json(student);
  });

  router.post('/student-auth/logout', (req, res) => {
    const token = getStudentSessionToken(req);
    if (token) store.deleteStudentSession(token);
    clearStudentSessionCookie(res, req);
    res.json(true);
  });

  /* ---------- Helpers da área do aluno (sessão ou link individual) ---------- */

  function studentContext(req, linkToken) {
    if (linkToken !== undefined) {
      const ctx = store.resolveStudentByLink(linkToken);
      if (!ctx) throw new StoreError(LINK_INVALID_MESSAGE, 404);
      return ctx;
    }
    const ctx = store.resolveStudentBySession(getStudentSessionToken(req));
    if (!ctx) throw new StoreError('Entre para continuar.', 401);
    return ctx;
  }

  function activeStudentOf(ctx) {
    const scope = store.forOwner(ctx.ownerId);
    const student = scope.getStudent(ctx.id);
    if (!student) throw new StoreError('Aluno não encontrado.', 404);
    if (student.status !== 'ativo') throw new StoreError(INACTIVE_MESSAGE, 400);
    return { scope, student };
  }

  async function generateSafely(intake) {
    try {
      return await generateWorkoutPlan(intake);
    } catch (err) {
      console.error('[Grimório] Falha ao gerar treino:', err);
      throw new StoreError('Não foi possível gerar o treino agora. Tente novamente.', 500);
    }
  }

  // Salva a anamnese, gera o treino (IA ou local) e ativa o novo plano.
  async function applyOnboarding(ctx, data) {
    const scope = store.forOwner(ctx.ownerId);
    const { intake } = scope.saveStudentOnboarding(ctx.id, data);
    const result = await generateSafely(intake);
    scope.applyGeneratedWorkout(ctx.id, result.plan, { source: result.source });
    return { generated_with: result.source };
  }

  // Refaz o treino usando a última anamnese salva.
  async function regenerate(ctx) {
    const { scope, student } = activeStudentOf(ctx);
    if (!student.onboarding) {
      throw new StoreError('Preencha sua anamnese antes de gerar o treino.', 400);
    }
    const result = await generateSafely(student.onboarding);
    scope.applyGeneratedWorkout(ctx.id, result.plan, { source: result.source });
    return { generated_with: result.source };
  }

  /* ---------- Área do aluno com sessão (rotas específicas primeiro) ---------- */

  router.get('/student-area', (req, res) => {
    const token = getStudentSessionToken(req);
    const area = token ? store.getStudentAreaBySession(token) : null;
    if (!area) return res.status(401).json({ error: 'Entre para continuar.' });
    res.json(area);
  });
  router.post('/student-area/executions', (req, res) =>
    res.json(store.submitExecutionBySession(getStudentSessionToken(req), body(req)))
  );
  router.post('/student-area/feedback', (req, res) =>
    res.json(store.addFeedbackBySession(getStudentSessionToken(req), body(req)))
  );

  router.post('/student-area/onboarding', asyncRoute(async (req, res) => {
    const ctx = studentContext(req);
    const meta = await applyOnboarding(ctx, body(req));
    res.json({ ...store.getStudentAreaBySession(getStudentSessionToken(req)), ...meta });
  }));

  router.post('/student-area/regenerate', asyncRoute(async (req, res) => {
    const ctx = studentContext(req);
    const meta = await regenerate(ctx);
    res.json({ ...store.getStudentAreaBySession(getStudentSessionToken(req)), ...meta });
  }));

  router.get('/student-area/exercise-options', (req, res) => {
    const ctx = studentContext(req);
    const { student } = activeStudentOf(ctx);
    res.json({ exercises: exerciseOptionsFor(student) });
  });

  router.get('/student-area/exercises/:id/alternatives', (req, res) => {
    const ctx = studentContext(req);
    const { scope } = activeStudentOf(ctx);
    const result = scope.getExerciseAlternatives(ctx.id, Number(req.params.id));
    res.json({ exercise: result.exercise, alternatives: result.alternatives.map(labelAlternative) });
  });

  router.put('/student-area/exercises/:id', (req, res) => {
    const ctx = studentContext(req);
    const { scope } = activeStudentOf(ctx);
    res.json(scope.updateStudentExercise(ctx.id, Number(req.params.id), body(req)));
  });

  router.delete('/student-area/exercises/:id', (req, res) => {
    const ctx = studentContext(req);
    const { scope } = activeStudentOf(ctx);
    res.json(scope.deleteStudentExercise(ctx.id, Number(req.params.id)));
  });

  router.post('/student-area/exercises/:id/replace', (req, res) => {
    const ctx = studentContext(req);
    const { scope } = activeStudentOf(ctx);
    res.json(scope.replaceStudentExercise(ctx.id, Number(req.params.id), body(req).library_key));
  });

  router.post('/student-area/sessions/:id/exercises', (req, res) => {
    const ctx = studentContext(req);
    const { scope } = activeStudentOf(ctx);
    res.json(scope.addStudentExercise(ctx.id, Number(req.params.id), body(req)));
  });

  /* ---------- Área do aluno por link individual (token na URL) ---------- */

  router.get('/student-area/:token', (req, res) =>
    res.json(store.getStudentArea(req.params.token))
  );
  router.post('/student-area/:token/executions', (req, res) =>
    res.json(store.submitExecutionByToken(req.params.token, body(req)))
  );
  router.post('/student-area/:token/feedback', (req, res) =>
    res.json(store.addFeedbackByToken(req.params.token, body(req)))
  );

  router.post('/student-area/:token/onboarding', asyncRoute(async (req, res) => {
    const ctx = studentContext(req, req.params.token);
    const meta = await applyOnboarding(ctx, body(req));
    res.json({ ...store.getStudentArea(req.params.token), ...meta });
  }));

  router.post('/student-area/:token/regenerate', asyncRoute(async (req, res) => {
    const ctx = studentContext(req, req.params.token);
    const meta = await regenerate(ctx);
    res.json({ ...store.getStudentArea(req.params.token), ...meta });
  }));

  router.get('/student-area/:token/exercise-options', (req, res) => {
    const ctx = studentContext(req, req.params.token);
    const { student } = activeStudentOf(ctx);
    res.json({ exercises: exerciseOptionsFor(student) });
  });

  router.get('/student-area/:token/exercises/:id/alternatives', (req, res) => {
    const ctx = studentContext(req, req.params.token);
    const { scope } = activeStudentOf(ctx);
    const result = scope.getExerciseAlternatives(ctx.id, Number(req.params.id));
    res.json({ exercise: result.exercise, alternatives: result.alternatives.map(labelAlternative) });
  });

  router.put('/student-area/:token/exercises/:id', (req, res) => {
    const ctx = studentContext(req, req.params.token);
    const { scope } = activeStudentOf(ctx);
    res.json(scope.updateStudentExercise(ctx.id, Number(req.params.id), body(req)));
  });

  router.delete('/student-area/:token/exercises/:id', (req, res) => {
    const ctx = studentContext(req, req.params.token);
    const { scope } = activeStudentOf(ctx);
    res.json(scope.deleteStudentExercise(ctx.id, Number(req.params.id)));
  });

  router.post('/student-area/:token/exercises/:id/replace', (req, res) => {
    const ctx = studentContext(req, req.params.token);
    const { scope } = activeStudentOf(ctx);
    res.json(scope.replaceStudentExercise(ctx.id, Number(req.params.id), body(req).library_key));
  });

  router.post('/student-area/:token/sessions/:id/exercises', (req, res) => {
    const ctx = studentContext(req, req.params.token);
    const { scope } = activeStudentOf(ctx);
    res.json(scope.addStudentExercise(ctx.id, Number(req.params.id), body(req)));
  });

  /* ---------- Middleware de sessão para o restante da API (admin) ---------- */

  router.use((req, res, next) => {
    const token = getSessionToken(req);
    const user = token ? store.getUserBySession(token) : null;
    if (!user) {
      return res.status(401).json({ error: 'Faça login para continuar.' });
    }
    req.user = user;
    req.scope = store.forOwner(user.id);
    next();
  });

  /* ---------- Alunos (admin) ---------- */

  router.get('/students', (req, res) => res.json(req.scope.getStudents()));
  router.post('/students', (req, res) => res.json(req.scope.createStudent(body(req))));
  router.get('/students/:id/active-workout', (req, res) =>
    res.json(req.scope.getActiveWorkout(Number(req.params.id)))
  );
  router.get('/students/:id', (req, res) =>
    res.json(req.scope.getStudent(Number(req.params.id)))
  );
  router.put('/students/:id', (req, res) =>
    res.json(req.scope.updateStudent(Number(req.params.id), body(req)))
  );
  router.post('/students/:id/archive', (req, res) =>
    res.json(req.scope.archiveStudent(Number(req.params.id)))
  );
  router.post('/students/:id/reactivate', (req, res) =>
    res.json(req.scope.reactivateStudent(Number(req.params.id)))
  );
  router.post('/students/:id/rotate-token', (req, res) =>
    res.json(req.scope.rotateStudentToken(Number(req.params.id)))
  );

  // Admin pode redefinir/remover o login de um aluno (suporte), mantendo o
  // autocadastro como caminho normal. Senha nova revoga as sessões do aluno.
  router.put('/students/:id/access', (req, res) =>
    res.json(req.scope.setStudentAccess(Number(req.params.id), body(req)))
  );
  router.delete('/students/:id/access', (req, res) =>
    res.json(req.scope.removeStudentAccess(Number(req.params.id)))
  );

  // Gera um novo treino para o aluno a partir da anamnese salva (IA ou local).
  router.post('/students/:id/generate-workout', asyncRoute(async (req, res) => {
    const student = req.scope.getStudent(Number(req.params.id));
    if (!student) throw new StoreError('Aluno não encontrado.', 404);
    if (!student.onboarding) throw new StoreError('Aluno ainda não preencheu a anamnese.', 400);
    const result = await generateWorkoutPlan(student.onboarding);
    const workout = req.scope.applyGeneratedWorkout(student.id, result.plan, { source: result.source });
    res.json({ workout, generated_with: result.source });
  }));

  /* ---------- IA (status para o admin) ---------- */

  router.get('/ai/status', (req, res) => {
    const config = getAiConfig();
    res.json({
      configured: Boolean(config.apiKey),
      model: config.model,
      provider: 'openai-compatible'
    });
  });

  /* ---------- Dashboard ---------- */

  router.get('/dashboard', (req, res) => res.json(req.scope.getDashboardSummary()));

  /* ---------- Perfil ---------- */

  router.get('/profile', (req, res) => res.json(req.scope.getProfile()));
  router.put('/profile', (req, res) => res.json(req.scope.updateProfile(body(req))));

  /* ---------- Backup ---------- */

  router.get('/backup', (req, res) => res.json(req.scope.exportBackup()));
  router.post('/backup/import', (req, res) => {
    const payload = Object.prototype.hasOwnProperty.call(body(req), 'payload')
      ? body(req).payload
      : body(req);
    res.json(req.scope.importBackup(payload));
  });
  router.post('/demo/reset', (req, res) => res.json(req.scope.resetDemoData()));

  /* ---------- Treinos ---------- */

  router.get('/workouts', (req, res) => res.json(req.scope.getWorkouts(req.query.student_id)));
  router.post('/workouts', (req, res) => res.json(req.scope.createWorkout(body(req))));
  router.get('/workouts/:id', (req, res) => res.json(req.scope.getWorkout(Number(req.params.id))));
  router.put('/workouts/:id', (req, res) =>
    res.json(req.scope.updateWorkout(Number(req.params.id), body(req)))
  );
  router.delete('/workouts/:id', (req, res) =>
    res.json(req.scope.deleteWorkout(Number(req.params.id)))
  );
  router.post('/workouts/:id/duplicate', (req, res) =>
    res.json(req.scope.duplicateWorkout(Number(req.params.id)))
  );
  router.post('/workouts/:id/activate', (req, res) =>
    res.json(req.scope.activateWorkout(Number(req.params.id)))
  );
  router.post('/workouts/:id/archive', (req, res) =>
    res.json(req.scope.archiveWorkout(Number(req.params.id)))
  );
  router.post('/workouts/:id/sessions/reorder', (req, res) =>
    res.json(req.scope.reorderSessions(Number(req.params.id), body(req).ordered_ids))
  );

  /* ---------- Sessões ---------- */

  router.post('/sessions', (req, res) => res.json(req.scope.createSession(body(req))));
  router.put('/sessions/:id', (req, res) =>
    res.json(req.scope.updateSession(Number(req.params.id), body(req)))
  );
  router.delete('/sessions/:id', (req, res) =>
    res.json(req.scope.deleteSession(Number(req.params.id)))
  );
  router.post('/sessions/:id/exercises/reorder', (req, res) =>
    res.json(req.scope.reorderExercises(Number(req.params.id), body(req).ordered_ids))
  );

  /* ---------- Exercícios ---------- */

  router.post('/exercises', (req, res) => res.json(req.scope.createExercise(body(req))));
  router.put('/exercises/:id', (req, res) =>
    res.json(req.scope.updateExercise(Number(req.params.id), body(req)))
  );
  router.delete('/exercises/:id', (req, res) =>
    res.json(req.scope.deleteExercise(Number(req.params.id)))
  );

  /* ---------- Execuções e feedback ---------- */

  router.get('/execution-logs', (req, res) => res.json(req.scope.getExecutionLogs(req.query)));
  router.post('/execution-logs', (req, res) => res.json(req.scope.submitExecution(body(req))));
  router.get('/execution-logs/:id/feedback', (req, res) =>
    res.json(req.scope.getFeedback(Number(req.params.id)))
  );
  router.post('/feedback', (req, res) => res.json(req.scope.addFeedback(body(req))));
  router.get('/feedback-threads', (req, res) => res.json(req.scope.getFeedbackThreads()));

  /* ---------- Rota da API não encontrada ---------- */

  router.use((req, res) => {
    res.status(404).json({ error: 'Rota da API não encontrada.' });
  });

  /* ---------- Tratamento de erros da API ---------- */

  router.use((err, req, res, next) => {
    if (res.headersSent) return next(err);

    const status = Number.isInteger(err && err.status) ? err.status : 500;
    if (status >= 500) {
      console.error('[Grimório] Erro na API:', err);
    }
    res.status(status).json({
      error: status >= 500 ? (err && err.expose ? err.message : 'Erro interno do servidor.') : err.message
    });
  });

  return router;
}

module.exports = { createApiRouter };
