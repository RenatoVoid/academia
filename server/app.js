// ============================================================
// app.js — Monta a aplicação Express do Grimório
// ------------------------------------------------------------
// - /api: API REST (server/api.js) sobre o store SQLite.
// - Estáticos: arquivos de /public (css, js, assets, pages).
// - /: página de entrada com as duas portas (aluno × personal).
// - /login e /register: acesso do personal (redireciona para
//   /dashboard se a sessão já for válida).
// - /aluno: login do aluno (usuário + senha definidos pelo personal);
//   com sessão de aluno válida, a própria página abre a área dele.
// - /aluno/:token: área do aluno por link individual (sem login).
// - Páginas do personal: exigem sessão; sem ela, 302 para /login.
// - Fallback: rotas sem extensão servem index.html (que vai para
//   /dashboard → /login se não houver sessão).
// - Trava opcional (HTTP Basic) para quando o app for publicado
//   antes de o login estar em uso: basta definir
//   GRIMORIO_ACCESS_PASSWORD. Sem ela, fica desligada.
// ============================================================

const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { createApiRouter } = require('./api');
const { getSession, getSessionToken } = require('./session');

// Rotas amigáveis do personal (todas protegidas por login).
const PAGE_ROUTES = {
  '/dashboard': 'dashboard.html',
  '/students': 'students.html',
  '/workouts': 'workouts.html',
  '/comments': 'comments.html',
  '/settings': 'settings.html'
};

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Middleware de HTTP Basic Auth (só é ativado quando há senha configurada).
function basicAuthGate(user, password) {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    if (header.startsWith('Basic ')) {
      let decoded = '';
      try {
        decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
      } catch {
        decoded = '';
      }
      const sep = decoded.indexOf(':');
      if (sep >= 0) {
        const givenUser = decoded.slice(0, sep);
        const givenPass = decoded.slice(sep + 1);
        if (safeEqual(givenUser, user) && safeEqual(givenPass, password)) {
          return next();
        }
      }
    }
    res.setHeader('WWW-Authenticate', 'Basic realm="Grimório", charset="UTF-8"');
    res.status(401).send('Autenticação necessária.');
  };
}

function createApp({ store, publicDir = path.join(__dirname, '..', 'public') } = {}) {
  if (!store) throw new Error('createApp precisa de um store.');

  const app = express();
  app.disable('x-powered-by');

  // Trava opcional de acesso (desligada por padrão; ativa com senha definida).
  const accessPassword = process.env.GRIMORIO_ACCESS_PASSWORD || '';
  if (accessPassword) {
    const accessUser = process.env.GRIMORIO_ACCESS_USER || 'grimorio';
    app.use(basicAuthGate(accessUser, accessPassword));
  }

  // Body parser JSON (backup de até 5 MB + folga).
  app.use(express.json({ limit: '10mb' }));

  // API REST
  app.use('/api', createApiRouter(store));

  /* ---------- Página de entrada (antes dos estáticos) ---------- */
  // "/" precisa vir antes do express.static, senão ele serve o index.html.
  app.get('/', (req, res) => {
    res.sendFile(path.join(publicDir, 'pages', 'home.html'));
  });

  // Estáticos (css, js, assets, index.html na raiz e arquivos em /pages)
  app.use(
    express.static(publicDir, {
      extensions: ['html'],
      setHeaders(res, filePath) {
        // Favicon e assets SVG podem ser cacheados com folga.
        if (filePath.endsWith('.svg')) {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      }
    })
  );

  /* ---------- Páginas públicas ---------- */

  // /login e /register usam a mesma página; o JS escolhe o modo.
  const sendAuthPage = (req, res) => {
    const token = getSessionToken(req);
    if (token && store.getUserBySession(token)) {
      return res.redirect(302, '/dashboard');
    }
    res.sendFile(path.join(publicDir, 'pages', 'login.html'));
  };
  app.get('/login', sendAuthPage);
  app.get('/register', sendAuthPage);

  // Login do aluno e área do aluno (a página decide pelo cookie/TTL).
  const sendStudentPage = (req, res) => {
    res.sendFile(path.join(publicDir, 'pages', 'student-view.html'));
  };
  app.get('/aluno', sendStudentPage);

  // Área do aluno por link individual (token validado na API).
  app.get('/aluno/:token', sendStudentPage);

  /* ---------- Páginas protegidas do personal ---------- */

  const requirePageAuth = (req, res, next) => {
    const { user } = getSession(store, req);
    if (user) return next();
    res.redirect(302, `/login?next=${encodeURIComponent(req.originalUrl)}`);
  };

  // Editor de treino: /workouts/:id → workout-editor.html.
  app.get('/workouts/:id', requirePageAuth, (req, res) => {
    res.sendFile(path.join(publicDir, 'pages', 'workout-editor.html'));
  });

  // Ficha imprimível do treino: /workouts/:id/ficha → workout-print.html.
  // Página autônoma (sem o shell) para imprimir ou salvar em PDF.
  app.get('/workouts/:id/ficha', requirePageAuth, (req, res) => {
    res.sendFile(path.join(publicDir, 'pages', 'workout-print.html'));
  });

  Object.entries(PAGE_ROUTES).forEach(([route, file]) => {
    app.get(route, requirePageAuth, (req, res) => {
      res.sendFile(path.join(publicDir, 'pages', file));
    });
  });

  // Fallback SPA-style: rotas sem extensão servem index.html, que
  // redireciona para /dashboard. Arquivos estáticos inexistentes
  // (ex.: /js/antigo.js) devolvem 404 de verdade.
  app.get('*', (req, res) => {
    if (path.extname(req.path)) {
      return res.status(404).send('Arquivo não encontrado.');
    }
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  // Handler de erro centralizado (garante log consistente).
  // JSON malformado no corpo da requisição vira 400 amigável na API.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const isApi = req.originalUrl && req.originalUrl.startsWith('/api');

    if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
      if (isApi) {
        const message = err.type === 'entity.too.large'
          ? 'Arquivo muito grande (máx. 10 MB).'
          : 'JSON inválido no corpo da requisição.';
        return res.status(err.status || 400).json({ error: message });
      }
      return res.status(err.status || 400).send('Requisição inválida.');
    }

    console.error('[Grimório] Erro não tratado:', err);
    if (isApi) {
      return res.status(500).json({ error: 'Erro interno do servidor.' });
    }
    res.status(500).send('Erro interno do servidor');
  });

  return app;
}

module.exports = { createApp, PAGE_ROUTES };
