// ============================================================
// options.js — Opções fixas da anamnese e da biblioteca de exercícios
// ------------------------------------------------------------
// Usado pelo servidor (validação, geração do plano, alternativas)
// e replicado nos rótulos do front-end. Mantém chaves estáveis em
// inglês/PT curto e rótulos amigáveis em português.
// ============================================================

const GOALS = ['hipertrofia', 'emagrecimento', 'condicionamento', 'forca', 'saude'];
const GOAL_LABELS = {
  hipertrofia: 'Hipertrofia',
  emagrecimento: 'Emagrecimento',
  condicionamento: 'Condicionamento físico',
  forca: 'Força',
  saude: 'Saúde e bem-estar'
};

const EXPERIENCES = ['iniciante', 'intermediario', 'avancado'];
const EXPERIENCE_LABELS = {
  iniciante: 'Iniciante',
  intermediario: 'Intermediário',
  avancado: 'Avançado'
};

// Linhas de treino (divisão semanal) que o aluno escolhe na anamnese.
const SPLITS = ['full_body', 'abc', 'upper_lower', 'abcd'];
const SPLIT_LABELS = {
  full_body: 'Full body',
  abc: 'ABC (Empurrar / Puxar / Pernas)',
  upper_lower: 'Upper / Lower (Superiores e Inferiores)',
  abcd: 'ABCD (4 dias)'
};
const SPLIT_HINTS = {
  full_body: 'Corpo inteiro em todas as sessões. Bom para 2–3 dias por semana.',
  abc: 'Empurrar, puxar e pernas. Bom para 3–6 dias por semana.',
  upper_lower: 'Superiores e inferiores alternados. Bom para 4 dias por semana.',
  abcd: 'Peito/tríceps, costas/bíceps, pernas e ombros/core. Bom para 4 dias por semana.'
};

const LOCATIONS = ['academia', 'casa', 'ar_livre'];
const LOCATION_LABELS = {
  academia: 'Academia completa',
  casa: 'Em casa',
  ar_livre: 'Ao ar livre'
};

// Equipamentos extras que o aluno pode marcar (peso corporal é sempre liberado).
const EQUIPMENTS = ['halteres', 'barra', 'elastico', 'kettlebell'];
const EQUIPMENT_LABELS = {
  peso_corporal: 'Peso corporal',
  halteres: 'Halteres',
  barra: 'Barra',
  maquinas: 'Máquinas',
  polia: 'Polia / cabos',
  elastico: 'Elástico',
  kettlebell: 'Kettlebell'
};

const MUSCLE_GROUPS = [
  'peito', 'costas', 'ombros', 'biceps', 'triceps', 'quadriceps',
  'posteriores', 'gluteos', 'panturrilha', 'core', 'cardio'
];
const MUSCLE_LABELS = {
  peito: 'Peito',
  costas: 'Costas',
  ombros: 'Ombros',
  biceps: 'Bíceps',
  triceps: 'Tríceps',
  quadriceps: 'Quadríceps',
  posteriores: 'Posteriores de coxa',
  gluteos: 'Glúteos',
  panturrilha: 'Panturrilha',
  core: 'Core',
  cardio: 'Cardio'
};

const LEVELS = ['iniciante', 'intermediario', 'avancado'];
const LEVEL_LABELS = {
  iniciante: 'Iniciante',
  intermediario: 'Intermediário',
  avancado: 'Avançado'
};

const PATTERNS = [
  'empurrar_horizontal', 'empurrar_vertical', 'puxar_horizontal', 'puxar_vertical',
  'agachar', 'dobradica', 'isolamento', 'core', 'cardio'
];
const PATTERN_LABELS = {
  empurrar_horizontal: 'Empurrar horizontal',
  empurrar_vertical: 'Empurrar vertical',
  puxar_horizontal: 'Puxar horizontal',
  puxar_vertical: 'Puxar vertical',
  agachar: 'Agachar',
  dobradica: 'Dobradiça de quadril',
  isolamento: 'Isolamento',
  core: 'Core',
  cardio: 'Cardio'
};

// Articulações que podem ser marcadas como restrição num exercício.
const RESTRICTIONS = ['joelho', 'lombar', 'ombro', 'punho', 'tornozelo', 'quadril', 'cotovelo'];
const RESTRICTION_LABELS = {
  joelho: 'Joelho',
  lombar: 'Lombar',
  ombro: 'Ombro',
  punho: 'Punho',
  tornozelo: 'Tornozelo',
  quadril: 'Quadril',
  cotovelo: 'Cotovelo'
};

// Verifica se o texto de limitações do aluno cita alguma restrição do exercício.
function restrictionsConflict(restrictions, limitations) {
  if (!limitations) return false;
  const text = String(limitations).toLowerCase();
  if (!text.trim()) return false;
  const list = Array.isArray(restrictions)
    ? restrictions
    : String(restrictions || '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.some((r) => r && text.includes(String(r).toLowerCase()));
}

// Equipamentos liberados para o aluno conforme local + equipamentos marcados.
// null = tudo liberado (academia completa).
function allowedEquipments(intake) {
  if (!intake) return null;
  if (intake.location === 'academia') return null;
  const set = new Set(['peso_corporal', ...(Array.isArray(intake.equipment) ? intake.equipment : [])]);
  if (intake.location === 'ar_livre') set.add('elastico');
  return set;
}

module.exports = {
  GOALS, GOAL_LABELS,
  EXPERIENCES, EXPERIENCE_LABELS,
  SPLITS, SPLIT_LABELS, SPLIT_HINTS,
  LOCATIONS, LOCATION_LABELS,
  EQUIPMENTS, EQUIPMENT_LABELS,
  MUSCLE_GROUPS, MUSCLE_LABELS,
  LEVELS, LEVEL_LABELS,
  PATTERNS, PATTERN_LABELS,
  RESTRICTIONS, RESTRICTION_LABELS,
  restrictionsConflict,
  allowedEquipments
};
