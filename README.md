# criador-de-post-mcp

MCP **remoto** (Streamable HTTP) que gera imagens 1080×1350 no estilo de tweet do X.
Pensado para virar um **Conector** do Claude — funciona no Claude.ai (web), apps
desktop e **celular**.

## Tools

| Tool | O que faz |
| ---- | --------- |
| `get_profile` | Lê o perfil salvo (nome, @, verificado, tema padrão). |
| `set_profile` | Atualiza nome / @ / verificado / tema padrão. |
| `set_avatar` | Define a foto de perfil — passe `avatar_url` (URL pública) ou `avatar_base64`. |
| `get_avatar_upload_url` | Devolve um link tipo `https://<app>/upload` pra você abrir no celular e mandar a foto pela galeria/câmera. |
| `create_post` | Gera um PNG 1080×1350 com o texto fornecido. Suporta `**negrito**`. |
| `create_posts_batch` | Gera até 20 posts em sequência (carrossel ou série temática). |

`@menções`, `#hashtags` e URLs ficam azuis automaticamente.

## Rodar localmente

```bash
npm install
npm run dev
# servidor em http://localhost:8080  → endpoint MCP em /mcp
```

## Deploy no Fly.io

Pré-requisitos: conta no Fly + [`flyctl`](https://fly.io/docs/hands-on/install-flyctl/) instalado e logado (`fly auth login`).

```bash
# 1. lança a app (cria o app e volume; use --copy-config para reaproveitar o fly.toml)
fly launch --copy-config --no-deploy

# 2. cria o volume de dados (se o launch não criou)
fly volumes create data --size 1 --region gru

# 3. deploy
fly deploy
```

No fim, a URL aparece como `https://<seu-app>.fly.dev`. O endpoint MCP é `/mcp`.

> Se o nome `criador-de-post-mcp` estiver em uso, troque a linha `app = "..."`
> no `fly.toml` por algo único antes de rodar `fly launch`.

## Adicionar como Conector no Claude

1. Acesse [claude.ai](https://claude.ai) → **Settings** → **Connectors** → **Add custom connector**.
2. Cole a URL: `https://<seu-app>.fly.dev/mcp`
3. Nome: `Criador de Post`.
4. Auth: nenhuma (servidor aberto).
5. Salve. As tools aparecem no menu de ferramentas, inclusive no app mobile.

## Como usar (no Claude)

Primeiro, configure o perfil uma vez:

> "Configure meu perfil: nome **Helton Batista**, @ **heltonbat**, conta verificada, tema dark.
> Minha foto é https://meusite.com/foto.jpg."

Aí pra gerar posts:

> "Cria **10 posts motivacionais** sobre constância na vida do criador. Cada um curto,
> com uma palavra-chave em **negrito**."

O Claude vai chamar `create_posts_batch` e devolver os PNGs prontos pra você
salvar no celular.

## Estrutura

```
.
├── src/
│   ├── index.ts     # servidor HTTP + registro das tools MCP
│   ├── render.ts    # rendering canvas (porta do app.js do front)
│   └── profile.ts   # persistência de perfil/avatar em /data
├── Dockerfile
├── fly.toml
├── tsconfig.json
└── package.json
```
