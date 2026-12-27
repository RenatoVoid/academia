// ============================================================
// session.js — Cookie de sessão do Grimório (httpOnly)
// ------------------------------------------------------------
// O token da sessão vive apenas no cookie httpOnly (não é acessível
// ao JavaScript da página). No banco fica só o hash SHA-256 dele.
// ============================================================

const SESSION_COOKIE = 'grimorio_session';

// O aluno tem cookie próprio: assim personal e aluno podem estar logados no
// mesmo navegador sem uma sessão sobrescrever ou herdar o escopo da outra.
const STUDENT_SESSION_COOKIE = 'grimorio_aluno_session';

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    const raw = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(raw);
    } catch {
      out[key] = raw;
    }
  }
  return out;
}

function getSessionToken(req) {
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE] || null;
}

// Sessão atual: { token, user } (user = null se expirada/inexistente).
function getSession(store, req) {
  const token = getSessionToken(req);
  if (!token) return { token: null, user: null };
  return { token, user: store.getUserBySession(token) };
}

// Atrás de proxy HTTPS (x-forwarded-proto) o cookie também ganha Secure.
function isSecureRequest(req) {
  return Boolean(req.secure) || req.headers['x-forwarded-proto'] === 'https';
}

const cookieOptions = (req) => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: isSecureRequest(req),
  path: '/'
});

function setSessionCookie(res, req, token, maxAgeMs) {
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(req), maxAge: maxAgeMs });
}

function clearSessionCookie(res, req) {
  res.clearCookie(SESSION_COOKIE, cookieOptions(req));
}

/* ---------- Sessão do aluno (área do aluno com login próprio) ---------- */

function getStudentSessionToken(req) {
  const cookies = parseCookies(req.headers.cookie);
  return cookies[STUDENT_SESSION_COOKIE] || null;
}

function setStudentSessionCookie(res, req, token, maxAgeMs) {
  res.cookie(STUDENT_SESSION_COOKIE, token, { ...cookieOptions(req), maxAge: maxAgeMs });
}

function clearStudentSessionCookie(res, req) {
  res.clearCookie(STUDENT_SESSION_COOKIE, cookieOptions(req));
}

module.exports = {
  SESSION_COOKIE,
  STUDENT_SESSION_COOKIE,
  parseCookies,
  getSessionToken,
  getSession,
  setSessionCookie,
  clearSessionCookie,
  getStudentSessionToken,
  setStudentSessionCookie,
  clearStudentSessionCookie
};
