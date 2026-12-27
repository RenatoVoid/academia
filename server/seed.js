// ============================================================
// seed.js — Dados de demonstração do Grimório
// ------------------------------------------------------------
// Extraídos da antiga camada mockada (public/js/mock-api.js).
// São usados só na primeira inicialização do banco (ou em
// "Restaurar demonstração" nas Configurações).
// ============================================================

// Dono da conta legada (demonstração / banco criado antes do login).
// Contas novas são criadas pelo cadastro (server/store.js createUser).
const DEMO_USER = {
  id: 1,
  email: 'admin@example.com',
  name: 'Admin',
  cref: null,
  created_at: '2024-01-01T00:00:00Z'
};

// Perfil exibido no topo do app (nome editável em Configurações).
const DEFAULT_PROFILE = { name: DEMO_USER.name, email: DEMO_USER.email };

// Anamnese de demonstração dos alunos do seed (mostra o novo fluxo no painel).
const SEED_STUDENT_INTAKES = [
  { goal: 'hipertrofia', experience: 'intermediario', split: 'abc', days_per_week: 4, location: 'academia', equipment: [], limitations: null },
  { goal: 'emagrecimento', experience: 'iniciante', split: 'full_body', days_per_week: 3, location: 'casa', equipment: ['halteres', 'elastico'], limitations: 'Hipertensão leve — evitar exercícios de alta intensidade.' },
  { goal: 'condicionamento', experience: 'intermediario', split: 'upper_lower', days_per_week: 4, location: 'academia', equipment: [], limitations: null },
  { goal: 'hipertrofia', experience: 'intermediario', split: 'abcd', days_per_week: 4, location: 'academia', equipment: [], limitations: null },
  { goal: 'saude', experience: 'iniciante', split: 'full_body', days_per_week: 2, location: 'casa', equipment: ['elastico'], limitations: 'Dor lombar ocasional' },
  { goal: 'hipertrofia', experience: 'avancado', split: 'abc', days_per_week: 5, location: 'academia', equipment: [], limitations: null },
  { goal: 'emagrecimento', experience: 'iniciante', split: 'upper_lower', days_per_week: 3, location: 'ar_livre', equipment: [], limitations: null }
];
const SEED_STUDENTS = [
  { name: 'Ana Beatriz Souza', email: 'ana.souza@example.com', phone: '(11) 98765-1001',
    birth_date: '1992-03-15', goal: 'Hipertrofia', notes: 'Prefere treinar pela manhã.',
    status: 'ativo', last_workout_days_ago: 1, onboarding: SEED_STUDENT_INTAKES[0] },
  { name: 'Bruno Carvalho', email: 'bruno.carvalho@example.com', phone: '(11) 98765-1002',
    birth_date: '1988-07-22', goal: 'Emagrecimento',
    notes: 'Hipertensão leve — evitar exercícios de alta intensidade.',
    status: 'ativo', last_workout_days_ago: 3, onboarding: SEED_STUDENT_INTAKES[1] },
  { name: 'Carla Menezes', email: 'carla.menezes@example.com', phone: '(21) 98765-1003',
    birth_date: '1995-11-02', goal: 'Condicionamento físico', notes: null,
    status: 'ativo', last_workout_days_ago: 0, onboarding: SEED_STUDENT_INTAKES[2] },
  { name: 'Diego Farias', email: 'diego.farias@example.com', phone: '(31) 98765-1004',
    birth_date: '1990-01-30', goal: 'Hipertrofia',
    notes: 'Faltou a última semana por viagem.',
    status: 'ativo', last_workout_days_ago: 8, onboarding: SEED_STUDENT_INTAKES[3] },
  { name: 'Elisa Prado', email: 'elisa.prado@example.com', phone: '(41) 98765-1005',
    birth_date: '1985-05-19', goal: 'Saúde e bem-estar', notes: null,
    status: 'ativo', last_workout_days_ago: 15, onboarding: SEED_STUDENT_INTAKES[4] },
  { name: 'Felipe Andrade', email: 'felipe.andrade@example.com', phone: '(51) 98765-1006',
    birth_date: '1998-09-10', goal: 'Hipertrofia',
    notes: 'Cancelou plano em janeiro.',
    status: 'inativo', last_workout_days_ago: 45, onboarding: SEED_STUDENT_INTAKES[5] },
  { name: 'Gabriela Rios', email: 'gabriela.rios@example.com', phone: '(61) 98765-1007',
    birth_date: '1993-12-08', goal: 'Emagrecimento', notes: null,
    status: 'inativo', last_workout_days_ago: 120, onboarding: SEED_STUDENT_INTAKES[6] }
];

// student_id referencia o id gerado acima (1 Ana, 2 Bruno, 3 Carla).
// Diego (4) fica sem treino de propósito para testar o estado vazio.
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

// Referencia treino/sessão/exercício por nome porque os ids são
// gerados no seed; se um nome sumir do seed, o item é ignorado.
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
      { role: 'admin', message: 'Excelente, Ana! Mantém essa carga na próxima e me conta se a execução continuar limpa.', created_at: '2026-12-17T09:10:00' }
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
      { role: 'admin', message: 'Boa evolução, Carla! Na próxima mantenha 90 kg e foca na amplitude.', created_at: '2026-12-16T20:05:00' }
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

module.exports = {
  DEMO_USER,
  DEFAULT_PROFILE,
  SEED_STUDENTS,
  SEED_WORKOUTS,
  SEED_EXECUTIONS
};
