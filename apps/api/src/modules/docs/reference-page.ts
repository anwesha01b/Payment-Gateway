import { type Access, type DocumentedRoute, ROUTES } from './routes.js';

type Json = Record<string, unknown>;

const ACCESS_LABEL: Record<Access, string> = {
  merchant: 'API key or session',
  session: 'Session',
  order: 'Order id',
  none: 'Open',
};

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  );
}

const pretty = (value: unknown) => escapeHtml(JSON.stringify(value, null, 2));

function renderRoute(route: DocumentedRoute, operation: Json): string {
  const body = (operation.requestBody as Json | undefined)?.content as Json | undefined;
  const bodySchema = (body?.['application/json'] as Json | undefined)?.schema;
  const query = (operation.parameters as Json[]).filter((parameter) => parameter.in === 'query');
  const returns = route.returns ? escapeHtml(route.returns) : 'nothing';

  return `<details>
<summary><span class="method ${route.method.toLowerCase()}">${route.method}</span>
<code>${escapeHtml(route.path)}</code> <span class="what">${escapeHtml(route.summary)}</span></summary>
<p><strong>Who can call it:</strong> ${ACCESS_LABEL[route.access]}.
<strong>Returns:</strong> ${returns} (status ${route.status ?? 200}).
${route.idempotent ? 'Accepts an <code>Idempotency-Key</code> header.' : ''}</p>
${query.length > 0 ? `<p><strong>Query parameters</strong></p><pre>${pretty(Object.fromEntries(query.map((p) => [p.name, p.schema])))}</pre>` : ''}
${bodySchema ? `<p><strong>Request body</strong></p><pre>${pretty(bodySchema)}</pre>` : ''}
</details>`;
}

/**
 * A plain, self-contained page listing every endpoint. It needs no JavaScript
 * and no files from other sites, so it works under the API's strict content policy.
 */
export function renderReferencePage(document: Json): string {
  const paths = document.paths as Record<string, Record<string, Json>>;
  const groups = [...new Set(ROUTES.map((route) => route.group))];

  const sections = groups
    .map((group) => {
      const routes = ROUTES.filter((route) => route.group === group)
        .map((route) => renderRoute(route, paths[route.path]![route.method.toLowerCase()]!))
        .join('\n');
      return `<h2>${escapeHtml(group)}</h2>\n${routes}`;
    })
    .join('\n');

  const resources = Object.entries((document.components as Json).schemas as Record<string, Json>)
    .map(
      ([name, schema]) =>
        `<details><summary><code>${escapeHtml(name)}</code> <span class="what">${escapeHtml(String(schema.description ?? ''))}</span></summary><pre>${pretty(schema)}</pre></details>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PayGate API reference</title>
<style>
  :root { color-scheme: light dark; --line: #d4d4d8; --muted: #71717a; --code: #f4f4f5; }
  @media (prefers-color-scheme: dark) { :root { --line: #3f3f46; --muted: #a1a1aa; --code: #27272a; } }
  body { font-family: system-ui, sans-serif; line-height: 1.5; max-width: 56rem; margin: 0 auto; padding: 2rem 1rem 5rem; }
  h1 { margin-bottom: .25rem; }
  h2 { margin-top: 2.5rem; border-bottom: 1px solid var(--line); padding-bottom: .25rem; font-size: 1.15rem; }
  details { border-bottom: 1px solid var(--line); padding: .5rem 0; }
  summary { cursor: pointer; }
  code { font-size: .9em; }
  pre { background: var(--code); padding: .75rem; border-radius: .5rem; overflow-x: auto; font-size: .8rem; }
  .what, .muted { color: var(--muted); }
  .method { display: inline-block; min-width: 3.6rem; font: 600 .75rem ui-monospace, monospace; }
  .get { color: #0369a1; } .post { color: #15803d; } .patch { color: #b45309; } .delete { color: #b91c1c; }
</style>
</head>
<body>
<h1>PayGate API reference</h1>
<p class="muted">${escapeHtml(String((document.info as Json).description))}</p>
<p>Machine-readable version: <a href="/openapi.json">/openapi.json</a> (OpenAPI 3.1), for
tools such as Postman or a code generator.</p>
<p>Errors always look like <code>{ "error": { "code", "description", "field", "request_id" } }</code>.</p>
${sections}
<h2>Resources</h2>
${resources}
</body>
</html>`;
}
