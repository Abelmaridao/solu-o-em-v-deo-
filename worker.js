// Worker "solucao-video" — backend da app Solução em Vídeo.
// Guarda as chaves secretas (NUNCA aparecem no frontend):
//   wrangler secret put ANTHROPIC_API_KEY
//   wrangler secret put DID_API_KEY
// (ou em dashboard.cloudflare.com -> Workers -> este worker -> Settings -> Variables -> Encrypt)
//
// Fluxo de um pedido de vídeo:
//  1. /generate recebe a pergunta do utilizador.
//  2. Chama a Anthropic (Claude) para escrever um guião curto e claro que responde à pergunta,
//     já em formato "para ser falado" (frases curtas, sem markdown).
//  3. Envia esse guião à D-ID (POST /talks) para gerar o vídeo com avatar a falar.
//  4. Faz polling ao D-ID até o vídeo estar pronto (ou falhar) e devolve o result_url.
//
// Isto corre tudo no Worker, nunca no telemóvel do utilizador — por isso as chaves
// ficam seguras mesmo sendo o frontend um ficheiro HTML público no GitHub Pages.

const DID_BASE = "https://api.d-id.com";
const ANTHROPIC_BASE = "https://api.anthropic.com/v1/messages";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

async function writeScript(env, question, category) {
  if (!env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY não configurada no Worker.");
  }
  const sys = `Escreves guiões curtos para um vídeo explicativo falado por um avatar.
Responde SEMPRE em português. Escreve só o texto a ser falado (sem títulos, sem markdown,
sem emojis, sem listas com marcadores — frases corridas e naturais, como alguém a explicar
em voz alta). Entre 60 e 140 palavras. Explica de forma clara e acessível.
Se o tema for de saúde, jurídico ou financeiro, termina sempre com um aviso curto de que
não substitui um profissional qualificado.`;
  const userMsg = category && category !== "outro"
    ? `Categoria: ${category}\nPergunta: ${question}`
    : `Pergunta: ${question}`;

  const r = await fetch(ANTHROPIC_BASE, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 400,
      system: sys,
      messages: [{ role: "user", content: userMsg }],
    }),
  });
  if (!r.ok) throw new Error(`Anthropic falhou (${r.status}): ${await r.text()}`);
  const data = await r.json();
  const text = (data.content || []).map(b => b.text || "").join("").trim();
  if (!text) throw new Error("Anthropic devolveu um guião vazio.");
  return text;
}

async function didAuthHeader(env) {
  if (!env.DID_API_KEY) throw new Error("DID_API_KEY não configurada no Worker.");
  // A D-ID usa Basic auth com a própria chave de API (já no formato "user:secret" ou só a chave,
  // conforme o tipo de conta — confirma no teu painel D-ID em API Keys se precisas de codificar
  // "chave:" em base64 ou enviar a chave diretamente).
  return env.DID_API_KEY.includes(":") ? `Basic ${btoa(env.DID_API_KEY)}` : `Basic ${env.DID_API_KEY}`;
}

async function createTalk(env, script, { avatarUrl, voiceId, lang }) {
  const body = {
    script: {
      type: "text",
      input: script,
      provider: { type: "microsoft", voice_id: voiceId || "pt-PT-RaquelNeural" },
    },
    source_url: avatarUrl || undefined,
    config: { stitch: true },
  };
  const r = await fetch(`${DID_BASE}/talks`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: await didAuthHeader(env),
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`D-ID (criar) falhou (${r.status}): ${await r.text()}`);
  const data = await r.json();
  return data.id;
}

async function pollTalk(env, id, { timeoutMs = 90000, intervalMs = 2500 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const r = await fetch(`${DID_BASE}/talks/${id}`, {
      headers: { Authorization: await didAuthHeader(env) },
    });
    if (!r.ok) throw new Error(`D-ID (estado) falhou (${r.status}): ${await r.text()}`);
    const data = await r.json();
    if (data.status === "done") return data.result_url;
    if (data.status === "error" || data.status === "rejected") {
      throw new Error(`D-ID rejeitou o vídeo: ${JSON.stringify(data.error || data)}`);
    }
    await new Promise(res => setTimeout(res, intervalMs));
  }
  throw new Error("Tempo esgotado à espera do vídeo da D-ID.");
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

    if (url.pathname === "/generate" && req.method === "POST") {
      try {
        const { question, category, avatarUrl, voiceId, lang } = await req.json();
        if (!question || !question.trim()) return json({ error: "Pergunta vazia." }, 400);

        const script = await writeScript(env, question.trim(), category);
        const talkId = await createTalk(env, script, { avatarUrl, voiceId, lang });
        const resultUrl = await pollTalk(env, talkId);

        return json({ ok: true, script, videoUrl: resultUrl });
      } catch (e) {
        return json({ ok: false, error: String(e.message || e) }, 500);
      }
    }

    if (url.pathname === "/health") return json({ ok: true, time: Date.now() });

    return json({ error: "Rota não encontrada." }, 404);
  },
};
