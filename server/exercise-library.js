// ============================================================
// exercise-library.js — Biblioteca de exercícios do Grimório
// ------------------------------------------------------------
// Cada exercício tem metadados para:
//  - o gerador local montar treinos conforme local, equipamentos,
//    nível e limitações do aluno;
//  - a área do aluno listar alternativas compatíveis na troca de
//    exercício;
//  - o adaptador de IA validar o que o provedor devolveu.
//
// Campos:
//  - key: identificador estável (usado em library_key);
//  - pattern: padrão de movimento (ver server/options.js);
//  - muscle_group: grupo muscular principal;
//  - equipment: equipamento necessário (peso_corporal é sempre liberado);
//  - level: nível mínimo recomendado (iniciante < intermediario < avancado);
//  - restrictions: articulações que pedem cautela (cruzadas com as
//    limitações em texto do aluno);
//  - notes: dica curta de execução exibida como observação.
// ============================================================

const { allowedEquipments, restrictionsConflict } = require('./options');

const EXERCISES = [
  /* ---------- Empurrar horizontal (peito) ---------- */
  { key: 'supino-reto-halteres', name: 'Supino reto com halteres', pattern: 'empurrar_horizontal', muscle_group: 'peito', equipment: 'halteres', level: 'iniciante', restrictions: ['ombro'], notes: 'Desça os halteres com controle até a linha do peito.' },
  { key: 'supino-reto-barra', name: 'Supino reto com barra', pattern: 'empurrar_horizontal', muscle_group: 'peito', equipment: 'barra', level: 'intermediario', restrictions: ['ombro', 'punho'], notes: 'Mantenha as escápulas retraídas e os pés firmes no chão.' },
  { key: 'supino-inclinado-halteres', name: 'Supino inclinado com halteres', pattern: 'empurrar_horizontal', muscle_group: 'peito', equipment: 'halteres', level: 'intermediario', restrictions: ['ombro'], notes: 'Banco a 30–45°; desça até a parte alta do peito.' },
  { key: 'flexao-de-braco', name: 'Flexão de braço', pattern: 'empurrar_horizontal', muscle_group: 'peito', equipment: 'peso_corporal', level: 'iniciante', restrictions: ['punho', 'ombro'], notes: 'Corpo alinhado da cabeça aos calcanhares; desça com controle.' },
  { key: 'flexao-inclinada', name: 'Flexão inclinada (mãos no banco)', pattern: 'empurrar_horizontal', muscle_group: 'peito', equipment: 'peso_corporal', level: 'iniciante', restrictions: ['punho'], notes: 'Apoie as mãos em um banco firme para reduzir a carga.' },
  { key: 'supino-reto-maquina', name: 'Supino reto na máquina', pattern: 'empurrar_horizontal', muscle_group: 'peito', equipment: 'maquinas', level: 'iniciante', restrictions: ['ombro'], notes: 'Ajuste o banco para que a pegada fique na linha do peito.' },
  { key: 'crucifixo-halteres', name: 'Crucifixo com halteres', pattern: 'empurrar_horizontal', muscle_group: 'peito', equipment: 'halteres', level: 'intermediario', restrictions: ['ombro'], notes: 'Abra os braços até sentir alongar o peito, sem forçar o ombro.' },
  { key: 'crucifixo-polia', name: 'Crucifixo na polia', pattern: 'empurrar_horizontal', muscle_group: 'peito', equipment: 'polia', level: 'intermediario', restrictions: ['ombro'], notes: 'Cotovelos levemente flexionados e fixos durante o movimento.' },

  /* ---------- Empurrar vertical (ombros) ---------- */
  { key: 'desenvolvimento-halteres', name: 'Desenvolvimento com halteres', pattern: 'empurrar_vertical', muscle_group: 'ombros', equipment: 'halteres', level: 'iniciante', restrictions: ['ombro', 'lombar'], notes: 'Empurre acima da cabeça sem arquear a lombar.' },
  { key: 'desenvolvimento-maquina', name: 'Desenvolvimento na máquina', pattern: 'empurrar_vertical', muscle_group: 'ombros', equipment: 'maquinas', level: 'iniciante', restrictions: ['ombro'], notes: 'Ajuste o assento e mantenha as costas apoiadas.' },
  { key: 'desenvolvimento-elastico', name: 'Desenvolvimento com elástico', pattern: 'empurrar_vertical', muscle_group: 'ombros', equipment: 'elastico', level: 'iniciante', restrictions: ['ombro'], notes: 'Pise no centro do elástico e empurre para cima com controle.' },
  { key: 'flexao-pike', name: 'Flexão pike', pattern: 'empurrar_vertical', muscle_group: 'ombros', equipment: 'peso_corporal', level: 'intermediario', restrictions: ['ombro', 'punho'], notes: 'Quadril alto e cabeça entre as mãos na descida.' },

  /* ---------- Puxar horizontal (costas) ---------- */
  { key: 'remada-unilateral-halteres', name: 'Remada unilateral com halteres', pattern: 'puxar_horizontal', muscle_group: 'costas', equipment: 'halteres', level: 'iniciante', restrictions: [], notes: 'Apoie uma mão no banco e puxe o halter em direção ao quadril.' },
  { key: 'remada-curvada-barra', name: 'Remada curvada com barra', pattern: 'puxar_horizontal', muscle_group: 'costas', equipment: 'barra', level: 'intermediario', restrictions: ['lombar'], notes: 'Coluna neutra, joelhos levemente flexionados e tronco inclinado.' },
  { key: 'remada-baixa-polia', name: 'Remada baixa na polia', pattern: 'puxar_horizontal', muscle_group: 'costas', equipment: 'polia', level: 'iniciante', restrictions: ['lombar'], notes: 'Puxe os cotovelos para trás mantendo o tronco firme.' },
  { key: 'remada-maquina', name: 'Remada na máquina', pattern: 'puxar_horizontal', muscle_group: 'costas', equipment: 'maquinas', level: 'iniciante', restrictions: [], notes: 'Ajuste o peito de apoio e puxe até juntar as escápulas.' },
  { key: 'remada-elastico', name: 'Remada com elástico', pattern: 'puxar_horizontal', muscle_group: 'costas', equipment: 'elastico', level: 'iniciante', restrictions: [], notes: 'Prenda o elástico à frente e puxe os cotovelos para trás.' },
  { key: 'remada-invertida-mesa', name: 'Remada invertida na mesa', pattern: 'puxar_horizontal', muscle_group: 'costas', equipment: 'peso_corporal', level: 'iniciante', restrictions: ['ombro', 'cotovelo'], notes: 'Deite sob uma mesa firme, segure a borda e puxe o peito em direção a ela.' },
  { key: 'superman', name: 'Superman no solo', pattern: 'puxar_horizontal', muscle_group: 'costas', equipment: 'peso_corporal', level: 'iniciante', restrictions: ['lombar'], notes: 'Deitado de bruços, eleve braços e pernas de forma controlada.' },
  { key: 'remada-kettlebell', name: 'Remada unilateral com kettlebell', pattern: 'puxar_horizontal', muscle_group: 'costas', equipment: 'kettlebell', level: 'intermediario', restrictions: [], notes: 'Puxe o kettlebell em direção ao quadril sem girar o tronco.' },

  /* ---------- Puxar vertical (costas) ---------- */
  { key: 'puxada-frontal-polia', name: 'Puxada frontal na polia', pattern: 'puxar_vertical', muscle_group: 'costas', equipment: 'polia', level: 'iniciante', restrictions: ['ombro'], notes: 'Puxe a barra até a parte alta do peito, sem balançar.' },
  { key: 'puxada-maquina', name: 'Puxada na máquina', pattern: 'puxar_vertical', muscle_group: 'costas', equipment: 'maquinas', level: 'iniciante', restrictions: ['ombro'], notes: 'Mantenha o peito alto e os ombros longe das orelhas.' },
  { key: 'puxada-elastico', name: 'Puxada com elástico', pattern: 'puxar_vertical', muscle_group: 'costas', equipment: 'elastico', level: 'iniciante', restrictions: ['ombro'], notes: 'Prenda o elástico em um ponto alto e puxe para baixo.' },
  { key: 'barra-fixa', name: 'Barra fixa', pattern: 'puxar_vertical', muscle_group: 'costas', equipment: 'barra', level: 'intermediario', restrictions: ['ombro', 'cotovelo'], notes: 'Pegada pronada, suba até o queixo passar da barra.' },

  /* ---------- Agachar (quadríceps / glúteos) ---------- */
  { key: 'agachamento-peso-corporal', name: 'Agachamento com peso corporal', pattern: 'agachar', muscle_group: 'quadriceps', equipment: 'peso_corporal', level: 'iniciante', restrictions: ['joelho', 'quadril'], notes: 'Pés na largura dos ombros; desça o quadril para trás.' },
  { key: 'agachamento-halteres', name: 'Agachamento com halteres', pattern: 'agachar', muscle_group: 'quadriceps', equipment: 'halteres', level: 'iniciante', restrictions: ['joelho', 'quadril'], notes: 'Segure os halteres ao lado do corpo e mantenha o tronco ereto.' },
  { key: 'agachamento-bulgaro', name: 'Agachamento búlgaro', pattern: 'agachar', muscle_group: 'quadriceps', equipment: 'peso_corporal', level: 'intermediario', restrictions: ['joelho', 'quadril'], notes: 'Pé de trás apoiado em um banco; desça de forma controlada.' },
  { key: 'agachamento-kettlebell', name: 'Agachamento goblet com kettlebell', pattern: 'agachar', muscle_group: 'quadriceps', equipment: 'kettlebell', level: 'iniciante', restrictions: ['joelho', 'quadril'], notes: 'Segure o kettlebell junto ao peito e desça entre os joelhos.' },
  { key: 'leg-press', name: 'Leg press 45°', pattern: 'agachar', muscle_group: 'quadriceps', equipment: 'maquinas', level: 'iniciante', restrictions: ['joelho', 'quadril'], notes: 'Não deixe os joelhos colapsarem para dentro.' },
  { key: 'cadeira-extensora', name: 'Cadeira extensora', pattern: 'isolamento', muscle_group: 'quadriceps', equipment: 'maquinas', level: 'iniciante', restrictions: ['joelho'], notes: 'Estenda os joelhos sem dar impulso e desça devagar.' },
  { key: 'step-up', name: 'Step-up em caixa ou degrau', pattern: 'agachar', muscle_group: 'quadriceps', equipment: 'peso_corporal', level: 'iniciante', restrictions: ['joelho', 'tornozelo'], notes: 'Suba com controle, empurrando pelo pé de cima.' },

  /* ---------- Dobradiça de quadril (posteriores / glúteos) ---------- */
  { key: 'elevacao-pelvica', name: 'Elevação pélvica no solo', pattern: 'dobradica', muscle_group: 'gluteos', equipment: 'peso_corporal', level: 'iniciante', restrictions: [], notes: 'Contraia os glúteos no topo do movimento.' },
  { key: 'ponte-unilateral', name: 'Ponte de glúteo unilateral', pattern: 'dobradica', muscle_group: 'gluteos', equipment: 'peso_corporal', level: 'intermediario', restrictions: [], notes: 'Uma perna apoiada; eleve o quadril sem deixar a bacia cair.' },
  { key: 'mesa-flexora', name: 'Mesa flexora', pattern: 'isolamento', muscle_group: 'posteriores', equipment: 'maquinas', level: 'iniciante', restrictions: ['joelho'], notes: 'Flexione os joelhos sem tirar o quadril do apoio.' },
  { key: 'stiff-halteres', name: 'Levantamento terra romeno com halteres', pattern: 'dobradica', muscle_group: 'posteriores', equipment: 'halteres', level: 'intermediario', restrictions: ['lombar', 'quadril'], notes: 'Desça os halteres próximos às pernas, coluna neutra.' },
  { key: 'stiff-barra', name: 'Levantamento terra romeno com barra', pattern: 'dobradica', muscle_group: 'posteriores', equipment: 'barra', level: 'intermediario', restrictions: ['lombar', 'quadril'], notes: 'Empurre o quadril para trás e mantenha a barra rente ao corpo.' },
  { key: 'kettlebell-swing', name: 'Swing com kettlebell', pattern: 'dobradica', muscle_group: 'posteriores', equipment: 'kettlebell', level: 'intermediario', restrictions: ['lombar', 'ombro'], notes: 'O movimento nasce do quadril, não dos braços.' },
  { key: 'good-morning-elastico', name: 'Good morning com elástico', pattern: 'dobradica', muscle_group: 'posteriores', equipment: 'elastico', level: 'iniciante', restrictions: ['lombar'], notes: 'Pise no elástico e leve o quadril para trás com a coluna neutra.' },

  /* ---------- Isolamento: braços e ombros ---------- */
  { key: 'rosca-direta-halteres', name: 'Rosca direta com halteres', pattern: 'isolamento', muscle_group: 'biceps', equipment: 'halteres', level: 'iniciante', restrictions: [], notes: 'Cotovelos junto ao corpo; suba sem balançar o tronco.' },
  { key: 'rosca-martelo', name: 'Rosca martelo', pattern: 'isolamento', muscle_group: 'biceps', equipment: 'halteres', level: 'iniciante', restrictions: [], notes: 'Pegada neutra (polegares para cima) durante todo o movimento.' },
  { key: 'rosca-elastico', name: 'Rosca com elástico', pattern: 'isolamento', muscle_group: 'biceps', equipment: 'elastico', level: 'iniciante', restrictions: [], notes: 'Pise no elástico e suba as mãos até perto dos ombros.' },
  { key: 'triceps-corda', name: 'Tríceps na corda', pattern: 'isolamento', muscle_group: 'triceps', equipment: 'polia', level: 'iniciante', restrictions: [], notes: 'Mantenha os cotovelos fixos junto ao corpo.' },
  { key: 'triceps-frances', name: 'Tríceps francês com halteres', pattern: 'isolamento', muscle_group: 'triceps', equipment: 'halteres', level: 'intermediario', restrictions: ['cotovelo', 'ombro'], notes: 'Desça o peso atrás da cabeça com os cotovelos apontando para cima.' },
  { key: 'triceps-banco', name: 'Tríceps no banco', pattern: 'isolamento', muscle_group: 'triceps', equipment: 'peso_corporal', level: 'iniciante', restrictions: ['ombro', 'cotovelo'], notes: 'Apoie as mãos na borda do banco e desça o quadril controlado.' },
  { key: 'triceps-elastico', name: 'Tríceps com elástico', pattern: 'isolamento', muscle_group: 'triceps', equipment: 'elastico', level: 'iniciante', restrictions: [], notes: 'Prenda o elástico em ponto alto e estenda os cotovelos.' },
  { key: 'elevacao-lateral', name: 'Elevação lateral', pattern: 'isolamento', muscle_group: 'ombros', equipment: 'halteres', level: 'iniciante', restrictions: ['ombro'], notes: 'Suba os halteres até a altura dos ombros, sem impulso.' },
  { key: 'elevacao-lateral-elastico', name: 'Elevação lateral com elástico', pattern: 'isolamento', muscle_group: 'ombros', equipment: 'elastico', level: 'iniciante', restrictions: ['ombro'], notes: 'Pise no elástico e abra os braços até a linha dos ombros.' },
  { key: 'panturrilha-em-pe', name: 'Panturrilha em pé', pattern: 'isolamento', muscle_group: 'panturrilha', equipment: 'peso_corporal', level: 'iniciante', restrictions: ['tornozelo'], notes: 'Suba na ponta dos pés e desça até alongar a panturrilha.' },
  { key: 'panturrilha-maquina', name: 'Panturrilha na máquina', pattern: 'isolamento', muscle_group: 'panturrilha', equipment: 'maquinas', level: 'iniciante', restrictions: ['tornozelo'], notes: 'Amplitude completa, sem quicar no final.' },
  { key: 'panturrilha-halteres', name: 'Panturrilha em pé com halteres', pattern: 'isolamento', muscle_group: 'panturrilha', equipment: 'halteres', level: 'iniciante', restrictions: ['tornozelo'], notes: 'Segure os halteres ao lado do corpo e suba na ponta dos pés.' },

  /* ---------- Core ---------- */
  { key: 'prancha', name: 'Prancha', pattern: 'core', muscle_group: 'core', equipment: 'peso_corporal', level: 'iniciante', restrictions: [], notes: 'Contraia o abdômen e mantenha o corpo alinhado.' },
  { key: 'prancha-lateral', name: 'Prancha lateral', pattern: 'core', muscle_group: 'core', equipment: 'peso_corporal', level: 'iniciante', restrictions: ['ombro'], notes: 'Apoie o antebraço e mantenha o quadril elevado.' },
  { key: 'dead-bug', name: 'Abdominal dead bug', pattern: 'core', muscle_group: 'core', equipment: 'peso_corporal', level: 'iniciante', restrictions: [], notes: 'Estenda braço e perna opostos mantendo a lombar no chão.' },
  { key: 'bird-dog', name: 'Bird-dog', pattern: 'core', muscle_group: 'core', equipment: 'peso_corporal', level: 'iniciante', restrictions: [], notes: 'Estenda braço e perna opostos sem girar o quadril.' },
  { key: 'pallof-press', name: 'Pallof press com elástico', pattern: 'core', muscle_group: 'core', equipment: 'elastico', level: 'intermediario', restrictions: [], notes: 'Prenda o elástico na altura do peito e estenda os braços sem deixar o tronco girar.' },
  { key: 'abdominal-bicicleta', name: 'Abdominal bicicleta', pattern: 'core', muscle_group: 'core', equipment: 'peso_corporal', level: 'intermediario', restrictions: ['lombar'], notes: 'Alterne cotovelo e joelho opostos com movimento controlado.' },

  /* ---------- Cardio ---------- */
  { key: 'caminhada-esteira', name: 'Caminhada inclinada na esteira', pattern: 'cardio', muscle_group: 'cardio', equipment: 'maquinas', level: 'iniciante', restrictions: ['joelho', 'tornozelo'], notes: 'Mantenha um ritmo em que ainda consiga conversar.' },
  { key: 'marcha-no-lugar', name: 'Marcha no lugar', pattern: 'cardio', muscle_group: 'cardio', equipment: 'peso_corporal', level: 'iniciante', restrictions: [], notes: 'Eleve os joelhos em ritmo constante e respire sem prender o ar.' },
  { key: 'polichinelo', name: 'Polichinelo', pattern: 'cardio', muscle_group: 'cardio', equipment: 'peso_corporal', level: 'iniciante', restrictions: ['joelho', 'tornozelo'], notes: 'Mantenha o ritmo e reduza o impacto se precisar.' },
  { key: 'burpee', name: 'Burpee', pattern: 'cardio', muscle_group: 'cardio', equipment: 'peso_corporal', level: 'avancado', restrictions: ['joelho', 'tornozelo', 'ombro', 'punho'], notes: 'Desça em prancha, volte e finalize com um pequeno salto ou marcha.' }
];

const LEVEL_RANK = { iniciante: 0, intermediario: 1, avancado: 2 };

const normalizeName = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const byKey = new Map(EXERCISES.map((ex) => [ex.key, ex]));
const byName = new Map(EXERCISES.map((ex) => [normalizeName(ex.name), ex]));

function getExerciseByKey(key) {
  return byKey.get(String(key || '')) || null;
}

function findExerciseByName(name) {
  return byName.get(normalizeName(name)) || null;
}

function exampleLimit(intake) {
  const rank = LEVEL_RANK[intake?.experience];
  return Number.isInteger(rank) ? rank : 1;
}

// Compatível com local/equipamentos e sem conflito com as limitações em texto.
function isExerciseAllowed(exercise, intake = {}, { checkLevel = false } = {}) {
  if (!exercise) return false;
  const allowed = allowedEquipments(intake);
  if (allowed && !allowed.has(exercise.equipment)) return false;
  if (restrictionsConflict(exercise.restrictions, intake?.limitations)) return false;
  if (checkLevel && LEVEL_RANK[exercise.level] > exampleLimit(intake)) return false;
  return true;
}

function sortByLevelFit(a, b, intake) {
  const rank = exampleLimit(intake);
  const da = Math.abs(LEVEL_RANK[a.level] - rank);
  const db = Math.abs(LEVEL_RANK[b.level] - rank);
  if (da !== db) return da - db;
  return LEVEL_RANK[a.level] - LEVEL_RANK[b.level];
}

// Escolhe um exercício para um padrão (usado pelo gerador local).
function pickExercise({ patterns, muscleGroup = null, intake = {}, excludeKeys = new Set(), offset = 0, maxRank = null } = {}) {
  const list = Array.isArray(patterns) ? patterns : [patterns];
  const rank = maxRank == null ? exampleLimit(intake) : maxRank;
  const base = EXERCISES.filter((ex) => list.includes(ex.pattern));

  const tryPick = (candidates, useMuscle) => {
    let pool = candidates.filter((ex) => isExerciseAllowed(ex, intake) && !excludeKeys.has(ex.key));
    if (useMuscle && muscleGroup) {
      const withMuscle = pool.filter((ex) => ex.muscle_group === muscleGroup);
      if (withMuscle.length) pool = withMuscle;
    }
    if (!pool.length) return null;
    const idx = ((offset % pool.length) + pool.length) % pool.length;
    return pool[idx];
  };

  // 1) respeita nível máximo, equipamento e limitações
  let found = tryPick(base.filter((ex) => LEVEL_RANK[ex.level] <= rank), true);
  // 2) libera exercícios mais avançados (mantém equipamento/limitações)
  if (!found) found = tryPick(base, true);
  return found || null;
}

// Alternativas para trocar um exercício: mesmo padrão primeiro, depois mesmo grupo muscular.
function listAlternatives(exerciseMeta, intake = {}, { limit = 8 } = {}) {
  const pattern = exerciseMeta?.pattern || null;
  const muscle = exerciseMeta?.muscle_group || null;
  const currentKey = exerciseMeta?.library_key || null;
  const currentName = normalizeName(exerciseMeta?.name);

  const candidates = EXERCISES
    .filter((ex) => ex.key !== currentKey && normalizeName(ex.name) !== currentName)
    .filter((ex) => isExerciseAllowed(ex, intake))
    .map((ex, index) => {
      let score = 0;
      if (pattern && ex.pattern === pattern) score += 100;
      if (muscle && ex.muscle_group === muscle) score += 40;
      if (pattern && ex.pattern === pattern && muscle && ex.muscle_group === muscle) score += 20;
      score -= Math.abs(LEVEL_RANK[ex.level] - exampleLimit(intake)) * 4;
      return { ex, score, index };
    })
    .filter(({ ex, score }) => (pattern || muscle) ? score >= 40 : true)
    .sort((a, b) => (b.score - a.score) || (a.index - b.index))
    .slice(0, limit)
    .map(({ ex }) => ex);

  return candidates;
}

// Lista completa liberada para o aluno (para "adicionar exercício").
function listAllowedExercises(intake = {}) {
  return EXERCISES
    .filter((ex) => isExerciseAllowed(ex, intake))
    .slice()
    .sort((a, b) => {
      const ma = `${a.muscle_group}|${a.pattern}|${a.name}`;
      const mb = `${b.muscle_group}|${b.pattern}|${b.name}`;
      return ma.localeCompare(mb, 'pt-BR');
    });
}

module.exports = {
  EXERCISES,
  LEVEL_RANK,
  getExerciseByKey,
  findExerciseByName,
  isExerciseAllowed,
  sortByLevelFit,
  pickExercise,
  listAlternatives,
  listAllowedExercises
};
