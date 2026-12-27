// ============================================================
// workout-generator.js — Monta o treino do aluno (IA ou local)
// ------------------------------------------------------------
// Fluxo:
//  1) Se houver provedor de IA configurado por ambiente
//     (GRIMORIO_AI_API_KEY, GRIMORIO_AI_BASE_URL, GRIMORIO_AI_MODEL
//     — API compatível com OpenAI /chat/completions), pede o plano
//     em JSON e valida a resposta contra a biblioteca de exercícios,
//     equipamentos liberados e limitações do aluno.
//  2) Sem chave, em erro/timeout ou se a resposta for inválida,
//     cai no gerador local determinístico (mesmas regras).
//
// Tudo é assíncrono porque o provedor de IA usa fetch nativo.
// ============================================================

const {
  GOAL_LABELS,
  LOCATION_LABELS,
  GOALS,
  EXPERIENCES,
  SPLITS,
  LOCATIONS
} = require('./options');
const {
  EXERCISES,
  isExerciseAllowed,
  pickExercise,
  listAllowedExercises
} = require('./exercise-library');

const cleanText = (value) => {
  if (value == null) return '';
  return String(value).trim();
};

const LEVEL_RANK = { iniciante: 0, intermediario: 1, avancado: 2 };
const SPLIT_SHORT = {
  full_body: 'Full body',
  abc: 'ABC',
  upper_lower: 'Upper/Lower',
  abcd: 'ABCD'
};

/* ---------- Modelos de sessão (por linha de treino) ---------- */

// slot = { patterns: [preferido, alternativas...], muscle: grupo opcional }
const slot = (patterns, muscle = null) => ({
  patterns: Array.isArray(patterns) ? patterns : [patterns],
  muscle
});

const T = {
  fullA: {
    name: 'Treino A',
    notes: 'Corpo inteiro — ênfase em agachar e empurrar.',
    slots: [
      slot('agachar'), slot('empurrar_horizontal'), slot('puxar_horizontal'),
      slot('dobradica'), slot('core')
    ]
  },
  fullB: {
    name: 'Treino B',
    notes: 'Corpo inteiro — ênfase em dobradiça e puxar.',
    slots: [
      slot('dobradica'), slot(['puxar_vertical', 'puxar_horizontal']), slot(['empurrar_vertical', 'empurrar_horizontal']),
      slot('agachar'), slot('core')
    ]
  },
  fullC: {
    name: 'Treino C',
    notes: 'Corpo inteiro — variação de estímulos.',
    slots: [
      slot('empurrar_horizontal'), slot('puxar_horizontal'), slot('agachar'),
      slot('dobradica'), slot('core'), slot('isolamento')
    ]
  },
  abcA: {
    name: 'Treino A · Empurrar',
    notes: 'Peito, ombros e tríceps.',
    slots: [
      slot('empurrar_horizontal'), slot(['empurrar_vertical', 'empurrar_horizontal']),
      slot('empurrar_horizontal'), slot('isolamento', 'triceps'), slot('isolamento', 'ombros')
    ]
  },
  abcB: {
    name: 'Treino B · Puxar',
    notes: 'Costas, bíceps e core.',
    slots: [
      slot(['puxar_vertical', 'puxar_horizontal']), slot('puxar_horizontal'),
      slot('puxar_horizontal'), slot('isolamento', 'biceps'), slot('isolamento', 'biceps'), slot('core')
    ]
  },
  abcC: {
    name: 'Treino C · Pernas',
    notes: 'Quadríceps, posteriores, glúteos e panturrilha.',
    slots: [
      slot('agachar'), slot('dobradica'), slot('agachar'), slot('isolamento', 'quadriceps'),
      slot('isolamento', 'posteriores'), slot('isolamento', 'panturrilha'), slot('core')
    ]
  },
  ulUpper: {
    name: 'Treino A · Superiores',
    notes: 'Empurrar e puxar em um único treino.',
    slots: [
      slot('empurrar_horizontal'), slot(['puxar_vertical', 'puxar_horizontal']),
      slot(['empurrar_vertical', 'empurrar_horizontal']), slot('puxar_horizontal'),
      slot('isolamento', 'biceps'), slot('isolamento', 'triceps')
    ]
  },
  ulLower: {
    name: 'Treino B · Inferiores',
    notes: 'Pernas completas e core.',
    slots: [
      slot('agachar'), slot('dobradica'), slot('agachar'),
      slot('isolamento', 'panturrilha'), slot('core')
    ]
  },
  ulA: {
    name: 'Treino A · Superiores (empurrar)',
    notes: 'Peito, ombros e tríceps.',
    slots: [
      slot('empurrar_horizontal'), slot(['empurrar_vertical', 'empurrar_horizontal']),
      slot('empurrar_horizontal'), slot('isolamento', 'triceps'), slot('isolamento', 'ombros')
    ]
  },
  ulB: {
    name: 'Treino B · Inferiores (quadríceps)',
    notes: 'Foco em agachamentos e quadríceps.',
    slots: [
      slot('agachar'), slot('agachar'), slot('dobradica'),
      slot('isolamento', 'quadriceps'), slot('isolamento', 'panturrilha'), slot('core')
    ]
  },
  ulC: {
    name: 'Treino C · Superiores (puxar)',
    notes: 'Costas, bíceps e core.',
    slots: [
      slot(['puxar_vertical', 'puxar_horizontal']), slot('puxar_horizontal'), slot('puxar_horizontal'),
      slot('isolamento', 'biceps'), slot('isolamento', 'biceps'), slot('core')
    ]
  },
  ulD: {
    name: 'Treino D · Inferiores (posteriores)',
    notes: 'Foco em dobradiça, glúteos e posteriores.',
    slots: [
      slot('dobradica'), slot('dobradica'), slot('agachar'),
      slot('isolamento', 'posteriores'), slot('isolamento', 'panturrilha'), slot('core')
    ]
  },
  abcdA: {
    name: 'Treino A · Peito e tríceps',
    notes: 'Empurrar horizontal e vertical.',
    slots: [
      slot('empurrar_horizontal'), slot('empurrar_horizontal'),
      slot(['empurrar_vertical', 'empurrar_horizontal']), slot('isolamento', 'triceps'), slot('isolamento', 'triceps')
    ]
  },
  abcdB: {
    name: 'Treino B · Costas e bíceps',
    notes: 'Puxar vertical e horizontal.',
    slots: [
      slot(['puxar_vertical', 'puxar_horizontal']), slot('puxar_horizontal'),
      slot('puxar_horizontal'), slot('isolamento', 'biceps'), slot('isolamento', 'biceps')
    ]
  },
  abcdC: {
    name: 'Treino C · Pernas',
    notes: 'Pernas completas.',
    slots: [
      slot('agachar'), slot('dobradica'), slot('agachar'),
      slot('isolamento', 'posteriores'), slot('isolamento', 'panturrilha'), slot('core')
    ]
  },
  abcdD: {
    name: 'Treino D · Ombros, core e cardio',
    notes: 'Ombros, estabilidade do core e condicionamento.',
    slots: [
      slot(['empurrar_vertical', 'empurrar_horizontal']), slot('isolamento', 'ombros'),
      slot('isolamento', 'ombros'), slot('core'), slot('core'), slot('cardio')
    ]
  }
};

function templatesFor(intake) {
  const days = intake.days_per_week;
  switch (intake.split) {
    case 'full_body':
      return days >= 3 ? [T.fullA, T.fullB, T.fullC] : [T.fullA, T.fullB];
    case 'abc':
      return [T.abcA, T.abcB, T.abcC];
    case 'upper_lower':
      return days >= 4 ? [T.ulA, T.ulB, T.ulC, T.ulD] : [T.ulUpper, T.ulLower];
    case 'abcd':
    default:
      return [T.abcdA, T.abcdB, T.abcdC, T.abcdD];
  }
}

/* ---------- Volume (séries × repetições) por objetivo ---------- */

const GOAL_VOLUME = {
  hipertrofia: {
    compound: [4, '8–12'], accessory: [3, '10–15'], core: [3, '12–15'], cardio: [1, '10–15 min']
  },
  forca: {
    compound: [4, '4–6'], accessory: [3, '6–8'], core: [3, '10–12'], cardio: [1, '10 min']
  },
  emagrecimento: {
    compound: [3, '12–15'], accessory: [3, '15'], core: [3, '15–20'], cardio: [1, '12–20 min']
  },
  condicionamento: {
    compound: [3, '10–12'], accessory: [3, '12–15'], core: [3, '15'], cardio: [1, '10–15 min']
  },
  saude: {
    compound: [3, '10–12'], accessory: [2, '12–15'], core: [2, '10–12'], cardio: [1, '10 min']
  }
};

const kindOf = (primaryPattern) => {
  if (primaryPattern === 'core') return 'core';
  if (primaryPattern === 'cardio') return 'cardio';
  if (primaryPattern === 'isolamento') return 'accessory';
  return 'compound';
};

function volumeFor(intake, kind) {
  const table = GOAL_VOLUME[intake.goal] || GOAL_VOLUME.saude;
  let [sets, reps] = table[kind] || table.compound;
  if (kind !== 'cardio') {
    if (intake.experience === 'iniciante' && kind === 'compound') sets = Math.max(2, sets - 1);
    if (intake.experience === 'avancado' && kind === 'compound') sets = Math.min(5, sets + 1);
  }
  return { sets, reps };
}

/* ---------- Gerador local ---------- */

function maxExercises(experience) {
  if (experience === 'iniciante') return 5;
  if (experience === 'avancado') return 7;
  return 6;
}

function pickForSlot(slotDef, intake, excludeKeys, offset) {
  const rank = LEVEL_RANK[intake.experience] ?? 1;

  // 1) padrão preferido + alternativas, respeitando nível/equipamento/limitações
  for (const pattern of slotDef.patterns) {
    const ex = pickExercise({
      patterns: [pattern], muscleGroup: slotDef.muscle, intake, excludeKeys, offset, maxRank: rank
    });
    if (ex) return ex;
  }
  // 2) sem exigir o grupo muscular
  for (const pattern of slotDef.patterns) {
    const ex = pickExercise({
      patterns: [pattern], muscleGroup: null, intake, excludeKeys, offset, maxRank: rank
    });
    if (ex) return ex;
  }
  // 3) sem alternativa compatível: a vaga é simplesmente omitida
  //    (melhor uma sessão mais curta do que um exercício sem relação).
  return null;
}

function buildLocalPlan(intake) {
  const goal = GOAL_LABELS[intake.goal] || intake.goal;
  const splitShort = SPLIT_SHORT[intake.split] || intake.split;
  const templates = templatesFor(intake);
  const expRank = LEVEL_RANK[intake.experience] ?? 1;
  const addCardio = intake.goal === 'emagrecimento' || intake.goal === 'condicionamento';
  const maxCount = maxExercises(intake.experience);

  const sessions = templates.map((tpl, sessionIndex) => {
    const slots = addCardio ? [...tpl.slots, slot('cardio')] : tpl.slots;
    const hasCardio = slots.some((s) => s.patterns[0] === 'cardio');
    const nonCardioLimit = maxCount - (addCardio ? 1 : 0);
    const excludeKeys = new Set();
    const exercises = [];
    let nonCardioCount = 0;

    for (let slotIndex = 0; slotIndex < slots.length; slotIndex++) {
      const slotDef = slots[slotIndex];
      const isCardio = slotDef.patterns[0] === 'cardio';
      if (!isCardio && nonCardioCount >= nonCardioLimit) continue;

      const offset = expRank * 2 + (intake.days_per_week % 3) + sessionIndex * 3 + slotIndex * 5;
      const ex = pickForSlot(slotDef, intake, excludeKeys, offset);
      if (!ex) continue;
      excludeKeys.add(ex.key);

      const kind = kindOf(slotDef.patterns[0]);
      const { sets, reps } = volumeFor(intake, kind);
      exercises.push({
        library_key: ex.key,
        name: ex.name,
        sets,
        reps,
        load: null,
        notes: ex.notes || null,
        pattern: ex.pattern,
        muscle_group: ex.muscle_group
      });
      if (!isCardio) nonCardioCount += 1;
    }

    return { name: tpl.name, notes: tpl.notes, exercises };
  });

  const notesParts = [
    `Plano ${intake.days_per_week}x por semana · ${LOCATION_LABELS[intake.location] || intake.location}`
  ];
  if (intake.limitations) notesParts.push(`Cuidados: ${intake.limitations}`);

  return {
    name: `${goal} · ${splitShort}`,
    goal,
    notes: notesParts.join(' · ').slice(0, 500),
    sessions: sessions.filter((s) => s.exercises.length > 0)
  };
}

/* ---------- Provedor de IA (OpenAI-compatible) ---------- */

function getAiConfig(env = process.env) {
  const apiKey = String(env.GRIMORIO_AI_API_KEY || '').trim();
  return {
    apiKey,
    baseUrl: String(env.GRIMORIO_AI_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/+$/, ''),
    model: String(env.GRIMORIO_AI_MODEL || 'gpt-4o-mini').trim(),
    timeoutMs: Number(env.GRIMORIO_AI_TIMEOUT_MS) > 0 ? Number(env.GRIMORIO_AI_TIMEOUT_MS) : 20000
  };
}

function isAiConfigured(env = process.env) {
  return Boolean(getAiConfig(env).apiKey);
}

function stripCodeFence(text) {
  let out = String(text || '').trim();
  const fence = out.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) out = fence[1].trim();
  const start = out.indexOf('{');
  const end = out.lastIndexOf('}');
  if (start >= 0 && end > start) out = out.slice(start, end + 1);
  return out;
}

// Valida e normaliza a resposta do provedor de IA. Lança Error se inválida.
function normalizeAiPlan(raw, intake) {
  if (!raw || typeof raw !== 'object') throw new Error('Resposta da IA não é um objeto JSON.');
  const rawSessions = Array.isArray(raw.sessions) ? raw.sessions : [];
  if (!rawSessions.length || rawSessions.length > 8) {
    throw new Error('Número de sessões inválido na resposta da IA.');
  }

  const sessions = rawSessions.map((session, sIdx) => {
    const name = cleanText(session?.name).slice(0, 80) || `Treino ${String.fromCharCode(65 + sIdx)}`;
    const rawExercises = Array.isArray(session?.exercises) ? session.exercises : [];
    if (!rawExercises.length || rawExercises.length > 15) {
      throw new Error(`Sessão "${name}" sem exercícios válidos na resposta da IA.`);
    }
    const exercises = rawExercises.map((item) => {
      const nameEx = cleanText(item?.name ?? item?.exercise ?? item?.nome).slice(0, 120);
      if (!nameEx) throw new Error('Exercício sem nome na resposta da IA.');
      const sets = Number(item?.sets ?? item?.series);
      if (!Number.isInteger(sets) || sets < 1 || sets > 20) {
        throw new Error(`Séries inválidas para "${nameEx}" na resposta da IA.`);
      }
      const repsRaw = item?.reps ?? item?.repeticoes;
      const reps = (typeof repsRaw === 'number' ? String(repsRaw) : cleanText(repsRaw)).slice(0, 40);
      if (!reps) throw new Error(`Repetições inválidas para "${nameEx}" na resposta da IA.`);
      const loadRaw = item?.load ?? item?.carga;
      const load = (typeof loadRaw === 'number' ? String(loadRaw) : cleanText(loadRaw)).slice(0, 40) || null;
      const notes = cleanText(item?.notes ?? item?.observacoes).slice(0, 500) || null;

      const lib = EXERCISES.find((ex) => ex.name.toLowerCase() === nameEx.toLowerCase()) || null;
      if (lib && !isExerciseAllowed(lib, intake)) {
        throw new Error(`Exercício "${nameEx}" não é compatível com o local, equipamentos ou limitações do aluno.`);
      }
      return {
        library_key: lib ? lib.key : null,
        name: lib ? lib.name : nameEx,
        sets,
        reps,
        load,
        notes: notes || (lib ? lib.notes : null),
        pattern: lib ? lib.pattern : null,
        muscle_group: lib ? lib.muscle_group : null
      };
    });
    return { name, notes: cleanText(session?.notes).slice(0, 300) || null, exercises };
  });

  const fallbackName = `${GOAL_LABELS[intake.goal] || intake.goal} · ${SPLIT_SHORT[intake.split] || intake.split}`;
  const name = cleanText(raw.name).slice(0, 120) || fallbackName;
  const notes = cleanText(raw.notes).slice(0, 500) || null;
  return { name, goal: GOAL_LABELS[intake.goal] || intake.goal, notes, sessions };
}

function buildAiPrompt(intake) {
  const library = listAllowedExercises(intake).map((ex) => ({
    name: ex.name, pattern: ex.pattern, muscle_group: ex.muscle_group, equipment: ex.equipment
  }));
  const request = {
    anamnese: {
      objetivo: intake.goal,
      nivel: intake.experience,
      linha_de_treino: intake.split,
      dias_por_semana: intake.days_per_week,
      local: intake.location,
      equipamentos: intake.equipment,
      limitacoes: intake.limitations || 'nenhuma'
    },
    biblioteca_permitida: library,
    formato_de_resposta: {
      name: 'nome do treino',
      notes: 'orientações gerais (opcional)',
      sessions: [
        {
          name: 'ex.: Treino A · Empurrar',
          notes: 'foco da sessão (opcional)',
          exercises: [
            { name: 'nome exato da biblioteca', sets: 3, reps: '8–12', load: null, notes: 'dica curta (opcional)' }
          ]
        }
      ]
    }
  };
  return [
    'Você é um profissional de educação física brasileiro especialista em prescrição de treinos.',
    'Monte um plano de treino personalizado para o aluno a partir da anamnese abaixo.',
    'Regras: responda SOMENTE com JSON válido (sem markdown, sem texto antes ou depois);',
    'use apenas exercícios da biblioteca_permitida; respeite os equipamentos liberados e as limitações;',
    'ajuste séries e repetições ao objetivo e ao nível; crie de 2 a 6 sessões;',
    'cada sessão deve ter de 4 a 7 exercícios; sets entre 1 e 20; reps como texto ("8–12", "10", "15 min");',
    'load deve ser null (o aluno informa a carga usada) ou uma orientação curta.',
    'Use exatamente o formato_de_resposta.',
    '',
    JSON.stringify(request)
  ].join('\n');
}

async function generateWithAI(intake, config, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.4,
        messages: [
          { role: 'system', content: 'Você responde apenas com JSON válido, sem markdown.' },
          { role: 'user', content: buildAiPrompt(intake) }
        ]
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Provedor de IA respondeu ${response.status}${detail ? `: ${detail.slice(0, 160)}` : ''}`);
    }
    const payload = await response.json();
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('Provedor de IA devolveu resposta vazia.');
    }
    let parsed;
    try {
      parsed = JSON.parse(stripCodeFence(content));
    } catch {
      throw new Error('Provedor de IA devolveu JSON inválido.');
    }
    return normalizeAiPlan(parsed, intake);
  } finally {
    clearTimeout(timer);
  }
}

// Ponto de entrada: tenta a IA (se configurada) e sempre tem o plano local como reserva.
async function generateWorkoutPlan(intake, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const config = getAiConfig(env);
  if (config.apiKey && typeof fetchImpl === 'function') {
    try {
      const plan = await generateWithAI(intake, config, fetchImpl);
      return { plan, source: 'ia', model: config.model };
    } catch (err) {
      const reason = err && err.name === 'AbortError'
        ? 'tempo esgotado ao chamar o provedor de IA'
        : (err && err.message) || 'falha desconhecida';
      console.warn('[Grimório] IA indisponível, usando gerador local:', reason);
      return { plan: buildLocalPlan(intake), source: 'local', fallback_reason: reason };
    }
  }
  return { plan: buildLocalPlan(intake), source: 'local' };
}

module.exports = {
  generateWorkoutPlan,
  buildLocalPlan,
  normalizeAiPlan,
  buildAiPrompt,
  getAiConfig,
  isAiConfigured,
  GOAL_VOLUME,
  VALID_INTAKE: { GOALS, EXPERIENCES, SPLITS, LOCATIONS }
};
