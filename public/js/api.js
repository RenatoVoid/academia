// ============================================================
// api.js — Cliente HTTP da API real do Grimório
// ------------------------------------------------------------
// Todas as funções são async, devolvem os objetos do contrato e
// rejeitam com Error(mensagem) quando a API recusa a operação.
//
// Sessão: o servidor usa cookie httpOnly (SameSite=Lax); o JS não
// lê o token. Se uma rota protegida responder 401, a página volta
// para /login?next=<tela atual>. As rotas de auth e da área do aluno
// (/student-area…, tanto por login quanto por token) não disparam
// esse redirecionamento — o aluno nunca é mandado ao login do admin.
// ============================================================

const API_BASE = '/api';

function isPublicPath(path) {
  return (
    path.startsWith('/auth/') ||
    path.startsWith('/student-auth/') ||
    path === '/student-area' ||
    path.startsWith('/student-area/')
  );
}

function redirectToLogin() {
  if (typeof window === 'undefined') return;
  const here = window.location.pathname + window.location.search;
  const next = encodeURIComponent(here);
  window.location.replace(`/login?next=${next}`);
}

async function request(method, path, body) {
  const options = {
    method,
    headers: { Accept: 'application/json' },
    credentials: 'same-origin'
  };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(API_BASE + path, options);
  } catch {
    throw new Error('Não foi possível conectar ao servidor. Verifique sua conexão.');
  }

  let payload = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && !isPublicPath(path)) {
      redirectToLogin();
      throw new Error('Sua sessão expirou. Entre novamente.');
    }
    const message =
      (payload && typeof payload === 'object' && payload.error) ||
      `Erro ao falar com o servidor (${response.status}).`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return payload;
}

const enc = (value) => encodeURIComponent(value);

/* ---------- Autenticação (públicas) ---------- */

export function getAuthStatus() {
  return request('GET', '/auth/status');
}

export function register(data) {
  return request('POST', '/auth/register', data);
}

export function login(email, password) {
  return request('POST', '/auth/login', { email, password });
}

export function logout() {
  return request('POST', '/auth/logout');
}

export function getCurrentUser() {
  return request('GET', '/auth/me');
}

/* ---------- Alunos ---------- */

export function getStudents() {
  return request('GET', '/students');
}

export function getStudent(id) {
  return request('GET', `/students/${enc(id)}`);
}

export function createStudent(data) {
  return request('POST', '/students', data);
}

export function updateStudent(id, data) {
  return request('PUT', `/students/${enc(id)}`, data);
}

export function archiveStudent(id) {
  return request('POST', `/students/${enc(id)}/archive`);
}

export function reactivateStudent(id) {
  return request('POST', `/students/${enc(id)}/reactivate`);
}

// Gera um novo link da área do aluno (o link antigo deixa de funcionar).
export function rotateStudentToken(id) {
  return request('POST', `/students/${enc(id)}/rotate-token`);
}

// Login/senha do aluno (suporte do admin). O caminho normal é o
// autocadastro do próprio aluno em /aluno. Senha em branco mantém a atual.
export function setStudentAccess(id, data) {
  return request('PUT', `/students/${enc(id)}/access`, data);
}

// Remove o login do aluno (o link individual continua valendo).
export function removeStudentAccess(id) {
  return request('DELETE', `/students/${enc(id)}/access`);
}

// Admin gera/regenera o treino do aluno a partir da anamnese salva.
export function generateStudentWorkout(id) {
  return request('POST', `/students/${enc(id)}/generate-workout`);
}

// Status do provedor de IA configurado por ambiente (chave não é exposta).
export function getAiStatus() {
  return request('GET', '/ai/status');
}

/* ---------- Dashboard ---------- */

export function getDashboardSummary() {
  return request('GET', '/dashboard');
}

/* ---------- Perfil ---------- */

export function getProfile() {
  return request('GET', '/profile');
}

export function updateProfile(data) {
  return request('PUT', '/profile', data);
}

/* ---------- Backup ---------- */

export function exportBackup() {
  return request('GET', '/backup');
}

// Aceita string JSON ou objeto (exportBackup / snapshot v2).
export function importBackup(payload) {
  return request('POST', '/backup/import', { payload });
}

export function resetDemoData() {
  return request('POST', '/demo/reset');
}

/* ---------- Treinos ---------- */

export function getWorkouts(studentId) {
  const query =
    studentId != null && studentId !== ''
      ? `?student_id=${enc(studentId)}`
      : '';
  return request('GET', `/workouts${query}`);
}

export function getWorkout(id) {
  return request('GET', `/workouts/${enc(id)}`);
}

export function createWorkout(data) {
  return request('POST', '/workouts', data);
}

export function updateWorkout(id, data) {
  return request('PUT', `/workouts/${enc(id)}`, data);
}

export function duplicateWorkout(id) {
  return request('POST', `/workouts/${enc(id)}/duplicate`);
}

export function deleteWorkout(id) {
  return request('DELETE', `/workouts/${enc(id)}`);
}

export function activateWorkout(id) {
  return request('POST', `/workouts/${enc(id)}/activate`);
}

export function archiveWorkout(id) {
  return request('POST', `/workouts/${enc(id)}/archive`);
}

/* ---------- Sessões ---------- */

export function createSession(data) {
  return request('POST', '/sessions', data);
}

export function updateSession(id, data) {
  return request('PUT', `/sessions/${enc(id)}`, data);
}

export function deleteSession(id) {
  return request('DELETE', `/sessions/${enc(id)}`);
}

export function reorderSessions(workoutId, orderedIds) {
  return request('POST', `/workouts/${enc(workoutId)}/sessions/reorder`, {
    ordered_ids: orderedIds
  });
}

/* ---------- Exercícios ---------- */

export function createExercise(data) {
  return request('POST', '/exercises', data);
}

export function updateExercise(id, data) {
  return request('PUT', `/exercises/${enc(id)}`, data);
}

export function deleteExercise(id) {
  return request('DELETE', `/exercises/${enc(id)}`);
}

export function reorderExercises(sessionId, orderedIds) {
  return request('POST', `/sessions/${enc(sessionId)}/exercises/reorder`, {
    ordered_ids: orderedIds
  });
}

/* ---------- Execuções e feedback (admin autenticado) ---------- */

export function getActiveWorkout(studentId) {
  return request('GET', `/students/${enc(studentId)}/active-workout`);
}

export function getExecutionLogs(filters = {}) {
  const f = typeof filters === 'number' ? { workout_id: filters } : (filters || {});
  const params = new URLSearchParams();
  if (f.student_id != null && f.student_id !== '') params.set('student_id', f.student_id);
  if (f.workout_id != null && f.workout_id !== '') params.set('workout_id', f.workout_id);
  const qs = params.toString();
  return request('GET', `/execution-logs${qs ? `?${qs}` : ''}`);
}

export function submitExecution(data) {
  return request('POST', '/execution-logs', data);
}

export function getFeedback(executionLogId) {
  return request('GET', `/execution-logs/${enc(executionLogId)}/feedback`);
}

export function addFeedback(data) {
  return request('POST', '/feedback', data);
}

export function getFeedbackThreads() {
  return request('GET', '/feedback-threads');
}

/* ---------- Área pública do aluno (link individual por token) ---------- */
// O token vai na URL da própria rota; o servidor resolve dono e aluno
// a partir dele. Nunca há cookie de sessão do admin nessas chamadas.

export function getStudentArea(token) {
  return request('GET', `/student-area/${enc(token)}`);
}

export function submitExecutionByToken(token, data) {
  return request('POST', `/student-area/${enc(token)}/executions`, data);
}

export function addFeedbackByToken(token, data) {
  return request('POST', `/student-area/${enc(token)}/feedback`, data);
}

export function saveOnboardingByToken(token, data) {
  return request('POST', `/student-area/${enc(token)}/onboarding`, data);
}

export function regenerateWorkoutByToken(token) {
  return request('POST', `/student-area/${enc(token)}/regenerate`);
}

export function getExerciseOptionsByToken(token) {
  return request('GET', `/student-area/${enc(token)}/exercise-options`);
}

export function getExerciseAlternativesByToken(token, exerciseId) {
  return request('GET', `/student-area/${enc(token)}/exercises/${enc(exerciseId)}/alternatives`);
}

export function updateExerciseByToken(token, exerciseId, data) {
  return request('PUT', `/student-area/${enc(token)}/exercises/${enc(exerciseId)}`, data);
}

export function deleteExerciseByToken(token, exerciseId) {
  return request('DELETE', `/student-area/${enc(token)}/exercises/${enc(exerciseId)}`);
}

export function replaceExerciseByToken(token, exerciseId, libraryKey) {
  return request('POST', `/student-area/${enc(token)}/exercises/${enc(exerciseId)}/replace`, {
    library_key: libraryKey
  });
}

export function addExerciseByToken(token, sessionId, data) {
  return request('POST', `/student-area/${enc(token)}/sessions/${enc(sessionId)}/exercises`, data);
}

/* ---------- Conta do aluno (autocadastro + login, cookie separado) ---------- */

export function getStudentAuthMe() {
  return request('GET', '/student-auth/me');
}

export function studentRegister(data) {
  return request('POST', '/student-auth/register', data);
}

export function studentLogin(login, password) {
  return request('POST', '/student-auth/login', { login, password });
}

export function studentLogout() {
  return request('POST', '/student-auth/logout');
}

/* ---------- Área do aluno com sessão (sem token na URL) ---------- */

export function getMyStudentArea() {
  return request('GET', '/student-area');
}

export function submitMyExecution(data) {
  return request('POST', '/student-area/executions', data);
}

export function addMyFeedback(data) {
  return request('POST', '/student-area/feedback', data);
}

export function saveMyOnboarding(data) {
  return request('POST', '/student-area/onboarding', data);
}

export function regenerateMyWorkout() {
  return request('POST', '/student-area/regenerate');
}

export function getMyExerciseOptions() {
  return request('GET', '/student-area/exercise-options');
}

export function getMyExerciseAlternatives(exerciseId) {
  return request('GET', `/student-area/exercises/${enc(exerciseId)}/alternatives`);
}

export function updateMyExercise(exerciseId, data) {
  return request('PUT', `/student-area/exercises/${enc(exerciseId)}`, data);
}

export function deleteMyExercise(exerciseId) {
  return request('DELETE', `/student-area/exercises/${enc(exerciseId)}`);
}

export function replaceMyExercise(exerciseId, libraryKey) {
  return request('POST', `/student-area/exercises/${enc(exerciseId)}/replace`, {
    library_key: libraryKey
  });
}

export function addMyExercise(sessionId, data) {
  return request('POST', `/student-area/sessions/${enc(sessionId)}/exercises`, data);
}
