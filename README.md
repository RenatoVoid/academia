# Grimório

SaaS web para personal trainers gerenciarem seus alunos e prescreverem treinos.
Cada personal tem seu próprio espaço isolado por `owner_id`; a área do aluno é uma rota pública.

> Identidade: Grimório — dark Black Clover/Asta, trevo de cinco folhas, carmesim e esmeralda.

## Páginas

- `/dashboard` — visão geral, indicadores, alunos que precisam de atenção, atividade e comentários.
- `/students` — cadastro, busca, filtro por status e ações (área do aluno, editar, arquivar/reativar).
- `/workouts` e `/workouts/:id` — lista de treinos e editor de sessões/exercícios.
- `/workouts/:id/ficha` — ficha de treino imprimível (imprimir ou salvar em PDF).
- `/comments` — conversas com alunos (responder, buscar e filtrar por situação).
- `/student-view` — área pública do aluno (registrar treino e comentar).
- `/settings` — perfil (nome e avatar no topo do app), exportar/importar backup em JSON, resumo dos dados, atalhos e restaurar demonstração.

Atalhos de produtividade: **Ctrl/Cmd+K** (ou o botão **Buscar** no topo, ou `/` fora de campos)
abre a busca rápida de alunos, treinos, páginas e ações em qualquer tela do personal.

Os dados rodam em modo mock no `sessionStorage` (um seed por aba/navegador). Para guardar o que
foi criado ou levar de um aparelho para outro, use **Configurações → Exportar/Importar backup**.

## Instalação

Requer Node.js 18+.

```bash
npm install