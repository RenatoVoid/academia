# Estado do Projeto — Grimório

## Fase atual
**Pivot de produto concluído localmente (não commitado/enviado):** o Grimório deixou de ser um SaaS de personal trainer e passou a ser **admin + aluno**. O aluno **cria a própria conta** em `/aluno`, responde a **anamnese** e recebe um treino gerado por **IA** (provedor compatível com OpenAI via env) ou pelo **gerador local determinístico** (fallback). Depois registra séries, comenta com o admin e **ajusta o próprio treino** (editar, trocar, remover, adicionar exercícios dentro do que local/equipamentos/limitações permitem). O admin (login por e-mail e senha) acompanha alunos, anamnese, registros e comentários, pode gerar novamente o treino e mantém as ferramentas de gestão (treinos, editor, ficha, backup, restauração).

- Suíte: `npm test` → **15/15** grupos verdes.
- Último commit/push: `614a95a` (Fase 8.3, publicada em `https://academia-production-7620309.up.railway.app/`). **O pivot está só no working tree**; commit/push são feitos pelo usuário no VS Code.
- Nada foi editado em `C:\Users\renat\Downloads\academia`.

## Estrutura de pastas
```
academia/
├── ESTADO.md
├── README.md
├── package.json
├── package-lock.json
├── .gitignore
├── data/                       (gerado em runtime; ignorado no Git)
│   └── grimorio.sqlite
├── server/
│   ├── server.js               (ponto de entrada; abre banco e sobe o Express)
│   ├── app.js                  (API + estáticos + rotas amigáveis + guards + trava Basic opcional)
│   ├── api.js                  (rotas REST /api; aluno por sessão/token, admin, IA)
│   ├── session.js              (cookies httpOnly grimorio_session e grimorio_aluno_session)
│   ├── store.js                (schema, migrações, contas/sessões, multi-tenant, anamnese, geração/aplicação de treino, ajustes, feedback, backup)
│   ├── options.js              (NOVO: enums/rótulos da anamnese, biblioteca e regras de compatibilidade)
│   ├── exercise-library.js     (NOVO: ~65 exercícios + filtros de local/equipamento/nível/restrições)
│   ├── workout-generator.js    (NOVO: plano local por templates, adaptador de IA, validação e fallback)
│   └── seed.js                 (demo: 7 alunos com anamnese, 5 treinos, 28 exercícios, 4 registros, 5 comentários; perfil Admin)
├── test/
│   └── api.test.js             (15 grupos de integração)
└── public/
    ├── index.html
    ├── assets/ (clover.svg, grimorio.svg)
    ├── css/ (design-system.css, layout.css, print.css)
    ├── js/
    │   ├── api.js              (cliente HTTP; funções do aluno, admin, IA)
    │   ├── login.js            (entrar/criar conta do admin)
    │   ├── layout.js           (navbar/sidebar, perfil e sair do admin)
    │   ├── dashboard.js
    │   ├── students.js         (CRUD de alunos, resumo da anamnese, “Gerar novo treino”, link individual)
    │   ├── workouts.js, workout-editor.js, workout-print.js
    │   ├── comments.js         (threads aluno ⇄ admin)
    │   ├── settings.js
    │   ├── student-view.js     (entrar/criar conta, onboarding, treino, ajustes, registro, feedback)
    │   ├── command-palette.js, modal.js, confirm.js, toast.js
    └── pages/
        ├── home.html           (landing: Sou aluno → /aluno; Sou admin → /login)
        ├── login.html, dashboard.html, students.html, workouts.html, workout-editor.html,
        │   workout-print.html, comments.html, settings.html
        └── student-view.html   (página standalone do aluno em /aluno e /aluno/:token)
```

## O que já funciona
- ✅ **Landing `/`**: `home.html` com duas portas — **Sou aluno** → `/aluno` e **Sou admin** → `/login`; rodapé com link para a página do aluno.
- ✅ **Aluno — conta própria**: em `/aluno` (sem sessão) há abas **Entrar** e **Criar conta** (`POST /api/student-auth/register` com nome, login, senha e confirmação). Login normalizado em minúsculas, único no servidor inteiro, 3–30 chars; senha ≥ 6 com `scrypt`; sessão no cookie próprio `grimorio_aluno_session`; botão **Sair**.
- ✅ **Anamnese (onboarding)**: formulário único obrigatório antes do treino — objetivo, experiência, linha de treino, dias/semana (1–7), local, equipamentos (quando não é academia) e limitações em texto (até 500). Seleção por cards; erro inline; botão **Gerar meu treino**. Com anamnese salva, o aluno pode **Refazer anamnese** ou **Gerar novo treino**.
- ✅ **Geração do treino**: `POST /api/student-area/onboarding` (sessão) ou `/student-area/:token/onboarding` valida a anamnese, chama `generateWorkoutPlan` e aplica o plano. Com `GRIMORIO_AI_API_KEY`, tenta o provedor OpenAI-compatível; em sucesso grava `source: 'ia'`; sem chave, erro, timeout, JSON inválido ou exercício incompatível, cai no gerador local (`source: 'local'`). O treino ativo anterior é arquivado; o novo nasce `ativo`, com `goal`, `notes` (inclui “Cuidados: …”) e sessões/exercícios da biblioteca (`library_key`, `pattern`, `muscle_group`, `sets`, `reps`, `load`, `notes`).
- ✅ **Área do aluno**: hero com resumo da anamnese, badge de origem do treino (**Gerado por IA** / **Gerado automaticamente** / **Montado pelo admin**) e **Ajustado por você** quando editado; abas de sessão (Treino A, B, C…); marcação de séries, carga usada e observações; registro do treino; histórico com threads aluno ⇄ admin; campo de comentário.
- ✅ **Ajustes do aluno**: por exercício — **Editar** (séries, repetições, carga, observações), **Trocar** (lista de alternativas compatíveis com a anamnese), **Remover**; por sessão — **Adicionar exercício** (lista de opções permitidas). Toda mutação retorna a árvore do treino (`workoutTree`) e marca `edited_by_student = true`. Exercícios fora do permitido são rejeitados com `Este exercício não é compatível com seu local, equipamentos ou limitações.`.
- ✅ **Registro e feedback do aluno**: `POST /student-area/executions` e `/feedback` (sessão ou token) com `author_role` sempre forçado para `'aluno'`.
- ✅ **Admin**: login/cadastro em `/login` e `/register` (e-mail + senha; primeiro cadastro assume a conta legada/demo; `DEMO_USER` = `admin@example.com` / `Admin`), dashboard, alunos, treinos, editor, ficha, comentários, configurações e busca Ctrl/Cmd+K. Em **Alunos**, a coluna **Acesso** virou **Anamnese** (mostra “Anamnese feita”/“Sem anamnese” + login quando houver); o modal do aluno mostra o **resumo da anamnese** e o botão **Gerar novo treino** (`POST /api/students/:id/generate-workout`), ou um aviso orientando o aluno a criar a conta em `/aluno` quando não há login; o cadastro de aluno pelo admin agora só cria o registro (o aluno se autocadastra) e mantém o link individual `/aluno/:token`.
- ✅ **IA plugável**: `GET /api/ai/status` (admin) informa provedor, `configured`, `model` e `base_url` (sem expor a chave). Env: `GRIMORIO_AI_API_KEY`, `GRIMORIO_AI_BASE_URL` (default `https://api.openai.com/v1`), `GRIMORIO_AI_MODEL` (default `gpt-4o-mini`), `GRIMORIO_AI_TIMEOUT_MS` (default `20000`).
- ✅ **Feedback do admin**: `addFeedback` aceita `'aluno'`, `'admin'` e o legado `'personal'` (gravado/normalizado como `'admin'`). Front-end admin trata qualquer `author_role !== 'aluno'` como admin, exibe “Você (admin)” / “Você respondeu” e envia `author_role: 'admin'`. Bolha do admin mantém a classe CSS histórica `.feedback-msg--personal`.
- ✅ **Compatibilidade mantida**: rotas antigas continuam (alunos, treinos, sessões, exercícios, execuções, feedback, perfil, backup, dashboard, reset); alunos criados pelo admin sem anamnese podem responder a anamnese pelo link individual por token; `/students/:id/access` (PUT/DELETE) fica como suporte para redefinir/remover login do aluno.
- ✅ **Backup/importação**: exporta/importa `onboarding`/`onboarding_completed_at`, `workouts.source` e `workouts.edited_by_student`; valida/normaliza a anamnese importada (inválida é descartada); `source` fora da lista vira `'admin'`; nunca exporta `login`/senha do aluno.
- ✅ **Seed demo atualizado**: 7 alunos (todos com anamnese preenchida), 5 treinos (`source: 'seed'`), 28 exercícios com metadados da biblioteca, 4 registros, 5 comentários com `author_role: 'admin'`; perfil padrão `Admin` / `admin@example.com`.
- ✅ **Testes**: 15/15 (`npm test`). Cobertura nova: autocadastro e login do aluno, unicidade global, anamnese via sessão e via token, geração local com filtragem de equipamentos/limitações, regeneração, `POST /students/:id/generate-workout`, `GET /ai/status`, opções/alternativas/edição/troca/remoção/adição de exercícios, isolamento entre alunos, feedback admin + legado, backup com anamnese/`source`, fallback de IA em erro HTTP/JSON inválido/exercício incompatível e combinações do gerador local.
- ✅ **Sintaxe**: `node --check` para todos os CJS de `server/` e checagem ESM (cópia `.mjs` + `node --check`) para todos os `public/js/*.js` — tudo OK.
- ✅ **Smoke headless (Edge + CDP)** contra servidor real com banco temporário: `/` → `/aluno` (criar conta) → anamnese (casa, halteres + elástico, “Dor no joelho”) → treino local (badge “Gerado automaticamente”) → editar séries/reps/carga → trocar por alternativa → adicionar e remover exercício → marcar série → registrar treino + comentário no histórico → `/aluno/:token` (modo link, sem botão Sair, com histórico); admin em `/register` (primeiro acesso) → `/dashboard` → `/students` (modal com resumo da anamnese + “Gerar novo treino”) → `/workouts`, `/comments`, `/settings`; sem erros de console e sem rolagem horizontal em 390 px. **Bug encontrado e corrigido nesse smoke:** o `#session-panel` ficava dentro do `<form id="execution-form">`, então os `<form>`s de ajuste (aninhados) eram descartados pelo parser HTML e os painéis de editar/trocar/remover/adicionar não apareciam; o painel de sessão foi movido para fora do formulário de registro (`student-view.js` e comentário no markup).

## Decisões técnicas (pivot)
- **Produto**: sem papel de personal trainer. O admin é uma conta administrativa/de suporte; o aluno é autossuficiente (conta própria, anamnese, treino gerado, ajustes, registro, feedback). Chaves internas `personalapp.*` do `sessionStorage` e classes `.feedback-msg--personal` foram mantidas por compatibilidade.
- **Nome/metadados**: Grimório em tudo que é visível; `package.json` description atualizada.
- **Banco**: novas colunas em `students` (`login`, `password_hash`, `onboarding`, `onboarding_completed_at`), tabela `student_sessions` (só hash SHA-256 do token), `workouts.source` (`ia|local|admin|seed`, default `admin`) e `workouts.edited_by_student` (0/1), `exercises.library_key/pattern/muscle_group`; migrações idempotentes (`ALTER TABLE` só quando a coluna falta, PRAGMA table_info).
- **Anamnese**: `normalizeOnboarding` valida objetivo, experiência, linha (`full_body|abc|upper_lower|abcd`), dias (1–7), local (`academia|casa|ar_livre`) e equipamentos (ignorados quando o local é academia); limitações em texto livre (≤ 500). Salva em JSON na coluna `onboarding` e marca `onboarding_completed_at`.
- **Geração**: `generateWorkoutPlan(intake, { env, fetchImpl })` → `{ plan, source: 'ia'|'local', model?, fallback_reason? }`. Plano normalizado `{ name, notes, sessions: [{ name, notes, exercises: [{ name, library_key, pattern, muscle_group, equipment, sets, reps, load, notes }] }] }`. O adaptador de IA envia system+user prompt (com a lista de exercícios permitidos e a anamnese), aceita JSON puro ou dentro de bloco markdown, usa `AbortController` para timeout e rejeita (fallback local) qualquer resposta com exercício desconhecido/incompatível ou campos inválidos.
- **Gerador local**: determinístico; escolhe exercícios da biblioteca permitidos para o local/equipamento/restrições, priorizando compostos por padrão de movimento e ajustando séries/repetições ao objetivo e nível; monta 2–4 sessões conforme dias/semana e linha escolhida (full body, ABC, upper/lower, ABCD).
- **Aplicação do treino**: `applyGeneratedWorkout` arquiva os treinos ativos do aluno e insere o novo (`status: 'ativo'`, `source`, `edited_by_student: 0`) em transação; usado por onboarding, regenerate e `POST /students/:id/generate-workout`.
- **Ajustes do aluno**: `getStudentExerciseOptions`, `getExerciseAlternatives`, `updateStudentExercise` (reusa `normalizeExercise`), `replaceStudentExercise` (valida `library_key` e compatibilidade; troca nome/metadados e limpa `load`), `deleteStudentExercise`, `addStudentExercise` (recebe `library_key`, `sets`, `reps`, `load`, `notes`; entra no fim da sessão). Todas exigem aluno ativo e exercício/sessão do treino ativo do próprio aluno.
- **Sessão do aluno**: autocadastro público (`POST /student-auth/register`) já abre sessão; login com `scrypt` e comparação em tempo constante; logout apaga a sessão; `GET /student-auth/me` devolve `{ id, name, login, status, goal, has_onboarding }` ou `null`. O objeto público do aluno nunca inclui `owner_id`, token, hash nem senha.
- **Feedback**: `author_role` válido na gravação = `aluno|admin|personal` (legado normalizado para `admin`); leitura normaliza `personal` → `admin`. Seed grava `admin`.
- **Login do aluno via link individual**: `/aluno/:token` continua funcionando para anamnese, treino, registro, feedback e ajustes, usando as mesmas funções de escopo (contexto resolvido pelo token em vez da sessão).
- **Admin**: `addFeedback` e `generate-workout` protegidos por sessão de admin; demais rotas de gestão inalteradas.

## Riscos e limitações conhecidas
- ⚠️ **IA real não testada com chave de verdade**: o adaptador segue o contrato `/chat/completions` da OpenAI e foi validado com `fetch` mockado (sucesso, erro HTTP, JSON inválido, exercício fora do permitido); provedores exóticos ou modelos que não devolvam JSON podem sempre cair no gerador local.
- ⚠️ **Gerador local** é baseado em templates e numa biblioteca fixa (~65 exercícios): planos são válidos e compatíveis, mas menos variados que uma IA; não há período/periodização nem progressão automática.
- ⚠️ **Login do aluno**: único no servidor inteiro (conflito 409 revela que o login existe em outra conta); sem “esqueci minha senha” — o aluno depende do admin para redefinir via suporte (`/students/:id/access`) ou do link individual. Senha mínima 6 (admin usa 8).
- ⚠️ **Sessões**: validade fixa de 30 dias, sem rotação deslizante; rate limit em memória (zera no restart, não compartilhado entre instâncias); sem 2FA nem troca de e-mail.
- ⚠️ **Link individual**: não expira sozinho; quem tiver o link acessa a área do aluno. Rotacionar invalida o antigo na hora.
- ⚠️ **Aluno inativo**: vê “Acompanhamento pausado”; não registra, não comenta e não responde anamnese, mas o link continua válido.
- ⚠️ **Backup**: não leva login/senha do aluno (por segurança); após importar/restaurar, os alunos precisam entrar pelo link ou criar conta/redefinir login. Importação valida estrutura, não integridade referencial de backups editados à mão.
- ⚠️ **Dados estáticos do seed**: `last_workout_days_ago` é coluna estática (vira 0 ao registrar); datas dos comentários do seed são fixas (indicador de 7 dias tende a zero com o tempo).
- ⚠️ **Editor de treino**: auto-save no `change` sem fila/flush no unload (última edição em voo pode se perder).
- ⚠️ **E2E de navegador** não versionada: o fluxo crítico foi validado com smoke headless (Edge + CDP) nesta rodada, mas não há suíte E2E permanente no repositório.

## Pendências / próximos passos
- Commitar e pushar o pivot pelo VS Code (o usuário faz); depois o Railway redeploya sozinho a partir da `main`. Conferir no app publicado: `/`, `/aluno` (cadastro → anamnese → treino → ajuste → registro), `/login` (admin), `/students` (anamnese + gerar novo treino), `/settings`.
- Configurar opcionalmente `GRIMORIO_AI_API_KEY` (e `GRIMORIO_AI_MODEL`/`GRIMORIO_AI_BASE_URL`) nas Variables do Railway; sem isso o app opera 100% com o gerador local.
- Avaliar: recuperação de senha/troca pelo próprio aluno, e-mail de verificação, expiração opcional do link individual, rate limit persistente, `trust proxy` configurável.
- Avaliar evolução do gerador: mais exercícios/variações, substituição inteligente por padrão de movimento, progressão de carga entre treinos, histórico de anamnese (hoje só guarda a última).
- Melhorias de UI/UX pendentes: flush do auto-save do editor, feedback visual “salvando/salvo”.
- Evoluções futuras: gráficos de evolução, notificações, PWA/offline, tema claro, backup automático.

## Como rodar local
- **Pré-requisito:** Node.js 22.13+ (testado no 26.15.1). `node:sqlite` embutido; única dependência: `express`.
- `npm install`; `npm start` → `http://localhost:3000`; `npm run dev` (watch); `npm test` (15 grupos, SQLite em memória/arquivo temporário; não toca no banco real).
- Banco padrão: `data/grimorio.sqlite` (criado sozinho com conta legada + seed; ignorado no Git). `GRIMORIO_DB` sobrescreve o caminho (`:memory:` funciona).
- **Admin demo (primeiro acesso):** `/register` assume a conta legada (`Admin` / `admin@example.com`) e você define a senha (mín. 8). Contas seguintes criadas em `/register` começam vazias.
- **Aluno:** `/aluno` → **Criar conta** → anamnese → treino gerado. O link individual de um aluno é `/aluno/<access_token>` (visível no painel / backup).
- **IA:** defina `GRIMORIO_AI_API_KEY` antes de `npm start`. Ex.: `$env:GRIMORIO_AI_API_KEY="sk-..."; npm start`.
- **Trava Basic opcional:** `$env:GRIMORIO_ACCESS_PASSWORD="sua-senha"; npm start` (usuário padrão `grimorio`, ou `GRIMORIO_ACCESS_USER`).

## Rotas e contratos principais (API real)
- **Públicas:** `GET /api/auth/status`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`; `GET /api/student-auth/me`, `POST /api/student-auth/register`, `POST /api/student-auth/login`, `POST /api/student-auth/logout`; `GET /api/student-area/:token` (+ `/executions`, `/feedback`, `/onboarding`, `/regenerate`, `/exercise-options`, `/exercises/:id/alternatives`, `PUT/DELETE /exercises/:id`, `/exercises/:id/replace`, `/sessions/:id/exercises`).
- **Aluno autenticado (cookie):** `GET /api/student-area`; `POST /api/student-area/executions`, `/feedback`, `/onboarding`, `/regenerate`; `GET /api/student-area/exercise-options`; `GET /api/student-area/exercises/:id/alternatives`; `PUT/DELETE /api/student-area/exercises/:id`; `POST /api/student-area/exercises/:id/replace`; `POST /api/student-area/sessions/:id/exercises`.
- **Admin (cookie):** todas as demais — `students` (CRUD, archive/reactivate, rotate-token, access, `generate-workout`), `ai/status`, `dashboard`, `profile`, `backup`, `backup/import`, `demo/reset`, `workouts`, `sessions`, `exercises`, `execution-logs`, `feedback`, `feedback-threads`.
- **Payloads:** `WorkoutTree` = `{ ...Workout, sessions: [{ ...Session, exercises: Exercise[] }] }`; `Workout.source ∈ 'ia'|'local'|'admin'|'seed'`; `Exercise` inclui `library_key`, `pattern`, `muscle_group`; `Student` inclui `login`, `has_access`, `onboarding`, `onboarding_completed`; `student` público = `{ name, goal, status, onboarding, onboarding_completed }`.
- **Área do aluno (getStudentArea):** `{ student: { name, goal, status, onboarding, onboarding_completed }, active_workout, executions }`, sem `owner_id`/token/senha; aluno inativo recebe `active_workout: null` e `executions: []`.
- **Feedback:** `{ id, owner_id, execution_log_id, author_role: 'aluno'|'admin', message, created_at }` (legado `personal` normalizado na leitura).
- **Erros:** validação 400; credenciais 401; não encontrado 404; conflito 409; rate limit 429; `{ error: "mensagem" }`; link inválido → `Link inválido ou expirado. Peça um novo link ao suporte.` (404).
- **Cliente (`public/js/api.js`)** inclui: `studentRegister`, `studentLogin`, `studentLogout`, `getStudentAuthMe`, `getStudentArea`, `getMyStudentArea`, `submitExecutionByToken`, `submitMyExecution`, `addFeedbackByToken`, `addMyFeedback`; sessão do aluno: `saveMyOnboarding`, `regenerateMyWorkout`, `getMyExerciseOptions`, `getMyExerciseAlternatives`, `updateMyExercise`, `replaceMyExercise`, `deleteMyExercise`, `addMyExercise`; link por token: `saveOnboardingByToken`, `regenerateWorkoutByToken`, `getExerciseOptionsByToken`, `getExerciseAlternativesByToken`, `updateExerciseByToken`, `replaceExerciseByToken`, `deleteExerciseByToken`, `addExerciseByToken`; admin: `generateStudentWorkout`, `getAiStatus` — além das funções administrativas já existentes (`setStudentAccess`/`removeStudentAccess` seguem como suporte).

## Deploy (Railway)
- Plano Free (sem cartão): US$ 5/mês de uso, 1 volume de 0,5 GB; serviço dorme após 5–10 min sem tráfego e acorda no acesso seguinte (pode dar 502 na primeira tentativa). Contas Trial podem ter volume apagado 30 dias após o fim dos créditos se não migrar para o Free.
- Config: `npm start` detectado pelo Railpack; escuta em `0.0.0.0:$PORT`; volume em `/data` + `GRIMORIO_DB=/data/grimorio.sqlite`; variáveis de IA opcionais; domínio `*.up.railway.app` com HTTPS (cookie `Secure` via `X-Forwarded-Proto: https`).
- Publicado até a Fase 8.3 em `https://academia-production-7620309.up.railway.app/`. O pivot só vai ao ar após commit/push do usuário.

## Decisões em aberto / histórico
- `rest_seconds` (descanso): fora do modelo desde a Fase 7; backups antigos com o campo importam e o campo é descartado.
- Nome do app: Grimório; prefixos internos `personalapp.*` mantidos.
- Histórico: Fases 0–8.3 (front-end, backend SQLite, login admin, multi-tenant, link individual, login do aluno criado pelo professor, landing, Configurações) seguem válidas como base; o pivot substitui o modelo de acesso do aluno (autocadastro) e adiciona anamnese, IA, gerador local, ajustes e geração pelo admin.
