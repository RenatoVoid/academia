# Grimório

App web de treino em que **o aluno cria a própria conta**, responde a **anamnese** e recebe um **treino gerado por IA** (ou pelo gerador local determinístico, quando não há IA configurada) — e pode **ajustar os exercícios** e registrar os treinos quando quiser. O **admin** acompanha alunos, anamnese, registros e comentários, e ainda pode gerar novamente ou editar treinos.

> Identidade: Grimório — dark Black Clover/Asta, trevo de cinco folhas, carmesim e esmeralda.

## Como funciona (visão geral)

1. **Aluno** abre `/` → **Sou aluno** → `/aluno`, cria a conta (nome, login, senha) ou entra com a conta que criou.
2. No primeiro acesso, o aluno responde a **anamnese** em 4 passos (objetivo → experiência e linha de treino → dias por semana, local e equipamentos → limitações e revisão).
3. O servidor gera o **treino ativo** com a IA configurada ou, na ausência/erro dela, com o **gerador local** (biblioteca de exercícios filtrada por local, equipamento, nível e limitações). O treino nasce com origem `ia` ou `local`.
4. Na área do aluno — um **app de celular** com abas **Treino, Histórico, Progresso e Perfil** — ele marca as séries feitas, registra o treino com carga usada e um recado opcional para o admin, acompanha a conversa com o admin no histórico, vê seus números e pode **editar, trocar, remover ou adicionar exercícios** em folhas inferiores (sempre dentro do que o local/equipamento/limitações permitem).
5. O **admin** entra por `/login` (e-mail e senha) e usa o painel: visão geral, alunos (com resumo da anamnese e botão **Gerar novo treino**), treinos, ficha imprimível, comentários e configurações (backup/importação/restauração). O admin também pode usar o login do aluno em `/aluno/:token` (link individual).

## Páginas

- `/` — landing pública com as duas portas: **Sou aluno** → `/aluno` e **Sou admin** → `/login`.
- `/aluno` — app do aluno (standalone, sem menu do admin, em tela cheia de celular). Sem sessão mostra **Entrar** e **Criar conta**; com sessão abre a anamnese em 4 passos (se ainda não respondeu) e depois o app com as abas **Treino / Histórico / Progresso / Perfil**.
- `/aluno/:token` — mesma área do aluno por **link individual** (sem login, sem botão de sair), útil para quem recebeu o link do admin.
- `/login` e `/register` — entrar na conta do admin ou criar conta (mesma tela em dois modos). No primeiro acesso de um banco novo, o cadastro assume a conta legada de demonstração.
- `/dashboard` — visão geral: alunos ativos, alunos sem anamnese, treinos ativos, comentários aguardando resposta, atividade recente.
- `/students` — listar, buscar, filtrar, cadastrar/editar, arquivar/reativar alunos; coluna **Anamnese** (respondida ou não + login) e, no modal, resumo da anamnese + **Gerar novo treino** + link individual (`/aluno/:token`: abrir, copiar, gerar novo). Também há suporte para o admin redefinir/remover o login do aluno.
- `/workouts`, `/workouts/:id` e `/workouts/:id/ficha` — lista, editor de sessões/exercícios e ficha imprimível.
- `/comments` — conversas aluno ⇄ admin (responder, buscar, filtrar).
- `/settings` — sua conta, como funciona o acesso dos alunos, backup e dados (exportar/importar JSON) e restaurar demonstração.

Atalhos: **Ctrl/Cmd+K** abre a busca rápida (alunos, treinos, páginas e ações) nas telas do admin.

## Área do aluno (app mobile)

A página `/aluno` e o link `/aluno/:token` carregam `public/pages/student-view.html` + `public/css/student-app.css` + `public/js/student-view.js` (o HTML é só um `#student-app`; o restante é montado no cliente). O visual é um app de celular dark com shell próprio (máx. 480 px, centralizado em telas grandes), barra do topo com a marca **Grimório** e avatar, e navegação inferior fixa.

- **Treino**: card do treino ativo com selos de origem (**Gerado por IA** / **Gerado automaticamente** / **Montado pelo admin** e **Ajustado por você**), abas de sessão A/B/C (rolagem horizontal + setas do teclado), progresso da sessão e cartões de exercício com séries tocáveis, contagem “X/Y séries”, “Carga usada” e “Dica do exercício” expansíveis. O menu `⋯` abre as folhas de **Editar / Trocar / Remover**; “Adicionar exercício” abre a folha de opções compatíveis. A barra flutuante acima da navegação mostra quantos exercícios foram marcados e abre a folha **Registrar treino** (resumo do que será gravado + **Recado para o admin (opcional)**).
- **Histórico**: registros do mais recente para o mais antigo; ao expandir, aparecem os exercícios (séries/carga), a seção **Conversa com o admin** (bolhas do aluno e do admin) e o campo para enviar um novo recado. Selos **Aguardando admin** / **Admin respondeu**.
- **Progresso**: números gerais (treinos registrados, últimos 7 dias, séries concluídas, semanas ativas), gráfico dos últimos 7 dias, meta semanal (dias/semana da anamnese) e distribuição por sessão.
- **Perfil**: dados da anamnese, **Refazer anamnese**, **Gerar novo treino**, treino ativo e conta (no modo sessão, usuário `@login` + **Sair da conta**; no link individual, aviso para não compartilhar o link).
- **Folhas inferiores**: `role="dialog"`, foco preso, Escape/backdrop fecham, rolagem do fundo travada e validação inline; ao salvar um ajuste, o treino é atualizado na hora.
- **Estados**: carregando, erro com “Tentar novamente”, link inválido, acompanhamento pausado (aluno inativo) e vazios de histórico/progresso. Os textos falam com o **admin** (não há mais “professor” na área do aluno).
- O estado de navegação (aba ativa, folhas, marcações não registradas e rascunhos de recado) fica em memória; recarregar volta à aba **Treino**.

## Anamnese e geração do treino

- **Opções fixas** em `server/options.js` (chaves estáveis + rótulos PT-BR):
  - Objetivo: `hipertrofia`, `emagrecimento`, `condicionamento`, `forca`, `saude`.
  - Experiência: `iniciante`, `intermediario`, `avancado`.
  - Linha de treino: `full_body` (2–3 dias), `abc` (3+), `upper_lower` (4), `abcd` (4).
  - Local: `academia`, `casa`, `ar_livre`; equipamentos (quando não é academia): `halteres`, `elastico`, `barra`, `kettlebell`, `maquinas`, `polia`, `banco`, etc.
  - Restrições reconhecidas no texto de limitações (ex.: joelho, lombar, ombro) cruzam com o campo `restrictions` de cada exercício.
- **Biblioteca** em `server/exercise-library.js` (~65 exercícios com `key`, `name`, `pattern`, `muscle_group`, `equipment`, `level`, `restrictions`, `notes`). `isExerciseAllowed` decide o que é compatível com local, equipamentos liberados e limitações; `pickExercise`/`listAllowedExercises`/`getExerciseAlternatives` alimentam o gerador local e os ajustes do aluno.
- **Gerador** em `server/workout-generator.js`:
  - Com `GRIMORIO_AI_API_KEY` definida, chama um provedor compatível com OpenAI (`POST {GRIMORIO_AI_BASE_URL}/chat/completions`, modelo `GRIMORIO_AI_MODEL`, timeout `GRIMORIO_AI_TIMEOUT_MS`), pede JSON com o plano, valida cada exercício contra a biblioteca e as regras da anamnese (`normalizeAiPlan`).
  - Sem chave, em timeout/erro HTTP, JSON inválido ou exercício incompatível, cai no **gerador local** (`buildLocalPlan`), que monta o plano por templates (`full_body`, `abc`, `upper_lower`, `abcd`) usando apenas exercícios permitidos. O motivo do fallback vai em `fallback_reason` (log/retorno interno), e a origem gravada no treino é `local`.
  - `GET /api/ai/status` (admin) informa se a IA está configurada, modelo e URL base (sem expor a chave).
- **Ao concluir a anamnese** (ou pedir **Gerar novo treino**), o treino ativo anterior do aluno é arquivado (`status = 'arquivado'`) e o novo é inserido como `ativo`, com `source` (`ia`/`local`), `goal` e observações (incluindo “Cuidados: …” quando há limitações).
- **Ajustes do aluno:** editar séries/repetições/carga/observações, trocar por alternativa compatível, remover exercício ou adicionar outro da lista permitida. O treino passa a `edited_by_student = true` (badge “Ajustado por você”). Gerar novamente substitui o treino ativo e zera esse flag.

## Contas, login e sessões

- **Admin:** e-mail + senha (`scrypt` com sal aleatório). Sessão no cookie `grimorio_session` (httpOnly, `SameSite=Lax`, `Path=/`, 30 dias; `Secure` em HTTPS ou `X-Forwarded-Proto: https`); o banco guarda só o hash SHA-256 do token. Rate limit de login: 10 falhas por IP + e-mail em 10 minutos → `429`.
- **Aluno (autocadastro):** `POST /api/student-auth/register` cria a conta com nome, login e senha; login é **único no servidor inteiro** (3–30 chars `[a-z0-9][a-z0-9._-]{2,29}`, normalizado em minúsculas), senha mínima 6 caracteres, também com `scrypt`. Sessão no cookie separado `grimorio_aluno_session` (mesmas flags), tabela `student_sessions` (só hash). Rate limit próprio (`IP|aluno:<login>`).
- Os dois cookies podem coexistir no mesmo navegador sem se sobrescrever.
- **Link individual** `/aluno/:token`: cada aluno tem um `access_token` aleatório; o admin pode copiar ou gerar novo (o antigo é invalidado na hora). O token nunca aparece nas respostas da área do aluno.
- **Suporte do admin:** `PUT/DELETE /api/students/:id/access` permitem redefinir/remover o login de um aluno (ex.: se ele esquecer a senha). Trocar senha, arquivar o aluno ou remover o acesso revoga as sessões do aluno; o link individual continua valendo.
- **Aluno inativo:** vê só o aviso de acompanhamento pausado (sem treino, sem registro nem comentário). A anamnese só pode ser enviada por aluno ativo.
- **Backup JSON v2:** exporta alunos (inclusive a anamnese e o `access_token`), treinos (inclusive `source` e `edited_by_student`), sessões, exercícios, registros, comentários, perfil e contadores. **Não exporta login nem senha do aluno**; ao importar/restaurar, os logins ficam em branco até o aluno entrar/criar ou o admin redefinir. Backups antigos (sem token/anamnese/`source`) continuam importáveis com defaults seguros (`source` vira `admin`).

## Backend e dados

- API REST em `/api` (`server/api.js`) sobre as regras de `server/store.js`.
- Persistência em **SQLite** (`node:sqlite`) no arquivo `data/grimorio.sqlite` (ou `GRIMORIO_DB`). Bancos antigos são migrados automaticamente (`ALTER TABLE` para `login`, `password_hash`, `onboarding`, `onboarding_completed_at`, `student_sessions`, `workouts.source`, `workouts.edited_by_student`, `exercises.library_key/pattern/muscle_group` etc.).
- API pública: `/api/auth/*`, `/api/student-auth/*` e `/api/student-area*`. O restante exige sessão de admin (`401 { "error": "Faça login para continuar." }`).
- Erros de regra: `{ error: "mensagem em português" }` com 400/401/404/409/429; JSON malformado no corpo → 400; rota de API inexistente → 404 JSON.
- Opcionalmente, a trava HTTP Basic (`GRIMORIO_ACCESS_PASSWORD`) protege o servidor inteiro.

### Rotas do aluno (resumo)

- `POST /api/student-auth/register` `{ name, login, password, confirm? }` → cria conta, abre sessão.
- `GET /api/student-auth/me` → `{ id, name, login, status, goal, has_onboarding }` ou `null`.
- `POST /api/student-auth/login` `{ login, password }` → aluno público + sessão.
- `POST /api/student-auth/logout` → `true`.
- `GET /api/student-area` (sessão) ou `GET /api/student-area/:token` (link) → `{ student: { name, goal, status, onboarding, onboarding_completed }, active_workout, executions }`.
- `POST /api/student-area/onboarding` (sessão) ou `/student-area/:token/onboarding` → valida a anamnese, gera o treino e devolve a árvore atualizada + `generated_with: 'ia'|'local'`.
- `POST /api/student-area/regenerate` (ou `/:token/regenerate`) → gera novo treino com a anamnese salva.
- `GET /api/student-area/exercise-options` → exercícios permitidos para “adicionar exercício”.
- `GET /api/student-area/exercises/:id/alternatives` → alternativas compatíveis para trocar.
- `PUT /api/student-area/exercises/:id` `{ sets, reps, load?, notes? }` → edita o exercício.
- `POST /api/student-area/exercises/:id/replace` `{ library_key }` → troca por outro exercício permitido.
- `DELETE /api/student-area/exercises/:id` → remove.
- `POST /api/student-area/sessions/:id/exercises` `{ library_key, sets, reps, load?, notes? }` → adiciona.
- Mesmas rotas sob `/student-area/:token/...` para o link individual.
- `POST /api/student-area/executions` e `/feedback` (e variantes `/:token/...`) → registros e comentários do aluno (`author_role` sempre `'aluno'`).

### Rotas do admin relevantes ao fluxo

- `POST /api/students/:id/generate-workout` → gera (IA/local) e ativa um novo treino para o aluno que já tem anamnese; erro 400 `Aluno ainda não preencheu a anamnese.` se não tiver.
- `GET /api/ai/status` → `{ provider: 'openai-compatible', configured, model, base_url }`.
- `PUT /api/students/:id/access` / `DELETE /api/students/:id/access` → suporte de login do aluno.
- `POST /api/feedback` aceita `author_role: 'admin'` (e o legado `'personal'`, normalizado para `'admin'`).
- Demais rotas de alunos, treinos, sessões, exercícios, execuções, feedback, perfil, backup, dashboard e reset seguem como antes.

## Instalação

Requer Node.js 22.13+ (usa o `node:sqlite` embutido, sem dependência nativa).

```bash
npm install
npm start
```

Acesse `http://localhost:3000`. A porta padrão é 3000 (`PORT` muda). Na rede local, `http://<IP-da-sua-máquina>:3000`.

### Variáveis de ambiente

| Variável | Padrão | Para que serve |
| --- | --- | --- |
| `PORT` | `3000` | Porta HTTP do servidor |
| `GRIMORIO_DB` | `data/grimorio.sqlite` | Caminho do arquivo SQLite (use volume persistente no deploy) |
| `GRIMORIO_AI_API_KEY` | (vazio) | Chave do provedor de IA compatível com OpenAI; sem ela, só gerador local |
| `GRIMORIO_AI_BASE_URL` | `https://api.openai.com/v1` | URL base do provedor (ex.: outro gateway compatível) |
| `GRIMORIO_AI_MODEL` | `gpt-4o-mini` | Modelo pedido ao provedor |
| `GRIMORIO_AI_TIMEOUT_MS` | `20000` | Timeout da chamada de IA; ao estourar, cai no gerador local |
| `GRIMORIO_ACCESS_PASSWORD` | (desligado) | Trava opcional de HTTP Basic para todas as rotas |
| `GRIMORIO_ACCESS_USER` | `grimorio` | Usuário da trava HTTP Basic |

### Opcional: proteger o acesso com senha (HTTP Basic)

```powershell
$env:GRIMORIO_ACCESS_PASSWORD="sua-senha"; npm start
```

```bash
GRIMORIO_ACCESS_PASSWORD=sua-senha npm start
```

### Exemplo com IA

```powershell
$env:GRIMORIO_AI_API_KEY="sk-..."; $env:GRIMORIO_AI_MODEL="gpt-4o-mini"; npm start
```

Sem a chave (ou se ela falhar), o aluno continua recebendo um treino válido pelo gerador local, e o treino fica marcado como “Gerado automaticamente”.

## Deploy público no Railway (grátis)

O projeto está pronto para o **Railway** (plano Free, sem cartão): o Railpack detecta o `package.json` (`npm start`), o servidor escuta em `0.0.0.0` na porta de `PORT`, e o SQLite fica num volume persistente. Não é preciso `Dockerfile` nem `railway.json` (o Config as Code antigo está depreciado pelo Railway).

**Antes de tudo:** faça commit e push das mudanças para o GitHub — o Railway faz o build a partir do repositório.

1. Em [railway.com](https://railway.com), entre com o GitHub → **New Project** → **Deploy from GitHub repo** → escolha o repositório e autorize o Railway a acessá-lo. Acompanhe em **View logs** (`[Grimório] Servidor rodando em http://localhost:<PORT>`).
2. **Volume** (obrigatório — sem ele o banco some no próximo deploy): adicione um volume montado em **`/data`** (Volume → selecione o serviço → *Mount path* `/data`). Anexar o volume dispara um novo deploy.
3. **Variáveis:** em **Variables**, adicione `GRIMORIO_DB=/data/grimorio.sqlite`. Não defina `PORT`. Opcionais: `GRIMORIO_AI_API_KEY`, `GRIMORIO_AI_MODEL`, `GRIMORIO_AI_BASE_URL`, `GRIMORIO_AI_TIMEOUT_MS`, `GRIMORIO_ACCESS_PASSWORD` e `RAILWAY_RUN_UID=0` (se o log acusar erro de permissão em `/data`).
4. **Domínio:** em **Settings → Networking → Public Networking → Generate Domain**, gere o endereço `*.up.railway.app` (HTTPS automático). Se der **502**, confira se a *target port* do domínio é a mesma do log (normalmente `8080`).
5. **Primeiro acesso (admin):** abra o domínio e faça o cadastro em `/register` imediatamente — a URL é pública e o primeiro cadastro assume a conta legada (`Admin` / `admin@example.com`) e os dados de demonstração, definindo a senha. O cookie ganha `Secure` automaticamente atrás do HTTPS.
6. **Aluno:** abra `/aluno` no celular ou desktop, crie uma conta, responda a anamnese e veja o treino gerado; teste registrar séries, comentar e ajustar um exercício. No painel `/students`, confira a anamnese do aluno e o botão **Gerar novo treino**; teste também o link individual `/aluno/<token>`.

**Limites e cuidados do plano Free:**
- Inclui US$ 5/mês de uso, sem cartão, com 1 volume de 0,5 GB — sobra para o SQLite. Contas novas começam com 30 dias de Trial; depois, em **Plans**, passe para o **Free** e faça redeploy.
- O serviço **dorme** após 5–10 min sem tráfego e acorda no acesso seguinte (o primeiro acesso pode demorar ou devolver 502; tente de novo). Dados no volume são mantidos.
- Volumes criados em conta Trial podem ser apagados 30 dias após o fim dos créditos se você não estiver no plano Free/upgrade — acompanhe o painel.
- O banco do Railway nasce do zero (conta legada + seed demo). Para levar dados locais, exporte o backup JSON em **Configurações → Exportar backup** e importe no app publicado. Faça exportações periódicas: o volume protege contra restart/redeploy, mas não substitui backup.
- Cada push na branch conectada gera um redeploy automático; com volume há uma pequena janela de indisponibilidade.

Alternativas gratuitas: **Oracle Cloud Always Free** (VM sempre ligada, exige cartão só para validação) e **Cloudflare Quick Tunnel** (link HTTPS temporário com o PC ligado). O Render Free não tem disco persistente e não serve para SQLite.

### Testes

```bash
npm test
```

Roda a suíte de integração (`test/api.test.js`, `node:test`, **15 grupos**) contra SQLite em memória/arquivo temporário: seed/dashboard/estáticos, alunos, treinos/sessões/exercícios, execuções/feedback (incluindo `admin` e legado `personal`), perfil/backup/importação/restauração (preservando anamnese e `source`), persistência em arquivo, migração de banco antigo, trava Basic, contas do admin, multi-tenant, área do aluno por token, login legado do aluno, **autocadastro + anamnese → treino local + admin gera treino**, **ajustes do aluno** (opções, alternativas, editar, trocar, adicionar, remover, comentários) e **gerador de treino** (provedor de IA mockado, validação, fallback local, combinações de anamnese).

### Desenvolvimento

```bash
npm run dev
```

Reinicia o servidor automaticamente ao salvar arquivos em `server/`.
