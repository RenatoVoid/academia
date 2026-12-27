# Estado do Projeto — Grimório

## Fase atual
Fases 0–8.3 concluídas localmente: front-end completo, backend real (SQLite + API REST), login/cadastro multi-usuário do personal, **login próprio do aluno** (usuário + senha definidos pelo professor) e link individual `/aluno/:token`, landing pública `/` com as duas portas e Configurações reformuladas. Hospedagem escolhida: **Railway** (plano Free com volume persistente) — passo a passo documentado no `README.md`. Faltam o commit/push das mudanças locais (o usuário faz pelo VS Code) e o deploy em si (criar o projeto no Railway a partir do GitHub, anexar o volume e gerar o domínio).

## Estrutura de pastas
```
academia/
├── ESTADO.md
├── README.md
├── package.json
├── package-lock.json
├── .gitignore
├── data/                    (gerado em runtime; arquivos ignorados no Git)
│   └── grimorio.sqlite
├── server/
│   ├── server.js            (ponto de entrada; abre o banco e sobe o Express)
│   ├── app.js               (monta API + estáticos + rotas amigáveis + guards de sessão + trava Basic)
│   ├── api.js               (rotas REST /api: auth do personal e do aluno, área do aluno e API protegida)
│   ├── session.js           (cookies httpOnly: grimorio_session e grimorio_aluno_session)
│   ├── store.js             (schema, migrações, contas/sessões, multi-tenant, acesso do aluno e regras de negócio)
│   └── seed.js              (dados de demonstração e usuário legado)
├── test/
│   └── api.test.js          (suíte de integração com node:test — 12 grupos)
└── public/
    ├── index.html
    ├── assets/
    │   ├── clover.svg
    │   └── grimorio.svg
    ├── css/
    │   ├── design-system.css
    │   ├── layout.css
    │   └── print.css
    ├── js/
    │   ├── api.js           (cliente HTTP real, com tratamento de 401)
    │   ├── login.js         (tela de entrar/criar conta)
    │   ├── layout.js        (navbar/sidebar, perfil e sair)
    │   ├── dashboard.js
    │   ├── students.js      (inclui Acesso do aluno: usuário/senha, copiar/remover e link individual)
    │   ├── workouts.js
    │   ├── workout-editor.js
    │   ├── workout-print.js
    │   ├── comments.js
    │   ├── student-view.js  (área do aluno: login próprio em /aluno ou link individual /aluno/:token)
    │   ├── settings.js
    │   ├── command-palette.js
    │   ├── modal.js
    │   ├── confirm.js
    │   └── toast.js
    └── pages/
        ├── home.html        (landing pública em /: portas “Sou aluno” → /aluno e “Sou personal” → /login)
        ├── login.html
        ├── dashboard.html
        ├── students.html
        ├── workouts.html
        ├── workout-editor.html
        ├── workout-print.html
        ├── comments.html
        ├── student-view.html
        └── settings.html
```

## O que já funciona
- ✅ Shell do app: navbar, sidebar, menu mobile (drawer), identidade visual dark, avatar com iniciais, nome real do perfil no topo e botão **Sair**.
- ✅ Dashboard: indicadores, alunos que precisam de atenção, atividade recente e últimos comentários.
- ✅ Alunos: cadastro, edição, arquivamento/reativação, busca, filtro por status, avatar na lista, coluna **Acesso** (com login/sem acesso), estado vazio com CTA e deep links (`?buscar=`, `?aluno=`, `?novo=1`). O modal de aluno tem o bloco **Acesso do aluno**: usuário (3–30 chars, minúsculas, único global), senha (mín. 4; botão **Gerar** cria uma fácil de ditar; em branco na edição mantém a atual), **Copiar dados** (link `/aluno` + usuário + senha digitada), **Remover acesso** em 2 cliques e o **link individual** `/aluno/:token` (ícone do olho na tabela; **Copiar** e **Gerar novo link** revoga o antigo na hora).
- ✅ Treinos: lista por aluno, criar, duplicar, arquivar/ativar e excluir; editor com sessões e exercícios (séries, repetições, carga e observações), auto-save, reordenação e validação.
- ✅ Ficha de treino imprimível em `/workouts/:id/ficha`, com CSS de impressão próprio (sem a coluna de descanso); funciona em aba nova.
- ✅ Comentários: lista de conversas, busca, filtro por situação e resposta ao aluno.
- ✅ Área do aluno (`/aluno` com login próprio e `/aluno/:token` com link individual): página standalone (sem menu do personal), com duas entradas no mesmo `student-view.js` — em `/aluno` o aluno entra com **usuário + senha definidos pelo personal** (sessão em cookie próprio `grimorio_aluno_session`, botão **Sair**) e, se já houver sessão válida, a área abre direto; em `/aluno/:token` o token da URL identifica o aluno sem login. Mostra treino ativo, abas de sessão (Treino A, B, C…), marcação de séries, carga usada, registro de treino com comentário, histórico com thread aluno ⇄ personal e campo para novo comentário. Aluno inativo vê “Acompanhamento pausado”; link inválido/revogado vê “Link inválido ou expirado”. O token, `owner_id`, hash e senha nunca aparecem no conteúdo nem nas respostas.
- ✅ Página de entrada (`/`): landing pública com as duas portas — **Sou aluno** → `/aluno` e **Sou personal** → `/login` — e rodapé indicando o link individual. O login do personal (`/login`) ganhou link “Entre na área do aluno”.
- ✅ Login e cadastro do personal (`/login` e `/register`, mesma tela em dois modos): e-mail + senha, confirmação de senha no cadastro, validação inline, erro em `role="alert"`, loading no botão, redirect seguro de `?next=` (só caminhos internos, bloqueando `/login`, `/register`, `/api` e `/aluno`). No primeiro acesso de um banco sem contas, a tela força “Primeiro acesso” e avisa que o cadastro assume os dados de demonstração; com sessão ativa, `/login` redireciona para `/dashboard`. Botão **Sair da conta** na navbar e em Configurações. Corrigido `[hidden]` global para campos ocultos não aparecerem em formulários com `display:flex`.
- ✅ Autenticação e sessões: senha com `scrypt` (sal aleatório, sem dependências novas), cookie `grimorio_session` httpOnly/SameSite=Lax/Path=/ (30 dias; `Secure` quando HTTPS ou `X-Forwarded-Proto: https`), apenas hash SHA-256 do token no banco. `POST /api/auth/logout` apaga a sessão no servidor e limpa o cookie. `401` em rota protegida faz o cliente voltar para `/login?next=<tela>`; rotas da área do aluno não redirecionam para o login do personal. Rate limit de login: 10 falhas por IP + e-mail/login em 10 minutos → `429`. **Aluno** tem login próprio (senha também com `scrypt`; autenticação com custo equivalente para usuário inexistente), cookie separado `grimorio_aluno_session` (httpOnly/SameSite=Lax/30 dias), sessões na tabela `student_sessions` (só hash do token) e rate limit próprio (`IP|aluno:<login>`).
- ✅ Multi-tenant: cada conta enxerga e altera apenas os próprios dados; ids são globais (sequências em `meta` com piso no maior id existente). O primeiro cadastro assume a conta legada (id 1) e preserva os dados de demonstração; cadastros seguintes criam contas novas vazias. Contas nunca colidem em ids nem em links de aluno (inclusive ao importar backup de outra conta: ids e tokens em uso são realocados).
- ✅ Configurações (reformulada): pilha vertical limpa, sem cartões duplicados/atalhos extras — **Sua conta** (avatar, nome, e-mail somente leitura, contador, estado “alterações não salvas”, salvar e sair), **Acesso dos alunos** (passo a passo do usuário/senha e link `/aluno`, contador de alunos com login, atalhos para abrir `/aluno` e ver alunos), **Backup e dados** (resumo de alunos/treinos/registros/comentários, exportar/importar JSON e aviso de que credenciais não vão no backup) e **Restaurar demonstração** (zona de perigo isolada).
- ✅ Backup: exportação/importação versionada (version 2) via API, por conta, com validação; inclui o `access_token` de cada aluno, mas **não exporta login nem senha do aluno** (o snapshot remove `login`/`has_access`). Importar ou restaurar a demonstração zera os acessos por login/senha (o personal define de novo) e derruba as sessões de aluno do dono; os links individuais continuam válidos. Backups antigos com `rest_seconds` ou sem token importam normalmente (campo descartado; token é gerado); ids que colidem com outras contas são realocados e referências reescritas. Restaurar demonstração substitui só os dados da conta (mantém o e-mail; nome do perfil volta a “Personal Trainer”) e usa os próximos ids livres globais.
- ✅ Busca rápida com Ctrl/Cmd+K (alunos, treinos, páginas e ações), com navegação por teclado; a ação “Área do aluno” saiu do menu (agora é link individual na lista de alunos).
- ✅ Tempo de descanso removido de ponta a ponta (modelo, seed, validação, editor, área do aluno e ficha).
- ✅ Responsividade testada em desktop e celular (390 px e 360 px), sem rolagem horizontal; alvos de toque ajustados. Tela de login responsiva; navbar com botão Sair sempre visível.
- ✅ **Backend real**: Node 22.13+ / Express 4 + SQLite embutido (`node:sqlite`), arquivo `data/grimorio.sqlite` (ou caminho em `GRIMORIO_DB`). Schema criado sozinho e migrado automaticamente de bancos antigos (`ALTER TABLE` + backfill de `access_token`). Banco novo nasce com a conta legada + seed de demonstração (7 alunos, 5 treinos, 3 ativos, 28 exercícios, 4 registros, 5 comentários, perfil “Personal Trainer” / `personal@example.com`).
- ✅ **Front-end integrado à API**: `public/js/api.js` é o cliente HTTP (sessão por cookie `same-origin`; tratativa de `401` com redirect para login, exceto rotas públicas). O antigo `public/js/mock-api.js` foi removido.
- ✅ **Testes automatizados**: `npm test` (node:test, sem dependências novas) roda 12 grupos de integração contra servidor real + SQLite em memória/arquivo: seed/dashboard/estáticos, alunos, treinos/sessões/exercícios, execuções/feedback, perfil/backup/importação/restauração, persistência em arquivo, migração de banco antigo, trava Basic, contas (status/validações/cadastro assumindo legado/login/logout/rate limit/proteção de rotas), multi-tenant (isolamento, ids globais, importação entre contas, reset), área pública do aluno (token inválido, registro, feedback forçado como aluno, aluno inativo, sem treino ativo, rotação de link) e login do aluno (criação/validação do acesso, unicidade global do login, login/logout, cookie separado, isolamento entre alunos e entre personais, troca de login mantendo senha, troca de senha/remoção/arquivamento revogando sessões, rate limit, backup sem credenciais, páginas `/`, `/aluno` e `/aluno/:token`). Todos passando (12/12).
- ✅ **Trava opcional de acesso**: definindo `GRIMORIO_ACCESS_PASSWORD` (e opcionalmente `GRIMORIO_ACCESS_USER`, padrão `grimorio`) o servidor exige HTTP Basic Auth em todas as rotas (páginas + API), inclusive `/login`. Somou-se ao login por conta; sem a variável, fica desligada.
- ✅ **Robustez de rotas**: `/` serve a landing pública com as duas portas; `/login` e `/register` servem a tela de acesso do personal (e vão para `/dashboard` se já logado); `/aluno` é pública (login/área do aluno conforme sessão) e `/aluno/:token` é sempre pública. As páginas do personal (`/dashboard`, `/students`, `/workouts`, `/workouts/:id`, `/workouts/:id/ficha`, `/comments`, `/settings`) redirecionam para `/login?next=<url>` sem sessão. `/api/...` inexistente devolve JSON 404; arquivo estático inexistente devolve 404; rota sem extensão desconhecida cai no `index.html` (que aponta para `/dashboard`, e este pede login); JSON malformado no corpo devolve 400 amigável.
- ✅ Verificações técnicas: `npm test` 12/12; `node --check` nos arquivos CommonJS e checagem de sintaxe ESM nos módulos do front; validação HTTP/Edge headless e via CDP numa conta real: landing `/` (desktop e mobile), `/aluno` (login e área da Ana após autenticar), `/login` do personal (campos ocultos corrigidos), `/students` (coluna Acesso e modal), `/settings` (seções novas) e `/dashboard` (“Visão geral”), sem erros de console. A suíte E2E de navegador continua não versionada.
- ✅ Git: último commit `5fd5514` (“Grimorio: backend real, login, area do aluno por link e deploy Railway”) na `main`, sincronizada com `origin/main`; as mudanças desta fase (login do aluno, landing `/`, Configurações reformuladas, ajustes de conforto/UI, testes, README e este `ESTADO.md`) estão locais, ainda não commitadas/enviadas (o usuário faz commit/push pelo VS Code).

- ⚠️ E-mail da conta: vem do cadastro/login e é somente leitura em Configurações (não há alteração de e-mail, recuperação de senha, verificação por e-mail nem 2FA).
- ⚠️ Sessões: validade fixa de 30 dias (sem rotação/renovação deslizante); o logout revoga só a sessão atual. O rate limit de login é em memória (zera ao reiniciar o servidor e não é compartilhado entre instâncias).
- ⚠️ Link do aluno: não expira sozinho; só deixa de funcionar quando o personal gera um novo (rotaciona) ou o backup/restauração substitui o token. Quem tiver o link acessa a área daquele aluno (comportamento esperado do modelo “link secreto”).
- ⚠️ Login do aluno: o personal define a senha (não há “esqueci minha senha”/troca pelo próprio aluno); ele fala com o personal para trocar. O login é único no servidor inteiro, então a mensagem de conflito (409) revela que o usuário já existe em outra conta — aceitável para uso entre poucos personais, mas anotado. Não há limite de tentativas persistente (em memória, como no personal). Aluno inativo pode autenticar e vê “Acompanhamento pausado” (não registra nem comenta); arquivar o aluno revoga as sessões. Remover o acesso não invalida o link individual (e gerar novo link não invalida o login).
- ⚠️ Recuperação/2FA do personal também não existe (e-mail é somente leitura em Configurações).
- ⚠️ Aluno inativo: a área pública mostra só nome/objetivo/status e bloqueia registro/feedback (400); o link continua válido e volta a funcionar se o aluno for reativado.
- ⚠️ `last_workout_days_ago`: é uma coluna estática (valores do seed; vira `0` ao registrar execução) e não decai com o tempo nem é derivado das execuções — pendente de melhoria.
- ⚠️ Importação de backup: valida a estrutura (JSON, versão 2, arrays, ids e nome de alunos), realoca ids/tokens em colisão com outras contas, mas não valida integridade referencial nem valores de status; backups editados à mão podem gerar referências órfãs.
- ⚠️ Editor de treino: auto-save dispara no `change`; se a pessoa sair da página com uma requisição de save ainda em voo, a última edição pode se perder (sem fila/flush no unload).
- ⚠️ O seed de comentários tem datas fixas (16–18/12/2026), então o indicador `recent_comments` (últimos 7 dias) tende a mostrar 0 com o passar do tempo.
- ⚠️ Persistência/backup: SQLite local do servidor; não há sincronização em nuvem, backup automático nem cópia de segurança agendada. O backup JSON manual continua sendo a forma de exportar/migrar os dados. Credenciais de aluno (login/senha) não entram no backup; após importar/restaurar, os alunos voltam sem login até o personal definir de novo.
- ⚠️ Login do aluno é único no servidor inteiro: a mensagem de conflito (`409`) informa que o usuário já está em uso (pode existir em outra conta). Sem troca de senha pelo aluno (fale com o personal). Sessão de aluno expira em 30 dias sem renovação deslizante; remover acesso não invalida o link individual.

- ❌ Deploy público (Railway): hospedagem escolhida e passo a passo no `README.md` (“Deploy público no Railway”), mas o projeto ainda não foi criado/publicado — o app roda apenas localmente (porta 3000) e na rede local (`http://<IP>:3000`). Falta commitar/pushar, criar o projeto no Railway a partir do repositório, anexar o volume em `/data`, definir `GRIMORIO_DB=/data/grimorio.sqlite` e gerar o domínio HTTPS.
- ❌ Suíte automatizada de navegador (E2E): não versionada; houve apenas verificação manual/headless das páginas.
- ❌ Commit/push das mudanças desta fase (login do aluno, landing, Configurações, testes/docs): pendentes (responsabilidade do usuário).

## Decisões técnicas
- Nome do app: Grimório (rebrand de PersonalApp; chaves internas `personalapp.*` do `sessionStorage` foram mantidas onde ainda fazem sentido — seleção de aluno no editor/lista e data do último backup).
- Fonte: Inter para interface e JetBrains Mono para números/código (Google Fonts).
- Paleta: fundo `#0A0A0D`, superfícies `#14141A`/`#1E1E26`, carmesim `#C41E3A`, esmeralda `#10D97E`, texto `#F5F5F7`/`#9CA3AF`.
- Stack: Node 22.13+ (por causa do `node:sqlite` embutido), Express 4 e SQLite; front-end em HTML/CSS/JS vanilla com ES modules, sem frameworks e sem dependências novas além do `express`.
- Rotas amigáveis definidas em `server/app.js`: `/` (landing pública com as portas “Sou aluno” e “Sou personal”), `/login`, `/register` (públicas; redirecionam para `/dashboard` se já houver sessão), `/aluno` (login/área do aluno), `/aluno/:token` (pública, link individual), e as do personal `/dashboard`, `/students`, `/workouts`, `/workouts/:id`, `/workouts/:id/ficha`, `/comments` e `/settings` (exigem sessão → 302 `/login?next=<url>`); API em `/api`.
- Banco: schema em `server/store.js` com tabelas `meta`, `users`, `students`, `workouts`, `workout_sessions`, `exercises`, `execution_logs`, `execution_exercises`, `feedback`, `sessions`; `users.password_hash` (nullable: usuário legado sem senha pode ser assumido), `students.access_token` (único, indexado); sem FOREIGN KEY declarada (integridade e cascatas ficam no código); WAL ativo; `busy_timeout` 5s. `createStore` faz migrações idempotentes (`ALTER TABLE` para colunas novas, criação de `sessions`, backfill de `access_token` para alunos sem token) e, se o banco não tem nenhum usuário, cria o usuário legado `DEMO_USER` + seed demo.
- Sequências de id: contadores em `meta` (`studentsSeq`, `workoutsSeq`, `sessionsSeq`, `exercisesSeq`, `executionsSeq`, `feedbackSeq`) com piso no maior id existente + 1; ids são globais entre contas (não reaproveitam ids de treinos/exercícios excluídos); exportação/importação preservam esses contadores; `seedDemo` reinicia os contadores para o piso global antes de inserir (primeira conta mantém 1..7; contas seguintes usam os próximos ids livres).
- Contas: `createUser` valida nome (máx. 60), e-mail normalizado em minúsculas (máx. 150, formato básico) e senha (8–200); e-mail duplicado → 409. Se ainda não há usuário com senha e existe usuário legado (sem `password_hash`), o primeiro cadastro atualiza a linha legada (mesmo id/dono dos dados). Demais cadastros criam novo usuário com id `MAX(id)+1`. `authenticate` usa `scrypt` + comparação em tempo constante e devolve sempre `E-mail ou senha inválidos.` (401) sem revelar qual campo errou (inclusive para e-mail inexistente, com custo equivalente).
- Sessões: token aleatório (32 bytes base64url) entregue no cookie `grimorio_session`; banco guarda SHA-256 do token com `created_at`/`expires_at` (30 dias). `getUserBySession` valida expiração; `createSession` limpa sessões expiradas; `deleteSession` remove a sessão do logout. `server/session.js` centraliza cookies, `Secure` quando `req.secure` ou `X-Forwarded-Proto: https`, e limpeza no logout.
- Multi-tenant: `store.forOwner(ownerId)` devolve um escopo fechado sobre o dono (cacheado); todas as rotas protegidas usam `req.scope` (via middleware de sessão que também preenche `req.user`). Funções de domínio filtram pelo dono em leituras/escritas; acesso a registro de outra conta vira 404/`null`/`[]`, nunca 403. Perfil: `getProfile`/`updateProfile` leem/gravam `users`; `PUT /profile` só altera `name` (e-mail é o da conta).
- Reset de demonstração: `POST /api/demo/reset` restaura as coleções do dono (seed) e o nome do perfil para “Personal Trainer”, mantendo o e-mail da conta e sem afetar outras contas; os ids do seed usam o próximo id livre global (não colidem com outras contas).
- Regra preservada: excluir treino remove sessões e exercícios em cascata, mas mantém execuções e feedback no histórico (aparecem sem nome de treino/sessão); excluir sessão remove só exercícios da sessão; excluir exercício mantém o snapshot de nome nas execuções antigas.
- API: `/api` em `server/api.js`; corpo JSON até 10 MB; erros de regra como `{ error: "mensagem" }` com 400 (validação) ou 404 (não encontrado), 409 (e-mail já cadastrado), 429 (muitas tentativas de login) e 500 genérico para falhas inesperadas; mensagens em português iguais às do antigo mock.
- Rotas públicas da API: `/api/auth/status` (`{ has_users, can_claim, legacy_email, legacy_name }`), `/api/auth/register` (cria conta + já abre sessão), `/api/auth/login`, `/api/auth/logout`, `/api/auth/me` (usuário da sessão ou `null`, sempre 200); do aluno: `/api/student-auth/me` (aluno da sessão ou `null`), `/api/student-auth/login`, `/api/student-auth/logout`, `/api/student-area` (+ `/executions`, `/feedback`, autenticadas só pelo cookie de aluno; 401 `{ error: 'Entre para continuar.' }`) e `/api/student-area/:token` (+ `/executions`, `/feedback`, link individual). O restante de `/api` passa pelo middleware de sessão do personal → `401 { "error": "Faça login para continuar." }`.
- Acesso do aluno (API do personal): `PUT /api/students/:id/access` com `{ login, password }` cria/atualiza (senha vazia mantém a atual; login normalizado em minúsculas, 3–30 chars `[a-z0-9][a-z0-9._-]{2,29}`, único global → 409 `Este login já está em uso. Escolha outro.`; senha 4–100; sem senha quando ainda não há → 400) e devolve o `Student` (com `login`, `has_access`; nunca `password_hash`); `DELETE /api/students/:id/access` remove login/senha e sessões, mantendo o link individual. Trocar a senha, remover acesso ou arquivar o aluno revoga todas as sessões de aluno daquele aluno.
- Sessão no cliente: `public/js/api.js` fala `fetch` com `/api` (`credentials: 'same-origin'`). Em `401` de rota protegida, redireciona para `/login?next=<pathname+search>` e rejeita com `Error('Sua sessão expirou. Entre novamente.')`; são públicas para o cliente `/auth/*`, `/student-auth/*`, `/student-area` e `/student-area/*` (login/cadastro/logout e área do aluno tratam o erro localmente — o aluno nunca é mandado ao login do personal).
- Tela de login/cadastro: `login.html` + `login.js` standalone (sem `layout.js`); consulta `/auth/status`, força o modo “Primeiro acesso” quando não há contas, pré-preenche nome/e-mail legados, alterna modos quando já há conta e redireciona para `/dashboard` se `GET /auth/me` devolver usuário. O `?next=` só aceita caminho interno da mesma origem, bloqueando `/login`, `/register`, `/api` e `/aluno`.
- Área do aluno: `students.access_token` é um segredo aleatório (24 bytes base64url = 32 caracteres), único globalmente, gerado na criação/migração/importação; `rotateStudentToken(id)` gera outro e invalida o anterior. `getStudentArea(token)` devolve `null` para token inválido; para aluno ativo devolve `{ student: { name, goal, status }, active_workout, executions }` com campos internos (`owner_id`) removidos em qualquer nível; aluno inativo recebe apenas `student` + `active_workout: null` + `executions: []`. `submitExecutionByToken` ignora `workout_id` do cliente e usa o treino ativo do aluno; `addFeedbackByToken` só aceita `execution_log_id` do próprio aluno e força `author_role: 'aluno'`. As respostas públicas nunca incluem o token nem `owner_id`.
- Login do aluno (Fase 8.3): **decidido e implementado** — credenciais criadas pelo personal em Alunos (`PUT /students/:id/access`: login global único + senha `scrypt`), tabela `student_sessions` (hash SHA-256 do token) e cookie próprio `grimorio_aluno_session`. Em `/aluno`, `student-view.js` opera em modo sessão (login/área/logout) e em `/aluno/:token` em modo token, com os mesmos adaptadores (`getMyStudentArea`/`submitMyExecution`/`addMyFeedback` × `getStudentArea`/`submitExecutionByToken`/`addFeedbackByToken`). Em 401 de sessão a área volta ao formulário de login local (sem redirecionar ao login do personal).
- Landing e Configurações (Fase 8.3): `/` virou `public/pages/home.html` (duas portas, sem JS); Configurações foi reorganizada em pilha vertical (Conta, Acesso dos alunos, Backup e dados, Restaurar demonstração), removendo duplicações e atalhos antigos; a coluna **Acesso** foi adicionada à tabela de alunos; “Dashboard” passou a “Visão geral” em título, menu e paleta; o card “Aguardando resposta” usa as threads que aguardam resposta (não mais `recent_comments`); `[hidden]` global garante que campos ocultos do login não apareçam.
- Front-end do aluno: `student-view.html` standalone (navbar simples “Área do aluno”, sem sidebar) com `<meta name="robots" content="noindex, nofollow">`; `student-view.js` detecta o modo pelo caminho (`/aluno/:token` → token; `/aluno` → sessão via `/student-auth/me`), sem seletor/simulação.
- Backup JSON v2 (via API): formado por `app`, `kind`, `version`, `exported_at` e `data` (snapshot v2 com as coleções, perfil e contadores `*Seq`); importa string JSON, o objeto exportado ou um snapshot v2 cru; valida tudo antes de trocar dados em transação. O snapshot **não inclui `login` nem senha do aluno** (somente o `access_token` do link individual); ao importar/restaurar demo os acessos por login ficam em branco e as sessões de aluno do dono são revogadas. A importação mantém ids e tokens quando estão livres; em colisão com qualquer conta, realoca ids a partir do maior id existente + 1 (reescrevendo referências entre as coleções) e gera token novo (tokens de backup antigo ausentes também ganham token novo).
- Trava opcional: HTTP Basic (`GRIMORIO_ACCESS_USER`/`GRIMORIO_ACCESS_PASSWORD`) ativada somente quando a senha está definida; comparação em tempo constante; protege páginas e API antes do login por conta.
- Testes: `node --test` com servidor Express efêmero, cliente HTTP com “cookie jar” (captura `Set-Cookie` de `grimorio_session` e `grimorio_aluno_session` e limpa no logout) e SQLite `:memory:`/arquivo temporário; `withApp` registra a conta padrão (que assume a demo) e `withAnonApp` sobe o app sem sessão para testar auth/401/área do aluno.
- Repositório GitHub: `RenatoVoid/academia`, branch `main`, remoto `origin`; commits e push são feitos pelo usuário no VS Code.
- Deploy (Railway, plano Free): o Railpack detecta o projeto Node pelo `package.json` e roda `npm start`; `server/server.js` escuta explicitamente em `0.0.0.0` na porta de `PORT` (injetada pelo Railway; padrão 3000); o SQLite fica no volume persistente montado em `/data` via `GRIMORIO_DB=/data/grimorio.sqlite`; o cookie de sessão ganha `Secure` pelo `X-Forwarded-Proto: https` do proxy do Railway. Não há `railway.json`/`railway.toml` (Config as Code está depreciado pelo Railway; a configuração fica no dashboard). Plano Free: US$ 5/mês de uso, sem cartão, 1 volume de 0,5 GB, serviço dorme após 5–10 min sem tráfego e acorda no próximo acesso (primeiro acesso pode demorar ou dar 502); contas novas têm 30 dias de Trial e depois é preciso passar para o plano Free. Alternativas avaliadas: Oracle Cloud Always Free (VM grátis para sempre, exige cartão só para validação) e Cloudflare Quick Tunnel (link HTTPS temporário, sem conta, só com o PC ligado); Render Free não tem disco persistente para SQLite.

## Pendências / bugs conhecidos
- Deploy público (Railway): commitar e pushar o código para o GitHub; criar o projeto no Railway a partir do repositório; anexar volume em `/data`; definir `GRIMORIO_DB=/data/grimorio.sqlite` (opcional `GRIMORIO_ACCESS_PASSWORD` e `RAILWAY_RUN_UID=0` se houver erro de permissão); gerar o domínio `*.up.railway.app` (conferir a target port se der 502); criar a conta de personal imediatamente (a URL é pública e o primeiro cadastro assume a demo); testar login e `/aluno/:token` no celular. Após os 30 dias de Trial, passar para o plano Free em Plans e acompanhar a política de retenção do volume de Trial; exportar backups JSON periodicamente.
- Git: commitar e enviar as mudanças desta fase (login próprio do aluno, landing `/`, Configurações reformuladas, testes, README e `ESTADO.md`) — o usuário faz pelo VS Code.
- Conta: permitir alterar e-mail, recuperação de senha e (se fizer sentido) verificação/2FA.
- Sessões/segurança: avaliar renovação deslizante ou rotação de sessão, limite de sessões por conta, rate limit persistente/compartilhado se rodar com múltiplas instâncias, `trust proxy` configurável para `X-Forwarded-Proto`/IP real atrás de proxy.
- Link do aluno: avaliar expiração opcional do link e/ou histórico de links revogados; hoje é “secreto e rotacionável” sem prazo.
- `last_workout_days_ago`: derivar das execuções (dias desde o último `performed_at`) em vez de coluna estática/manter atualização consistente.
- Importação de backup: validar integridade referencial/status (ou documentar explicitamente que aceita dados legados órfãos).
- Editor: flush/fila no auto-save para não perder a última edição ao navegar; feedback visual de “salvando/salvo”.
- Testes: suíte E2E de navegador (ex.: Playwright) cobrindo fluxos reais das páginas (login, cadastro, área do aluno no celular).
- Evoluções futuras (fora do escopo atual): gráficos de evolução, notificações, PWA/offline, tema claro e backup automático em nuvem.

## Próximo passo
Publicar no Railway: commitar/pushar tudo pelo VS Code, criar o projeto em railway.com a partir do repositório, anexar o volume em `/data`, definir `GRIMORIO_DB=/data/grimorio.sqlite`, gerar o domínio HTTPS, fazer o “Primeiro acesso” imediatamente e testar login, cadastro de aluno + **Acesso do aluno** (entrar em `/aluno` pelo celular) e link `/aluno/:token`. Passo a passo completo no `README.md` (“Deploy público no Railway”).

## Decisões em aberto
- rest_seconds (descanso): **fora** do modelo — removido de ponta a ponta na Fase 7 a pedido do usuário; backups antigos com o campo importam normalmente e o campo é descartado. Pendente apenas de confirmação sua se permanece fora ou se volta.
- Nome do app: **Grimório** — confirmado (rebrand de PersonalApp; chaves internas `personalapp.*` mantidas por compatibilidade).
- Escopo do polish: polish visual/UX das Fases 5–7 concluído; próximo ciclo (feedback visual do auto-save, acessibilidade dos formulários, eventuais ajustes de texto) fica depois do deploy, salvo priorização diferente.
- Autenticação (Fase 8.2): **decidida e implementada** — cadastro/login completo com múltiplos personais, primeiro cadastro assume a conta legada (demo), sessão por cookie httpOnly e senha com `scrypt`.
- Link do aluno (Fase 8.2): **decidido e implementado** — token aleatório por aluno em `/aluno/:token`, rotacionável pelo personal (o antigo é invalidado) e sem expiração automática; o aluno inativo vê a área pausada. Complementado na Fase 8.3 pelo login próprio do aluno em `/aluno` (o link individual continua como alternativa sem login).
- Acesso do aluno (Fase 8.3): **decidido e implementado** — o professor/personal cria usuário + senha por aluno em Alunos (login único global, senha `scrypt`, sessão em cookie separado `grimorio_aluno_session`/tabela `student_sessions`); aluno inativo autentica mas vê a área pausada; sem recuperação de senha pelo aluno (fale com o personal).
- Hospedagem/banco: **decidida** — Railway no plano Free (sem cartão) com SQLite em volume persistente de 0,5 GB montado em `/data`; US$ 5/mês de uso e serviço dorme após 5–10 min sem tráfego (acorda no próximo acesso). Deploy pendente de execução pelo usuário (commit/push no GitHub + painel do Railway). Alternativas anotadas: Oracle Cloud Always Free (mais estável a longo prazo, mas exige cartão para validação) e Cloudflare Quick Tunnel (temporário, só com o PC ligado).

## Como rodar local
- **Pré-requisito:** Node.js 22.13 ou superior (usa `node:sqlite` embutido; testado no Node 26.15.1). Sem dependências nativas novas.
- **Comandos (na raiz do projeto):**
  - `npm install`
  - `npm start` — sobe o servidor em `http://localhost:3000`.
  - `npm run dev` — sobe com `node --watch` (reinicia ao salvar arquivos do servidor).
  - `npm test` — roda a suíte de integração (`test/api.test.js`, 12 grupos) contra SQLite em memória/arquivo temporário; não toca no banco real.
- **Banco de dados:**
  - Padrão: `data/grimorio.sqlite` (criado automaticamente na primeira execução com a conta legada + seed de demonstração; a pasta `data/` é ignorada pelo Git).
  - Variável `GRIMORIO_DB` sobrescreve o caminho (ex.: `GRIMORIO_DB=C:\temp\grimorio.sqlite` ou `:memory:`).
  - Para zerar os dados de uma conta, use “Restaurar demonstração” em Configurações ou `POST /api/demo/reset`. Para apagar todas as contas e recomeçar do zero, apague o arquivo com o servidor parado.
- **Porta:** 3000 por padrão (variável `PORT`). Acesse `http://localhost:3000`; na mesma rede, `http://<IP-da-sua-máquina>:3000` (o servidor escuta em todas as interfaces). No ambiente atual, na rede local o IP já testado foi `192.168.100.18` (pode mudar conforme a rede).
- **Primeiro acesso:** abra `/login` (ou `/`): sem contas cadastradas, a tela abre em “Primeiro acesso” e o cadastro assume a conta legada e os dados de demonstração. Depois disso, novas contas entram pela tela normal de cadastro e começam vazias.
- **Trava de senha opcional (HTTP Basic):**
  - PowerShell: `$env:GRIMORIO_ACCESS_PASSWORD="sua-senha"; npm start`
  - Bash: `GRIMORIO_ACCESS_PASSWORD=sua-senha npm start`
  - Usuário opcional: `GRIMORIO_ACCESS_USER` (padrão `grimorio`). Sem a senha definida, a trava fica desligada (padrão local).
- **Rotas principais:**
  - `/` — página de entrada pública com as duas portas: **Sou aluno** (`/aluno`) e **Sou personal** (`/login`).
  - `/login` e `/register` — tela de acesso do personal (entrar / criar conta / primeiro acesso). Com sessão ativa, vão para `/dashboard`.
  - `/aluno` — login do aluno (usuário + senha definidos pelo personal); com sessão de aluno ativa, abre direto a área dele (treino ativo, marcação de séries, carga usada, registro, comentário e histórico) com botão **Sair**.
  - `/aluno/:token` — área do aluno por link individual (sem login): mesmo conteúdo do item acima. Token inválido → “Link inválido ou expirado”; aluno inativo → “Acompanhamento pausado”.
  - `/dashboard` — visão geral: indicadores (alunos ativos, em risco, comentários aguardando resposta, treinos ativos), alunos que precisam de atenção, atividade recente e últimos comentários.
  - `/students` — lista de alunos com busca, filtro por status, coluna Acesso (login ou “sem acesso”), cadastro/edição em modal, bloco Acesso do aluno (usuário/senha/gerar/copiar/remover), arquivar/reativar, link individual (abrir/copiar/gerar novo). Aceita `?buscar=`, `?status=`, `?aluno=ID` e `?novo=1`.
  - `/workouts` — treinos do aluno selecionado, agrupados em Ativos / Rascunhos / Arquivados; criar, duplicar, ativar, arquivar e excluir. Aceita `?student=ID` e `?novo=1`.
  - `/workouts/:id` — editor do treino: informações gerais, sessões (Treino A, B, C…), exercícios com auto-save, reordenação, duplicar, ativar, arquivar, excluir e link para a ficha imprimível.
  - `/workouts/:id/ficha` — ficha de treino imprimível (página sem o shell; imprime ou salva em PDF).
  - `/comments` — conversas aluno ⇄ personal, busca, filtro e resposta. Aceita `?filtro=aguardando|respondidos` e `?thread=ID`.
  - `/settings` — organizada em pilha: sua conta (avatar, nome, e-mail somente leitura, sair), acesso dos alunos (passo a passo + contador de alunos com login), backup e dados (resumo, exportar/importar JSON) e restaurar demonstração.
  - `/pages/<arquivo>.html`, `/css/*`, `/js/*`, `/assets/*` — arquivos estáticos servidos diretamente de `public/`; arquivo inexistente devolve 404.
  - `/api/...` — API REST (detalhada abaixo); rota de API inexistente devolve JSON 404.
  - Qualquer outra rota sem extensão cai no `index.html`, que redireciona para `/dashboard`.
- **Contas e dados:** cada conta de personal (nome/e-mail/senha) tem seu próprio espaço; cada aluno pode entrar em `/aluno` com o login/senha que o personal definiu em Alunos e/ou pelo link individual `/aluno/:token`. Use Exportar/Importar backup em Configurações para migrar dados entre contas ou servidores (o backup não leva login/senha de aluno).

## Contratos da API real (server + public/js/api.js)

Documentação do comportamento atual do backend (`server/store.js` + `server/api.js` + `server/session.js`) e do cliente (`public/js/api.js`).

### Convenções gerais
- Base: `/api`; requisições e respostas em JSON (UTF-8); corpo JSON limitado a 10 MB; `Content-Type: application/json` nas requisições com corpo.
- Erros de regra: HTTP 400 (validação), 401 (sem sessão/credenciais inválidas), 404 (não encontrado), 409 (e-mail já cadastrado), 429 (muitas tentativas de login), corpo `{ "error": "mensagem em português" }`; erro inesperado: HTTP 500 `{ "error": "Erro interno do servidor." }` com log no servidor; JSON malformado no corpo: HTTP 400 `{ "error": "JSON inválido no corpo da requisição." }`; rota de API inexistente: HTTP 404 `{ "error": "Rota da API não encontrada." }`.
- Sucesso: HTTP 200 com o JSON do objeto/array/booleano `true` correspondente; funções que retornam `null` ou `[]` devolvem isso com HTTP 200.
- Autenticação: cookie `grimorio_session` (httpOnly, SameSite=Lax, Path=/, 30 dias; `Secure` em HTTPS/X-Forwarded-Proto https) para o personal e cookie separado `grimorio_aluno_session` (mesmas flags) para o aluno. Rotas protegidas do personal sem sessão válida → `401 { "error": "Faça login para continuar." }`; `/api/student-area` sem sessão de aluno → `401 { "error": "Entre para continuar." }`. Rotas públicas: `/api/auth/*`, `/api/student-auth/*` e `/api/student-area*`.
- Multi-tenant: todas as rotas protegidas operam no escopo do usuário da sessão (`req.scope = store.forOwner(req.user.id)`); perfil, alunos, treinos, registros, comentários, dashboard, backup e reset são por conta. Acesso a dado de outra conta equivale a “não existe” (`null`/`[]`/404). Ids são globais entre contas.
- Normalização de texto: `null`/`undefined` → `null`; `trim`; string vazia vira `null` (campos opcionais). Obrigatórios rejeitam texto vazio com a mensagem específica.
- `id` é número inteiro; ids inexistentes/inválidos em leituras retornam `null`/`[]`; em mutações retornam 404.
- Datas são strings ISO 8601 geradas no servidor (`new Date().toISOString()`); datas do seed mantêm os valores originais.
- Persistência: cada mutação é gravada imediatamente no SQLite (transações `BEGIN IMMEDIATE` nas operações com mais de uma escrita). Não existe persistência adiada em `pagehide`/`visibilitychange`.

### Autenticação e sessões
- `GET /auth/status`: `{ has_users: boolean, can_claim: boolean, legacy_email: string|null, legacy_name: string|null }`. `can_claim` é `true` quando não há usuário com senha e existe usuário legado (sem `password_hash`) — típico de banco novo ou da fase sem login; nesse caso `legacy_*` traz nome/e-mail da conta legada.
- `POST /auth/register`: corpo `{ name, email, password }`. Validações (400): `Nome é obrigatório.`, `Nome muito longo (máx. 60).`, `E-mail é obrigatório.`, `E-mail muito longo (máx. 150).`, `Informe um e-mail válido.`, `A senha deve ter pelo menos 8 caracteres.`, `Senha muito longa (máx. 200).`; e-mail já usado por outra conta → `Este e-mail já está cadastrado. Faça login ou use outro e-mail.` (409). E-mail é normalizado (trim + minúsculas). No primeiro cadastro (sem usuários com senha), assume a conta legada: atualiza nome/e-mail/senha da linha existente e mantém todos os dados/dono. Nos demais, cria usuário novo (id `MAX(id)+1`) com espaço vazio. Cria sessão e devolve `{ id, name, email, cref, created_at }` (nunca o hash) + `Set-Cookie`.
- `POST /auth/login`: corpo `{ email, password }`. Credenciais erradas (e-mail inexistente, sem senha ou senha errada) → 401 `E-mail ou senha inválidos.`. Limite: 10 falhas por IP + e-mail (normalizado) em 10 minutos → 429 `Muitas tentativas de login. Aguarde alguns minutos e tente de novo.` (outros e-mails/IPs não são afetados); login certo zera o contador. Devolve o usuário + `Set-Cookie`.
- `POST /auth/logout`: apaga a sessão atual no banco (se houver cookie) e envia `Set-Cookie` de limpeza; devolve `true`.
- `GET /auth/me`: devolve o usuário da sessão `{ id, name, email, cref, created_at }` ou `null` (sempre 200; não é erro estar sem sessão).

### Área pública do aluno (por token)
- `GET /student-area/:token`: devolve `null` (HTTP 200) para token inválido/substituído. Para token válido:
  - aluno **ativo**: `{ student: { name, goal, status: 'ativo' }, active_workout: WorkoutTree|null, executions: ExecutionLogEnriched[] }` (execuções do aluno, mais recentes primeiro; `active_workout` é o treino ativo do aluno ou `null`);
  - aluno **inativo**: `{ student: { name, goal, status: 'inativo' }, active_workout: null, executions: [] }`.
  - Campos internos (`owner_id`) são removidos de todos os níveis; o token nunca aparece na resposta.
- `POST /student-area/:token/executions`: corpo `{ session_id, exercises: [{ exercise_id, sets_done, load_used? }] }` (o `workout_id` enviado pelo cliente é ignorado). Token inválido → 404 `Link inválido ou expirado. Peça um novo link ao seu personal.`; aluno inativo → 400 `A área do aluno está indisponível (aluno inativo).`; sem treino ativo → 400 `Nenhum treino ativo no momento.`; depois aplicam-se as validações de `submitExecution` (sessão do treino ativo, exercícios da sessão, séries etc.). Devolve o `ExecutionLogEnriched` criado (sem `owner_id`).
- `POST /student-area/:token/feedback`: corpo `{ execution_log_id, message }`. Token inválido → 404 (mesma mensagem acima); aluno inativo → 400; registro que não existe, não é do dono ou não é do próprio aluno → 404 `Registro de treino não encontrado.`; `author_role` é sempre forçado a `'aluno'` (qualquer valor enviado é ignorado). Demais validações de `addFeedback` (mensagem obrigatória, até 1000). Devolve o `Feedback` criado (sem `owner_id`).
- `POST /students/:id/rotate-token` (protegida): gera novo `access_token` (invalida o link antigo na hora) e devolve o `Student` atualizado. 404 se o aluno não existir na conta.
- `PUT /students/:id/access` (protegida): corpo `{ login, password? }`. Login obrigatório (se omitido/vazio numa edição, mantém o atual), 3–30 chars no padrão `^[a-z0-9][a-z0-9._-]{2,29}$` após trim + minúsculas (`O login deve ter de 3 a 30 caracteres: letras sem acento, números, ponto, hífen ou sublinhado.`, 400); senha obrigatória se ainda não há (`Defina uma senha para o aluno.`, 400), 4–100 (`A senha do aluno deve ter pelo menos 4 caracteres.`, `Senha do aluno muito longa (máx. 100).`, 400); senha vazia/ausente em quem já tem mantém a atual; login já usado por qualquer aluno de qualquer conta → 409 `Este login já está em uso. Escolha outro.`; trocar a senha revoga as sessões do aluno; devolve o `Student` atualizado.
- `DELETE /students/:id/access` (protegida): apaga `login` e `password_hash` do aluno, revoga as sessões dele e devolve o `Student` (o link individual continua funcionando). 404 se o aluno não existir na conta.

### Login e área do aluno por sessão
- `POST /student-auth/login`: corpo `{ login, password }`. Credenciais erradas (login inexistente, aluno sem senha ou senha errada) → 401 `Usuário ou senha inválidos.` (sempre com custo equivalente de `scrypt`). Limite: 10 falhas por IP + login (chave `aluno:<login>`, separado do rate limit do personal) em 10 minutos → 429 `Muitas tentativas de login. Aguarde alguns minutos e tente de novo.`; sucesso cria sessão na tabela `student_sessions` (token aleatório de 32 bytes, só hash SHA-256 no banco, validade 30 dias) e envia `Set-Cookie grimorio_aluno_session` (httpOnly, SameSite=Lax, Path=/, `Secure` atrás de HTTPS). Devolve `{ id, name, login, status, goal }` (sem `owner_id`, token nem hash).
- `GET /student-auth/me`: aluno da sessão (`{ id, name, login, status, goal }`) ou `null` (sempre 200). `POST /student-auth/logout`: apaga a sessão atual e limpa o cookie; devolve `true`.
- `GET /student-area` (sessão do aluno): mesmo payload e regras do link por token; sem sessão válida → 401 `Entre para continuar.`. `POST /student-area/executions` e `POST /student-area/feedback`: mesmas regras do link por token, com o aluno vindo da sessão; aluno inativo → 400 `A área do aluno está indisponível (aluno inativo).`; sem sessão → 401.
- Sessão do aluno é revogada ao trocar a senha, remover o acesso, arquivar o aluno ou no reset/importação de backup que apague os alunos do dono. A sessão do personal (`grimorio_session`) não dá acesso à área do aluno por sessão, e a do aluno não dá acesso à API do personal.

### Formas dos objetos
- **Student:** `{ id, owner_id, name, email|null, phone|null, birth_date|null, goal|null, notes|null, status: 'ativo'|'inativo', last_workout_days_ago: number|null, access_token, login: string|null, has_access: boolean }` — `has_access` é `true` quando há login e senha salvos; o hash nunca sai do servidor.
- **Workout:** `{ id, owner_id, student_id, name, goal|null, notes|null, status: 'ativo'|'rascunho'|'arquivado', created_at, updated_at }`.
- **WorkoutSummary (getWorkouts):** `{ ...Workout, session_count, exercise_count, sessions: [{ id, name, exercise_count }] }`.
- **WorkoutTree (getWorkout/createWorkout/duplicateWorkout/getActiveWorkout):** `{ ...Workout, sessions: [{ id, owner_id, workout_id, name, notes|null, order_index, exercises: Exercise[] }] }`, sessões e exercícios ordenados por `order_index` (desempate por `id`).
- **Session:** `{ id, owner_id, workout_id, name, notes|null, order_index }`.
- **Exercise:** `{ id, owner_id, session_id, name, sets (1–20), reps (texto), load|null, notes|null, order_index }` — não existe `rest_seconds`.
- **ExecutionLog:** `{ id, owner_id, student_id, workout_id, session_id, performed_at, exercises: [{ exercise_id, exercise_name, sets_done, load_used|null }] }` (exercícios na ordem em que foram gravados).
- **ExecutionLogEnriched:** `{ ...ExecutionLog, student_name|null, student_status|null, student_goal|null, workout_name|null, session_name|null, feedback: Feedback[], awaiting_reply: boolean, last_activity_at }` — `awaiting_reply` é `true` quando há feedback e a última mensagem é do aluno; `last_activity_at` é a data da última mensagem ou `performed_at` se não houver thread. Se o treino/sessão tiver sido excluído, os nomes ficam `null`.
- **Feedback:** `{ id, owner_id, execution_log_id, author_role: 'aluno'|'personal', message, created_at }`.
- **User (auth):** `{ id, name, email, cref: null, created_at }` (hash de senha nunca sai).
- **Profile:** `{ name, email }` (o e-mail é o da conta logada; só o nome é editável).
- **Snapshot v2 / backup:** `{ v: 2, students[] (com access_token e SEM login/senha/has_access), workouts[], workoutSessions[], exercises[], executions[], feedback[], profile: { name, email }, studentsSeq, workoutsSeq, sessionsSeq, exercisesSeq, executionsSeq, feedbackSeq }`; o arquivo exportado é `{ app: 'grimorio', kind: 'backup', version: 2, exported_at, data: Snapshot v2 }`.

### Mapa cliente (`public/js/api.js`) → rota HTTP
- Auth: `getAuthStatus()` → `GET /auth/status` · `register({ name, email, password })` → `POST /auth/register` · `login(email, password)` → `POST /auth/login` com `{ email, password }` · `logout()` → `POST /auth/logout` · `getCurrentUser()` → `GET /auth/me`.
- Alunos: `getStudents()` → `GET /students` · `getStudent(id)` → `GET /students/:id` · `createStudent(data)` → `POST /students` · `updateStudent(id, data)` → `PUT /students/:id` · `archiveStudent(id)` → `POST /students/:id/archive` · `reactivateStudent(id)` → `POST /students/:id/reactivate` · `rotateStudentToken(id)` → `POST /students/:id/rotate-token`.
- Dashboard: `getDashboardSummary()` → `GET /dashboard`.
- Perfil: `getProfile()` → `GET /profile` · `updateProfile(data)` → `PUT /profile`.
- Backup: `exportBackup()` → `GET /backup` · `importBackup(payload)` → `POST /backup/import` com corpo `{ payload }` (payload pode ser string JSON ou objeto) · `resetDemoData()` → `POST /demo/reset`.
- Treinos: `getWorkouts(studentId?)` → `GET /workouts` (opcional `?student_id=`) · `getWorkout(id)` → `GET /workouts/:id` · `createWorkout(data)` → `POST /workouts` · `updateWorkout(id, data)` → `PUT /workouts/:id` · `duplicateWorkout(id)` → `POST /workouts/:id/duplicate` · `deleteWorkout(id)` → `DELETE /workouts/:id` · `activateWorkout(id)` → `POST /workouts/:id/activate` · `archiveWorkout(id)` → `POST /workouts/:id/archive`.
- Sessões: `createSession(data)` → `POST /sessions` · `updateSession(id, data)` → `PUT /sessions/:id` · `deleteSession(id)` → `DELETE /sessions/:id` · `reorderSessions(workoutId, orderedIds)` → `POST /workouts/:id/sessions/reorder` com `{ ordered_ids }`.
- Exercícios: `createExercise(data)` → `POST /exercises` · `updateExercise(id, data)` → `PUT /exercises/:id` · `deleteExercise(id)` → `DELETE /exercises/:id` · `reorderExercises(sessionId, orderedIds)` → `POST /sessions/:id/exercises/reorder` com `{ ordered_ids }`.
- Execuções/feedback: `getActiveWorkout(studentId)` → `GET /students/:id/active-workout` · `getExecutionLogs(filtros)` → `GET /execution-logs` (`?student_id=&workout_id=`; número solto no cliente vira `workout_id`) · `submitExecution(data)` → `POST /execution-logs` · `getFeedback(executionLogId)` → `GET /execution-logs/:id/feedback` · `addFeedback(data)` → `POST /feedback` · `getFeedbackThreads()` → `GET /feedback-threads`.
- Auth do aluno: `studentLogin(login, password)` → `POST /student-auth/login` com `{ login, password }` · `studentLogout()` → `POST /student-auth/logout` · `getStudentAuthMe()` → `GET /student-auth/me`.
- Acesso do aluno (personal): `setStudentAccess(id, { login, password })` → `PUT /students/:id/access` · `removeStudentAccess(id)` → `DELETE /students/:id/access`.
- Área do aluno: por link `getStudentArea(token)` → `GET /student-area/:token` · `submitExecutionByToken(token, { session_id, exercises })` → `POST /student-area/:token/executions` · `addFeedbackByToken(token, { execution_log_id, message })` → `POST /student-area/:token/feedback`; por sessão do aluno `getMyStudentArea()` → `GET /student-area` · `submitMyExecution({ session_id, exercises })` → `POST /student-area/executions` · `addMyFeedback({ execution_log_id, message })` → `POST /student-area/feedback`.

### Domínio: Alunos
- `createStudent`: `name` obrigatório (após trim); `email`, `phone`, `birth_date`, `goal`, `notes` opcionais (limpos). O aluno nasce com `status: 'ativo'`, `last_workout_days_ago: null`, `owner_id` do dono, próximo id global e `access_token` novo. Não há validação de tamanho/formato desses campos (igual ao mock). Erro: `Nome é obrigatório.` (400).
- `updateStudent`: substituição completa dos campos editáveis — `name` obrigatório; campos opcionais omitidos/“vazios” viram `null`; não altera `status`, `last_workout_days_ago`, `access_token`, `owner_id` nem `id`. Erros: `Aluno não encontrado.` (404), `Nome é obrigatório.` (400).
- `archiveStudent`/`reactivateStudent`: mudam `status` para `'inativo'`/`'ativo'` e devolvem o aluno; não mexem em treinos/execuções/comentários.
- `rotateStudentToken(id)`: grava novo token e devolve o aluno; o link antigo passa a responder `null`/404. Erro: `Aluno não encontrado.` (404) para id inexistente/de outra conta.
- `getStudents`: todos os alunos do dono em ordem de `id` (ordem de criação). `getStudent`: aluno ou `null`.

### Domínio: Dashboard
- `getDashboardSummary`: `total_students` (todos), `active_students` (`status === 'ativo'`), `students_at_risk` (ativos com `last_workout_days_ago >= 7`), `recent_comments` (mensagens de feedback com `author_role === 'aluno'` criadas nos últimos 7 dias em relação ao relógio do servidor). Tudo no escopo do dono.

### Domínio: Perfil
- `getProfile`: `{ name, email }` do usuário logado. `updateProfile({ name })`: `name` obrigatório, `trim`, máx. 60; grava no usuário e devolve o perfil. Erros: `Nome é obrigatório.` (400), `Nome muito longo (máx. 60).` (400). O e-mail não é editável.

### Domínio: Backup
- `exportBackup` → `GET /backup`: devolve `{ app: 'grimorio', kind: 'backup', version: 2, exported_at, data: Snapshot v2 }` com todas as coleções do dono (ordenadas por id), perfil e contadores `*Seq` (próximo id que será usado). Não altera nada.
- `importBackup(payload)` → `POST /backup/import`: aceita string JSON, objeto exportado (`{ app: 'grimorio', version: 2, data }`) ou snapshot v2 cru. Valida antes de trocar dados (tudo em transação; se falhar, nada muda):
  - JSON inválido → `Arquivo inválido: não é um JSON válido.` (400).
  - `doc.app === 'grimorio'` com `version !== 2` → `Backup de uma versão diferente do Grimório.` (400).
  - Snapshot sem `v === 2` ou sem os arrays `students`, `workouts`, `workoutSessions`, `exercises`, `executions`, `feedback` → `Arquivo não é um backup válido do Grimório.` (400).
  - Aluno que não seja objeto com `id` numérico finito e `name` string → `Backup com dados de alunos inválidos.` (400).
  - Item das demais coleções que não seja objeto com `id != null` → `Backup com treinos inválidos.`, `Backup com sessões inválidos.`, `Backup com exercícios inválidos.`, `Backup com registros inválidos.` ou `Backup com comentários inválidos.` (400).
  - Não valida integridade referencial nem valores de status (compatível com backups antigos); `rest_seconds` de exercícios antigos é ignorado/descartado; campos ausentes recebem defaults seguros (ex.: status `ativo`/`rascunho`, `created_at`/`performed_at` = agora).
  - Efeitos: substitui todas as coleções do dono; restaura apenas o `name` do perfil (vazio → “Personal Trainer”); mantém o e-mail da conta; ids que não colidem com nenhuma outra conta são preservados (senão realocados a partir de `MAX(id)+1` global, reescrevendo todas as referências); ids de execuções/feedback antigos etc. seguem a mesma regra. Tokens de aluno: mantém o do backup se tiver tamanho válido e não pertencer a ninguém; senão gera token novo. Recalcula cada contador como `max(valor do snapshot, maior id importado + 1)`.
  - Retorno: `{ students, workouts, executions, comments }` (contagens importadas).
- `resetDemoData` → `POST /demo/reset`: restaura o seed do dono em transação (alunos, treinos, sessões, exercícios, execuções, feedback e nome do perfil “Personal Trainer”; e-mail mantido) e zera os contadores para o maior id livre global + 1 antes de inserir (primeira conta mantém ids 1..7; outras usam os próximos ids vagos); devolve `true`.

### Domínio: Treinos
- `getWorkouts(studentId?)`: todos os treinos do dono (ordem de id) ou filtrados por `student_id`; cada item é um `WorkoutSummary`. `student_id` ausente/vazio não filtra; não numérico devolve `[]`.
- `getWorkout(id)`: árvore completa ou `null`.
- `createWorkout({ student_id, name, goal?, notes?, status? })`: aluno precisa existir (`Aluno não encontrado.`, 404); `name` obrigatório (após trim), mín. 2, máx. 120 (`Nome do treino é obrigatório.`, `Nome do treino é muito curto.`, `Nome do treino é muito longo (máx. 120).`). `status` só fica `'ativo'` se for exatamente `'ativo'`; qualquer outro valor vira `'rascunho'`. Nasce com a sessão inicial `'Treino A'` (`order_index: 1`, sem exercícios). Se nascer `'ativo'`, arquiva antes os outros treinos ativos do mesmo aluno (atualizando `updated_at` deles). Devolve a `WorkoutTree` criada.
- `updateWorkout(id, data)`: parcial — `name` (validado como acima), `goal` e `notes` (vazios viram `null`) só mudam se enviados; sempre atualiza `updated_at`; `status` não muda aqui. Devolve o `Workout` (sem sessões). Erro: `Treino não encontrado.` (404).
- `duplicateWorkout(id)`: cria cópia como `'rascunho'` com nome `${nome original truncado em 108} (cópia)` (limite 120), mesmo aluno/objetivo/observações, copiando todas as sessões e exercícios na mesma ordem, com ids novos. Não altera o original nem o treino ativo. Devolve a `WorkoutTree` da cópia. Erro: `Treino não encontrado.` (404).
- `deleteWorkout(id)`: remove o treino e, em cascata, suas sessões e exercícios; execuções e feedback ligados ao treino **não** são removidos (histórico permanece, com `workout_name`/`session_name` nulos). Devolve `true`. Erro: `Treino não encontrado.` (404).
- `activateWorkout(id)`: marca o treino como `'ativo'` e arquiva os outros treinos ativos do mesmo aluno (um ativo por aluno), atualizando `updated_at`; devolve o `Workout` (sem sessões). Erro: `Treino não encontrado.` (404).
- `archiveWorkout(id)`: muda `status` para `'arquivado'` e atualiza `updated_at`; devolve o `Workout`. Erro: `Treino não encontrado.` (404).

### Domínio: Sessões
- `createSession({ workout_id, name?, notes? })`: treino precisa existir (`Treino não encontrado.`, 404). Sem `name` (ou vazio), gera o próximo nome livre entre `'Treino A'`…`'Treino Z'` (comparação sem diferenciar maiúsculas); depois de Z usa `'Treino N'` (quantidade + 1). Nome explícito pode repetir; máx. 80 (`Nome da sessão é muito longo (máx. 80).`). Entra com `order_index = maior existente + 1`, atualiza `updated_at` do treino e devolve `{ ...Session, exercises: [] }`.
- `updateSession(id, { name?, notes? })`: parcial; `name` presente não pode ser vazio (`Nome da sessão é obrigatório.`) nem passar de 80; `notes` vazio vira `null`; atualiza `updated_at` do treino; devolve a `Session`. Erro: `Sessão não encontrada.` (404).
- `deleteSession(id)`: remove a sessão e, em cascata, seus exercícios; atualiza `updated_at` do treino; execuções/feedback não são tocados; devolve `true`. Erro: `Sessão não encontrada.` (404).
- `reorderSessions(workoutId, orderedIds)`: a lista precisa conter exatamente todos os ids das sessões do treino (mesma quantidade; ids estranhos/repetidos que deixem alguma sessão de fora invalidam). Regrava `order_index` de 1 a N, atualiza `updated_at` do treino e devolve as sessões ordenadas. Erros: `Treino não encontrado.` (404), `Lista de sessões inválida para reordenação.` (400).

### Domínio: Exercícios
- Regras de normalização/validação (`createExercise` e `updateExercise`): `name` obrigatório, máx. 120 (`Nome do exercício é obrigatório.`, `Nome do exercício é muito longo (máx. 120).`); `sets` inteiro de 1 a 20 (`Séries deve ser um número inteiro entre 1 e 20.`); `reps` obrigatório, máx. 40 (`Repetições é obrigatório.`, `Repetições é muito longo (máx. 40).`); `load` opcional, máx. 40 (`Carga é muito longa (máx. 40).`); `notes` opcional, máx. 500 (`Observações é muito longa (máx. 500).`). Textos sofrem trim; vazios viram `null` (exceto obrigatórios).
- `createExercise({ session_id, name, sets, reps, load?, notes? })`: sessão precisa existir (`Sessão não encontrada.`, 404); entra com `order_index = maior existente + 1`, atualiza `updated_at` do treino e devolve o exercício criado.
- `updateExercise(id, data)`: parcial — campos ausentes mantêm o valor atual (a validação usa o registro atual como base); atualiza `updated_at` do treino; devolve o exercício. Erro: `Exercício não encontrado.` (404).
- `deleteExercise(id)`: remove o exercício; execuções antigas mantêm o snapshot de `exercise_name`; atualiza `updated_at` do treino; devolve `true`. Erro: `Exercício não encontrado.` (404).
- `reorderExercises(sessionId, orderedIds)`: lista precisa conter exatamente todos os ids dos exercícios da sessão; regrava `order_index` de 1 a N; atualiza `updated_at` do treino; devolve os exercícios ordenados. Erros: `Sessão não encontrada.` (404), `Lista de exercícios inválida para reordenação.` (400).

### Domínio: Execuções e feedback
- `getActiveWorkout(studentId)`: devolve a `WorkoutTree` do treino com `status === 'ativo'` do aluno (o primeiro por id, se houver mais de um), ou `null` se não houver/`studentId` não for inteiro positivo. Rascunhos e arquivados nunca aparecem.
- `getExecutionLogs(filtros)`: `filtros` pode ser `{ student_id?, workout_id? }` (número solto é tratado como `workout_id` no cliente e no store); campos ausentes/vazios não filtram; devolve `ExecutionLogEnriched[]` do dono, ordenados por `performed_at` decrescente (desempate por `id` decrescente). Valor não numérico em filtro devolve `[]`.
- `submitExecution({ workout_id, session_id, exercises: [{ exercise_id, sets_done, load_used? }] })`: validações na ordem:
  1. treino precisa existir (`Treino não encontrado.`, 404);
  2. treino precisa estar `'ativo'` (`Só é possível registrar o treino ativo.`, 400);
  3. aluno do treino precisa existir (`Aluno não encontrado.`, 404);
  4. aluno precisa estar `'ativo'` (`A área do aluno está indisponível (aluno inativo).`, 400);
  5. sessão precisa existir e pertencer ao treino (`Sessão não encontrada neste treino.`, 400);
  6. sessão precisa ter pelo menos um exercício (`Esta sessão ainda não tem exercícios.`, 400);
  7. para cada item: exercício precisa pertencer à sessão (`Exercício não pertence a esta sessão.`), não pode repetir (`Exercício repetido no registro.`), `sets_done` precisa ser inteiro de 0 a 20 (`Séries feitas deve ser um número inteiro entre 0 e 20.`), `load_used` opcional até 40 (`Carga usada é muito longa (máx. 40).`); itens com `sets_done === 0` são ignorados;
  8. precisa sobrar pelo menos um exercício com série feita (`Marque pelo menos uma série feita para registrar o treino.`, 400).
  - Efeitos: grava a execução com `performed_at` = agora e snapshot `{ exercise_id, exercise_name, sets_done, load_used }` de cada exercício; grava `last_workout_days_ago = 0` no aluno; devolve o `ExecutionLogEnriched` criado (com `feedback: []`, `awaiting_reply: false`, `last_activity_at = performed_at`).
- `getFeedback(executionLogId)`: mensagens da thread em ordem cronológica (`created_at`, desempate por `id`); `[]` se o registro não existir.
- `addFeedback({ execution_log_id, message, author_role? })`: registro precisa existir no dono (`Registro de treino não encontrado.`, 404); `author_role` padrão `'aluno'`, aceita só `'aluno'`/`'personal'` (`Autor do comentário inválido.`, 400); `message` obrigatório após trim (`Escreva um comentário antes de enviar.`) e até 1000 (`Comentário é muito longo (máx. 1000).`); grava com `created_at` = agora e devolve o `Feedback`. Nas rotas protegidas (personal autenticado), o papel vem do cliente; na rota pública do aluno (`addFeedbackByToken`), é sempre forçado a `'aluno'` e o registro precisa ser do próprio aluno.
- `getFeedbackThreads()`: somente execuções do dono com pelo menos uma mensagem de feedback, enriquecidas e ordenadas por `last_activity_at` decrescente (desempate por `id` decrescente). É a base de `/comments` e do badge da sidebar.

### Integração e infraestrutura
- Banco em `data/grimorio.sqlite` (ou `GRIMORIO_DB`): `createStore` cria o schema se não existir, roda migrações idempotentes (`password_hash`, `sessions`, `access_token` + backfill) e, se não houver nenhum usuário, cria o usuário legado + seed demo (o banco novo já nasce com dados). As tabelas usam `owner_id` em todas as linhas e os contadores ficam em `meta`; o `store` expõe `close()`; o `server.js` fecha servidor e banco em `SIGINT`/`SIGTERM`.
- `server/app.js` exporta `createApp({ store })`; `server/api.js` exporta `createApiRouter(store)`; `server/session.js` exporta helpers de cookie/sessão; `store.forOwner(id)` devolve o escopo fechado do dono (criado sob demanda e cacheado). Tudo isso permite testes com banco em memória sem tocar no arquivo real.
- Trava opcional: com `GRIMORIO_ACCESS_PASSWORD` definida, todas as rotas (inclusive páginas e `/api`, inclusive `/login`) exigem `Authorization: Basic` com usuário `GRIMORIO_ACCESS_USER` (padrão `grimorio`) e a senha; resposta sem credenciais/corretas: HTTP 401 com `WWW-Authenticate: Basic realm="Grimório"`.
- Segurança em produção: o cookie recebe `Secure` quando a requisição chega por HTTPS (`req.secure` ou `X-Forwarded-Proto: https`); atrás de proxy reverso, garanta que o proxy envie `X-Forwarded-Proto: https`. Não há `trust proxy` global configurado — o rate limit usa `req.ip` do socket.
- Testes (`test/api.test.js`): usam `node:test` + `fetch`, sobem o app em porta efêmera (`127.0.0.1:0`) com SQLite `:memory:` (ou arquivo temporário nos testes de persistência/migração) e um cliente HTTP com cookie jar. Cobrem rotas, regras, mensagens de erro, backup legado com `rest_seconds`, tokens, contadores, reset, persistência entre reinícios, migração de banco antigo, trava Basic, fluxo completo de contas, isolamento multi-tenant (inclusive importação entre contas e colisão de ids/tokens) e a área pública do aluno (token inválido, registro, feedback forçado como aluno, aluno inativo, sem treino ativo e rotação de link).
