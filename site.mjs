import { handleAPI } from './game.mjs';
import { handleMCP } from './mcp.mjs';
import { resolveAccount } from './auth.mjs';
import { accountAPI } from './accounts.mjs';
import { mediaAPI } from './media.mjs';

const headers = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cache-control': 'no-cache',
};

export async function serve(request, store, assets, config, clientIP) {
  const path = new URL(request.url).pathname;
  const dynamic = path.startsWith('/api/') || path.startsWith('/auth/') || path === '/mcp';
  let response;
  try {
    let context;
    if (dynamic && (path !== '/mcp' || config.mcpEnabled)) {
      context = await resolveAccount(request, store, config, clientIP);
      context.defaultTheme = config.defaultTheme;
    }
    if (path.startsWith('/auth/')) response = await config.identity(request, context);
    else if (path === '/api/session' || path.startsWith('/api/account/') || /^\/api\/quizzes\/[^/]+\/shares$/.test(path)) {
      response = await accountAPI(request, store, context, config);
    } else if (path === '/api/media' || path.startsWith('/media/')) {
      response = await mediaAPI(request, store, context, config.BUCKET);
    } else if (path === '/mcp') {
      response = config.mcpEnabled ? await handleMCP(request, store, context) : new Response(null, { status: 404 });
    } else if (path.startsWith('/api/')) {
      response = await handleAPI(request, store, context);
    } else {
      const name = path === '/' || /^\/(join|host)(\/\d{6})?\/?$/.test(path) ? '/index.html' : path;
      const asset = Object.hasOwn(assets, name) && assets[name];
      if (!asset || !['GET', 'HEAD'].includes(request.method)) response = new Response('Page not found.', { status: 404 });
      else {
        const assetHeaders = { 'content-type': asset.type };
        if (name === '/branding/logo') assetHeaders['content-security-policy'] = "default-src 'none'; sandbox";
        response = new Response(request.method === 'HEAD' ? null : asset.body, { headers: assetHeaders });
      }
    }
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status === 500) console.error('Request failed', { path, name: error.name, code: error.code });
    response = Response.json({ error: status === 500 ? 'The request could not be completed.' : error.message }, { status });
    if (status === 401) response.headers.set('www-authenticate', 'Bearer realm="Quizrunde"');
  }
  for (const [key, value] of Object.entries(headers)) if (!response.headers.has(key)) response.headers.set(key, value);
  if (dynamic) response.headers.set('cache-control', 'no-store');
  return response;
}
