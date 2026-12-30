import type { Express } from 'express';

// 내용이 바뀌면 브라우저가 실행하지 않도록 버전과 해시를 고정한다
const cdn = 'https://unpkg.com/swagger-ui-dist@5.36.0';
const page = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>MCalendar API</title>
<link rel="stylesheet" href="${cdn}/swagger-ui.css" crossorigin="anonymous" integrity="sha384-z/AtSaOHGn5MJ5auAHXUypohywlIWLBZo1jeGmhdpVIbCnFhxAH92cwdV41oyINc">
</head>
<body>
<div id="docs"></div>
<script src="${cdn}/swagger-ui-bundle.js" crossorigin="anonymous" integrity="sha384-fUpRgC19yPykTqzdrUbdAg8NTiu16NEKf9U12J+IJWCg8/1mEI8f2+PEIz60Wyd+"></script>
<script>SwaggerUIBundle({ url: '/docs/swagger.yaml', dom_id: '#docs' });</script>
</body>
</html>`;

// 개발 모드에서만 부른다 (main.ts)
export function useApiDocs(app: Express): void {
  app.use('/docs/swagger.yaml', (_req, res) => res.sendFile('swagger.yaml', { root: `${import.meta.dirname}/../..` }));
  app.use('/docs', (_req, res) => void res.type('html').send(page));
}
