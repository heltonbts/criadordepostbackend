import express, { type Request, type Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { renderPostPng } from './render.js';
import {
  getProfile,
  setProfile,
  setAvatarFromUrl,
  setAvatarFromBase64,
} from './profile.js';

const DATA_DIR = process.env.DATA_DIR ?? path.join(process.cwd(), 'data');
const POSTS_DIR = path.join(DATA_DIR, 'posts');

async function savePostPng(buf: Buffer): Promise<{ url: string; file: string }> {
  await fs.mkdir(POSTS_DIR, { recursive: true });
  const file = `${randomUUID()}.png`;
  await fs.writeFile(path.join(POSTS_DIR, file), buf);
  return { url: `${publicUrl()}/posts/${file}`, file };
}

const PORT = Number(process.env.PORT ?? 8080);

function publicUrl(): string {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  if (process.env.FLY_APP_NAME) return `https://${process.env.FLY_APP_NAME}.fly.dev`;
  return `http://localhost:${PORT}`;
}

const UPLOAD_HTML = `<!doctype html>
<html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Avatar — Criador de Post</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
         background: #0d0d0d; color: #e7e9ea; margin: 0; min-height: 100vh;
         display: flex; align-items: center; justify-content: center; padding: 24px; }
  .card { max-width: 380px; width: 100%; background: #16181c; border: 1px solid #2f3336;
          border-radius: 16px; padding: 24px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  p.sub { color: #71767b; font-size: 13px; margin: 0 0 20px; }
  label.drop { display: block; padding: 28px; border: 2px dashed #2f3336; border-radius: 12px;
               text-align: center; cursor: pointer; transition: border-color .15s; }
  label.drop:hover { border-color: #1d9bf0; }
  input[type=file] { display: none; }
  #preview { margin-top: 16px; width: 100%; aspect-ratio: 1; border-radius: 50%;
             background: #000 center/cover; display: none; }
  button { width: 100%; padding: 12px; margin-top: 16px; background: #1d9bf0; color: #fff;
           border: none; border-radius: 999px; font-weight: 700; font-size: 15px; cursor: pointer; }
  button:disabled { opacity: .5; cursor: not-allowed; }
  #status { margin-top: 12px; font-size: 13px; text-align: center; min-height: 18px; color: #71767b; }
  #status.ok { color: #00ba7c; }
  #status.err { color: #f4212e; }
</style></head><body>
<div class="card">
  <h1>Definir avatar</h1>
  <p class="sub">Escolha uma foto da galeria ou tire uma agora.</p>
  <label class="drop" for="file">📷  Toque para escolher</label>
  <input id="file" type="file" accept="image/*" capture="user">
  <div id="preview"></div>
  <button id="send" disabled>Enviar</button>
  <div id="status"></div>
</div>
<script>
  const file = document.getElementById('file');
  const preview = document.getElementById('preview');
  const send = document.getElementById('send');
  const status = document.getElementById('status');
  let buf = null, mime = 'image/png';

  file.addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    mime = f.type || 'image/png';
    buf = await f.arrayBuffer();
    const url = URL.createObjectURL(f);
    preview.style.display = 'block';
    preview.style.backgroundImage = 'url(' + url + ')';
    send.disabled = false;
    status.className = '';
    status.textContent = (buf.byteLength / 1024).toFixed(0) + ' KB selecionados';
  });

  send.addEventListener('click', async () => {
    if (!buf) return;
    send.disabled = true;
    status.className = '';
    status.textContent = 'Enviando...';
    try {
      const res = await fetch('/avatar/upload', { method: 'POST', headers: { 'Content-Type': mime }, body: buf });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || res.statusText);
      status.className = 'ok';
      status.textContent = '✓ Avatar atualizado!';
    } catch (err) {
      status.className = 'err';
      status.textContent = '✗ ' + err.message;
      send.disabled = false;
    }
  });
</script>
</body></html>`;

function buildServer(): McpServer {
  const server = new McpServer({
    name: 'criador-de-post',
    version: '1.0.0',
  });

  server.registerTool(
    'get_profile',
    {
      title: 'Ler perfil do criador',
      description:
        'Retorna o perfil salvo no servidor (nome, @, verificado, tema padrão).',
      inputSchema: {},
    },
    async () => {
      const p = await getProfile();
      return { content: [{ type: 'text', text: JSON.stringify(p, null, 2) }] };
    },
  );

  server.registerTool(
    'set_profile',
    {
      title: 'Configurar perfil do criador',
      description:
        'Define/atualiza nome, @, flag de verificado e tema padrão. Persiste no disco do servidor.',
      inputSchema: {
        name: z.string().min(1).optional(),
        handle: z.string().min(1).optional(),
        verified: z.boolean().optional(),
        default_theme: z.enum(['dark', 'light']).optional(),
      },
    },
    async ({ name, handle, verified, default_theme }) => {
      const patch: Record<string, unknown> = {};
      if (name !== undefined) patch.name = name;
      if (handle !== undefined) patch.handle = handle.replace(/^@+/, '').trim();
      if (verified !== undefined) patch.verified = verified;
      if (default_theme !== undefined) patch.defaultTheme = default_theme;
      const next = await setProfile(patch);
      return {
        content: [
          { type: 'text', text: `Perfil atualizado:\n${JSON.stringify(next, null, 2)}` },
        ],
      };
    },
  );

  server.registerTool(
    'set_avatar',
    {
      title: 'Definir foto de perfil',
      description:
        'Define a foto do criador. Forneça avatar_url (URL pública da imagem) OU avatar_base64 (+ mime opcional).',
      inputSchema: {
        avatar_url: z.string().url().optional(),
        avatar_base64: z.string().optional(),
        mime: z.string().optional(),
      },
    },
    async ({ avatar_url, avatar_base64, mime }) => {
      if (avatar_url) {
        await setAvatarFromUrl(avatar_url);
        return {
          content: [{ type: 'text', text: `Avatar atualizado a partir de ${avatar_url}` }],
        };
      }
      if (avatar_base64) {
        await setAvatarFromBase64(avatar_base64, mime ?? 'image/png');
        return { content: [{ type: 'text', text: 'Avatar atualizado (base64).' }] };
      }
      throw new Error('Forneça avatar_url ou avatar_base64.');
    },
  );

  server.registerTool(
    'get_avatar_upload_url',
    {
      title: 'Link de upload do avatar pelo navegador',
      description:
        'Retorna uma URL pública que o criador pode abrir no celular para enviar a foto de perfil (galeria ou câmera). Use quando o usuário pedir para "mandar a foto agora" ou quando a foto vier no chat e for grande demais.',
      inputSchema: {},
    },
    async () => {
      const url = `${publicUrl()}/upload`;
      return {
        content: [
          { type: 'text', text: `Abra esta página no seu celular para enviar a foto:\n${url}` },
        ],
      };
    },
  );

  server.registerTool(
    'create_post',
    {
      title: 'Criar post estilo X (Twitter)',
      description:
        'Gera uma imagem PNG 1080x1350 (proporção 4:5, Instagram) usando o perfil salvo. ' +
        'O texto suporta **negrito** com sintaxe Markdown. ' +
        '@menções, #hashtags e URLs são destacados em azul automaticamente.',
      inputSchema: {
        text: z
          .string()
          .min(1)
          .describe('Texto do post. Use **palavra** para negrito. Quebras de linha são respeitadas.'),
        theme: z
          .enum(['dark', 'light'])
          .optional()
          .describe('Sobrescreve o tema padrão do perfil.'),
      },
    },
    async ({ text, theme }) => {
      const png = await renderPostPng({ text, theme });
      const { url } = await savePostPng(png);
      return {
        content: [
          { type: 'text', text: `Post gerado. Link direto (clique pra ver/baixar):\n${url}` },
          { type: 'image', data: png.toString('base64'), mimeType: 'image/png' },
        ],
      };
    },
  );

  server.registerTool(
    'create_posts_batch',
    {
      title: 'Criar vários posts em sequência',
      description:
        'Gera de 1 a 20 posts em uma única chamada. Útil para um carrossel ou série temática.',
      inputSchema: {
        posts: z
          .array(
            z.object({
              text: z.string().min(1),
              theme: z.enum(['dark', 'light']).optional(),
            }),
          )
          .min(1)
          .max(20),
      },
    },
    async ({ posts }) => {
      const content: Array<
        { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
      > = [];
      const links: string[] = [];
      for (let i = 0; i < posts.length; i++) {
        const p = posts[i];
        const png = await renderPostPng({ text: p.text, theme: p.theme });
        const { url } = await savePostPng(png);
        links.push(url);
        content.push({
          type: 'text',
          text: `Post ${i + 1}/${posts.length} — ${url}`,
        });
        content.push({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' });
      }
      content.push({
        type: 'text',
        text: `\nTodos os links:\n${links.map((u, i) => `${i + 1}. ${u}`).join('\n')}`,
      });
      return { content };
    },
  );

  return server;
}

// --- HTTP server ------------------------------------------------------------
const app = express();
app.use(express.json({ limit: '10mb' }));

app.get('/', (_req: Request, res: Response) => {
  res.json({
    name: 'criador-de-post-mcp',
    description: 'MCP remoto para gerar posts estilo X (1080x1350) — adicione como Conector no Claude.',
    mcp_endpoint: '/mcp',
    transport: 'streamable-http',
  });
});

app.get('/healthz', (_req: Request, res: Response) => {
  res.status(200).send('ok');
});

// Serve PNGs gerados pelas tools create_post / create_posts_batch.
app.get('/posts/:file', async (req: Request, res: Response) => {
  const f = req.params.file;
  if (!/^[a-f0-9-]+\.png$/i.test(f)) {
    res.status(400).send('bad filename');
    return;
  }
  try {
    const buf = await fs.readFile(path.join(POSTS_DIR, f));
    res.type('image/png');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buf);
  } catch {
    res.status(404).send('not found');
  }
});

// Página simples de upload de avatar (abrir no celular).
app.get('/upload', (_req: Request, res: Response) => {
  res.type('html').send(UPLOAD_HTML);
});

// Recebe a foto crua (Content-Type = mime da imagem).
app.post(
  '/avatar/upload',
  express.raw({ type: '*/*', limit: '10mb' }),
  async (req: Request, res: Response) => {
    try {
      const buf = req.body as Buffer;
      if (!buf || !buf.length) {
        res.status(400).json({ error: 'Corpo vazio' });
        return;
      }
      const mime = String(req.headers['content-type'] ?? 'image/png');
      await setAvatarFromBase64(buf.toString('base64'), mime);
      res.json({ ok: true, size: buf.length, mime });
    } catch (err) {
      console.error('upload error:', err);
      res.status(500).json({ error: String(err) });
    }
  },
);

// Modo stateless: cria server+transport novos por requisição.
app.post('/mcp', async (req: Request, res: Response) => {
  try {
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: String(err) });
    }
  }
});

app.get('/mcp', (_req: Request, res: Response) => {
  res.status(405).set('Allow', 'POST').json({
    error: 'Method Not Allowed. Use POST para o transporte Streamable HTTP.',
  });
});

app.listen(PORT, () => {
  console.log(`criador-de-post-mcp ouvindo em :${PORT}`);
});
