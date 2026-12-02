# Solução em Vídeo

App que transforma qualquer pergunta num vídeo explicativo real (guião escrito por IA + avatar
a falar, gerado pela D-ID). Ficheiro único (`index.html`), tal como a Elephalpit Bet, com um
backend separado em Cloudflare Worker para esconder as chaves de API.

## Como publicar o site (GitHub Pages)

1. Cria um repositório novo no GitHub e envia estes ficheiros (`index.html`, `icon.png`).
2. Em **Settings → Pages**, escolhe **Deploy from a branch → main → / (root)**.
3. O site fica disponível em `https://<o-teu-utilizador>.github.io/<nome-do-repo>/`.

## Como ligar o backend (Cloudflare Worker)

1. Cria uma conta em https://www.d-id.com/ e gera a tua chave de API (Account → API Keys).
2. Cria uma chave da Anthropic em https://console.anthropic.com/ (é esta que escreve o guião
   da resposta a partir da pergunta).
3. Instala o wrangler: `npm i -g wrangler` e faz `wrangler login`.
4. Dentro da pasta deste projeto:
   ```
   wrangler secret put ANTHROPIC_API_KEY
   wrangler secret put DID_API_KEY
   wrangler deploy
   ```
5. Copia o endereço que o `wrangler deploy` te der (algo como
   `https://solucao-video.<a-tua-conta>.workers.dev`) e cola-o na app, em
   **Perfil → Endereço do Worker**.

Sem esse endereço configurado, a app funciona em **modo de demonstração**: mostra o guião da
resposta mas não gera vídeo real nenhum (para nunca fingir um vídeo que não existe).

## Estrutura

- `index.html` — a app (8 páginas: início/categorias, pergunta, progresso, vídeo, histórico,
  seguimento, perfil, aviso/responsabilidade).
- `worker.js` — o backend: recebe a pergunta, pede à Anthropic o guião, pede à D-ID o vídeo, e
  devolve o link do vídeo pronto.
- `wrangler.toml` — configuração do Worker.
