// ============================================================
// mock-api.js — Camada de dados mockada
// ------------------------------------------------------------
// Contrato de funções espelha o modelo de dados oficial. Quando
// o back-end entrar (SQLite + Express + sessão), ESTE arquivo
// será substituído por chamadas fetch reais — as telas não
// devem mudar. Toda função é async para já treinar a UI com
// estados de loading.
//
// Estado: em memória. Persiste durante a sessão do navegador;
// recarregar a página reseta os dados. Isso é intencional —
// quando a API real entrar, todo este arquivo sai.
// ============================================================

const delay = (ms = 200) => new Promise((resolve) => setTimeout(resolve, ms));

// Usuário "logado" no mock. Quando o auth real entrar, isso será
// substituído por getCurrentUser() vindo de /api/me.
const MOCK_USER = {
  id: 1,
  email: 'personal@example.com',
  name: 'Personal Trainer',
  cref: null,
  created_at: '2024-01-01T00:00:00Z'
};

/* ---------- Store de alunos (em memória) ---------- */

let _studentsSeq = 1;
const _students = [];

const SEED_STUDENTS = [
  { name: 'Ana Beatriz Souza', email: 'ana.souza@example.com', phone: '(11) 98765-1001',
    birth_date: '1992-03-15', goal: 'Hipertrofia', notes: 'Prefere treinar pela manhã.',
    status: 'ativo', last_workout_days_ago: 1 },
  { name: 'Bruno Carvalho', email: 'bruno.carvalho@example.com', phone: '(11) 98765-1002',
    birth_date: '1988-07-22', goal: 'Emagrecimento',
    notes: 'Hipertensão leve — evitar exercícios de alta intensidade.',
    status: 'ativo', last_workout_days_ago: 3 },
  { name: 'Carla Menezes', email: 'carla.menezes@example.com', phone: '(21) 98765-1003',
    birth_date: '1995-11-02', goal: 'Resistência muscular', notes: null,
    status: 'ativo', last_workout_days_ago: 0 },
  { name: 'Diego Farias', email: 'diego.farias@example.com', phone: '(31) 98765-1004',
    birth_date: '1990-01-30', goal: 'Hipertrofia',
    notes: 'Faltou a última semana por viagem.',
    status: 'ativo', last_workout_days_ago: 8 },
  { name: 'Elisa Prado', email: 'elisa.prado@example.com', phone: '(41) 98765-1005',
    birth_date: '1985-05-19', goal: 'Saúde e postura', notes: null,
    status: 'ativo', last_workout_days_ago: 15 },
  { name: 'Felipe Andrade', email: 'felipe.andrade@example.com', phone: '(51) 98765-1006',
    birth_date: '1998-09-10', goal: 'Hipertrofia',
    notes: 'Cancelou plano em janeiro.',
    status: 'inativo', last_workout_days_ago: 45 },
  { name: 'Gabriela Rios', email: 'gabriela.rios@example.com', phone: '(61) 98765-1007',
    birth_date: '1993-12-08', goal: 'Emagrecimento', notes: null,
    status: 'inativo', last_workout_days_ago: 120 }
];

function _seedStudents() {
  _students.length = 0;
  _studentsSeq = 1;
  for (const s of SEED_STUDENTS) {
    _students.push({
      id: _studentsSeq++,
      owner_id: MOCK_USER.id,
      ...s
    });
  }
}
_seedStudents();

// Helper interno: clone raso evita que o consumidor mute o store
// ao alterar o objeto retornado.
const _clone = (obj) => (obj ? { ...obj } : null);

// Trim + string vazia vira null (para campos opcionais)
const _clean = (v) => {
  if (v == null) return null;
  const t = String(v).trim();
  return t === '' ? null : t;
};

/* ---------- Alunos ---------- */

// Retorna: Array<{ id, owner_id, name, email, phone, birth_date, goal, notes, status, last_workout_days_ago }>
export async function getStudents() {
  await delay();
  return _students
    .filter((s) => s.owner_id === MOCK_USER.id)
    .map(_clone);
}

export async function getStudent(id) {
  await delay();
  const s = _students.find((x) => x.id === id && x.owner_id === MOCK_USER.id);
  return _clone(s);
}

// data: { name, email?, phone?, birth_date?, goal?, notes? }
// Regra: aluno novo sempre nasce com status "ativo" e sem histórico
// de treino (last_workout_days_ago = null).
export async function createStudent(data) {
  await delay();
  const name = _clean(data.name);
  if (!name) throw new Error('Nome é obrigatório.');

  const newStudent = {
    id: _studentsSeq++,
    owner_id: MOCK_USER.id,
    name,
    email: _clean(data.email),
    phone: _clean(data.phone),
    birth_date: _clean(data.birth_date),
    goal: _clean(data.goal),
    notes: _clean(data.notes),
    status: 'ativo',
    last_workout_days_ago: null
  };
  _students.push(newStudent);
  return _clone(newStudent);
}

// Atualiza os campos "editáveis". status e last_workout_days_ago
// NÃO são alterados aqui — status muda via archive/reactivate;
// last_workout_days_ago é derivado de execuções reais.
export async function updateStudent(id, data) {
  await delay();
  const s = _students.find((x) => x.id === id && x.owner_id === MOCK_USER.id);
  if (!s) throw new Error('Aluno não encontrado.');

  const name = _clean(data.name);
  if (!name) throw new Error('Nome é obrigatório.');

  s.name = name;
  s.email = _clean(data.email);
  s.phone = _clean(data.phone);
  s.birth_date = _clean(data.birth_date);
  s.goal = _clean(data.goal);
  s.notes = _clean(data.notes);

  return _clone(s);
}

// Arquivar = status "inativo" (não deleta). Regra oficial do MVP.
export async function archiveStudent(id) {
  await delay();
  const s = _students.find((x) => x.id === id && x.owner_id === MOCK_USER.id);
  if (!s) throw new Error('Aluno não encontrado.');
  s.status = 'inativo';
  return _clone(s);
}

// Reativação (complementar a archiveStudent para o CRUD ficar
// completo — sem isso, um aluno arquivado fica travado).
export async function reactivateStudent(id) {
  await delay();
  const s = _students.find((x) => x.id === id && x.owner_id === MOCK_USER.id);
  if (!s) throw new Error('Aluno não encontrado.');
  s.status = 'ativo';
  return _clone(s);
}

/* ---------- Dashboard ---------- */

export async function getDashboardSummary() {
  await delay();
  const mine = _students.filter((s) => s.owner_id === MOCK_USER.id);
  const active = mine.filter((s) => s.status === 'ativo');
  const atRisk = active.filter(
    (s) => s.last_workout_days_ago != null && s.last_workout_days_ago >= 7
  );
  return {
    total_students: mine.length,
    active_students: active.length,
    students_at_risk: atRisk.length,
    recent_comments: 0 // stub até a Fase 4
  };
}

/* ---------- Auth (fase futura) ---------- */

export async function getCurrentUser() {
  await delay();
  return null; // { id, email, name, cref, created_at }
}

export async function login(email, password) {
  await delay();
  return null;
}

export async function logout() {
  await delay();
  return true;
}

/* ---------- Treinos (fase futura) ---------- */

export async function getWorkouts(studentId) { await delay(); return []; }
export async function getWorkout(id) { await delay(); return null; }
export async function createWorkout(data) { await delay(); return null; }
export async function updateWorkout(id, data) { await delay(); return null; }
export async function duplicateWorkout(id) { await delay(); return null; }
export async function deleteWorkout(id) { await delay(); return true; }

/* ---------- Sessões e exercícios (fase futura) ---------- */

export async function createSession(data) { await delay(); return null; }
export async function updateSession(id, data) { await delay(); return null; }
export async function deleteSession(id) { await delay(); return true; }
export async function createExercise(data) { await delay(); return null; }
export async function updateExercise(id, data) { await delay(); return null; }
export async function deleteExercise(id) { await delay(); return true; }

/* ---------- Execução e feedback (fase futura) ---------- */

export async function getExecutionLogs(workoutId) { await delay(); return []; }
export async function submitExecution(data) { await delay(); return null; }
export async function getFeedback(executionLogId) { await delay(); return []; }
export async function addFeedback(data) { await delay(); return null; }

/* ---------- Dev helper ---------- */

// Reseta o store para o seed original. Útil para testar estados
// vazios rapidamente pelo console: `import('/js/mock-api.js').then(m => m.__resetMockData())`.
export function __resetMockData() {
  _seedStudents();
}