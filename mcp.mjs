import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { handleAPI, ID, readJSON } from './game.mjs';
import { need } from './auth.mjs';

const image = z.string().regex(/^\/media\/[a-f0-9]{64}$/).nullable().optional();
const question = z.object({
  text: z.string().trim().min(1).max(200),
  type: z.enum(['choice', 'boolean']),
  options: z.array(z.string().trim().min(1).max(110)).min(2).max(4),
  correct: z.number().int().min(0).max(3).describe('Zero-based index of the correct answer'),
  seconds: z.union([5, 10, 15, 20, 30, 45, 60, 90, 120].map(value => z.literal(value))),
  image,
});
const quiz = z.object({
  title: z.string().trim().min(1).max(80),
  language: z.enum(['de', 'en']),
  theme: z.enum(['standard', 'christmas', 'summer']).optional(),
  questions: z.array(question).min(1).max(40),
  image,
});
const quizId = z.string().regex(ID);
const ownedQuiz = z.object({ quiz_id: quizId });
const scope = 'quiz:write';

export async function handleMCP(request, store, context) {
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  need(!origin || origin === url.origin, 403, 'Origin not allowed.');
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  need(await store.rate('mcp:' + context.credentialId, 120, 60_000), 429, 'Too many MCP requests.');
  const parsedBody = await readJSON(request);
  const server = new McpServer({ name: 'Quizrunde', version: '4.0.0' });
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });

  async function call(method, id, body) {
    const internal = new Request(new URL('/api/quizzes' + (id ? '/' + id : ''), url), {
      method,
      headers: { 'content-type': 'application/json', 'accept-language': body?.language || 'en' },
      ...(body && { body: JSON.stringify(body) }),
    });
    const response = await handleAPI(internal, store, context);
    const result = await response.json();
    if (!response.ok) return { content: [{ type: 'text', text: result.error }], isError: true };
    if (result.quizzes) result.quizzes = result.quizzes.map(({ id, title, language, questions, updated, theme }) =>
      ({ id, title, language, questionCount: questions.length, updated, theme: theme || 'standard' }));
    result.manage_url = new URL('/', url).href;
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
  }

  server.registerTool('list_quizzes', {
    description: 'List quizzes owned by the account that issued this token.',
    inputSchema: z.object({}), annotations: { readOnlyHint: true, openWorldHint: false },
  }, () => call('GET'));
  server.registerTool('get_quiz', {
    description: 'Read an owned quiz with its answer key, design and current revision.',
    inputSchema: ownedQuiz, annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ quiz_id }) => call('GET', quiz_id));
  if (context.scopes.includes(scope)) {
    server.registerTool('create_quiz', {
      description: 'Create a quiz. Use a fresh request_id and reuse it for retries of the same request.',
      inputSchema: quiz.extend({ request_id: quizId }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, args => call('POST', null, args));
    server.registerTool('update_quiz', {
      description: 'Replace an owned quiz’s content. Read it first, keep fields that should stay the same and use updated as expected_updated.',
      inputSchema: quiz.extend({ quiz_id: quizId, expected_updated: z.number().int() }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    }, args => call('PUT', args.quiz_id, args));
  }
  await server.connect(transport);
  try {
    return await transport.handleRequest(request, { parsedBody });
  } finally {
    await server.close();
  }
}
