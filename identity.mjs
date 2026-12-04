import * as oidc from 'openid-client';
import { cookieName, cookieValue, digest, need, sameOriginWrite, secret, sessionCookie } from './auth.mjs';

const loginSeconds = 600;
const sessionSeconds = 8 * 60 * 60;
const loopback = ['localhost', '127.0.0.1', '[::1]'];

function webUrl(value, label) {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback.includes(url.hostname)))) {
    throw new Error(label + ' must use HTTPS or a loopback HTTP address.');
  }
  return url;
}

export function settings(env, port) {
  const base = webUrl(env.PUBLIC_ORIGIN || `http://localhost:${port}`, 'PUBLIC_ORIGIN');
  if (base.pathname !== '/') throw new Error('PUBLIC_ORIGIN must be an origin without a path.');
  const tenant = env.ENTRA_TENANT_ID?.toLowerCase();
  if (tenant && (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(tenant) || env.OIDC_ISSUER)) {
    throw new Error('Set a single Entra tenant UUID or an OIDC issuer.');
  }
  const issuer = tenant ? `https://login.microsoftonline.com/${tenant}/v2.0` : env.OIDC_ISSUER;
  if (!issuer || !env.OIDC_CLIENT_ID || !env.OIDC_CLIENT_SECRET) throw new Error('Set ENTRA_TENANT_ID or OIDC_ISSUER plus OIDC_CLIENT_ID and OIDC_CLIENT_SECRET.');
  const url = webUrl(issuer, 'OIDC_ISSUER');
  if (base.protocol === 'https:' && url.protocol !== 'https:') throw new Error('An HTTPS deployment requires an HTTPS identity provider.');
  const defaultTheme = env.QUIZ_DEFAULT_THEME || 'standard';
  if (!['standard', 'christmas', 'summer'].includes(defaultTheme)) throw new Error('Invalid QUIZ_DEFAULT_THEME.');
  return {
    origin: base.origin, issuer: url, tenant, clientId: env.OIDC_CLIENT_ID, clientSecret: env.OIDC_CLIENT_SECRET,
    signInLabel: tenant ? 'Microsoft' : (env.OIDC_SIGN_IN_LABEL || 'OpenID Connect').slice(0, 50),
    defaultTheme, mcpEnabled: env.QUIZ_ENABLE_MCP !== 'false',
    brandName: (env.QUIZ_BRAND_NAME || 'Quizrunde').slice(0, 80),
    hasBrandLogo: Boolean(env.QUIZ_BRAND_LOGO_FILE),
  };
}

export function identityRoutes(config, store) {
  const callback = config.origin + '/auth/callback';
  let discovery;
  function provider() {
    discovery ||= oidc.discovery(config.issuer, config.clientId, undefined, oidc.ClientSecretPost(config.clientSecret), {
      timeout: 8, execute: config.issuer.protocol === 'http:'
        ? [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks]
        : [oidc.enableNonRepudiationChecks],
    }).catch(error => { discovery = undefined; throw error; });
    return discovery;
  }

  return async function identity(request, context) {
    const url = new URL(request.url);
    const redirect = (location, cookies = []) => {
      const headers = new Headers({ location, 'cache-control': 'no-store' });
      for (const cookie of cookies) headers.append('set-cookie', cookie);
      return new Response(null, { status: 303, headers });
    };
    if (url.pathname === '/auth/logout' && request.method === 'POST') {
      sameOriginWrite(request);
      if (context.sessionId) store.endSession(context.sessionId);
      return Response.json({ ok: true }, { headers: { 'set-cookie': sessionCookie(config, 'session', '', 0) } });
    }
    if (url.pathname === '/auth/login' && request.method === 'GET') {
      need(request.headers.get('sec-fetch-site') !== 'cross-site', 403, 'Open Quizrunde to sign in.');
      need(await store.rate('login:' + context.clientIP, 80, 600_000), 429, 'Too many sign-in requests.');
      const server = await provider();
      const state = secret();
      const nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      const challenge = await oidc.calculatePKCECodeChallenge(verifier);
      store.startLogin(digest(state), nonce, verifier, Date.now() + loginSeconds * 1000);
      const target = oidc.buildAuthorizationUrl(server, {
        redirect_uri: callback, scope: 'openid profile', state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
      });
      return redirect(target.href, [sessionCookie(config, 'login', state, loginSeconds)]);
    }
    if (url.pathname === '/auth/callback' && request.method === 'GET') {
      const state = cookieValue(request, cookieName(config, 'login'));
      const clearLogin = sessionCookie(config, 'login', '', 0);
      if (!/^[a-f0-9]{64}$/.test(state) || url.searchParams.get('state') !== state) {
        return redirect('/?signin=failed', [clearLogin]);
      }
      const transaction = store.consumeLogin(digest(state), Date.now());
      if (!transaction) return redirect('/?signin=failed', [clearLogin]);
      let claims;
      try {
        const tokens = await oidc.authorizationCodeGrant(await provider(), url, {
          pkceCodeVerifier: transaction.verifier, expectedState: state, expectedNonce: transaction.nonce, idTokenExpected: true,
        });
        claims = tokens.claims();
        need(claims?.sub && (!config.tenant || claims.tid === config.tenant), 401, 'Invalid sign-in identity.');
      } catch {
        return redirect('/?signin=failed', [clearLogin]);
      }
      const name = String(claims.name || claims.preferred_username || 'Host').slice(0, 120);
      const account = store.provisionAccount(digest(JSON.stringify([claims.iss, claims.sub])), name);
      const rawSession = secret();
      store.startSession(digest(rawSession), account.id, Date.now() + sessionSeconds * 1000, context.sessionId);
      return redirect('/', [clearLogin, sessionCookie(config, 'session', rawSession, sessionSeconds)]);
    }
    return new Response(null, { status: 404 });
  };
}
