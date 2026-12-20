// ============================================================
// mock-api.js — Camada de dados mockada
// ------------------------------------------------------------
// Contrato de funções espelha o modelo de dados oficial. Quando
// o back-end entrar (SQLite + Express + sessão), ESTE arquivo
// será substituído por chamadas fetch reais — as telas não
// devem mudar. Toda função é async para já treinar a UI com
// estados de loading.
//
// Estado: em memória + sessionStorage. As alterações sobrevivem à
// navegação entre páginas na mesma aba (ex.: /workouts ↔ /workouts/:id);
// fechar a aba reseta. Quando a API real entrar, todo este arquivo sai.
//
// Regras de negócio aplicadas aqui:
//  - toda query/escrita filtra por owner_id (isolamento por dono);
//  - treino nasce como "rascunho" (salvo status explícito "ativo");
//  - duplicar treino copia sessões + exercícios como "rascunho"
//    e adiciona o sufixo " (cópia)" ao nome;
//  - ativar treino arquiva automaticamente os outros treinos
//    ativos do mesmo aluno (um treino ativo por aluno).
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

// Perfil editável em Configurações (nome exibido no topo do app).
const DEFAULT_PROFILE = { name: MOCK_USER.name, email: MOCK_USER.email };
let _profile = { ...DEFAULT_PROFILE };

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

/* ---------- Store de treinos (em memória) ---------- */
// Modelo: workouts 1—N workout_sessions 1—N exercises.

let _workoutsSeq = 1;
let _sessionsSeq = 1;
let _exercisesSeq = 1;
const _workouts = [];
const _workoutSessions = [];
const _exercises = [];

/* ---------- Store de execuções e feedback (Fase 4) ---------- */
// execution_logs 1—N feedback (thread aluno ⇄ personal).
let _executionsSeq = 1;
let _feedbackSeq = 1;
const _executions = [];
const _feedback = [];

// student_id referencia o id gerado pelos SEED_STUDENTS acima
// (1 Ana, 2 Bruno, 3 Carla). Diego (4) fica sem treino de propósito
// para testar o estado vazio da tela.
const SEED_WORKOUTS = [
  {
    student_id: 1,
    name: 'Hipertrofia — Fase 1',
    goal: 'Hipertrofia',
    notes: 'Foco em progressão de carga nas últimas séries.',
    status: 'ativo',
    created_at: '2026-11-02T09:00:00Z',
    updated_at: '2026-12-10T18:30:00Z',
    sessions: [
      {
        name: 'Treino A',
        notes: 'Peito e tríceps',
        exercises: [
          { name: 'Supino reto com halteres', sets: 4, reps: '8–12', load: '24 kg',
            notes: 'Aumentar 2 kg quando fechar 12 reps nas 4 séries.' },
          { name: 'Supino inclinado na máquina', sets: 3, reps: '10–12', load: '40 kg', notes: null },
          { name: 'Crucifixo na polia', sets: 3, reps: '12–15', load: '15 kg', notes: null },
          { name: 'Tríceps na corda', sets: 4, reps: '10–12', load: '30 kg', notes: null }
        ]
      },
      {
        name: 'Treino B',
        notes: 'Costas e bíceps',
        exercises: [
          { name: 'Puxada frontal na polia', sets: 4, reps: '8–12', load: '45 kg', notes: null },
          { name: 'Remada curvada com barra', sets: 3, reps: '8–10', load: '50 kg',
            notes: 'Manter coluna neutra durante todo o movimento.' },
          { name: 'Rosca direta com halteres', sets: 3, reps: '10–12', load: '14 kg', notes: null },
          { name: 'Rosca martelo', sets: 3, reps: '12', load: '12 kg', notes: null }
        ]
      }
    ]
  },
  {
    student_id: 1,
    name: 'Adaptação — 4 semanas',
    goal: 'Adaptação',
    notes: 'Primeiro ciclo da aluna.',
    status: 'arquivado',
    created_at: '2026-09-01T09:00:00Z',
    updated_at: '2026-10-01T09:00:00Z',
    sessions: [
      {
        name: 'Treino A',
        notes: 'Full body leve',
        exercises: [
          { name: 'Agachamento livre', sets: 3, reps: '10', load: '20 kg',
            notes: 'Aprendendo o padrão do movimento.' },
          { name: 'Puxada assistida', sets: 3, reps: '10–12', load: '30 kg', notes: null },
          { name: 'Flexão de braço na parede', sets: 3, reps: '12–15', load: 'Peso corporal', notes: null }
        ]
      }
    ]
  },
  {
    student_id: 2,
    name: 'Circuito metabólico',
    goal: 'Emagrecimento',
    notes: 'Baixo impacto e sem apneia por causa da hipertensão leve.',
    status: 'ativo',
    created_at: '2026-11-20T10:00:00Z',
    updated_at: '2026-12-12T17:00:00Z',
    sessions: [
      {
        name: 'Treino A',
        notes: 'Circuito full body',
        exercises: [
          { name: 'Agachamento na cadeira', sets: 3, reps: '12–15', load: 'Peso corporal',
            notes: 'Sem prender a respiração.' },
          { name: 'Remada baixa na polia', sets: 3, reps: '12', load: '25 kg', notes: null },
          { name: 'Elevação pélvica no solo', sets: 3, reps: '15', load: 'Peso corporal', notes: null },
          { name: 'Desenvolvimento com halteres leves', sets: 3, reps: '10–12', load: '4 kg', notes: null }
        ]
      },
      {
        name: 'Treino B',
        notes: 'Cardio e core',
        exercises: [
          { name: 'Caminhada inclinada na esteira', sets: 1, reps: '15 min', load: 'Inclinação 5%',
            notes: 'Manter respiração conversável.' },
          { name: 'Prancha lateral', sets: 3, reps: '20 s cada lado', load: 'Peso corporal', notes: null },
          { name: 'Abdominal dead bug', sets: 3, reps: '10 cada lado', load: 'Peso corporal', notes: null }
        ]
      }
    ]
  },
  {
    student_id: 3,
    name: 'Resistência muscular',
    goal: 'Resistência muscular',
    notes: null,
    status: 'ativo',
    created_at: '2026-12-01T08:30:00Z',
    updated_at: '2026-12-15T19:00:00Z',
    sessions: [
      {
        name: 'Treino A',
        notes: 'Inferiores',
        exercises: [
          { name: 'Agachamento búlgaro', sets: 3, reps: '10–12', load: '8 kg', notes: null },
          { name: 'Leg press 45°', sets: 4, reps: '12–15', load: '80 kg', notes: null },
          { name: 'Cadeira extensora', sets: 3, reps: '15', load: '25 kg', notes: null },
          { name: 'Panturrilha em pé', sets: 4, reps: '15–20', load: '50 kg', notes: null }
        ]
      },
      {
        name: 'Treino B',
        notes: 'Superiores',
        exercises: [
          { name: 'Puxada frontal na polia', sets: 3, reps: '12', load: '30 kg', notes: null },
          { name: 'Supino inclinado com halteres', sets: 3, reps: '10–12', load: '12 kg', notes: null },
          { name: 'Elevação lateral', sets: 3, reps: '12–15', load: '6 kg', notes: null },
          { name: 'Tríceps francês unilateral', sets: 3, reps: '12 cada lado', load: '6 kg', notes: null }
        ]
      }
    ]
  },
  {
    student_id: 3,
    name: 'Periodização 2 — base',
    goal: 'Resistência muscular',
    notes: 'Rascunho para o próximo ciclo.',
    status: 'rascunho',
    created_at: '2026-12-16T14:00:00Z',
    updated_at: '2026-12-16T14:00:00Z',
    sessions: [
      {
        name: 'Treino A',
        notes: 'A definir',
        exercises: [
          { name: 'Agachamento búlgaro', sets: 3, reps: '12', load: '8 kg', notes: null },
          { name: 'Puxada frontal na polia', sets: 3, reps: '12', load: '30 kg', notes: null }
        ]
      }
    ]
  }
];

function _seedWorkouts() {
  _workouts.length = 0;
  _workoutSessions.length = 0;
  _exercises.length = 0;
  _workoutsSeq = 1;
  _sessionsSeq = 1;
  _exercisesSeq = 1;

  for (const w of SEED_WORKOUTS) {
    const workout = {
      id: _workoutsSeq++,
      owner_id: MOCK_USER.id,
      student_id: w.student_id,
      name: w.name,
      goal: w.goal ?? null,
      notes: w.notes ?? null,
      status: w.status || 'rascunho',
      created_at: w.created_at,
      updated_at: w.updated_at
    };
    _workouts.push(workout);

    (w.sessions || []).forEach((s, sIdx) => {
      const session = {
        id: _sessionsSeq++,
        owner_id: MOCK_USER.id,
        workout_id: workout.id,
        name: s.name,
        notes: s.notes ?? null,
        order_index: sIdx + 1
      };
      _workoutSessions.push(session);

      (s.exercises || []).forEach((ex, eIdx) => {
        _exercises.push({
          id: _exercisesSeq++,
          owner_id: MOCK_USER.id,
          session_id: session.id,
          name: ex.name,
          sets: ex.sets,
          reps: ex.reps,
          load: ex.load ?? null,
          notes: ex.notes ?? null,
          order_index: eIdx + 1
        });
      });
    });
  }
}
_seedWorkouts();

/* ---------- Seed de execuções + feedback (Fase 4) ---------- */
// Referencia treino/sessão/exercício por nome porque os ids são
// gerados em _seedWorkouts(); se um nome sumir do seed, é ignorado.

const SEED_EXECUTIONS = [
  {
    student_id: 1,
    workout_name: 'Hipertrofia — Fase 1',
    session_name: 'Treino A',
    performed_at: '2026-12-17T07:30:00',
    exercises: [
      { name: 'Supino reto com halteres', sets_done: 4, load_used: '26 kg' },
      { name: 'Supino inclinado na máquina', sets_done: 3, load_used: '40 kg' },
      { name: 'Crucifixo na polia', sets_done: 3, load_used: '15 kg' },
      { name: 'Tríceps na corda', sets_done: 4, load_used: '30 kg' }
    ],
    feedback: [
      { role: 'aluno', message: 'Consegui subir 2 kg no supino reto hoje! O resto foi tranquilo.', created_at: '2026-12-17T07:55:00' },
      { role: 'personal', message: 'Excelente, Ana! Mantém essa carga na próxima e me conta se a execução continuar limpa.', created_at: '2026-12-17T09:10:00' }
    ]
  },
  {
    student_id: 2,
    workout_name: 'Circuito metabólico',
    session_name: 'Treino A',
    performed_at: '2026-12-18T06:10:00',
    exercises: [
      { name: 'Agachamento na cadeira', sets_done: 3, load_used: 'Peso corporal' },
      { name: 'Remada baixa na polia', sets_done: 3, load_used: '25 kg' },
      { name: 'Elevação pélvica no solo', sets_done: 2, load_used: 'Peso corporal' }
    ],
    feedback: [
      { role: 'aluno', message: 'Senti um pouco de cansaço no final, mas sem falta de ar. Posso aumentar a carga na próxima?', created_at: '2026-12-18T06:40:00' }
    ]
  },
  {
    student_id: 3,
    workout_name: 'Resistência muscular',
    session_name: 'Treino A',
    performed_at: '2026-12-16T19:00:00',
    exercises: [
      { name: 'Agachamento búlgaro', sets_done: 3, load_used: '8 kg' },
      { name: 'Leg press 45°', sets_done: 4, load_used: '90 kg' },
      { name: 'Cadeira extensora', sets_done: 3, load_used: '25 kg' },
      { name: 'Panturrilha em pé', sets_done: 4, load_used: '50 kg' }
    ],
    feedback: [
      { role: 'aluno', message: 'O leg press foi bem pesado, subi de 80 para 90 kg.', created_at: '2026-12-16T19:25:00' },
      { role: 'personal', message: 'Boa evolução, Carla! Na próxima mantenha 90 kg e foca na amplitude.', created_at: '2026-12-16T20:05:00' }
    ]
  },
  {
    student_id: 1,
    workout_name: 'Hipertrofia — Fase 1',
    session_name: 'Treino B',
    performed_at: '2026-12-08T07:15:00',
    exercises: [
      { name: 'Puxada frontal na polia', sets_done: 4, load_used: '45 kg' },
      { name: 'Remada curvada com barra', sets_done: 3, load_used: '50 kg' },
      { name: 'Rosca direta com halteres', sets_done: 3, load_used: '14 kg' },
      { name: 'Rosca martelo', sets_done: 3, load_used: '12 kg' }
    ],
    feedback: []
  }
];

function _seedExecutions() {
  _executions.length = 0;
  _feedback.length = 0;
  _executionsSeq = 1;
  _feedbackSeq = 1;

  for (const seed of SEED_EXECUTIONS) {
    const workout = _workouts.find(
      (w) => w.student_id === seed.student_id && w.name === seed.workout_name
    );
    if (!workout) continue;
    const session = _workoutSessions.find(
      (s) => s.workout_id === workout.id && s.name === seed.session_name
    );
    if (!session) continue;

    const exercises = [];
    for (const item of seed.exercises) {
      const ex = _exercises.find((e) => e.session_id === session.id && e.name === item.name);
      if (!ex) continue;
      exercises.push({
        exercise_id: ex.id,
        exercise_name: ex.name,
        sets_done: item.sets_done,
        load_used: item.load_used ?? null
      });
    }

    const log = {
      id: _executionsSeq++,
      owner_id: MOCK_USER.id,
      student_id: seed.student_id,
      workout_id: workout.id,
      session_id: session.id,
      performed_at: seed.performed_at,
      exercises
    };
    _executions.push(log);

    for (const fb of seed.feedback || []) {
      _feedback.push({
        id: _feedbackSeq++,
        owner_id: MOCK_USER.id,
        execution_log_id: log.id,
        author_role: fb.role,
        message: fb.message,
        created_at: fb.created_at
      });
    }
  }
}
_seedExecutions();

/* ---------- Persistência mockada (sessionStorage) ---------- */
// Salva os stores no pagehide (troca de página / reload) e restaura
// ao carregar. É o que permite criar um treino na lista, abrir o
// editor e voltar sem perder o que foi feito no mock.

// v2 (Fase 4): inclui execuções + feedback. Um storage v1 é ignorado
// (cai no seed atualizado) — evita misturar formato antigo.
const STORAGE_KEY = 'personalapp.mockdb.v2';

// Monta o retrato completo dos stores (formato persistido/backup).
const _snapshot = () => ({
  v: 2,
  students: _students,
  workouts: _workouts,
  workoutSessions: _workoutSessions,
  exercises: _exercises,
  executions: _executions,
  feedback: _feedback,
  profile: { ..._profile },
  studentsSeq: _studentsSeq,
  workoutsSeq: _workoutsSeq,
  sessionsSeq: _sessionsSeq,
  exercisesSeq: _exercisesSeq,
  executionsSeq: _executionsSeq,
  feedbackSeq: _feedbackSeq
});

// Validação estrutural do backup/persistência (formato v2).
const _isValidSnapshot = (db) =>
  Boolean(
    db && db.v === 2 &&
    Array.isArray(db.students) && Array.isArray(db.workouts) &&
    Array.isArray(db.workoutSessions) && Array.isArray(db.exercises) &&
    Array.isArray(db.executions) && Array.isArray(db.feedback)
  );

// Próximo id seguro: nunca fica menor que o maior id existente + 1
// (protege importações de backup sem os contadores *_Seq).
const _nextSeq = (items, current) => {
  const maxId = items.reduce((m, x) => Math.max(m, Number(x?.id) || 0), 0);
  return Math.max(Number(current) || 0, maxId + 1);
};

function _applySnapshot(db) {
  _students.length = 0;
  _students.push(...db.students);
  _studentsSeq = _nextSeq(_students, db.studentsSeq);

  _workouts.length = 0;
  _workouts.push(...db.workouts);
  _workoutsSeq = _nextSeq(_workouts, db.workoutsSeq);

  _workoutSessions.length = 0;
  _workoutSessions.push(...db.workoutSessions);
  _sessionsSeq = _nextSeq(_workoutSessions, db.sessionsSeq);

  _exercises.length = 0;
  // Backups antigos podem conter rest_seconds (descanso removido na Fase 7);
  // o campo é descartado na importação para manter o modelo limpo.
  _exercises.push(
    ...db.exercises.map((ex) => {
      if (!ex || typeof ex !== 'object') return ex;
      const { rest_seconds, ...clean } = ex;
      return clean;
    })
  );
  _exercisesSeq = _nextSeq(_exercises, db.exercisesSeq);

  _executions.length = 0;
  _executions.push(...db.executions);
  _executionsSeq = _nextSeq(_executions, db.executionsSeq);

  _feedback.length = 0;
  _feedback.push(...db.feedback);
  _feedbackSeq = _nextSeq(_feedback, db.feedbackSeq);

  const profileName = typeof db.profile?.name === 'string' ? db.profile.name.trim() : '';
  _profile = { ...DEFAULT_PROFILE, name: profileName || DEFAULT_PROFILE.name };
}

function _persist() {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(_snapshot()));
  } catch {
    // sessionStorage indisponível: segue só em memória
  }
}

function _restoreOrSeed() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const db = JSON.parse(raw);
      if (_isValidSnapshot(db)) {
        _applySnapshot(db);
        return;
      }
    }
  } catch {
    // dado corrompido ou storage bloqueado: cai no seed
  }
  _seedStudents();
  _seedWorkouts();
  _seedExecutions();
  _profile = { ...DEFAULT_PROFILE };
  _persist();
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', _persist);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') _persist();
  });
}
_restoreOrSeed();

const _now = () => new Date().toISOString();

const _findWorkout = (id) =>
  _workouts.find((w) => w.id === id && w.owner_id === MOCK_USER.id);

const _findSession = (id) =>
  _workoutSessions.find((s) => s.id === id && s.owner_id === MOCK_USER.id);

const _findExercise = (id) =>
  _exercises.find((e) => e.id === id && e.owner_id === MOCK_USER.id);

const _sessionsOf = (workoutId) =>
  _workoutSessions
    .filter((s) => s.workout_id === workoutId && s.owner_id === MOCK_USER.id)
    .sort((a, b) => a.order_index - b.order_index);

const _exercisesOf = (sessionId) =>
  _exercises
    .filter((e) => e.session_id === sessionId && e.owner_id === MOCK_USER.id)
    .sort((a, b) => a.order_index - b.order_index);

const _touchWorkout = (workoutId) => {
  const w = _findWorkout(workoutId);
  if (w) w.updated_at = _now();
};

// Execuções + feedback: helpers internos (Fase 4)
const _findExecution = (id) =>
  _executions.find((e) => e.id === id && e.owner_id === MOCK_USER.id);

const _feedbackOf = (executionLogId) =>
  _feedback
    .filter((f) => f.execution_log_id === executionLogId && f.owner_id === MOCK_USER.id)
    .sort((a, b) => (new Date(a.created_at) - new Date(b.created_at)) || a.id - b.id)
    .map(_clone);

// Enriquece um execution_log com nomes (snapshot resiliente: se o
// treino/sessão sumirem depois, o histórico do aluno continua legível)
// e com a thread de feedback ordenada + awaiting_reply derivado.
const _enrichExecution = (log) => {
  const student = _students.find((s) => s.id === log.student_id && s.owner_id === MOCK_USER.id);
  const workout = _findWorkout(log.workout_id);
  const session = _findSession(log.session_id);
  const feedback = _feedbackOf(log.id);
  const last = feedback[feedback.length - 1];

  return {
    ...log,
    exercises: (log.exercises || []).map((ex) => ({ ...ex })),
    student_name: student?.name ?? null,
    student_status: student?.status ?? null,
    student_goal: student?.goal ?? null,
    workout_name: workout?.name ?? null,
    session_name: session?.name ?? null,
    feedback,
    // Aguardando resposta = existe thread e a última mensagem é do aluno.
    awaiting_reply: feedback.length > 0 && last.author_role === 'aluno',
    last_activity_at: last ? last.created_at : log.performed_at
  };
};

// Árvore completa: treino → sessões ordenadas → exercícios ordenados.
const _workoutTree = (workout) => ({
  ...workout,
  sessions: _sessionsOf(workout.id).map((s) => ({
    ...s,
    exercises: _exercisesOf(s.id).map(_clone)
  }))
});

// Resumo para os cards da lista: mantém a chave `sessions`, porém
// leve (id, name, exercise_count) em vez da árvore completa.
const _workoutSummary = (workout) => {
  const sessions = _sessionsOf(workout.id).map((s) => ({
    id: s.id,
    name: s.name,
    exercise_count: _exercisesOf(s.id).length
  }));
  return {
    ...workout,
    session_count: sessions.length,
    exercise_count: sessions.reduce((sum, s) => sum + s.exercise_count, 0),
    sessions
  };
};

const _cleanWorkoutName = (v) => {
  const name = _clean(v);
  if (!name) throw new Error('Nome do treino é obrigatório.');
  if (name.length < 2) throw new Error('Nome do treino é muito curto.');
  if (name.length > 120) throw new Error('Nome do treino é muito longo (máx. 120).');
  return name;
};

// Valida e normaliza os campos de exercício. Em update parcial,
// `base` traz os valores atuais para os campos não enviados.
const _normalizeExercise = (data, base = {}) => {
  const pick = (key, fallback) => (data[key] !== undefined ? data[key] : fallback);

  const name = _clean(pick('name', base.name));
  if (!name) throw new Error('Nome do exercício é obrigatório.');
  if (name.length > 120) throw new Error('Nome do exercício é muito longo (máx. 120).');

  const sets = Number(pick('sets', base.sets));
  if (!Number.isInteger(sets) || sets < 1 || sets > 20) {
    throw new Error('Séries deve ser um número inteiro entre 1 e 20.');
  }

  const reps = _clean(pick('reps', base.reps));
  if (!reps) throw new Error('Repetições é obrigatório.');
  if (reps.length > 40) throw new Error('Repetições é muito longo (máx. 40).');

  const load = _clean(pick('load', base.load));
  if (load && load.length > 40) throw new Error('Carga é muito longa (máx. 40).');

  const notes = _clean(pick('notes', base.notes));
  if (notes && notes.length > 500) throw new Error('Observações é muito longa (máx. 500).');

  return { name, sets, reps, load, notes };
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

  // Comentários recentes = mensagens deixadas por alunos nos últimos 7 dias.
  const since = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recentComments = _feedback.filter(
    (f) =>
      f.owner_id === MOCK_USER.id &&
      f.author_role === 'aluno' &&
      new Date(f.created_at).getTime() >= since
  ).length;

  return {
    total_students: mine.length,
    active_students: active.length,
    students_at_risk: atRisk.length,
    recent_comments: recentComments
  };
}

/* ---------- Perfil + backup dos dados (Fase 6) ---------- */

// Perfil exibido no topo do app (nome editável em Configurações).
export async function getProfile() {
  await delay();
  return { ..._profile };
}

export async function updateProfile(data) {
  await delay();
  const name = _clean(data?.name);
  if (!name) throw new Error('Nome é obrigatório.');
  if (name.length > 60) throw new Error('Nome muito longo (máx. 60).');
  _profile = { ..._profile, name };
  _persist();
  return { ..._profile };
}

// Exporta TODOS os dados do mock num JSON versionado (para levar o
// progresso de um navegador/celular para outro enquanto é mock).
export async function exportBackup() {
  await delay();
  return {
    app: 'grimorio',
    kind: 'backup',
    version: 2,
    exported_at: _now(),
    data: JSON.parse(JSON.stringify(_snapshot()))
  };
}

// Aceita o JSON exportado acima (string ou objeto) ou um snapshot v2
// cru. Valida antes de trocar qualquer dado; se falhar, nada muda.
export async function importBackup(payload) {
  await delay();
  let doc = payload;
  if (typeof doc === 'string') {
    try {
      doc = JSON.parse(doc);
    } catch {
      throw new Error('Arquivo inválido: não é um JSON válido.');
    }
  }

  let snapshot = doc;
  if (doc && doc.app === 'grimorio') {
    if (doc.version !== 2) throw new Error('Backup de uma versão diferente do Grimório.');
    snapshot = doc.data;
  }
  if (!_isValidSnapshot(snapshot)) {
    throw new Error('Arquivo não é um backup válido do Grimório.');
  }

  const badStudent = snapshot.students.some(
    (s) => !s || typeof s !== 'object' || !Number.isFinite(Number(s.id)) || typeof s.name !== 'string'
  );
  if (badStudent) throw new Error('Backup com dados de alunos inválidos.');

  const collections = [
    ['workouts', 'treinos'],
    ['workoutSessions', 'sessões'],
    ['exercises', 'exercícios'],
    ['executions', 'registros'],
    ['feedback', 'comentários']
  ];
  for (const [key, label] of collections) {
    if (snapshot[key].some((item) => !item || typeof item !== 'object' || item.id == null)) {
      throw new Error(`Backup com ${label} inválidos.`);
    }
  }

  _applySnapshot(snapshot);
  _persist();
  return {
    students: _students.length,
    workouts: _workouts.length,
    executions: _executions.length,
    comments: _feedback.length
  };
}

// Restaura o seed de demonstração (alunos, treinos, registros e nome).
export async function resetDemoData() {
  await delay();
  __resetMockData();
  return true;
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

/* ---------- Treinos ---------- */

// Lista resumida dos treinos (opcionalmente filtrada por aluno).
// Retorna: Array<{ ...workout, session_count, exercise_count,
//   sessions: [{ id, name, exercise_count }] }>
export async function getWorkouts(studentId) {
  await delay();
  const sid = studentId != null && studentId !== '' ? Number(studentId) : null;
  return _workouts
    .filter((w) => w.owner_id === MOCK_USER.id && (sid == null || w.student_id === sid))
    .map(_workoutSummary);
}

// Árvore completa: treino → sessions[] → exercises[]. Retorna null se não existir.
export async function getWorkout(id) {
  await delay();
  const w = _findWorkout(Number(id));
  return w ? _workoutTree(w) : null;
}

// data: { student_id, name, goal?, notes?, status? }
// Regra: nasce como "rascunho" (salvo status === 'ativo', que já
// arquiva os ativos anteriores do aluno) e ganha a sessão inicial
// "Treino A" para o editor não abrir vazio. Retorna a árvore criada.
export async function createWorkout(data) {
  await delay();
  const studentId = Number(data?.student_id);
  const student = _students.find((s) => s.id === studentId && s.owner_id === MOCK_USER.id);
  if (!student) throw new Error('Aluno não encontrado.');

  const name = _cleanWorkoutName(data?.name);
  const status = data?.status === 'ativo' ? 'ativo' : 'rascunho';
  const now = _now();

  if (status === 'ativo') {
    _workouts
      .filter((w) => w.owner_id === MOCK_USER.id && w.student_id === studentId && w.status === 'ativo')
      .forEach((w) => {
        w.status = 'arquivado';
        w.updated_at = now;
      });
  }

  const workout = {
    id: _workoutsSeq++,
    owner_id: MOCK_USER.id,
    student_id: studentId,
    name,
    goal: _clean(data?.goal),
    notes: _clean(data?.notes),
    status,
    created_at: now,
    updated_at: now
  };
  _workouts.push(workout);

  _workoutSessions.push({
    id: _sessionsSeq++,
    owner_id: MOCK_USER.id,
    workout_id: workout.id,
    name: 'Treino A',
    notes: null,
    order_index: 1
  });

  return _workoutTree(workout);
}

// data: { name?, goal?, notes? } — status muda só via activate/archive.
export async function updateWorkout(id, data) {
  await delay();
  const w = _findWorkout(Number(id));
  if (!w) throw new Error('Treino não encontrado.');

  if (data?.name !== undefined) w.name = _cleanWorkoutName(data.name);
  if (data?.goal !== undefined) w.goal = _clean(data.goal);
  if (data?.notes !== undefined) w.notes = _clean(data.notes);
  w.updated_at = _now();
  return _clone(w);
}

// Duplica sessões + exercícios como RASCUNHO, com sufixo " (cópia)".
// Não mexe no treino original nem no treino ativo do aluno.
export async function duplicateWorkout(id) {
  await delay();
  const original = _findWorkout(Number(id));
  if (!original) throw new Error('Treino não encontrado.');

  const now = _now();
  const suffix = ' (cópia)';
  const baseName = original.name.slice(0, 120 - suffix.length);
  const copy = {
    id: _workoutsSeq++,
    owner_id: MOCK_USER.id,
    student_id: original.student_id,
    name: baseName + suffix,
    goal: original.goal,
    notes: original.notes,
    status: 'rascunho',
    created_at: now,
    updated_at: now
  };
  _workouts.push(copy);

  for (const s of _sessionsOf(original.id)) {
    const sessionCopy = {
      id: _sessionsSeq++,
      owner_id: MOCK_USER.id,
      workout_id: copy.id,
      name: s.name,
      notes: s.notes,
      order_index: s.order_index
    };
    _workoutSessions.push(sessionCopy);

    for (const ex of _exercisesOf(s.id)) {
      _exercises.push({
        ...ex,
        id: _exercisesSeq++,
        session_id: sessionCopy.id
      });
    }
  }

  return _workoutTree(copy);
}

// Exclui o treino e, em cascata, sessões e exercícios.
export async function deleteWorkout(id) {
  await delay();
  const w = _findWorkout(Number(id));
  if (!w) throw new Error('Treino não encontrado.');

  const sessionIds = _workoutSessions
    .filter((s) => s.workout_id === w.id)
    .map((s) => s.id);

  for (let i = _exercises.length - 1; i >= 0; i--) {
    if (sessionIds.includes(_exercises[i].session_id)) _exercises.splice(i, 1);
  }
  for (let i = _workoutSessions.length - 1; i >= 0; i--) {
    if (_workoutSessions[i].workout_id === w.id) _workoutSessions.splice(i, 1);
  }
  _workouts.splice(_workouts.indexOf(w), 1);
  return true;
}

// Ativa o treino. Regra: um treino ativo por aluno — os demais
// treinos ativos do mesmo aluno são arquivados automaticamente.
export async function activateWorkout(id) {
  await delay();
  const w = _findWorkout(Number(id));
  if (!w) throw new Error('Treino não encontrado.');

  const now = _now();
  _workouts
    .filter(
      (x) =>
        x.owner_id === MOCK_USER.id &&
        x.student_id === w.student_id &&
        x.id !== w.id &&
        x.status === 'ativo'
    )
    .forEach((x) => {
      x.status = 'arquivado';
      x.updated_at = now;
    });

  w.status = 'ativo';
  w.updated_at = now;
  return _clone(w);
}

// Arquiva (não exclui). Pode ser reativado depois via activateWorkout.
export async function archiveWorkout(id) {
  await delay();
  const w = _findWorkout(Number(id));
  if (!w) throw new Error('Treino não encontrado.');
  w.status = 'arquivado';
  w.updated_at = _now();
  return _clone(w);
}

/* ---------- Sessões (Treino A, B, C…) ---------- */

function _nextSessionName(workoutId) {
  const used = new Set(_sessionsOf(workoutId).map((s) => s.name.toLowerCase()));
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const candidate = `Treino ${ch}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `Treino ${_sessionsOf(workoutId).length + 1}`;
}

// data: { workout_id, name?, notes? } — sem nome, gera o próximo
// "Treino A/B/C…" livre. Retorna a sessão criada com exercises: [].
export async function createSession(data) {
  await delay();
  const w = _findWorkout(Number(data?.workout_id));
  if (!w) throw new Error('Treino não encontrado.');

  const name = _clean(data?.name) || _nextSessionName(w.id);
  if (name.length > 80) throw new Error('Nome da sessão é muito longo (máx. 80).');

  const order = _sessionsOf(w.id).reduce((max, s) => Math.max(max, s.order_index), 0) + 1;
  const session = {
    id: _sessionsSeq++,
    owner_id: MOCK_USER.id,
    workout_id: w.id,
    name,
    notes: _clean(data?.notes),
    order_index: order
  };
  _workoutSessions.push(session);
  _touchWorkout(w.id);
  return { ...session, exercises: [] };
}

// data: { name?, notes? }
export async function updateSession(id, data) {
  await delay();
  const s = _findSession(Number(id));
  if (!s) throw new Error('Sessão não encontrada.');

  if (data?.name !== undefined) {
    const name = _clean(data.name);
    if (!name) throw new Error('Nome da sessão é obrigatório.');
    if (name.length > 80) throw new Error('Nome da sessão é muito longo (máx. 80).');
    s.name = name;
  }
  if (data?.notes !== undefined) s.notes = _clean(data.notes);
  _touchWorkout(s.workout_id);
  return _clone(s);
}

// Exclui a sessão e, em cascata, os exercícios dela.
export async function deleteSession(id) {
  await delay();
  const s = _findSession(Number(id));
  if (!s) throw new Error('Sessão não encontrada.');

  for (let i = _exercises.length - 1; i >= 0; i--) {
    if (_exercises[i].session_id === s.id) _exercises.splice(i, 1);
  }
  _workoutSessions.splice(_workoutSessions.indexOf(s), 1);
  _touchWorkout(s.workout_id);
  return true;
}

// Reordena as sessões do treino conforme a lista de ids.
export async function reorderSessions(workoutId, orderedIds) {
  await delay();
  const w = _findWorkout(Number(workoutId));
  if (!w) throw new Error('Treino não encontrado.');

  const ids = Array.isArray(orderedIds) ? orderedIds.map(Number) : [];
  const sessions = _sessionsOf(w.id);
  if (ids.length !== sessions.length || sessions.some((s) => !ids.includes(s.id))) {
    throw new Error('Lista de sessões inválida para reordenação.');
  }
  ids.forEach((id, idx) => {
    const s = sessions.find((x) => x.id === id);
    s.order_index = idx + 1;
  });
  _touchWorkout(w.id);
  return _sessionsOf(w.id).map(_clone);
}

/* ---------- Exercícios ---------- */

// data: { session_id, name, sets, reps, load?, notes? }
// sets: inteiro 1–20 · reps: texto ("8–12", "30 s") · load: texto opcional
// notes: texto opcional
export async function createExercise(data) {
  await delay();
  const s = _findSession(Number(data?.session_id));
  if (!s) throw new Error('Sessão não encontrada.');

  const fields = _normalizeExercise(data || {});
  const order = _exercisesOf(s.id).reduce((max, e) => Math.max(max, e.order_index), 0) + 1;
  const exercise = {
    id: _exercisesSeq++,
    owner_id: MOCK_USER.id,
    session_id: s.id,
    ...fields,
    order_index: order
  };
  _exercises.push(exercise);
  _touchWorkout(s.workout_id);
  return _clone(exercise);
}

// data: { name?, sets?, reps?, load?, notes? } (parcial)
export async function updateExercise(id, data) {
  await delay();
  const e = _findExercise(Number(id));
  if (!e) throw new Error('Exercício não encontrado.');

  const fields = _normalizeExercise(data || {}, e);
  Object.assign(e, fields);
  const s = _findSession(e.session_id);
  if (s) _touchWorkout(s.workout_id);
  return _clone(e);
}

export async function deleteExercise(id) {
  await delay();
  const e = _findExercise(Number(id));
  if (!e) throw new Error('Exercício não encontrado.');

  _exercises.splice(_exercises.indexOf(e), 1);
  const s = _findSession(e.session_id);
  if (s) _touchWorkout(s.workout_id);
  return true;
}

// Reordena os exercícios da sessão conforme a lista de ids.
export async function reorderExercises(sessionId, orderedIds) {
  await delay();
  const s = _findSession(Number(sessionId));
  if (!s) throw new Error('Sessão não encontrada.');

  const ids = Array.isArray(orderedIds) ? orderedIds.map(Number) : [];
  const exercises = _exercisesOf(s.id);
  if (ids.length !== exercises.length || exercises.some((e) => !ids.includes(e.id))) {
    throw new Error('Lista de exercícios inválida para reordenação.');
  }
  ids.forEach((id, idx) => {
    const e = exercises.find((x) => x.id === id);
    e.order_index = idx + 1;
  });
  _touchWorkout(s.workout_id);
  return _exercisesOf(s.id).map(_clone);
}

/* ---------- Execução e feedback (Fase 4) ---------- */
// Modelo: execution_logs 1—N feedback (thread aluno ⇄ personal).
// Regras:
//  - aluno só enxerga/registra o treino ATIVO e apenas aluno ativo;
//  - sessão/exercícios enviados precisam pertencer ao treino ativo;
//  - só entram no log os exercícios com pelo menos 1 série feita;
//  - feedback é sempre ligado a um execution_log (thread ordenada);
//  - awaiting_reply é derivado: última mensagem da thread é do aluno.

// Retorna a árvore do treino ATIVO do aluno (ou null se não houver).
// Rascunhos e arquivados nunca são expostos aqui.
export async function getActiveWorkout(studentId) {
  await delay();
  const sid = Number(studentId);
  if (!Number.isInteger(sid) || sid <= 0) return null;

  const workout = _workouts.find(
    (w) =>
      w.owner_id === MOCK_USER.id &&
      w.student_id === sid &&
      w.status === 'ativo'
  );
  return workout ? _workoutTree(workout) : null;
}

// Histórico de execuções enriquecido (nomes do aluno/treino/sessão,
// exercícios com nome, thread de feedback e awaiting_reply).
// filters: { student_id?, workout_id? } (número solto é tratado como
// workout_id, compatível com o stub antigo). Ordenado do mais recente.
export async function getExecutionLogs(filters = {}) {
  await delay();
  const f = typeof filters === 'number' ? { workout_id: filters } : (filters || {});
  const sid = f.student_id != null && f.student_id !== '' ? Number(f.student_id) : null;
  const wid = f.workout_id != null && f.workout_id !== '' ? Number(f.workout_id) : null;

  return _executions
    .filter((e) => e.owner_id === MOCK_USER.id)
    .filter((e) => sid == null || e.student_id === sid)
    .filter((e) => wid == null || e.workout_id === wid)
    .sort((a, b) => (new Date(b.performed_at) - new Date(a.performed_at)) || b.id - a.id)
    .map(_enrichExecution);
}

// Registra a execução de uma sessão do treino ativo.
// data: { workout_id, session_id, exercises: [{ exercise_id, sets_done, load_used? }] }
// performed_at é sempre o instante do registro (servidor). Retorna o log
// enriquecido com feedback: [] e atualiza last_workout_days_ago do aluno
// para 0 (ele treinou hoje).
export async function submitExecution(data) {
  await delay();
  const workout = _findWorkout(Number(data?.workout_id));
  if (!workout) throw new Error('Treino não encontrado.');
  if (workout.status !== 'ativo') {
    throw new Error('Só é possível registrar o treino ativo.');
  }

  const student = _students.find(
    (s) => s.id === workout.student_id && s.owner_id === MOCK_USER.id
  );
  if (!student) throw new Error('Aluno não encontrado.');
  if (student.status !== 'ativo') {
    throw new Error('A área do aluno está indisponível (aluno inativo).');
  }

  const session = _findSession(Number(data?.session_id));
  if (!session || session.workout_id !== workout.id) {
    throw new Error('Sessão não encontrada neste treino.');
  }

  const sessionExercises = _exercisesOf(session.id);
  if (sessionExercises.length === 0) {
    throw new Error('Esta sessão ainda não tem exercícios.');
  }

  const items = Array.isArray(data?.exercises) ? data.exercises : [];
  const seen = new Set();
  const exercises = [];

  for (const item of items) {
    const exerciseId = Number(item?.exercise_id);
    const exercise = sessionExercises.find((e) => e.id === exerciseId);
    if (!exercise) throw new Error('Exercício não pertence a esta sessão.');
    if (seen.has(exerciseId)) throw new Error('Exercício repetido no registro.');
    seen.add(exerciseId);

    const setsDone = Number(item?.sets_done);
    if (!Number.isInteger(setsDone) || setsDone < 0 || setsDone > 20) {
      throw new Error('Séries feitas deve ser um número inteiro entre 0 e 20.');
    }

    const loadUsed = _clean(item?.load_used);
    if (loadUsed && loadUsed.length > 40) {
      throw new Error('Carga usada é muito longa (máx. 40).');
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
    throw new Error('Marque pelo menos uma série feita para registrar o treino.');
  }

  const log = {
    id: _executionsSeq++,
    owner_id: MOCK_USER.id,
    student_id: workout.student_id,
    workout_id: workout.id,
    session_id: session.id,
    performed_at: _now(),
    exercises
  };
  _executions.push(log);

  // Derivado de execuções reais: o aluno treinou hoje.
  student.last_workout_days_ago = 0;

  return _enrichExecution(log);
}

// Feedback (thread) de um execution_log, em ordem cronológica.
export async function getFeedback(executionLogId) {
  await delay();
  const log = _findExecution(Number(executionLogId));
  if (!log) return [];
  return _feedbackOf(log.id);
}

// Adiciona uma mensagem na thread. data: { execution_log_id, message, author_role? }
// author_role: 'aluno' (padrão) ou 'personal'.
export async function addFeedback(data) {
  await delay();
  const log = _findExecution(Number(data?.execution_log_id));
  if (!log) throw new Error('Registro de treino não encontrado.');

  const authorRole = data?.author_role ?? 'aluno';
  if (authorRole !== 'aluno' && authorRole !== 'personal') {
    throw new Error('Autor do comentário inválido.');
  }

  const message = _clean(data?.message);
  if (!message) throw new Error('Escreva um comentário antes de enviar.');
  if (message.length > 1000) {
    throw new Error('Comentário é muito longo (máx. 1000).');
  }

  const feedback = {
    id: _feedbackSeq++,
    owner_id: MOCK_USER.id,
    execution_log_id: log.id,
    author_role: authorRole,
    message,
    created_at: _now()
  };
  _feedback.push(feedback);
  return _clone(feedback);
}

// Conversas para a página /comments do personal: somente logs que já
// têm pelo menos um comentário, enriquecidos e ordenados pela última
// atividade da thread (mais recente primeiro).
export async function getFeedbackThreads() {
  await delay();
  return _executions
    .filter((e) => e.owner_id === MOCK_USER.id)
    .map(_enrichExecution)
    .filter((e) => e.feedback.length > 0)
    .sort(
      (a, b) =>
        (new Date(b.last_activity_at) - new Date(a.last_activity_at)) || b.id - a.id
    );
}

/* ---------- Dev helper ---------- */

// Reseta os stores para o seed original. Útil para testar estados
// vazios rapidamente pelo console: `import('/js/mock-api.js').then(m => m.__resetMockData())`.
export function __resetMockData() {
  _seedStudents();
  _seedWorkouts();
  _seedExecutions();
  _profile = { ...DEFAULT_PROFILE };
  _persist();
}
