import { createHash, randomBytes } from 'node:crypto';

export class AccessError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function need(condition, status, message) {
  if (!condition) throw new AccessError(status, message);
}
export const digest = value => createHash('sha256').update(value).digest('hex');
export const secret = () => randomBytes(32).toString('hex');
export const canHost = context => Boolean(context.userId);

export function cookieName(config, purpose) {
  return (config.origin.startsWith('https:') ? '__Host-' : '') + 'qr_' + purpose;
}

export function cookieValue(request, name) {
  return request.headers.get('cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(name + '='))?.slice(name.length + 1) || '';
}

export function sessionCookie(config, purpose, value, maxAge) {
  const secure = config.origin.startsWith('https:') ? '; Secure' : '';
  return `${cookieName(config, purpose)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function resolveAccount(request, store, config, clientIP) {
  if (new URL(request.url).pathname === '/mcp') {
    const matched = request.headers.get('authorization')?.match(/^Bearer (qr_mcp_[a-f0-9]{64})$/i);
    need(matched, 401, 'Use a Quizrunde MCP access token.');
    const credentialId = digest(matched[1]);
    const record = await store.authGet('token', credentialId);
    need(record?.expires > Date.now() && store.account(record.subject), 401, 'MCP credential expired or revoked.');
    return { userId: record.subject, scopes: record.scopes, provider: 'mcp-key', credentialId, clientIP };
  }
  const cookie = cookieValue(request, cookieName(config, 'session'));
  const sessionId = /^[a-f0-9]{64}$/.test(cookie) ? digest(cookie) : null;
  const account = sessionId ? store.session(sessionId, Date.now()) : null;
  return { ...account, userId: account?.id || null, sessionId, provider: account ? 'browser' : 'guest', clientIP };
}

export function requireHost(context, scope) {
  need(context.userId, 401, 'Sign in to access the host area.');
  if (scope && context.scopes) need(context.scopes.includes(scope), 403, 'This credential does not have the required permission.');
}

export function sameOriginWrite(request) {
  const origin = request.headers.get('origin');
  need(origin === new URL(request.url).origin, 403, 'Origin not allowed.');
  need(request.headers.get('sec-fetch-site') !== 'cross-site', 403, 'Cross-site request rejected.');
}
