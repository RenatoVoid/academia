// ============================================================
// store.js — Regras de negócio do Grimório sobre SQLite
// ------------------------------------------------------------
// Organização:
//  - auth/contas: users (com senha em scrypt) + sessions (token
//    opaco guardado só como hash) + convite para assumir o banco
//    legado da fase sem login;
//  - domínio do admin: cada conta tem seu próprio espaço
//    isolado por owner_id (store.forOwner(userId));
//  - área do aluno: dois jeitos de entrar, ambos com escopo restrito
//    ao próprio aluno — conta criada pelo próprio aluno com login/senha
//    (student_sessions) ou link individual por access_token;
//  - escopo do aluno: monta a área do aluno (treino ativo, histórico)
//    sem nunca expor owner_id, token nem senha.
//
// - Banco: SQLite embutido do Node (node:sqlite), arquivo em /data.
// - IDs: contadores globais em `meta` (nunca reutilizam ids de
//   treinos/exercícios excluídos — preserva o histórico).
// - Sem FOREIGN KEY no schema: a integridade e as exclusões em
//   cascata são feitas aqui (e backups antigos com dados órfãos
//   continuam importáveis, como no mock).
// ============================================================

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const {
  DEMO_USER,
  DEFAULT_PROFILE,
  SEED_STUDENTS,
  SEED_WORKOUTS,
  SEED_EXECUTIONS
} = require('./seed');
const {
  GOALS, GOAL_LABELS,
  EXPERIENCES,
  SPLITS,
  LOCATIONS, LOCATION_LABELS,
  EQUIPMENTS
} = require('./options');
const {
  getExerciseByKey,
  findExerciseByName,
  isExerciseAllowed,
  listAlternatives
} = require('./exercise-library');

const DEFAULT_DB_FILE = path.join(__dirname, '..', 'data', 'grimorio.sqlite');
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // sessão de 30 dias
const SCRYPT_KEYLEN = 64;

// Erro de regra de negócio com status HTTP sugerido (400/401/404/409).
class StoreError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'StoreError';
    this.status = status;
  }
}

const fail = (message, status = 400) => {
  throw new StoreError(message, status);
};
const notFound = (message) => fail(message, 404);

// Trim + string vazia vira null (campos opcionais).
const clean = (value) => {
  if (value == null) return null;
  const text = String(value).trim();
  return text === '' ? null : text;
};

// Converte para número finito ou null (usado ao importar backups).
const numberOrNull = (value) => {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const normalizeEmail = (value) => clean(value)?.toLowerCase() || '';

// Mensagem única para link individual inválido/rotacionado.
const LINK_INVALID_MESSAGE = 'Link inválido ou expirado. Peça um novo link ao suporte.';

// Fontes aceitas para um treino gerado/ajustado.
const WORKOUT_SOURCES = ['ia', 'local', 'admin', 'seed'];

const parseOnboarding = (text) => {
  if (!text) return null;
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
};

// Normaliza e valida a anamnese (usada ao salvar e ao importar backup).
const normalizeOnboarding = (data = {}) => {
  const goal = clean(data.goal);
  if (!GOALS.includes(goal)) fail('Escolha um objetivo válido.');
  const experience = clean(data.experience);
  if (!EXPERIENCES.includes(experience)) fail('Escolha seu nível de experiência.');
  const split = clean(data.split);
  if (!SPLITS.includes(split)) fail('Escolha uma linha de treino válida.');
  const days = Number(data.days_per_week);
  if (!Number.isInteger(days) || days < 1 || days > 7) {
    fail('Informe quantos dias por semana você quer treinar (1 a 7).');
  }
  const location = clean(data.location);
  if (!LOCATIONS.includes(location)) fail('Escolha onde você vai treinar.');
  const rawEquipment = Array.isArray(data.equipment) ? data.equipment : [];
  const equipment = location === 'academia'
    ? []
    : [...new Set(rawEquipment.map((v) => clean(v)).filter((v) => EQUIPMENTS.includes(v)))];
  const limitations = clean(data.limitations);
  if (limitations && limitations.length > 500) {
    fail('Limitações é muito longo (máx. 500).');
  }
  return {
    goal,
    experience,
    split,
    days_per_week: days,
    location,
    equipment,
    limitations
  };
};

/* ---------- Senhas (scrypt, sem dependências externas) ---------- */

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

// Hash fictício usado quando o e-mail não existe: evita diferenciar
// o tempo de resposta entre "e-mail desconhecido" e "senha errada".
const DUMMY_PASSWORD_HASH = hashPassword('tempo-constante');

function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hex] = parts;
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, 'hex');
  if (expected.length !== SCRYPT_KEYLEN) return false;
  const actual = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN);
  return crypto.timingSafeEqual(expected, actual);
}

const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

/* ---------- Schema ---------- */

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    cref TEXT,
    password_hash TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    birth_date TEXT,
    goal TEXT,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'ativo',
    last_workout_days_ago INTEGER,
    access_token TEXT,
    login TEXT,
    password_hash TEXT,
    onboarding TEXT,
    onboarding_completed_at TEXT
  );

  -- Sessões do aluno (login próprio), separadas das sessões do admin.
  CREATE TABLE IF NOT EXISTS student_sessions (
    token_hash TEXT PRIMARY KEY,
    student_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workouts (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL,
    student_id INTEGER,
    name TEXT,
    goal TEXT,
    notes TEXT,
    status TEXT,
    created_at TEXT,
    updated_at TEXT,
    source TEXT,
    edited_by_student INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS workout_sessions (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL,
    workout_id INTEGER,
    name TEXT,
    notes TEXT,
    order_index INTEGER
  );

  CREATE TABLE IF NOT EXISTS exercises (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL,
    session_id INTEGER,
    name TEXT,
    sets INTEGER,
    reps TEXT,
    load TEXT,
    notes TEXT,
    order_index INTEGER,
    library_key TEXT,
    pattern TEXT,
    muscle_group TEXT
  );

  CREATE TABLE IF NOT EXISTS execution_logs (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL,
    student_id INTEGER,
    workout_id INTEGER,
    session_id INTEGER,
    performed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS execution_exercises (
    id INTEGER PRIMARY KEY,
    execution_log_id INTEGER NOT NULL,
    exercise_id INTEGER,
    exercise_name TEXT,
    sets_done INTEGER,
    load_used TEXT
  );

  CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL,
    execution_log_id INTEGER NOT NULL,
    author_role TEXT,
    message TEXT,
    created_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_students_owner ON students (owner_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
  CREATE INDEX IF NOT EXISTS idx_student_sessions_student ON student_sessions (student_id);
  CREATE INDEX IF NOT EXISTS idx_workouts_owner ON workouts (owner_id, student_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_workout ON workout_sessions (workout_id);
  CREATE INDEX IF NOT EXISTS idx_exercises_session ON exercises (session_id);
  CREATE INDEX IF NOT EXISTS idx_exec_logs_owner ON execution_logs (owner_id, student_id, workout_id);
  CREATE INDEX IF NOT EXISTS idx_exec_exercises_log ON execution_exercises (execution_log_id);
  CREATE INDEX IF NOT EXISTS idx_feedback_log ON feedback (execution_log_id);
`;

// Nome do contador (igual aos campos *_Seq do snapshot) → tabela.
const SEQ_TABLES = {
  studentsSeq: 'students',
  workoutsSeq: 'workouts',
  sessionsSeq: 'workout_sessions',
  exercisesSeq: 'exercises',
  executionsSeq: 'execution_logs',
  feedbackSeq: 'feedback'
};

/* ---------- Mappers (linha do banco → objeto do contrato) ---------- */

const mapUser = (r) => (r ? {
  id: r.id,
  name: r.name,
  email: r.email,
  cref: r.cref,
  created_at: r.created_at
} : null);

const mapStudent = (r) => (r ? {
  id: r.id,
  owner_id: r.owner_id,
  name: r.name,
  email: r.email,
  phone: r.phone,
  birth_date: r.birth_date,
  goal: r.goal,
  notes: r.notes,
  status: r.status,
  last_workout_days_ago: r.last_workout_days_ago,
  access_token: r.access_token,
  // Credenciais nunca saem daqui: só o login (para exibir) e se há acesso.
  login: r.login ?? null,
  has_access: Boolean(r.login && r.password_hash),
  onboarding: parseOnboarding(r.onboarding),
  onboarding_completed: Boolean(r.onboarding_completed_at)
} : null);

const mapWorkout = (r) => (r ? {
  id: r.id,
  owner_id: r.owner_id,
  student_id: r.student_id,
  name: r.name,
  goal: r.goal,
  notes: r.notes,
  status: r.status,
  source: r.source ?? null,
  edited_by_student: Boolean(r.edited_by_student),
  created_at: r.created_at,
  updated_at: r.updated_at
} : null);

const mapSession = (r) => (r ? {
  id: r.id,
  owner_id: r.owner_id,
  workout_id: r.workout_id,
  name: r.name,
  notes: r.notes,
  order_index: r.order_index
} : null);

const mapExercise = (r) => (r ? {
  id: r.id,
  owner_id: r.owner_id,
  session_id: r.session_id,
  name: r.name,
  sets: r.sets,
  reps: r.reps,
  load: r.load,
  notes: r.notes,
  order_index: r.order_index,
  library_key: r.library_key ?? null,
  pattern: r.pattern ?? null,
  muscle_group: r.muscle_group ?? null
} : null);

const mapFeedback = (r) => (r ? {
  id: r.id,
  owner_id: r.owner_id,
  execution_log_id: r.execution_log_id,
  author_role: r.author_role === 'personal' ? 'admin' : r.author_role,
  message: r.message,
  created_at: r.created_at
} : null);

/* ---------- Validações (mensagens idênticas às do mock) ---------- */

const cleanWorkoutName = (value) => {
  const name = clean(value);
  if (!name) fail('Nome do treino é obrigatório.');
  if (name.length < 2) fail('Nome do treino é muito curto.');
  if (name.length > 120) fail('Nome do treino é muito longo (máx. 120).');
  return name;
};

// Valida e normaliza os campos de exercício. Em update parcial,
// `base` traz os valores atuais para os campos não enviados.
const normalizeExercise = (data, base = {}) => {
  const pick = (key, fallback) => (data[key] !== undefined ? data[key] : fallback);

  const name = clean(pick('name', base.name));
  if (!name) fail('Nome do exercício é obrigatório.');
  if (name.length > 120) fail('Nome do exercício é muito longo (máx. 120).');

  const sets = Number(pick('sets', base.sets));
  if (!Number.isInteger(sets) || sets < 1 || sets > 20) {
    fail('Séries deve ser um número inteiro entre 1 e 20.');
  }

  const reps = clean(pick('reps', base.reps));
  if (!reps) fail('Repetições é obrigatório.');
  if (reps.length > 40) fail('Repetições é muito longo (máx. 40).');

  const load = clean(pick('load', base.load));
  if (load && load.length > 40) fail('Carga é muito longa (máx. 40).');

  const notes = clean(pick('notes', base.notes));
  if (notes && notes.length > 500) fail('Observações é muito longa (máx. 500).');

  return { name, sets, reps, load, notes };
};

// Validação estrutural do backup/persistência (formato v2).
const isValidSnapshot = (db) =>
  Boolean(
    db && db.v === 2 &&
    Array.isArray(db.students) && Array.isArray(db.workouts) &&
    Array.isArray(db.workoutSessions) && Array.isArray(db.exercises) &&
    Array.isArray(db.executions) && Array.isArray(db.feedback)
  );

function createStore({ filename = process.env.GRIMORIO_DB || DEFAULT_DB_FILE, now = () => new Date() } = {}) {
  const inMemory = filename === ':memory:';
  if (!inMemory) fs.mkdirSync(path.dirname(filename), { recursive: true });

  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (!inMemory) db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);

  const nowIso = () => now().toISOString();

  // Transação síncrona (BEGIN IMMEDIATE evita escrita concorrente).
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* transação já encerrada */ }
      throw err;
    }
  };

  /* ---------- Migrações de bancos da fase anterior ---------- */

  const tableColumns = (table) =>
    db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

  const addColumn = (table, column, ddl) => {
    if (!tableColumns(table).includes(column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    }
  };
  addColumn('users', 'password_hash', 'TEXT');
  addColumn('students', 'access_token', 'TEXT');
  addColumn('students', 'login', 'TEXT');
  addColumn('students', 'password_hash', 'TEXT');
  // Pivot (autocadastro + anamnese + treino gerado por IA/fallback).
  addColumn('students', 'onboarding', 'TEXT');
  addColumn('students', 'onboarding_completed_at', 'TEXT');
  addColumn('workouts', 'source', 'TEXT');
  addColumn('workouts', 'edited_by_student', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('exercises', 'library_key', 'TEXT');
  addColumn('exercises', 'pattern', 'TEXT');
  addColumn('exercises', 'muscle_group', 'TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_students_token ON students (access_token);');
  // Login do aluno é único no servidor inteiro (o aluno entra só com
  // usuário + senha, sem precisar escolher o admin). NULLs são livres.
  // Em banco antigo com logins duplicados, o índice é adiado (o cadastro
  // segue validando a unicidade na aplicação).
  try {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_students_login ON students (login);');
  } catch (err) {
    console.warn('[Grimório] Não foi possível criar índice único de login do aluno:', err.message);
    db.exec('CREATE INDEX IF NOT EXISTS idx_students_login ON students (login);');
  }

  /* ---------- Meta + contadores globais de id ---------- */

  const getMeta = (key) => {
    const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
    return row ? row.value : null;
  };

  const setMeta = (key, value) => {
    db.prepare(
      'INSERT INTO meta (key, value) VALUES (?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    ).run(key, String(value));
  };

  const maxIdPlusOne = (table) =>
    db.prepare(`SELECT COALESCE(MAX(id), 0) + 1 AS n FROM ${table}`).get().n;

  // Próximo id seguro: nunca fica menor que o maior id existente + 1
  // (ids são globais; os contadores são globais entre todos os donos).
  const nextId = (seqKey) => {
    const table = SEQ_TABLES[seqKey];
    const stored = Number(getMeta(seqKey));
    const floor = maxIdPlusOne(table);
    let next = Number.isInteger(stored) && stored > 0 ? stored : floor;
    if (next < floor) next = floor;
    setMeta(seqKey, next + 1);
    return next;
  };

  // Valor atual do contador (o próximo id que será usado).
  const currentSeq = (seqKey) => {
    const stored = Number(getMeta(seqKey));
    const floor = maxIdPlusOne(SEQ_TABLES[seqKey]);
    return Math.max(Number.isInteger(stored) ? stored : 0, floor);
  };

  /* ---------- Tokens de acesso da área do aluno ---------- */

  const accessTokenExists = (token) =>
    Boolean(db.prepare('SELECT 1 AS x FROM students WHERE access_token = ?').get(token));

  const generateAccessToken = (extra = new Set()) => {
    for (let i = 0; i < 20; i++) {
      const token = crypto.randomBytes(24).toString('base64url');
      if (!extra.has(token) && !accessTokenExists(token)) return token;
    }
    throw new StoreError('Não foi possível gerar um link seguro.', 500);
  };

  // Bancos antigos (sem login) não tinham token: cria um por aluno.
  const backfillStudentTokens = () => {
    const missing = db.prepare(
      "SELECT id FROM students WHERE access_token IS NULL OR access_token = ''"
    ).all();
    if (!missing.length) return;
    tx(() => {
      const upd = db.prepare('UPDATE students SET access_token = ? WHERE id = ?');
      for (const row of missing) upd.run(generateAccessToken(), row.id);
    });
  };
  backfillStudentTokens();

  /* ---------- Credenciais do aluno (conta criada pelo aluno; admin pode resetar) ---------- */

  const normalizeStudentLogin = (value) => clean(value)?.toLowerCase() || '';

  // Login simples de digitar: 3 a 30 chars, sem acento nem espaço.
  const STUDENT_LOGIN_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;

  const validateStudentLogin = (value) => {
    const login = normalizeStudentLogin(value);
    if (!login) fail('Informe um login para o aluno.');
    if (!STUDENT_LOGIN_RE.test(login)) {
      fail('O login deve ter de 3 a 30 caracteres: letras sem acento, números, ponto, hífen ou sublinhado.');
    }
    return login;
  };

  const validateStudentPassword = (value) => {
    const password = value == null ? '' : String(value);
    if (password.length < 6) fail('A senha do aluno deve ter pelo menos 6 caracteres.');
    if (password.length > 100) fail('Senha do aluno muito longa (máx. 100).');
    return password;
  };

  // Sessão do aluno: token opaco no cookie, só o hash fica no banco.
  const revokeStudentSessions = (studentId) => {
    db.prepare('DELETE FROM student_sessions WHERE student_id = ?').run(Number(studentId));
  };

  const publicStudent = (row) => (row ? {
    name: row.name,
    login: row.login,
    status: row.status,
    goal: row.goal,
    has_onboarding: Boolean(row.onboarding_completed_at)
  } : null);

  // Resolve a linha do aluno a partir do cookie de sessão (ou null).
  const studentBySession = (token) => {
    if (typeof token !== 'string' || token.length < 20) return null;
    return db.prepare(
      'SELECT s.* FROM student_sessions ss JOIN students s ON s.id = ss.student_id ' +
      'WHERE ss.token_hash = ? AND ss.expires_at > ?'
    ).get(hashToken(token), nowIso()) || null;
  };

  /* ============================================================
     ESCOPO DE UM DONO (conta admin autenticada)
     ============================================================ */

  const createOwnerScope = (ownerId) => {
    const findStudent = (id) => {
      const n = Number(id);
      if (!Number.isFinite(n)) return null;
      return db.prepare('SELECT * FROM students WHERE id = ? AND owner_id = ?').get(n, ownerId) || null;
    };

    const findWorkout = (id) => {
      const n = Number(id);
      if (!Number.isFinite(n)) return null;
      return db.prepare('SELECT * FROM workouts WHERE id = ? AND owner_id = ?').get(n, ownerId) || null;
    };

    const findSession = (id) => {
      const n = Number(id);
      if (!Number.isFinite(n)) return null;
      return db.prepare('SELECT * FROM workout_sessions WHERE id = ? AND owner_id = ?').get(n, ownerId) || null;
    };

    const findExercise = (id) => {
      const n = Number(id);
      if (!Number.isFinite(n)) return null;
      return db.prepare('SELECT * FROM exercises WHERE id = ? AND owner_id = ?').get(n, ownerId) || null;
    };

    const findExecution = (id) => {
      const n = Number(id);
      if (!Number.isFinite(n)) return null;
      return db.prepare('SELECT * FROM execution_logs WHERE id = ? AND owner_id = ?').get(n, ownerId) || null;
    };

    const sessionsOf = (workoutId) =>
      db.prepare(
        'SELECT * FROM workout_sessions WHERE workout_id = ? AND owner_id = ? ORDER BY order_index ASC, id ASC'
      ).all(workoutId, ownerId).map(mapSession);

    const exercisesOf = (sessionId) =>
      db.prepare(
        'SELECT * FROM exercises WHERE session_id = ? AND owner_id = ? ORDER BY order_index ASC, id ASC'
      ).all(sessionId, ownerId).map(mapExercise);

    const touchWorkout = (workoutId, timestamp = nowIso()) => {
      db.prepare('UPDATE workouts SET updated_at = ? WHERE id = ? AND owner_id = ?')
        .run(timestamp, Number(workoutId), ownerId);
    };

    const feedbackOf = (executionLogId) =>
      db.prepare('SELECT * FROM feedback WHERE execution_log_id = ? AND owner_id = ?')
        .all(executionLogId, ownerId)
        .map(mapFeedback)
        .sort((a, b) => (new Date(a.created_at) - new Date(b.created_at)) || a.id - b.id);

    const executionExercises = (executionLogId) =>
      db.prepare(
        'SELECT exercise_id, exercise_name, sets_done, load_used FROM execution_exercises ' +
        'WHERE execution_log_id = ? ORDER BY id ASC'
      ).all(executionLogId).map((ex) => ({
        exercise_id: ex.exercise_id,
        exercise_name: ex.exercise_name,
        sets_done: ex.sets_done,
        load_used: ex.load_used
      }));

    // Log "cru" com os exercícios-snapshot na ordem em que foram registrados.
    const executionFromRow = (row) => ({
      id: row.id,
      owner_id: row.owner_id,
      student_id: row.student_id,
      workout_id: row.workout_id,
      session_id: row.session_id,
      performed_at: row.performed_at,
      exercises: executionExercises(row.id)
    });

    // Enriquece com nomes atuais, thread de feedback e awaiting_reply derivado.
    const enrichExecution = (row) => {
      const log = executionFromRow(row);
      const student = findStudent(log.student_id);
      const workout = findWorkout(log.workout_id);
      const session = findSession(log.session_id);
      const feedback = feedbackOf(log.id);
      const last = feedback[feedback.length - 1];

      return {
        ...log,
        student_name: student ? student.name : null,
        student_status: student ? student.status : null,
        student_goal: student ? student.goal : null,
        workout_name: workout ? workout.name : null,
        session_name: session ? session.name : null,
        feedback,
        // Aguardando resposta = existe thread e a última mensagem é do aluno.
        awaiting_reply: feedback.length > 0 && last.author_role === 'aluno',
        last_activity_at: last ? last.created_at : log.performed_at
      };
    };

    const workoutTree = (workoutRow) => ({
      ...mapWorkout(workoutRow),
      sessions: sessionsOf(workoutRow.id).map((session) => ({
        ...session,
        exercises: exercisesOf(session.id)
      }))
    });

    // Resumo dos cards: sessões leves (id, name, exercise_count) + totais.
    const workoutSummary = (workoutRow) => {
      const sessions = sessionsOf(workoutRow.id).map((session) => ({
        id: session.id,
        name: session.name,
        exercise_count: exercisesOf(session.id).length
      }));
      return {
        ...mapWorkout(workoutRow),
        session_count: sessions.length,
        exercise_count: sessions.reduce((sum, s) => sum + s.exercise_count, 0),
        sessions
      };
    };

    const nextSessionName = (workoutId) => {
      const used = new Set(sessionsOf(workoutId).map((s) => String(s.name || '').toLowerCase()));
      for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
        const candidate = `Treino ${ch}`;
        if (!used.has(candidate.toLowerCase())) return candidate;
      }
      return `Treino ${sessionsOf(workoutId).length + 1}`;
    };

    /* ---------- Alunos ---------- */

    function getStudents() {
      return db.prepare('SELECT * FROM students WHERE owner_id = ? ORDER BY id ASC')
        .all(ownerId).map(mapStudent);
    }

    function getStudent(id) {
      return mapStudent(findStudent(id));
    }

    function createStudent(data = {}) {
      const name = clean(data.name);
      if (!name) fail('Nome é obrigatório.');
      return tx(() => {
        const id = nextId('studentsSeq');
        db.prepare(
          'INSERT INTO students (id, owner_id, name, email, phone, birth_date, goal, notes, status, last_workout_days_ago, access_token) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          id, ownerId, name,
          clean(data.email), clean(data.phone), clean(data.birth_date),
          clean(data.goal), clean(data.notes), 'ativo', null, generateAccessToken()
        );
        return mapStudent(findStudent(id));
      });
    }

    // Substituição completa dos campos editáveis (status/último treino/token não mudam).
    function updateStudent(id, data = {}) {
      const s = findStudent(id);
      if (!s) notFound('Aluno não encontrado.');
      const name = clean(data.name);
      if (!name) fail('Nome é obrigatório.');
      db.prepare(
        'UPDATE students SET name = ?, email = ?, phone = ?, birth_date = ?, goal = ?, notes = ? ' +
        'WHERE id = ? AND owner_id = ?'
      ).run(
        name, clean(data.email), clean(data.phone), clean(data.birth_date),
        clean(data.goal), clean(data.notes), s.id, ownerId
      );
      return mapStudent(findStudent(s.id));
    }

    function archiveStudent(id) {
      const s = findStudent(id);
      if (!s) notFound('Aluno não encontrado.');
      tx(() => {
        db.prepare('UPDATE students SET status = ? WHERE id = ? AND owner_id = ?')
          .run('inativo', s.id, ownerId);
        // Derruba sessões abertas do aluno ao pausar o acompanhamento.
        revokeStudentSessions(s.id);
      });
      return mapStudent(findStudent(s.id));
    }

    function reactivateStudent(id) {
      const s = findStudent(id);
      if (!s) notFound('Aluno não encontrado.');
      db.prepare('UPDATE students SET status = ? WHERE id = ? AND owner_id = ?')
        .run('ativo', s.id, ownerId);
      return mapStudent(findStudent(s.id));
    }

    // Gera um novo link para o aluno (o link antigo deixa de funcionar).
    function rotateStudentToken(id) {
      const s = findStudent(id);
      if (!s) notFound('Aluno não encontrado.');
      db.prepare('UPDATE students SET access_token = ? WHERE id = ? AND owner_id = ?')
        .run(generateAccessToken(), s.id, ownerId);
      return mapStudent(findStudent(s.id));
    }

    // Cria ou altera o login do aluno. Senha em branco mantém a atual
    // (quando já existe); senha nova derruba as sessões abertas do aluno.
    function setStudentAccess(id, data = {}) {
      const s = findStudent(id);
      if (!s) notFound('Aluno não encontrado.');

      const login = validateStudentLogin(
        data.login !== undefined && data.login !== null && String(data.login).trim() !== ''
          ? data.login
          : s.login
      );
      const rawPassword = data.password == null ? '' : String(data.password);
      if (!s.password_hash && rawPassword === '') {
        fail('Defina uma senha para o aluno.');
      }
      if (rawPassword !== '') validateStudentPassword(rawPassword);

      return tx(() => {
        const taken = db.prepare('SELECT id FROM students WHERE login = ? AND id != ?')
          .get(login, s.id);
        if (taken) fail('Este login já está em uso. Escolha outro.', 409);

        const passwordChanged = rawPassword !== '';
        db.prepare('UPDATE students SET login = ?, password_hash = ? WHERE id = ? AND owner_id = ?')
          .run(login, passwordChanged ? hashPassword(rawPassword) : s.password_hash, s.id, ownerId);
        if (passwordChanged) revokeStudentSessions(s.id);
        return mapStudent(findStudent(s.id));
      });
    }

    // Remove o login do aluno (o link individual continua funcionando).
    function removeStudentAccess(id) {
      const s = findStudent(id);
      if (!s) notFound('Aluno não encontrado.');
      tx(() => {
        db.prepare('UPDATE students SET login = NULL, password_hash = NULL WHERE id = ? AND owner_id = ?')
          .run(s.id, ownerId);
        revokeStudentSessions(s.id);
      });
      return mapStudent(findStudent(s.id));
    }

    /* ---------- Anamnese, treino gerado e ajustes pelo aluno ---------- */

    // Salva a anamnese validada e atualiza o objetivo exibido do aluno.
    function saveStudentOnboarding(studentId, data = {}) {
      const s = findStudent(studentId);
      if (!s) notFound('Aluno não encontrado.');
      if (s.status !== 'ativo') fail('A área do aluno está indisponível (aluno inativo).');
      const intake = normalizeOnboarding(data);
      db.prepare(
        'UPDATE students SET onboarding = ?, onboarding_completed_at = ?, goal = ? WHERE id = ? AND owner_id = ?'
      ).run(JSON.stringify(intake), nowIso(), GOAL_LABELS[intake.goal], s.id, ownerId);
      return { student: mapStudent(findStudent(s.id)), intake };
    }

    const insertPlanExercise = (sessionId, ex) => {
      const fields = normalizeExercise(ex || {});
      const lib = ex?.library_key ? getExerciseByKey(ex.library_key) : findExerciseByName(fields.name);
      const order = db.prepare(
        'SELECT COALESCE(MAX(order_index), 0) + 1 AS n FROM exercises WHERE session_id = ? AND owner_id = ?'
      ).get(sessionId, ownerId).n;
      const id = nextId('exercisesSeq');
      db.prepare(
        'INSERT INTO exercises (id, owner_id, session_id, name, sets, reps, load, notes, order_index, library_key, pattern, muscle_group) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        id, ownerId, sessionId, fields.name, fields.sets, fields.reps, fields.load, fields.notes, order,
        ex?.library_key ?? (lib ? lib.key : null),
        ex?.pattern ?? (lib ? lib.pattern : null),
        ex?.muscle_group ?? (lib ? lib.muscle_group : null)
      );
      return id;
    };

    // Cria o treino gerado (IA ou local) como ATIVO e arquiva os anteriores do aluno.
    function applyGeneratedWorkout(studentId, plan, { source = 'local' } = {}) {
      const s = findStudent(studentId);
      if (!s) notFound('Aluno não encontrado.');
      if (!plan || typeof plan !== 'object' || !Array.isArray(plan.sessions) || plan.sessions.length === 0) {
        fail('Plano de treino inválido.');
      }
      if (plan.sessions.length > 12) fail('Plano de treino com sessões demais.');
      const finalSource = WORKOUT_SOURCES.includes(source) ? source : 'local';
      const timestamp = nowIso();
      const rawName = String(plan.name ?? '').trim().slice(0, 120);
      const name = cleanWorkoutName(rawName.length >= 2 ? rawName : 'Treino gerado');
      const rawNotes = clean(plan.notes);
      const notes = rawNotes ? rawNotes.slice(0, 500) : null;

      const workoutId = tx(() => {
        db.prepare(
          "UPDATE workouts SET status = 'arquivado', updated_at = ? " +
          "WHERE owner_id = ? AND student_id = ? AND status = 'ativo'"
        ).run(timestamp, ownerId, s.id);

        const id = nextId('workoutsSeq');
        db.prepare(
          'INSERT INTO workouts (id, owner_id, student_id, name, goal, notes, status, created_at, updated_at, source, edited_by_student) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)'
        ).run(id, ownerId, s.id, name, clean(plan.goal) || s.goal || null, notes, 'ativo', timestamp, timestamp, finalSource);

        const insSession = db.prepare(
          'INSERT INTO workout_sessions (id, owner_id, workout_id, name, notes, order_index) VALUES (?, ?, ?, ?, ?, ?)'
        );
        plan.sessions.forEach((session, sIdx) => {
          const rawSessionName = String(session?.name ?? '').trim().slice(0, 80);
          const sessionName = rawSessionName || `Treino ${String.fromCharCode(65 + (sIdx % 26))}`;
          const sessionId = nextId('sessionsSeq');
          insSession.run(
            sessionId, ownerId, id, sessionName,
            session?.notes ? String(session.notes).slice(0, 300) : null, sIdx + 1
          );
          for (const ex of Array.isArray(session?.exercises) ? session.exercises : []) {
            insertPlanExercise(sessionId, ex);
          }
        });
        return id;
      });

      return workoutTree(findWorkout(workoutId));
    }

    const requireActiveStudentRow = (studentId) => {
      const s = findStudent(studentId);
      if (!s) notFound('Aluno não encontrado.');
      if (s.status !== 'ativo') fail('A área do aluno está indisponível (aluno inativo).');
      return s;
    };

    // Exercício pertencente ao treino ATIVO do aluno (ignora treinos arquivados).
    function findActiveStudentExercise(studentId, exerciseId) {
      const e = findExercise(exerciseId);
      if (!e) notFound('Exercício não encontrado.');
      const session = findSession(e.session_id);
      if (!session) notFound('Exercício não encontrado.');
      const w = findWorkout(session.workout_id);
      if (!w || w.student_id !== Number(studentId) || w.status !== 'ativo') {
        notFound('Exercício não encontrado no treino ativo do aluno.');
      }
      return { exercise: e, session, workout: w };
    }

    const libraryMetaForExercise = (e) => {
      const lib = e.library_key ? getExerciseByKey(e.library_key) : findExerciseByName(e.name);
      return {
        library_key: e.library_key || (lib ? lib.key : null),
        pattern: e.pattern || (lib ? lib.pattern : null),
        muscle_group: e.muscle_group || (lib ? lib.muscle_group : null),
        name: e.name
      };
    };

    const markWorkoutEdited = (workoutId) => {
      db.prepare('UPDATE workouts SET edited_by_student = 1, updated_at = ? WHERE id = ? AND owner_id = ?')
        .run(nowIso(), Number(workoutId), ownerId);
    };

    // Alternativas compatíveis com o local, equipamentos e limitações do aluno.
    function getExerciseAlternatives(studentId, exerciseId) {
      const student = requireActiveStudentRow(studentId);
      const { exercise } = findActiveStudentExercise(student.id, exerciseId);
      const intake = parseOnboarding(student.onboarding) || {};
      const alternatives = listAlternatives(libraryMetaForExercise(exercise), intake).map((ex) => ({
        key: ex.key,
        name: ex.name,
        pattern: ex.pattern,
        muscle_group: ex.muscle_group,
        equipment: ex.equipment,
        level: ex.level,
        notes: ex.notes || null
      }));
      return { exercise: mapExercise(exercise), alternatives };
    }

    function replaceStudentExercise(studentId, exerciseId, libraryKey) {
      const student = requireActiveStudentRow(studentId);
      const { exercise, workout } = findActiveStudentExercise(student.id, exerciseId);
      const lib = getExerciseByKey(libraryKey);
      if (!lib) fail('Exercício inválido.');
      const intake = parseOnboarding(student.onboarding) || {};
      if (!isExerciseAllowed(lib, intake)) {
        fail('Este exercício não é compatível com seu local, equipamentos ou limitações.');
      }
      tx(() => {
        db.prepare(
          'UPDATE exercises SET name = ?, load = NULL, notes = ?, library_key = ?, pattern = ?, muscle_group = ? ' +
          'WHERE id = ? AND owner_id = ?'
        ).run(lib.name, lib.notes || null, lib.key, lib.pattern, lib.muscle_group, exercise.id, ownerId);
        markWorkoutEdited(workout.id);
      });
      return workoutTree(findWorkout(workout.id));
    }

    function updateStudentExercise(studentId, exerciseId, data = {}) {
      const student = requireActiveStudentRow(studentId);
      const { exercise, workout } = findActiveStudentExercise(student.id, exerciseId);
      const fields = normalizeExercise({
        name: exercise.name,
        sets: data.sets !== undefined ? data.sets : exercise.sets,
        reps: data.reps !== undefined ? data.reps : exercise.reps,
        load: data.load !== undefined ? data.load : exercise.load,
        notes: data.notes !== undefined ? data.notes : exercise.notes
      });
      tx(() => {
        db.prepare('UPDATE exercises SET sets = ?, reps = ?, load = ?, notes = ? WHERE id = ? AND owner_id = ?')
          .run(fields.sets, fields.reps, fields.load, fields.notes, exercise.id, ownerId);
        markWorkoutEdited(workout.id);
      });
      return workoutTree(findWorkout(workout.id));
    }

    function deleteStudentExercise(studentId, exerciseId) {
      const student = requireActiveStudentRow(studentId);
      const { exercise, workout } = findActiveStudentExercise(student.id, exerciseId);
      tx(() => {
        db.prepare('DELETE FROM exercises WHERE id = ? AND owner_id = ?').run(exercise.id, ownerId);
        markWorkoutEdited(workout.id);
      });
      return workoutTree(findWorkout(workout.id));
    }

    function addStudentExercise(studentId, sessionId, data = {}) {
      const student = requireActiveStudentRow(studentId);
      const session = findSession(sessionId);
      if (!session) notFound('Sessão não encontrada.');
      const workout = findWorkout(session.workout_id);
      if (!workout || workout.student_id !== student.id || workout.status !== 'ativo') {
        notFound('Sessão não encontrada no treino ativo do aluno.');
      }
      const lib = getExerciseByKey(data.library_key);
      if (!lib) fail('Escolha um exercício válido.');
      const intake = parseOnboarding(student.onboarding) || {};
      if (!isExerciseAllowed(lib, intake)) {
        fail('Este exercício não é compatível com seu local, equipamentos ou limitações.');
      }
      const fields = normalizeExercise({
        name: lib.name,
        sets: data.sets !== undefined ? data.sets : 3,
        reps: data.reps !== undefined ? data.reps : '10–12',
        load: data.load !== undefined ? data.load : null,
        notes: data.notes !== undefined ? data.notes : lib.notes
      });
      tx(() => {
        const order = db.prepare(
          'SELECT COALESCE(MAX(order_index), 0) + 1 AS n FROM exercises WHERE session_id = ? AND owner_id = ?'
        ).get(session.id, ownerId).n;
        db.prepare(
          'INSERT INTO exercises (id, owner_id, session_id, name, sets, reps, load, notes, order_index, library_key, pattern, muscle_group) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          nextId('exercisesSeq'), ownerId, session.id, fields.name, fields.sets, fields.reps,
          fields.load, fields.notes, order, lib.key, lib.pattern, lib.muscle_group
        );
        markWorkoutEdited(workout.id);
      });
      return workoutTree(findWorkout(workout.id));
    }

    /* ---------- Dashboard ---------- */

    function getDashboardSummary() {
      const mine = db.prepare('SELECT * FROM students WHERE owner_id = ?').all(ownerId);
      const active = mine.filter((s) => s.status === 'ativo');
      const atRisk = active.filter(
        (s) => s.last_workout_days_ago != null && s.last_workout_days_ago >= 7
      );

      // Comentários recentes = mensagens deixadas por alunos nos últimos 7 dias.
      const since = now().getTime() - 7 * 24 * 60 * 60 * 1000;
      const alunoMessages = db.prepare(
        "SELECT created_at FROM feedback WHERE owner_id = ? AND author_role = 'aluno'"
      ).all(ownerId);
      const recentComments = alunoMessages.filter(
        (f) => new Date(f.created_at).getTime() >= since
      ).length;

      return {
        total_students: mine.length,
        active_students: active.length,
        students_at_risk: atRisk.length,
        recent_comments: recentComments
      };
    }

    /* ---------- Perfil ---------- */

    function getProfile() {
      const user = db.prepare('SELECT name, email FROM users WHERE id = ?').get(ownerId);
      return {
        name: user && user.name ? user.name : DEFAULT_PROFILE.name,
        email: user && user.email ? user.email : DEFAULT_PROFILE.email
      };
    }

    function updateProfile(data = {}) {
      const name = clean(data.name);
      if (!name) fail('Nome é obrigatório.');
      if (name.length > 60) fail('Nome muito longo (máx. 60).');
      db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, ownerId);
      return getProfile();
    }

    /* ---------- Snapshot / backup ---------- */

    function buildSnapshot() {
      // Credenciais do aluno (login/senha) nunca vão no backup: o arquivo
      // guarda só os dados de treino; restaurar exige definir o acesso de novo.
      const students = db.prepare('SELECT * FROM students WHERE owner_id = ? ORDER BY id ASC')
        .all(ownerId)
        .map((row) => {
          const { login, has_access, ...safe } = mapStudent(row);
          return safe;
        });
      const workouts = db.prepare('SELECT * FROM workouts WHERE owner_id = ? ORDER BY id ASC')
        .all(ownerId).map(mapWorkout);
      const workoutSessions = db.prepare('SELECT * FROM workout_sessions WHERE owner_id = ? ORDER BY id ASC')
        .all(ownerId).map(mapSession);
      const exercises = db.prepare('SELECT * FROM exercises WHERE owner_id = ? ORDER BY id ASC')
        .all(ownerId).map(mapExercise);
      const executionRows = db.prepare('SELECT * FROM execution_logs WHERE owner_id = ? ORDER BY id ASC')
        .all(ownerId);
      const executions = executionRows.map(executionFromRow);
      const feedback = db.prepare('SELECT * FROM feedback WHERE owner_id = ? ORDER BY id ASC')
        .all(ownerId).map(mapFeedback);

      const snapshot = {
        v: 2,
        students,
        workouts,
        workoutSessions,
        exercises,
        executions,
        feedback,
        profile: getProfile()
      };
      for (const seqKey of Object.keys(SEQ_TABLES)) snapshot[seqKey] = currentSeq(seqKey);
      return snapshot;
    }

    function exportBackup() {
      return {
        app: 'grimorio',
        kind: 'backup',
        version: 2,
        exported_at: nowIso(),
        data: buildSnapshot()
      };
    }

    // Apaga somente os dados deste dono (outros donos ficam intactos).
    function clearAll() {
      db.prepare(
        'DELETE FROM student_sessions WHERE student_id IN ' +
        '(SELECT id FROM students WHERE owner_id = ?)'
      ).run(ownerId);
      db.prepare('DELETE FROM feedback WHERE owner_id = ?').run(ownerId);
      db.prepare(
        'DELETE FROM execution_exercises WHERE execution_log_id IN ' +
        '(SELECT id FROM execution_logs WHERE owner_id = ?)'
      ).run(ownerId);
      db.prepare('DELETE FROM execution_logs WHERE owner_id = ?').run(ownerId);
      db.prepare('DELETE FROM exercises WHERE owner_id = ?').run(ownerId);
      db.prepare('DELETE FROM workout_sessions WHERE owner_id = ?').run(ownerId);
      db.prepare('DELETE FROM workouts WHERE owner_id = ?').run(ownerId);
      db.prepare('DELETE FROM students WHERE owner_id = ?').run(ownerId);
    }

    // Insere uma execução (log + exercícios-snapshot) com o id informado.
    const insertExecutionRows = (log, exercises) => {
      db.prepare(
        'INSERT INTO execution_logs (id, owner_id, student_id, workout_id, session_id, performed_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?)'
      ).run(
        log.id, ownerId, numberOrNull(log.student_id), numberOrNull(log.workout_id),
        numberOrNull(log.session_id), log.performed_at ?? nowIso()
      );
      const stmt = db.prepare(
        'INSERT INTO execution_exercises (execution_log_id, exercise_id, exercise_name, sets_done, load_used) ' +
        'VALUES (?, ?, ?, ?, ?)'
      );
      for (const ex of exercises) {
        stmt.run(
          log.id, numberOrNull(ex?.exercise_id),
          ex?.exercise_name == null ? '' : String(ex.exercise_name),
          numberOrNull(ex?.sets_done),
          ex?.load_used == null ? null : String(ex.load_used)
        );
      }
    };

    function importBackup(payload) {
      let doc = payload;
      if (typeof doc === 'string') {
        try {
          doc = JSON.parse(doc);
        } catch {
          fail('Arquivo inválido: não é um JSON válido.');
        }
      }

      let snapshot = doc;
      if (doc && doc.app === 'grimorio') {
        if (doc.version !== 2) fail('Backup de uma versão diferente do Grimório.');
        snapshot = doc.data;
      }
      if (!isValidSnapshot(snapshot)) {
        fail('Arquivo não é um backup válido do Grimório.');
      }

      const badStudent = snapshot.students.some(
        (s) => !s || typeof s !== 'object' || !Number.isFinite(Number(s.id)) || typeof s.name !== 'string'
      );
      if (badStudent) fail('Backup com dados de alunos inválidos.');

      const collections = [
        ['workouts', 'treinos'],
        ['workoutSessions', 'sessões'],
        ['exercises', 'exercícios'],
        ['executions', 'registros'],
        ['feedback', 'comentários']
      ];
      for (const [key, label] of collections) {
        if (snapshot[key].some((item) => !item || typeof item !== 'object' || item.id == null)) {
          fail(`Backup com ${label} inválidos.`);
        }
      }

      tx(() => {
        clearAll();
        const usedTokens = new Set();

        // IDs são PRIMARY KEY global na tabela (não por dono), então um
        // backup importado pode colidir com ids de outros personais.
        // Mantém o id original quando está livre; se colidir, realoca um
        // id novo acima do maior existente e reescreve as referências.
        const allocateIds = (table, items) => {
          const taken = new Set(
            db.prepare(`SELECT id FROM ${table}`).all().map((row) => row.id)
          );
          let next = (taken.size ? Math.max(...taken) : 0) + 1;
          const map = new Map();
          for (const item of items) {
            const original = Number(item.id);
            let assigned = original;
            if (!Number.isInteger(assigned) || assigned <= 0 || taken.has(assigned)) {
              while (taken.has(next)) next += 1;
              assigned = next;
              next += 1;
            }
            taken.add(assigned);
            if (!map.has(original)) map.set(original, assigned);
          }
          return map;
        };
        const mapRef = (map, value) => {
          const n = numberOrNull(value);
          if (n == null) return null;
          return map.has(n) ? map.get(n) : n;
        };

        const studentIds = allocateIds('students', snapshot.students);
        const workoutIds = allocateIds('workouts', snapshot.workouts);
        const sessionIds = allocateIds('workout_sessions', snapshot.workoutSessions);
        const exerciseIds = allocateIds('exercises', snapshot.exercises);
        const executionIds = allocateIds('execution_logs', snapshot.executions);
        const feedbackIds = allocateIds('feedback', snapshot.feedback);

        const insStudent = db.prepare(
          'INSERT INTO students (id, owner_id, name, email, phone, birth_date, goal, notes, status, last_workout_days_ago, access_token, onboarding, onboarding_completed_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        for (const s of snapshot.students) {
          // Mantém o link do aluno quando o backup traz o token; backups
          // antigos (sem token) ganham um link novo.
          let token = clean(s.access_token);
          const tokenLengthOk = Boolean(token) && token.length >= 16 && token.length <= 200;
          if (!tokenLengthOk || usedTokens.has(token) || accessTokenExists(token)) {
            token = generateAccessToken(usedTokens);
          }
          usedTokens.add(token);

          // Anamnese só entra se for válida; senão o aluno fica sem anamnese.
          let onboardingText = null;
          let onboardingCompletedAt = null;
          if (s.onboarding && typeof s.onboarding === 'object') {
            try {
              onboardingText = JSON.stringify(normalizeOnboarding(s.onboarding));
              onboardingCompletedAt = clean(s.onboarding_completed_at) || nowIso();
            } catch {
              onboardingText = null;
              onboardingCompletedAt = null;
            }
          }

          insStudent.run(
            studentIds.get(Number(s.id)), ownerId, s.name,
            s.email ?? null, s.phone ?? null, s.birth_date ?? null, s.goal ?? null, s.notes ?? null,
            s.status ?? 'ativo', numberOrNull(s.last_workout_days_ago), token,
            onboardingText, onboardingCompletedAt
          );
        }

        const insWorkout = db.prepare(
          'INSERT INTO workouts (id, owner_id, student_id, name, goal, notes, status, created_at, updated_at, source, edited_by_student) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        for (const w of snapshot.workouts) {
          const created = w.created_at ?? nowIso();
          insWorkout.run(
            workoutIds.get(Number(w.id)), ownerId, mapRef(studentIds, w.student_id),
            w.name ?? '', w.goal ?? null, w.notes ?? null, w.status ?? 'rascunho',
            created, w.updated_at ?? created,
            WORKOUT_SOURCES.includes(w.source) ? w.source : 'admin',
            w.edited_by_student ? 1 : 0
          );
        }

        const insSession = db.prepare(
          'INSERT INTO workout_sessions (id, owner_id, workout_id, name, notes, order_index) ' +
          'VALUES (?, ?, ?, ?, ?, ?)'
        );
        snapshot.workoutSessions.forEach((s, idx) => {
          insSession.run(
            sessionIds.get(Number(s.id)), ownerId, mapRef(workoutIds, s.workout_id),
            s.name ?? 'Treino', s.notes ?? null,
            numberOrNull(s.order_index) ?? idx + 1
          );
        });

        // O rest_seconds de backups antigos é descartado (só colunas do modelo atual).
        const insExercise = db.prepare(
          'INSERT INTO exercises (id, owner_id, session_id, name, sets, reps, load, notes, order_index, library_key, pattern, muscle_group) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        snapshot.exercises.forEach((ex, idx) => {
          const lib = ex.library_key ? getExerciseByKey(ex.library_key) : findExerciseByName(ex.name);
          insExercise.run(
            exerciseIds.get(Number(ex.id)), ownerId, mapRef(sessionIds, ex.session_id),
            ex.name ?? '', numberOrNull(ex.sets) ?? 0, ex.reps ?? '',
            ex.load ?? null, ex.notes ?? null,
            numberOrNull(ex.order_index) ?? idx + 1,
            ex.library_key || (lib ? lib.key : null),
            ex.pattern || (lib ? lib.pattern : null),
            ex.muscle_group || (lib ? lib.muscle_group : null)
          );
        });

        for (const log of snapshot.executions) {
          const logExercises = (Array.isArray(log.exercises) ? log.exercises : []).map((ex) => ({
            ...ex,
            exercise_id: mapRef(exerciseIds, ex?.exercise_id)
          }));
          insertExecutionRows(
            {
              id: executionIds.get(Number(log.id)),
              student_id: mapRef(studentIds, log.student_id),
              workout_id: mapRef(workoutIds, log.workout_id),
              session_id: mapRef(sessionIds, log.session_id),
              performed_at: log.performed_at ?? nowIso()
            },
            logExercises
          );
        }

        const insFeedback = db.prepare(
          'INSERT INTO feedback (id, owner_id, execution_log_id, author_role, message, created_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const f of snapshot.feedback) {
          insFeedback.run(
            feedbackIds.get(Number(f.id)), ownerId, mapRef(executionIds, f.execution_log_id),
            f.author_role ?? 'aluno', f.message ?? '', f.created_at ?? nowIso()
          );
        }

        // Perfil: restaura só o nome; o e-mail é o da conta.
        const profileName = typeof snapshot.profile?.name === 'string'
          ? snapshot.profile.name.trim()
          : '';
        if (profileName) {
          db.prepare('UPDATE users SET name = ? WHERE id = ?').run(profileName, ownerId);
        }

        // Contadores: nunca menores que o maior id existente + 1 nem que
        // os contadores atuais (outros donos podem ter ids maiores).
        for (const seqKey of Object.keys(SEQ_TABLES)) {
          const floor = maxIdPlusOne(SEQ_TABLES[seqKey]);
          const stored = Number(getMeta(seqKey)) || 0;
          const desired = Math.max(numberOrNull(snapshot[seqKey]) ?? 0, floor, stored);
          setMeta(seqKey, desired);
        }
      });

      return {
        students: snapshot.students.length,
        workouts: snapshot.workouts.length,
        executions: snapshot.executions.length,
        comments: snapshot.feedback.length
      };
    }

    /* ---------- Dados de demonstração (por dono) ---------- */

    function seedDemo() {
      tx(() => {
        clearAll();

        // Depois de limpar os dados deste dono, o contador pode voltar ao
        // piso atual (maior id restante + 1, de outros donos ou 1). Assim a
        // demonstração restaurada reaproveita os ids originais quando livres.
        for (const seqKey of Object.keys(SEQ_TABLES)) {
          setMeta(seqKey, maxIdPlusOne(SEQ_TABLES[seqKey]));
        }

        const insStudent = db.prepare(
          'INSERT INTO students (id, owner_id, name, email, phone, birth_date, goal, notes, status, last_workout_days_ago, access_token, onboarding, onboarding_completed_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        for (const s of SEED_STUDENTS) {
          const onboarding = s.onboarding ? JSON.stringify(s.onboarding) : null;
          insStudent.run(
            nextId('studentsSeq'), ownerId, s.name,
            s.email ?? null, s.phone ?? null, s.birth_date ?? null, s.goal ?? null, s.notes ?? null,
            s.status, s.last_workout_days_ago ?? null, generateAccessToken(),
            onboarding, onboarding ? '2026-01-10T09:00:00Z' : null
          );
        }

        const insWorkout = db.prepare(
          'INSERT INTO workouts (id, owner_id, student_id, name, goal, notes, status, created_at, updated_at, source, edited_by_student) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)'
        );
        const insSession = db.prepare(
          'INSERT INTO workout_sessions (id, owner_id, workout_id, name, notes, order_index) ' +
          'VALUES (?, ?, ?, ?, ?, ?)'
        );
        const insExercise = db.prepare(
          'INSERT INTO exercises (id, owner_id, session_id, name, sets, reps, load, notes, order_index) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );

        for (const w of SEED_WORKOUTS) {
          const student = db.prepare(
            'SELECT id FROM students WHERE owner_id = ? AND name = ? ORDER BY id ASC LIMIT 1'
          ).get(ownerId, SEED_STUDENTS[w.student_id - 1]?.name);
          if (!student) continue;

          const workoutId = nextId('workoutsSeq');
          insWorkout.run(
            workoutId, ownerId, student.id, w.name,
            w.goal ?? null, w.notes ?? null, w.status || 'rascunho',
            w.created_at, w.updated_at, 'seed'
          );

          (w.sessions || []).forEach((s, sIdx) => {
            const sessionId = nextId('sessionsSeq');
            insSession.run(sessionId, ownerId, workoutId, s.name, s.notes ?? null, sIdx + 1);

            (s.exercises || []).forEach((ex, eIdx) => {
              insExercise.run(
                nextId('exercisesSeq'), ownerId, sessionId,
                ex.name, ex.sets, ex.reps, ex.load ?? null, ex.notes ?? null, eIdx + 1
              );
            });
          });
        }

        // Execuções: referenciam treino/sessão/exercício por nome no seed.
        for (const seed of SEED_EXECUTIONS) {
          const student = db.prepare(
            'SELECT id FROM students WHERE owner_id = ? AND name = ? ORDER BY id ASC LIMIT 1'
          ).get(ownerId, SEED_STUDENTS[seed.student_id - 1]?.name);
          if (!student) continue;

          const workout = db.prepare(
            'SELECT * FROM workouts WHERE owner_id = ? AND student_id = ? AND name = ? ORDER BY id ASC LIMIT 1'
          ).get(ownerId, student.id, seed.workout_name);
          if (!workout) continue;

          const session = db.prepare(
            'SELECT * FROM workout_sessions WHERE owner_id = ? AND workout_id = ? AND name = ? ORDER BY id ASC LIMIT 1'
          ).get(ownerId, workout.id, seed.session_name);
          if (!session) continue;

          const exercises = [];
          for (const item of seed.exercises) {
            const ex = db.prepare(
              'SELECT * FROM exercises WHERE owner_id = ? AND session_id = ? AND name = ? ORDER BY id ASC LIMIT 1'
            ).get(ownerId, session.id, item.name);
            if (!ex) continue;
            exercises.push({
              exercise_id: ex.id,
              exercise_name: ex.name,
              sets_done: item.sets_done,
              load_used: item.load_used ?? null
            });
          }

          const log = {
            id: nextId('executionsSeq'),
            student_id: student.id,
            workout_id: workout.id,
            session_id: session.id,
            performed_at: seed.performed_at
          };
          insertExecutionRows(log, exercises);

          for (const fb of seed.feedback || []) {
            db.prepare(
              'INSERT INTO feedback (id, owner_id, execution_log_id, author_role, message, created_at) ' +
              'VALUES (?, ?, ?, ?, ?, ?)'
            ).run(
              nextId('feedbackSeq'), ownerId, log.id, fb.role, fb.message, fb.created_at
            );
          }
        }
      });
    }

    function resetDemoData() {
      seedDemo();
      // Restaura também o nome do perfil da conta (o e-mail é o de login).
      db.prepare('UPDATE users SET name = ? WHERE id = ?').run(DEFAULT_PROFILE.name, ownerId);
      return true;
    }

    /* ---------- Treinos ---------- */

    function getWorkouts(studentId) {
      const sid = studentId != null && studentId !== '' ? Number(studentId) : null;
      if (sid != null && !Number.isFinite(sid)) return [];

      const rows = sid == null
        ? db.prepare('SELECT * FROM workouts WHERE owner_id = ? ORDER BY id ASC').all(ownerId)
        : db.prepare('SELECT * FROM workouts WHERE owner_id = ? AND student_id = ? ORDER BY id ASC')
          .all(ownerId, sid);
      return rows.map(workoutSummary);
    }

    function getWorkout(id) {
      const w = findWorkout(id);
      return w ? workoutTree(w) : null;
    }

    function createWorkout(data = {}) {
      const studentId = Number(data.student_id);
      const student = Number.isFinite(studentId) ? findStudent(studentId) : null;
      if (!student) notFound('Aluno não encontrado.');

      const name = cleanWorkoutName(data.name);
      const status = data.status === 'ativo' ? 'ativo' : 'rascunho';
      const timestamp = nowIso();

      const workoutId = tx(() => {
        if (status === 'ativo') {
          db.prepare(
            "UPDATE workouts SET status = 'arquivado', updated_at = ? " +
            "WHERE owner_id = ? AND student_id = ? AND status = 'ativo'"
          ).run(timestamp, ownerId, studentId);
        }

        const id = nextId('workoutsSeq');
        db.prepare(
          'INSERT INTO workouts (id, owner_id, student_id, name, goal, notes, status, created_at, updated_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          id, ownerId, studentId, name,
          clean(data.goal), clean(data.notes), status, timestamp, timestamp
        );

        db.prepare(
          'INSERT INTO workout_sessions (id, owner_id, workout_id, name, notes, order_index) ' +
          'VALUES (?, ?, ?, ?, ?, ?)'
        ).run(nextId('sessionsSeq'), ownerId, id, 'Treino A', null, 1);

        return id;
      });

      return workoutTree(findWorkout(workoutId));
    }

    function updateWorkout(id, data = {}) {
      const w = findWorkout(id);
      if (!w) notFound('Treino não encontrado.');

      const name = data.name !== undefined ? cleanWorkoutName(data.name) : w.name;
      const goal = data.goal !== undefined ? clean(data.goal) : w.goal;
      const notes = data.notes !== undefined ? clean(data.notes) : w.notes;

      db.prepare(
        'UPDATE workouts SET name = ?, goal = ?, notes = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
      ).run(name, goal, notes, nowIso(), w.id, ownerId);

      return mapWorkout(findWorkout(w.id));
    }

    function duplicateWorkout(id) {
      const original = findWorkout(id);
      if (!original) notFound('Treino não encontrado.');

      const timestamp = nowIso();
      const suffix = ' (cópia)';
      const baseName = String(original.name || '').slice(0, 120 - suffix.length);

      const copyId = tx(() => {
        const newId = nextId('workoutsSeq');
        db.prepare(
          'INSERT INTO workouts (id, owner_id, student_id, name, goal, notes, status, created_at, updated_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          newId, ownerId, original.student_id, baseName + suffix,
          original.goal, original.notes, 'rascunho', timestamp, timestamp
        );

        const insSession = db.prepare(
          'INSERT INTO workout_sessions (id, owner_id, workout_id, name, notes, order_index) ' +
          'VALUES (?, ?, ?, ?, ?, ?)'
        );
        const insExercise = db.prepare(
          'INSERT INTO exercises (id, owner_id, session_id, name, sets, reps, load, notes, order_index) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );

        for (const session of sessionsOf(original.id)) {
          const sessionId = nextId('sessionsSeq');
          insSession.run(sessionId, ownerId, newId, session.name, session.notes, session.order_index);

          for (const ex of exercisesOf(session.id)) {
            insExercise.run(
              nextId('exercisesSeq'), ownerId, sessionId,
              ex.name, ex.sets, ex.reps, ex.load, ex.notes, ex.order_index
            );
          }
        }

        return newId;
      });

      return workoutTree(findWorkout(copyId));
    }

    function deleteWorkout(id) {
      const w = findWorkout(id);
      if (!w) notFound('Treino não encontrado.');

      // Cascata: remove sessões e exercícios; execuções/feedback ficam
      // no histórico (podem aparecer sem nome de treino/sessão).
      tx(() => {
        const sessionIds = sessionsOf(w.id).map((s) => s.id);
        const delExercises = db.prepare('DELETE FROM exercises WHERE session_id = ? AND owner_id = ?');
        for (const sessionId of sessionIds) delExercises.run(sessionId, ownerId);
        db.prepare('DELETE FROM workout_sessions WHERE workout_id = ? AND owner_id = ?').run(w.id, ownerId);
        db.prepare('DELETE FROM workouts WHERE id = ? AND owner_id = ?').run(w.id, ownerId);
      });

      return true;
    }

    function activateWorkout(id) {
      const w = findWorkout(id);
      if (!w) notFound('Treino não encontrado.');

      const timestamp = nowIso();
      tx(() => {
        // Um treino ativo por aluno: arquiva os demais ativos do mesmo aluno.
        db.prepare(
          "UPDATE workouts SET status = 'arquivado', updated_at = ? " +
          "WHERE owner_id = ? AND student_id = ? AND id != ? AND status = 'ativo'"
        ).run(timestamp, ownerId, w.student_id, w.id);
        db.prepare("UPDATE workouts SET status = 'ativo', updated_at = ? WHERE id = ? AND owner_id = ?")
          .run(timestamp, w.id, ownerId);
      });

      return mapWorkout(findWorkout(w.id));
    }

    function archiveWorkout(id) {
      const w = findWorkout(id);
      if (!w) notFound('Treino não encontrado.');
      db.prepare("UPDATE workouts SET status = 'arquivado', updated_at = ? WHERE id = ? AND owner_id = ?")
        .run(nowIso(), w.id, ownerId);
      return mapWorkout(findWorkout(w.id));
    }

    /* ---------- Sessões ---------- */

    function createSession(data = {}) {
      const w = findWorkout(data.workout_id);
      if (!w) notFound('Treino não encontrado.');

      const name = clean(data.name) || nextSessionName(w.id);
      if (name.length > 80) fail('Nome da sessão é muito longo (máx. 80).');

      const order = db.prepare(
        'SELECT COALESCE(MAX(order_index), 0) + 1 AS n FROM workout_sessions WHERE workout_id = ? AND owner_id = ?'
      ).get(w.id, ownerId).n;

      const id = nextId('sessionsSeq');
      db.prepare(
        'INSERT INTO workout_sessions (id, owner_id, workout_id, name, notes, order_index) ' +
        'VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, ownerId, w.id, name, clean(data.notes), order);
      touchWorkout(w.id);

      return { ...mapSession(findSession(id)), exercises: [] };
    }

    function updateSession(id, data = {}) {
      const s = findSession(id);
      if (!s) notFound('Sessão não encontrada.');

      let name = s.name;
      if (data.name !== undefined) {
        name = clean(data.name);
        if (!name) fail('Nome da sessão é obrigatório.');
        if (name.length > 80) fail('Nome da sessão é muito longo (máx. 80).');
      }
      const notes = data.notes !== undefined ? clean(data.notes) : s.notes;

      db.prepare('UPDATE workout_sessions SET name = ?, notes = ? WHERE id = ? AND owner_id = ?')
        .run(name, notes, s.id, ownerId);
      touchWorkout(s.workout_id);
      return mapSession(findSession(s.id));
    }

    function deleteSession(id) {
      const s = findSession(id);
      if (!s) notFound('Sessão não encontrada.');

      tx(() => {
        db.prepare('DELETE FROM exercises WHERE session_id = ? AND owner_id = ?').run(s.id, ownerId);
        db.prepare('DELETE FROM workout_sessions WHERE id = ? AND owner_id = ?').run(s.id, ownerId);
      });
      touchWorkout(s.workout_id);
      return true;
    }

    function reorderSessions(workoutId, orderedIds) {
      const w = findWorkout(workoutId);
      if (!w) notFound('Treino não encontrado.');

      const ids = Array.isArray(orderedIds) ? orderedIds.map(Number) : [];
      const sessions = sessionsOf(w.id);
      if (ids.length !== sessions.length || sessions.some((s) => !ids.includes(s.id))) {
        fail('Lista de sessões inválida para reordenação.');
      }

      tx(() => {
        const stmt = db.prepare('UPDATE workout_sessions SET order_index = ? WHERE id = ? AND owner_id = ?');
        ids.forEach((id, idx) => {
          const session = sessions.find((s) => s.id === id);
          stmt.run(idx + 1, session.id, ownerId);
        });
        touchWorkout(w.id);
      });

      return sessionsOf(w.id);
    }

    /* ---------- Exercícios ---------- */

    function createExercise(data = {}) {
      const s = findSession(data.session_id);
      if (!s) notFound('Sessão não encontrada.');

      const fields = normalizeExercise(data || {});
      const order = db.prepare(
        'SELECT COALESCE(MAX(order_index), 0) + 1 AS n FROM exercises WHERE session_id = ? AND owner_id = ?'
      ).get(s.id, ownerId).n;

      const id = nextId('exercisesSeq');
      db.prepare(
        'INSERT INTO exercises (id, owner_id, session_id, name, sets, reps, load, notes, order_index) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, ownerId, s.id, fields.name, fields.sets, fields.reps, fields.load, fields.notes, order);
      touchWorkout(s.workout_id);

      return mapExercise(findExercise(id));
    }

    function updateExercise(id, data = {}) {
      const e = findExercise(id);
      if (!e) notFound('Exercício não encontrado.');

      const fields = normalizeExercise(data || {}, e);
      db.prepare(
        'UPDATE exercises SET name = ?, sets = ?, reps = ?, load = ?, notes = ? WHERE id = ? AND owner_id = ?'
      ).run(fields.name, fields.sets, fields.reps, fields.load, fields.notes, e.id, ownerId);

      const s = findSession(e.session_id);
      if (s) touchWorkout(s.workout_id);
      return mapExercise(findExercise(e.id));
    }

    function deleteExercise(id) {
      const e = findExercise(id);
      if (!e) notFound('Exercício não encontrado.');

      db.prepare('DELETE FROM exercises WHERE id = ? AND owner_id = ?').run(e.id, ownerId);
      const s = findSession(e.session_id);
      if (s) touchWorkout(s.workout_id);
      return true;
    }

    function reorderExercises(sessionId, orderedIds) {
      const s = findSession(sessionId);
      if (!s) notFound('Sessão não encontrada.');

      const ids = Array.isArray(orderedIds) ? orderedIds.map(Number) : [];
      const exercises = exercisesOf(s.id);
      if (ids.length !== exercises.length || exercises.some((e) => !ids.includes(e.id))) {
        fail('Lista de exercícios inválida para reordenação.');
      }

      tx(() => {
        const stmt = db.prepare('UPDATE exercises SET order_index = ? WHERE id = ? AND owner_id = ?');
        ids.forEach((id, idx) => {
          const exercise = exercises.find((e) => e.id === id);
          stmt.run(idx + 1, exercise.id, ownerId);
        });
        touchWorkout(s.workout_id);
      });

      return exercisesOf(s.id);
    }

    /* ---------- Execuções e feedback ---------- */

    function getActiveWorkout(studentId) {
      const sid = Number(studentId);
      if (!Number.isInteger(sid) || sid <= 0) return null;
      const workout = db.prepare(
        "SELECT * FROM workouts WHERE owner_id = ? AND student_id = ? AND status = 'ativo' ORDER BY id ASC LIMIT 1"
      ).get(ownerId, sid);
      return workout ? workoutTree(workout) : null;
    }

    function getExecutionLogs(filters = {}) {
      const f = typeof filters === 'number' ? { workout_id: filters } : (filters || {});
      const sid = f.student_id != null && f.student_id !== '' ? Number(f.student_id) : null;
      const wid = f.workout_id != null && f.workout_id !== '' ? Number(f.workout_id) : null;
      if ((sid != null && !Number.isFinite(sid)) || (wid != null && !Number.isFinite(wid))) return [];

      let sql = 'SELECT * FROM execution_logs WHERE owner_id = ?';
      const params = [ownerId];
      if (sid != null) { sql += ' AND student_id = ?'; params.push(sid); }
      if (wid != null) { sql += ' AND workout_id = ?'; params.push(wid); }

      return db.prepare(sql).all(...params)
        .sort((a, b) => (new Date(b.performed_at) - new Date(a.performed_at)) || b.id - a.id)
        .map(enrichExecution);
    }

    function submitExecution(data = {}) {
      const workout = findWorkout(data.workout_id);
      if (!workout) notFound('Treino não encontrado.');
      if (workout.status !== 'ativo') fail('Só é possível registrar o treino ativo.');

      const student = findStudent(workout.student_id);
      if (!student) notFound('Aluno não encontrado.');
      if (student.status !== 'ativo') {
        fail('A área do aluno está indisponível (aluno inativo).');
      }

      const session = findSession(data.session_id);
      if (!session || session.workout_id !== workout.id) {
        fail('Sessão não encontrada neste treino.');
      }

      const sessionExercises = exercisesOf(session.id);
      if (sessionExercises.length === 0) {
        fail('Esta sessão ainda não tem exercícios.');
      }

      const items = Array.isArray(data.exercises) ? data.exercises : [];
      const seen = new Set();
      const exercises = [];

      for (const item of items) {
        const exerciseId = Number(item?.exercise_id);
        const exercise = sessionExercises.find((e) => e.id === exerciseId);
        if (!exercise) fail('Exercício não pertence a esta sessão.');
        if (seen.has(exerciseId)) fail('Exercício repetido no registro.');
        seen.add(exerciseId);

        const setsDone = Number(item?.sets_done);
        if (!Number.isInteger(setsDone) || setsDone < 0 || setsDone > 20) {
          fail('Séries feitas deve ser um número inteiro entre 0 e 20.');
        }

        const loadUsed = clean(item?.load_used);
        if (loadUsed && loadUsed.length > 40) {
          fail('Carga usada é muito longa (máx. 40).');
        }

        if (setsDone === 0) continue; // não fez nenhuma série: fica fora do log

        exercises.push({
          exercise_id: exercise.id,
          exercise_name: exercise.name, // snapshot: renomear/excluir depois não quebra o histórico
          sets_done: setsDone,
          load_used: loadUsed
        });
      }

      if (exercises.length === 0) {
        fail('Marque pelo menos uma série feita para registrar o treino.');
      }

      const logId = tx(() => {
        const id = nextId('executionsSeq');
        insertExecutionRows(
          {
            id,
            student_id: workout.student_id,
            workout_id: workout.id,
            session_id: session.id,
            performed_at: nowIso()
          },
          exercises
        );

        // Derivado de execuções reais: o aluno treinou hoje.
        db.prepare('UPDATE students SET last_workout_days_ago = 0 WHERE id = ? AND owner_id = ?')
          .run(student.id, ownerId);
        return id;
      });

      return enrichExecution(findExecution(logId));
    }

    function getFeedback(executionLogId) {
      const log = findExecution(executionLogId);
      if (!log) return [];
      return feedbackOf(log.id);
    }

    function addFeedback(data = {}) {
      const log = findExecution(data.execution_log_id);
      if (!log) notFound('Registro de treino não encontrado.');

      // Aceita 'admin' (atual) e 'personal' (legado) para gravar como 'admin'.
      const rawRole = data.author_role ?? 'aluno';
      const authorRole = rawRole === 'personal' ? 'admin' : rawRole;
      if (authorRole !== 'aluno' && authorRole !== 'admin') {
        fail('Autor do comentário inválido.');
      }

      const message = clean(data.message);
      if (!message) fail('Escreva um comentário antes de enviar.');
      if (message.length > 1000) fail('Comentário é muito longo (máx. 1000).');

      const id = nextId('feedbackSeq');
      db.prepare(
        'INSERT INTO feedback (id, owner_id, execution_log_id, author_role, message, created_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, ownerId, log.id, authorRole, message, nowIso());

      const row = db.prepare('SELECT * FROM feedback WHERE id = ? AND owner_id = ?').get(id, ownerId);
      return mapFeedback(row);
    }

    function getFeedbackThreads() {
      return db.prepare('SELECT * FROM execution_logs WHERE owner_id = ?').all(ownerId)
        .map(enrichExecution)
        .filter((log) => log.feedback.length > 0)
        .sort(
          (a, b) =>
            (new Date(b.last_activity_at) - new Date(a.last_activity_at)) || b.id - a.id
        );
    }

    return {
      // Alunos
      getStudents,
      getStudent,
      createStudent,
      updateStudent,
      archiveStudent,
      reactivateStudent,
      rotateStudentToken,
      setStudentAccess,
      removeStudentAccess,
      // Anamnese, treino gerado e ajustes do aluno
      saveStudentOnboarding,
      applyGeneratedWorkout,
      getExerciseAlternatives,
      replaceStudentExercise,
      updateStudentExercise,
      deleteStudentExercise,
      addStudentExercise,
      // Dashboard
      getDashboardSummary,
      // Perfil
      getProfile,
      updateProfile,
      // Backup
      exportBackup,
      importBackup,
      resetDemoData,
      // Treinos
      getWorkouts,
      getWorkout,
      createWorkout,
      updateWorkout,
      duplicateWorkout,
      deleteWorkout,
      activateWorkout,
      archiveWorkout,
      // Sessões
      createSession,
      updateSession,
      deleteSession,
      reorderSessions,
      // Exercícios
      createExercise,
      updateExercise,
      deleteExercise,
      reorderExercises,
      // Execuções / feedback
      getActiveWorkout,
      getExecutionLogs,
      submitExecution,
      getFeedback,
      addFeedback,
      getFeedbackThreads
    };
  };

  /* ---------- Cache de escopos por dono ---------- */

  const scopes = new Map();
  function forOwner(ownerId) {
    const id = Number(ownerId);
    if (!Number.isInteger(id) || id <= 0) throw new StoreError('Usuário inválido.', 400);
    if (!scopes.has(id)) scopes.set(id, createOwnerScope(id));
    return scopes.get(id);
  }

  // Banco novo (sem nenhuma conta): cria a conta legada de demonstração
  // sem senha + dados de exemplo. O primeiro cadastro assume essa conta
  // (veja createUser) e mantém os dados; a senha só existe após isso.
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) {
    db.prepare(
      'INSERT INTO users (id, email, name, cref, password_hash, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
    ).run(DEMO_USER.id, DEMO_USER.email, DEMO_USER.name, DEMO_USER.cref ?? null, DEMO_USER.created_at);
    forOwner(DEMO_USER.id).resetDemoData();
  }

  /* ============================================================
     CONTAS E SESSÕES
     ============================================================ */

  function countRegisteredUsers() {
    return db.prepare('SELECT COUNT(*) AS n FROM users WHERE password_hash IS NOT NULL').get().n;
  }

  function findLegacyUser() {
    return db.prepare(
      'SELECT * FROM users WHERE password_hash IS NULL ORDER BY id ASC LIMIT 1'
    ).get() || null;
  }

  // Estado para a tela de login decidir entre entrar, criar conta ou
  // assumir a conta antiga (banco da fase sem login).
  function getAuthStatus() {
    const registered = countRegisteredUsers();
    const legacy = registered === 0 ? findLegacyUser() : null;
    return {
      has_users: registered > 0,
      can_claim: Boolean(legacy),
      legacy_email: legacy ? legacy.email : null,
      legacy_name: legacy ? legacy.name : null
    };
  }

  function validateAccount(data = {}) {
    const name = clean(data.name);
    if (!name) fail('Nome é obrigatório.');
    if (name.length > 60) fail('Nome muito longo (máx. 60).');

    const email = clean(data.email);
    if (!email) fail('E-mail é obrigatório.');
    const normalizedEmail = email.toLowerCase();
    if (normalizedEmail.length > 150) fail('E-mail muito longo (máx. 150).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) fail('Informe um e-mail válido.');

    const password = data.password == null ? '' : String(data.password);
    if (password.length < 8) fail('A senha deve ter pelo menos 8 caracteres.');
    if (password.length > 200) fail('Senha muito longa (máx. 200).');

    return { name, email: normalizedEmail, password };
  }

  // Cria uma conta com senha. No primeiro cadastro de um banco que ainda
  // tem a conta legada (fase sem login / banco de demonstração), a conta
  // legada é assumida: nome/e-mail/senha passam a ser os do cadastro e
  // todos os dados existentes continuam com o mesmo dono.
  function createUser(data = {}) {
    const { name, email, password } = validateAccount(data);
    return tx(() => {
      const legacy = countRegisteredUsers() === 0 ? findLegacyUser() : null;
      const emailOwner = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (legacy) {
        if (emailOwner && emailOwner.id !== legacy.id) {
          fail('Este e-mail já está cadastrado. Use outro e-mail.', 409);
        }
        db.prepare('UPDATE users SET name = ?, email = ?, password_hash = ? WHERE id = ?')
          .run(name, email, hashPassword(password), legacy.id);
        return mapUser(db.prepare('SELECT * FROM users WHERE id = ?').get(legacy.id));
      }

      if (emailOwner) {
        fail('Este e-mail já está cadastrado. Faça login ou use outro e-mail.', 409);
      }
      const id = db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM users').get().n;
      db.prepare(
        'INSERT INTO users (id, email, name, cref, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, email, name, null, hashPassword(password), nowIso());
      return mapUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
    });
  }

  function authenticate(email, password) {
    const cleanEmail = normalizeEmail(email);
    const pass = password == null ? '' : String(password);
    const row = cleanEmail
      ? db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail)
      : null;

    if (!row || !row.password_hash) {
      verifyPassword(pass, DUMMY_PASSWORD_HASH); // iguala o custo do caminho de erro
      fail('E-mail ou senha inválidos.', 401);
    }
    if (!verifyPassword(pass, row.password_hash)) {
      fail('E-mail ou senha inválidos.', 401);
    }
    return mapUser(row);
  }

  function createSession(userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const created = nowIso();
    const expires = new Date(now().getTime() + SESSION_TTL_MS).toISOString();
    tx(() => {
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(created);
      db.prepare(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
      ).run(tokenHash, Number(userId), created, expires);
    });
    return { token, expiresAt: expires, maxAgeMs: SESSION_TTL_MS };
  }

  function getUserBySession(token) {
    if (typeof token !== 'string' || token.length < 20) return null;
    const row = db.prepare(
      'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id ' +
      'WHERE s.token_hash = ? AND s.expires_at > ?'
    ).get(hashToken(token), nowIso());
    return mapUser(row);
  }

  function deleteSession(token) {
    if (typeof token !== 'string' || !token) return false;
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
    return true;
  }

  /* ============================================================
     ÁREA DO ALUNO (conta própria OU link individual por token)
     ============================================================ */

  // Autocadastro do aluno: cria a conta já com sessão (o chamador abre a sessão).
  // O aluno entra no espaço do admin principal (menor id de users, normalmente 1).
  function registerStudent(data = {}) {
    const name = clean(data.name);
    if (!name) fail('Nome é obrigatório.');
    if (name.length > 60) fail('Nome muito longo (máx. 60).');

    const login = validateStudentLogin(data.login);
    const password = data.password == null ? '' : String(data.password);
    if (password.length < 6) fail('A senha deve ter pelo menos 6 caracteres.');
    if (password.length > 100) fail('Senha muito longa (máx. 100).');
    if ((data.confirm != null || data.confirmPassword != null) &&
        String(data.confirm ?? data.confirmPassword) !== password) {
      fail('As senhas não conferem.');
    }

    const email = clean(data.email);
    if (email && email.length > 150) fail('E-mail muito longo (máx. 150).');

    return tx(() => {
      const taken = db.prepare('SELECT id FROM students WHERE login = ?').get(login);
      if (taken) fail('Este login já está em uso. Escolha outro.', 409);

      const ownerId = db.prepare('SELECT COALESCE(MIN(id), 1) AS id FROM users').get().id;
      const id = nextId('studentsSeq');
      db.prepare(
        'INSERT INTO students (id, owner_id, name, email, status, last_workout_days_ago, access_token, login, password_hash) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, ownerId, name, email, 'ativo', null, generateAccessToken(), login, hashPassword(password));

      const row = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
      return { id: row.id, ...publicStudent(row) };
    });
  }

  // Autentica o aluno com o login e a senha criados no autocadastro.
  function studentAuthenticate(login, password) {
    const cleanLogin = normalizeStudentLogin(login);
    const pass = password == null ? '' : String(password);
    const row = cleanLogin
      ? db.prepare('SELECT * FROM students WHERE login = ?').get(cleanLogin)
      : null;

    if (!row || !row.password_hash) {
      verifyPassword(pass, DUMMY_PASSWORD_HASH); // iguala o custo do caminho de erro
      fail('Usuário ou senha inválidos.', 401);
    }
    if (!verifyPassword(pass, row.password_hash)) {
      fail('Usuário ou senha inválidos.', 401);
    }
    return { id: row.id, ...publicStudent(row) };
  }

    // Sessão do aluno: cookie próprio, separado da sessão do admin.
  function createStudentSession(studentId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const created = nowIso();
    const expires = new Date(now().getTime() + SESSION_TTL_MS).toISOString();
    tx(() => {
      db.prepare('DELETE FROM student_sessions WHERE expires_at <= ?').run(created);
      db.prepare(
        'INSERT INTO student_sessions (token_hash, student_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
      ).run(tokenHash, Number(studentId), created, expires);
    });
    return { token, expiresAt: expires, maxAgeMs: SESSION_TTL_MS };
  }

  function deleteStudentSession(token) {
    if (typeof token !== 'string' || !token) return false;
    db.prepare('DELETE FROM student_sessions WHERE token_hash = ?').run(hashToken(token));
    return true;
  }

  // Aluno logado pela sessão (sem id interno nem dados do dono).
  function getStudentBySession(token) {
    const row = studentBySession(token);
    return row ? publicStudent(row) : null;
  }

  function studentByToken(token) {
    if (typeof token !== 'string' || token.length < 16 || token.length > 200) return null;
    return db.prepare('SELECT * FROM students WHERE access_token = ?').get(token) || null;
  }

  // Remove campos internos (dono) da resposta pública, em qualquer nível.
  function stripOwner(value) {
    if (Array.isArray(value)) return value.map(stripOwner);
    if (!value || typeof value !== 'object') return value;
    const out = {};
    for (const [key, child] of Object.entries(value)) {
      if (key === 'owner_id') continue;
      out[key] = stripOwner(child);
    }
    return out;
  }

  // Monta a área do aluno (anamnese + treino ativo + histórico). Aluno inativo
  // recebe apenas nome/objetivo/status (sem treino nem histórico).
  function studentAreaForRow(student) {
    const active = student.status === 'ativo';
    const scope = forOwner(student.owner_id);
    return stripOwner({
      student: {
        name: student.name,
        goal: student.goal,
        status: student.status,
        onboarding: parseOnboarding(student.onboarding),
        onboarding_completed: Boolean(student.onboarding_completed_at)
      },
      active_workout: active ? scope.getActiveWorkout(student.id) : null,
      executions: active ? scope.getExecutionLogs({ student_id: student.id }) : []
    });
  }

  function getStudentArea(token) {
    const student = studentByToken(token);
    return student ? studentAreaForRow(student) : null;
  }

  function getStudentAreaBySession(token) {
    const student = studentBySession(token);
    return student ? studentAreaForRow(student) : null;
  }

  // Contexto mínimo para a API orquestrar anamnese/geração/ajustes sem expor
  // dados internos do aluno ao cliente (owner_id nunca sai daqui).
  const toCtx = (row) => (row ? { id: row.id, ownerId: row.owner_id, status: row.status } : null);

  function resolveStudentBySession(token) {
    return toCtx(studentBySession(token));
  }

  function resolveStudentByLink(token) {
    return toCtx(studentByToken(token));
  }

  function submitExecutionForRow(student, data = {}) {
    if (student.status !== 'ativo') {
      fail('A área do aluno está indisponível (aluno inativo).');
    }

    const scope = forOwner(student.owner_id);
    const active = scope.getActiveWorkout(student.id);
    if (!active) fail('Nenhum treino ativo no momento.');

    // O treino vem do vínculo do aluno com a conta admin; o cliente não escolhe.
    return stripOwner(scope.submitExecution({
      workout_id: active.id,
      session_id: data.session_id,
      exercises: data.exercises
    }));
  }

  function addFeedbackForRow(student, data = {}) {
    if (student.status !== 'ativo') {
      fail('A área do aluno está indisponível (aluno inativo).');
    }

    const logId = Number(data.execution_log_id);
    const log = Number.isFinite(logId)
      ? db.prepare(
        'SELECT id FROM execution_logs WHERE id = ? AND owner_id = ? AND student_id = ?'
      ).get(logId, student.owner_id, student.id)
      : null;
    if (!log) notFound('Registro de treino não encontrado.');

    // O papel é sempre do aluno; nunca vem do corpo da requisição.
    return stripOwner(forOwner(student.owner_id).addFeedback({
      execution_log_id: log.id,
      author_role: 'aluno',
      message: data.message
    }));
  }

  function submitExecutionByToken(token, data = {}) {
    const student = studentByToken(token);
    if (!student) notFound(LINK_INVALID_MESSAGE);
    return submitExecutionForRow(student, data);
  }

  function addFeedbackByToken(token, data = {}) {
    const student = studentByToken(token);
    if (!student) notFound(LINK_INVALID_MESSAGE);
    return addFeedbackForRow(student, data);
  }

  function submitExecutionBySession(token, data = {}) {
    const student = studentBySession(token);
    if (!student) fail('Entre para continuar.', 401);
    return submitExecutionForRow(student, data);
  }

  function addFeedbackBySession(token, data = {}) {
    const student = studentBySession(token);
    if (!student) fail('Entre para continuar.', 401);
    return addFeedbackForRow(student, data);
  }

  return {
    // Contas/sessões do admin
    getAuthStatus,
    createUser,
    authenticate,
    createSession,
    getUserBySession,
    deleteSession,
    // Escopo autenticado do admin
    forOwner,
    // Login/sessão do aluno
    registerStudent,
    studentAuthenticate,
    createStudentSession,
    deleteStudentSession,
    getStudentBySession,
    resolveStudentBySession,
    resolveStudentByLink,
    // Área do aluno (por sessão ou por link individual)
    getStudentArea,
    getStudentAreaBySession,
    submitExecutionByToken,
    addFeedbackByToken,
    submitExecutionBySession,
    addFeedbackBySession,
    // Infra
    close: () => db.close()
  };
}

module.exports = { createStore, StoreError, DEFAULT_DB_FILE, SESSION_TTL_MS, DEMO_USER };
