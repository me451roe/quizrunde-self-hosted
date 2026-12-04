import { digest, need, requireHost, sameOriginWrite, secret } from './auth.mjs';
import { ID, readJSON } from './game.mjs';

export async function accountAPI(request, store, context, config) {
  const { pathname: path } = new URL(request.url);
  const { method } = request;
  if (path === '/api/session' && method === 'GET') {
    return Response.json({
      signedIn: Boolean(context.userId), canHost: Boolean(context.userId), name: context.name || '',
      shareId: context.userId, signInLabel: config.signInLabel, theme: config.defaultTheme,
      mcp: config.mcpEnabled, brandName: config.brandName, brandLogo: config.hasBrandLogo ? '/branding/logo' : null,
    });
  }
  requireHost(context);
  if (method !== 'GET') sameOriginWrite(request);

  if (config.mcpEnabled && path === '/api/account/tokens') {
    const tokens = (await store.authList('token')).filter(row => row.subject === context.userId && row.expires > Date.now());
    if (method === 'GET') return Response.json({ tokens: tokens.map(({ key, label, scopes, expires }) => ({ id: key, label, scopes, expires })) });
    if (method === 'POST') {
      need(await store.rate('tokens:' + context.userId, 20, 3_600_000), 429, 'Too many credential requests.');
      need(tokens.length < 10, 409, 'Revoke an existing token before creating another.');
      const input = await readJSON(request);
      const label = String(input?.label || 'Copilot').trim().slice(0, 60) || 'Copilot';
      const scopes = input?.write === true ? ['quiz:read', 'quiz:write'] : ['quiz:read'];
      const token = 'qr_mcp_' + secret();
      const expires = Date.now() + 7 * 24 * 3_600_000;
      await store.authCreate('token', digest(token), { subject: context.userId, label, scopes, expires });
      return Response.json({ token, label, scopes, expires }, { status: 201 });
    }
  }
  const tokenPath = path.match(/^\/api\/account\/tokens\/([a-f0-9]{64})$/);
  if (tokenPath && method === 'DELETE') {
    const record = await store.authGet('token', tokenPath[1]);
    need(record?.subject === context.userId, 404, 'Credential not found.');
    await store.authDelete('token', tokenPath[1]);
    return Response.json({ ok: true });
  }

  const sharePath = path.match(/^\/api\/quizzes\/([^/]+)\/shares$/);
  if (sharePath && ID.test(sharePath[1])) {
    const id = sharePath[1], owner = 'account:' + context.userId;
    if (method !== 'GET') need(await store.rate('shares:' + context.userId, 60, 3_600_000), 429, 'Too many share requests.');
    const recipient = method === 'POST' || method === 'DELETE' ? (await readJSON(request))?.recipient : null;
    need(await store.quiz(owner, id), 404, 'Quiz not found.');
    if (method === 'GET') return Response.json({ shares: store.listShares(owner, id) });
    if (method === 'POST' || method === 'DELETE') {
      need(ID.test(recipient || '') && recipient !== context.userId && store.account(recipient), 404, 'Host account not found.');
      if (method === 'POST') store.shareQuiz(owner, id, recipient);
      else store.unshareQuiz(owner, id, recipient);
      return Response.json({ shares: store.listShares(owner, id) });
    }
  }
  return Response.json({ error: 'Not found.' }, { status: 404 });
}
