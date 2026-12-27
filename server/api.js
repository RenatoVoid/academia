// ============================================================
// api.js — Rotas REST da API do Grimório
// ------------------------------------------------------------
// Públicas:
//  - /api/auth/status|register|login|logout|me        (personal)
//  - /api/student-auth/login|logout|me                 (aluno)
//  - /api/student-area/:token (e /executions, /feedback) (link do aluno)
//  - /api/student-area (e /executions, /feedback) com cookie de aluno
// Todo o resto exige sessão do personal (cookie httpOnly); cada
// requisição autenticada usa o escopo do próprio dono (req.scope),
// então um personal nunca enxerga/altera dados de outro.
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

const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;

function createApiRouter(store) {
  const router = express.Router();

  const body = (req) => (req.body && typeof req.body === 'object' ? req.body : {});

  /* ---------- Autenticação (públicas) ---------- */

  // Limite simples de tentativas de login por IP + e-mail (em memória).
  const loginAttempts = new Map();
  const attemptKey = (req, email) => `${req.ip}|${String(email || '').trim().toLowerCase()}`;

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

  /* ---------- Login do aluno (credenciais criadas pelo personal) ---------- */

  router.get('/student-auth/me', (req, res) => {
    const token = getStudentSessionToken(req);
    res.json(token ? store.getStudentBySession(token) : null);
  });

  router.post('/student-auth/login', (req, res) => {
    const { login, password } = body(req);
    // Mesmo limite do login do personal, em chave própria (não mistura).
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

  /* ---------- Área do aluno com sessão (login próprio) ---------- */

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

  /* ---------- Middleware de sessão para o restante da API ---------- */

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

  /* ---------- Alunos ---------- */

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
  // Login/senha do aluno (definidos pelo próprio personal).
  router.put('/students/:id/access', (req, res) =>
    res.json(req.scope.setStudentAccess(Number(req.params.id), body(req)))
  );
  router.delete('/students/:id/access', (req, res) =>
    res.json(req.scope.removeStudentAccess(Number(req.params.id)))
  );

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
      error: status >= 500 ? 'Erro interno do servidor.' : err.message
    });
  });

  return router;
}

module.exports = { createApiRouter };
