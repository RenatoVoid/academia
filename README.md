# Grimório

SaaS web para personal trainers gerenciarem seus alunos e prescreverem treinos.
Cada personal tem uma conta própria (login por e-mail e senha) e um espaço isolado
por `owner_id`. O aluno entra na área dele em `/aluno` com o **usuário e a senha que o
personal criou** (ou, se preferir, por um **link individual** `/aluno/:token` sem login).

> Identidade: Grimório — dark Black Clover/Asta, trevo de cinco folhas, carmesim e esmeralda.

## Páginas

- `/` e `/aluno` — portas de entrada. `/` é a página inicial com as duas opções (**Sou aluno** → `/aluno`; **Sou personal** → `/login`). `/aluno` é o login do aluno (usuário + senha definidos pelo personal); com a sessão do aluno ativa, a própria página abre a área dele.
- `/login` e `/register` — entrar na conta do personal ou criar conta (a mesma tela em dois modos).
- `/dashboard` — visão geral, indicadores, alunos que precisam de atenção, atividade e comentários.
- `/students` — cadastro, busca, filtro por status e ações (abrir área do aluno, copiar/gerar novo link, editar, arquivar/reativar). No modal de aluno há o bloco **Acesso do aluno** (usuário, senha, gerar senha, copiar dados, remover acesso).
- `/workouts` e `/workouts/:id` — lista de treinos e editor de sessões/exercícios.
- `/workouts/:id/ficha` — ficha de treino imprimível (imprimir ou salvar em PDF).
- `/comments` — conversas com alunos (responder, buscar e filtrar por situação).
- `/aluno` e `/aluno/:token` — área do aluno: treino ativo, marcação de séries, registro de carga, histórico e comentários com o personal. `/aluno` usa o login do aluno; `/aluno/:token` é o link individual (sem login). Em ambos não aparece o menu do personal.
- `/settings` — sua conta (nome/avatar, sair), como funciona o acesso dos alunos, backup e dados (resumo, exportar/importar JSON) e restaurar demonstração.

Atalhos de produtividade: **Ctrl/Cmd+K** (ou o botão **Buscar** no topo, ou `/` fora de campos)
abre a busca rápida de alunos, treinos, páginas e ações em qualquer tela do personal.

## Contas, login e área do aluno

- **Primeiro acesso:** em um servidor/banco novo, ou em um banco da fase sem login, o primeiro
  cadastro **assume a conta existente** e preserva os dados de demonstração (7 alunos, 5 treinos,
  4 registros, 5 comentários). O nome/e-mail exibidos na tela vêm do banco (`/api/auth/status`).
- **Novas contas:** os cadastros seguintes criam contas separadas, que começam vazias e só
  enxergam os próprios alunos, treinos, registros, comentários e perfil. Os ids são globais
  (sequências no banco), então duas contas nunca colidem.
- **Sessão:** cookie `grimorio_session` httpOnly, `SameSite=Lax`, `Path=/`, validade de 30 dias
  (renovado a cada login); o banco guarda só o hash SHA-256 do token. Em HTTPS (ou com
  `X-Forwarded-Proto: https`), o cookie recebe `Secure` automaticamente. As senhas usam `scrypt`
  com sal aleatório (sem dependências novas).
- **Proteção:** todas as rotas de `/api` (exceto `/api/auth/*`, `/api/student-auth/*` e
  `/api/student-area*`) exigem sessão do personal e respondem `401 { "error": "Faça login para continuar." }`
  sem cookie válido. As páginas do personal redirecionam para `/login?next=<caminho>` quando não há
  sessão; a tela de login só volta para caminhos internos seguros. Tentativas de login erradas são
  limitadas (10 falhas por IP + e-mail/login a cada 10 minutos → `429`).
- **Login do aluno (definido pelo personal):** em **Alunos → Editar aluno → Acesso do aluno**, o
  personal escolhe o usuário (3–30 caracteres: letras sem acento, números, `.`, `-` ou `_`,
  normalizado em minúsculas e **único no servidor inteiro**) e a senha (mín. 4 caracteres; dá para
  gerar uma aleatória fácil de ditar). O aluno entra em `/aluno` com usuário + senha. A senha usa
  `scrypt` e nunca é exibida depois; senha em branco na edição mantém a atual. Trocar a senha,
  remover o acesso ou arquivar o aluno **derruba na hora as sessões abertas** do aluno; trocar só o
  usuário não derruba. A sessão do aluno fica em cookie próprio `grimorio_aluno_session` (httpOnly,
  `SameSite=Lax`, 30 dias; só o hash SHA-256 do token no banco), separado do cookie do personal —
  os dois podem estar logados no mesmo navegador sem se misturar.
- **Área do aluno:** cada aluno também tem um `access_token` aleatório (32 caracteres URL-safe) para
  o link individual `/aluno/<token>`, que aparece na lista de alunos (ícone do olho) e no modal de
  edição (com botões **Copiar** e **Gerar novo link** — o antigo deixa de funcionar na hora). O
  servidor descobre aluno, dono e treino ativo pelo token ou pela sessão do aluno; a resposta nunca
  inclui token, `owner_id` nem senha. Aluno inativo vê apenas o aviso de acompanhamento pausado;
  link inválido/revogado vê “Link inválido ou expirado”. Remover o login do aluno não invalida o link
  individual (e vice-versa).
- **Backup:** o JSON exporta alunos, treinos, registros, comentários e o token/link individual de
  cada aluno, mas **não** exporta login nem senha do aluno (`login`/`password_hash`). Depois de
  importar ou restaurar a demonstração, os acessos por login ficam em branco e precisam ser
  definidos de novo pelo personal (os links individuais continuam).

## Backend e dados

- API REST em `/api`, montada em `server/api.js` sobre as regras de negócio de `server/store.js`.
- Persistência em **SQLite** no arquivo `data/grimorio.sqlite` (criado sozinho no primeiro start;
  a variável `GRIMORIO_DB` sobrescreve o caminho). Bancos de fases anteriores são migrados
  sozinhos (`ALTER TABLE` + backfill de tokens).
- O front-end fala com a API real através de `public/js/api.js`; os dados ficam no servidor,
  sobrevivem a fechar a aba e funcionam em várias abas/dispositivos ligados ao mesmo servidor.
- Backup JSON (version 2) em Configurações: exporta os dados da conta (inclusive o token/link de
  cada aluno) e importa de volta com validação. Backups antigos (sem token, ou com `rest_seconds`)
  continuam importáveis: o campo extra é descartado e links ausentes ganham token novo; ids que
  colidem com dados de outras contas são realocados sem tocar nas outras contas.
- Opcionalmente, a trava por senha HTTP Basic (`GRIMORIO_ACCESS_PASSWORD`) continua disponível
  como camada extra de proteção para o servidor inteiro (páginas + API).

## Instalação

Requer Node.js 22.13+ (usa o SQLite embutido `node:sqlite`, sem dependência nativa).

```bash
npm install
npm start
```

Acesse `http://localhost:3000`; no celular na mesma rede, `http://<IP-da-sua-máquina>:3000`.
A porta padrão é 3000 (troque com a variável `PORT`). A página inicial `/` tem as duas portas:
**Sou personal** leva a `/login` (no primeiro acesso, o cadastro assume os dados de demonstração)
e **Sou aluno** leva a `/aluno` (login do aluno).

### Variáveis de ambiente

| Variável | Padrão | Para que serve |
| --- | --- | --- |
| `PORT` | `3000` | Porta HTTP do servidor |
| `GRIMORIO_DB` | `data/grimorio.sqlite` | Caminho do arquivo SQLite (use um disco/volume persistente no deploy) |
| `GRIMORIO_ACCESS_PASSWORD` | (desligado) | Trava opcional de HTTP Basic para todas as rotas |
| `GRIMORIO_ACCESS_USER` | `grimorio` | Usuário da trava HTTP Basic |

### Opcional: proteger o acesso com senha (HTTP Basic)

Ative definindo `GRIMORIO_ACCESS_PASSWORD` antes de subir o servidor:

```powershell
$env:GRIMORIO_ACCESS_PASSWORD="sua-senha"; npm start
```

```bash
GRIMORIO_ACCESS_PASSWORD=sua-senha npm start
```

### Deploy público no Railway (grátis)

O código já está pronto para o **Railway** (plano Free, sem cartão): o Railpack detecta o
`package.json` (`npm start`), o servidor escuta em `0.0.0.0` na porta injetada em `PORT`, e o banco
SQLite fica num volume persistente. Não é preciso `Dockerfile` nem arquivo de configuração
(o antigo `railway.json` está depreciado pelo Railway).

**Antes de tudo:** faça commit e push das mudanças para o GitHub (pode ser repositório privado) —
o Railway faz o build a partir do repositório.

1. Em [railway.com](https://railway.com), entre com o GitHub → **New Project** →
   **Deploy from GitHub repo** → escolha o repositório e autorize o Railway a acessá-lo.
   O primeiro deploy roda sozinho; acompanhe em **View logs** (deve aparecer
   `[Grimório] Servidor rodando em http://localhost:<PORT>`).
2. **Volume** (obrigatório — sem ele o banco some no próximo deploy): no serviço, adicione um
   volume montado em **`/data`** (menu do projeto/serviço → *Volume* → selecione o serviço →
   *Mount path* `/data`). Anexar o volume dispara um novo deploy.
3. **Variável:** em **Variables**, adicione `GRIMORIO_DB=/data/grimorio.sqlite`.
   Não defina `PORT` — o Railway injeta o dele e o app usa `process.env.PORT`.
   Opcional: `GRIMORIO_ACCESS_PASSWORD` (trava extra por HTTP Basic) e `RAILWAY_RUN_UID=0`
   (só se o log acusar erro de permissão ao gravar em `/data`).
4. **Domínio:** em **Settings → Networking → Public Networking → Generate Domain**, gere o
   endereço `*.up.railway.app` (HTTPS automático). Se o domínio der **502**, confira em
   **Settings → Networking** se a *target port* do domínio é a mesma porta que aparece no log
   (o Railway normalmente injeta `PORT=8080`; a detecção automática costuma acertar).
5. **Primeiro acesso:** abra o domínio e faça o cadastro imediatamente — a URL é pública e o
   primeiro cadastro assume a conta legada e os dados de demonstração. O cookie de sessão ganha
   `Secure` automaticamente atrás do HTTPS do Railway.
6. **Celular:** entre com a conta, abra um aluno e defina o **Acesso do aluno** (usuário + senha),
   copie os dados e entre em `/aluno` pelo celular para testar marcação de séries e comentário.
   Teste também o link individual `/aluno/<token>`.

**Limites e cuidados do plano Free:**
- Inclui US$ 5/mês de uso (CPU, RAM, tráfego e disco), sem cartão, com 1 volume de 0,5 GB — sobra
  para o SQLite. Contas novas começam com 30 dias de Trial; depois, em **Plans**, passe para o
  plano **Free** e faça redeploy.
- O serviço **dorme** após 5–10 min sem tráfego e acorda no acesso seguinte: o primeiro acesso
  pode demorar alguns segundos ou devolver 502 (tente de novo). Dados no volume são mantidos.
- A doc do Railway avisa que volumes criados em conta Trial podem ser apagados 30 dias após o
  fim dos créditos se você não estiver no plano Free/upgrade — acompanhe o painel.
- O banco do Railway nasce do zero (conta legada + seed demo). Para levar dados que já existam no
  seu PC, exporte o backup JSON em **Configurações → Exportar backup** e importe no app publicado
  (a importação substitui os dados da conta dona). Faça exportações periódicas do backup JSON:
  o volume protege contra restart/redeploy, mas não substitui um backup.
- Cada push na branch conectada gera um redeploy automático; com volume há uma pequena janela de
  indisponibilidade durante o redeploy.

Alternativas gratuitas: **Oracle Cloud Always Free** (VM sempre ligada, grátis para sempre, mas
exige cartão só para validação) e **Cloudflare Quick Tunnel** (link HTTPS temporário do PC ligado,
sem conta — só para testes). O Render Free não tem disco persistente e não serve para SQLite.

### Testes

```bash
npm test
```

Roda a suíte de integração (`test/api.test.js`, `node:test`, 12 grupos) contra um banco SQLite em
memória: seed/dashboard/estáticos, alunos, treinos/sessões/exercícios, execuções/feedback,
perfil/backup/importação/restauração, persistência em arquivo, migração de banco antigo, trava
Basic, contas (cadastro/login/logout/rate limit/proteção de rotas), isolamento entre contas, área
pública do aluno por token (registro, feedback, aluno inativo, rotação de link) e login do aluno
(criação/validação de acesso, login/logout, sessão própria, isolamento, revogação ao trocar senha/
remover/arquivar, rate limit, backup sem credenciais e páginas `/` e `/aluno`).

### Desenvolvimento

```bash
npm run dev
```

Reinicia o servidor automaticamente ao salvar arquivos em `server/`.
