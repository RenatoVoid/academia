// ============================================================
// server.js — Ponto de entrada do servidor Grimório
// ------------------------------------------------------------
// Abre o banco SQLite (data/grimorio.sqlite ou GRIMORIO_DB),
// monta o app Express (server/app.js) e escuta em todas as
// interfaces na porta PORT (padrão 3000).
// ============================================================

const { createStore } = require('./store');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;

const store = createStore();
const app = createApp({ store });

// Escuta em 0.0.0.0 (todas as interfaces) para funcionar atrás de proxy
// (Railway, Docker etc.) e também na rede local.
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[Grimório] Servidor rodando em http://localhost:${PORT}`);
  if (process.env.GRIMORIO_ACCESS_PASSWORD) {
    console.log('[Grimório] Acesso protegido por senha (GRIMORIO_ACCESS_PASSWORD).');
  }
});

// Fecha banco e servidor com elegância quando o processo for encerrado.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      try { store.close(); } catch { /* banco já fechado */ }
      process.exit(0);
    });
  });
}
