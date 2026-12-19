const path = require('path');
const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// Mapeamento de URLs amigáveis para os arquivos em /public/pages.
const PAGE_ROUTES = {
  '/dashboard': 'dashboard.html',
  '/students': 'students.html',
  '/workouts': 'workouts.html',
  '/comments': 'comments.html',
  '/student-view': 'student-view.html'
};

// Estáticos (css, js, assets, index.html na raiz e arquivos em /pages)
app.use(
  express.static(PUBLIC_DIR, {
    extensions: ['html'],
    setHeaders(res, filePath) {
      // Favicon e assets SVG podem ser cacheados com folga.
      if (filePath.endsWith('.svg')) {
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }
    }
  })
);

// Rotas amigáveis (precisam vir antes do fallback SPA)
Object.entries(PAGE_ROUTES).forEach(([route, file]) => {
  app.get(route, (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'pages', file));
  });
});

// Fallback SPA-style: rotas desconhecidas servem index.html,
// que redireciona para /dashboard.
app.get('*', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Handler de erro centralizado (garante log consistente)
app.use((err, req, res, next) => {
  console.error('[PersonalApp] Erro não tratado:', err);
  if (res.headersSent) return next(err);
  res.status(500).send('Erro interno do servidor');
});

app.listen(PORT, () => {
  console.log(`[PersonalApp] Servidor rodando em http://localhost:${PORT}`);
});