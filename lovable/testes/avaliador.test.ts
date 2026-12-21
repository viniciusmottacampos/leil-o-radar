// Ensaio da função radar-avaliador fora do aplicativo: o banco, o balde e a IA são de mentira
// (um "fetch" que responde de memória), a função e o pacote da IA são os de verdade.
//
//   deno run -A avaliador.test.ts PASTA_DOS_DADOS
//   PASTA_DOS_DADOS: a pasta data/ de uma publicação (meta.json e imoveis.json.gz)
//
// Não vai para o aplicativo: fica só no repositório do Radar.

const pasta = Deno.args[0];
if (!pasta) throw new Error("uso: avaliador.test.ts PASTA_DOS_DADOS");
const SB = "http://sb.local", GW = "http://gw.local";
const CHAVE = "chave-de-servico-de-ensaio-0123456789abcdef";
const PASTA_NO_AR = "pub/20261211-ensaio/data/";
const CASA = "1444413742795", TERRENO = "1444419777795";
const enc = new TextEncoder();

type Linha = Record<string, unknown>;
const banco = {
  config: { id: true, versao_atual: "20261211-ensaio", manifesto: { pastas: { data: PASTA_NO_AR, mapa: "mapa/x/" } }, avaliador: {} as Linha } as Linha,
  estudos: [] as Linha[],
  mercado: [] as Linha[],
};
const PESSOAS: Record<string, { id: string; papeis: string[] }> = {
  "t-admin": { id: "00000000-0000-4000-8000-00000000000a", papeis: ["admin"] },
  "t-admin2": { id: "00000000-0000-4000-8000-0000000000a2", papeis: ["admin"] },
  "t-cliente": { id: "00000000-0000-4000-8000-00000000000c", papeis: ["user"] },
  "t-pendente": { id: "00000000-0000-4000-8000-00000000000p", papeis: [] },
};
const resposta = (corpo: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(status === 204 || corpo === null ? null : JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json", ...extra } });

function campo(l: Linha, nome: string): unknown {
  const m = /^([a-z_]+)->>([a-z_]+)$/.exec(nome);
  if (!m) return l[nome];
  const o = l[m[1]] as Linha | null;
  return o && o[m[2]] !== undefined && o[m[2]] !== null ? String(o[m[2]]) : null;
}
function filtra(linhas: Linha[], q: URLSearchParams) {
  return linhas.filter((l) => {
    for (const [nome, regra] of q) {
      if (["select", "order", "limit", "on_conflict", "columns"].includes(nome)) continue;
      const v = campo(l, nome);
      if (regra === "is.null") { if (v !== null && v !== undefined) return false; }
      else if (regra.startsWith("eq.")) { if (v === null || v === undefined || String(v) !== regra.slice(3)) return false; }
      else if (regra.startsWith("gte.")) { if (!(String(v) >= regra.slice(4))) return false; }
      else throw new Error("filtro sem resposta de mentira: " + nome + "=" + regra);
    }
    return true;
  });
}

// ---------- a IA de mentira: cada chamada é respondida pelo roteiro do agente que a pediu
type Evento = Record<string, unknown>;
const chamadasDaIa: { agente: string; payload: Linha }[] = [];
let roteiro: (agente: string, payload: Linha, n: number) => Response | Promise<Response> = () => new Response("sem roteiro", { status: 500 });
const quantas: Record<string, number> = {};
function sse(eventos: Evento[]) {
  const corpo = eventos.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
  return new Response(corpo, { headers: { "Content-Type": "text/event-stream" } });
}
/** Uma resposta completa do modelo: pensa, busca (com os resultados dados) e escreve o texto. */
function conversa(op: { buscas?: { consulta: string; resultados: { url: string; title: string }[] }[]; texto: string | string[]; parada?: string; citar?: string; uso?: Linha }): Evento[] {
  const ev: Evento[] = [{ type: "message_start", message: { id: "msg_1", role: "assistant", content: [], usage: { input_tokens: 800, output_tokens: 1 } } }];
  let i = 0;
  ev.push({ type: "content_block_start", index: i, content_block: { type: "thinking", thinking: "", signature: "" } });
  ev.push({ type: "content_block_delta", index: i, delta: { type: "thinking_delta", thinking: "pensando" } });
  ev.push({ type: "content_block_delta", index: i, delta: { type: "signature_delta", signature: "assinatura" } });
  ev.push({ type: "content_block_stop", index: i++ });
  for (const b of op.buscas ?? []) {
    const consulta = JSON.stringify({ query: b.consulta });
    ev.push({ type: "content_block_start", index: i, content_block: { type: "server_tool_use", id: "srvtoolu_" + i, name: "web_search", input: {} } });
    ev.push({ type: "content_block_delta", index: i, delta: { type: "input_json_delta", partial_json: consulta.slice(0, 9) } });
    ev.push({ type: "content_block_delta", index: i, delta: { type: "input_json_delta", partial_json: consulta.slice(9) } });
    ev.push({ type: "content_block_stop", index: i++ });
    ev.push({ type: "content_block_start", index: i, content_block: { type: "web_search_tool_result", tool_use_id: "srvtoolu_" + (i - 1), content: b.resultados.map((r) => ({ type: "web_search_result", ...r, encrypted_content: "cifrado", page_age: null })) } });
    ev.push({ type: "content_block_stop", index: i++ });
  }
  // o texto chega picado em vários blocos e pedaços, como na resposta de verdade com citações
  const pedacos = Array.isArray(op.texto) ? op.texto : [op.texto.slice(0, Math.ceil(op.texto.length / 2)), op.texto.slice(Math.ceil(op.texto.length / 2))];
  pedacos.forEach((p, k) => {
    ev.push({ type: "content_block_start", index: i, content_block: { type: "text", text: "", citations: [] } });
    ev.push({ type: "content_block_delta", index: i, delta: { type: "text_delta", text: p.slice(0, 7) } });
    ev.push({ type: "content_block_delta", index: i, delta: { type: "text_delta", text: p.slice(7) } });
    if (op.citar && k === 0) ev.push({ type: "content_block_delta", index: i, delta: { type: "citations_delta", citation: { type: "web_search_result_location", url: op.citar, title: "citada", cited_text: "trecho" } } });
    ev.push({ type: "content_block_stop", index: i++ });
  });
  ev.push({ type: "message_delta", delta: { stop_reason: op.parada ?? "end_turn" }, usage: op.uso ?? { input_tokens: 30000, output_tokens: 1500, cache_read_input_tokens: 12000, cache_creation_input_tokens: 9000, server_tool_use: { web_search_requests: (op.buscas ?? []).length }, iterations: [{ type: "message", input_tokens: 900, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 800 }, { type: "message", input_tokens: 29100, output_tokens: 1400, cache_read_input_tokens: 12000, cache_creation_input_tokens: 8200 }] } });
  ev.push({ type: "message_stop" });
  return ev;
}
const agenteDoPedido = (payload: Linha) => {
  const t = String(((payload.messages as Linha[])[0]).content);
  return /SUA PARTE: valor de venda/.test(t) ? "venda" : /SUA PARTE: aluguel/.test(t) ? "aluguel" : /SUA PARTE: bairro/.test(t) ? "bairro" : /SUA PARTE: momento do mercado/.test(t) ? "mercado" : /SUA PARTE: leitura como investimento/.test(t) ? "investimento" : "?";
};

// ---------- o "fetch" que responde por tudo
const pendentes = new Set<Promise<unknown>>();
// deno-lint-ignore no-explicit-any
(globalThis as any).EdgeRuntime = { waitUntil(p: Promise<unknown>) { pendentes.add(p); p.finally(() => pendentes.delete(p)); } };
async function assentar() {
  for (let k = 0; k < 200; k++) {
    if (!pendentes.size) { await new Promise((r) => setTimeout(r, 5)); if (!pendentes.size) return; }
    await Promise.allSettled([...pendentes]);
  }
  throw new Error("o trabalho em segundo plano não terminou");
}
let funcao: (req: Request) => Promise<Response> = () => Promise.reject(new Error("a função não registrou o atendimento"));
let internasRecusadas = 0, derrubarInternas = false;

globalThis.fetch = async (entrada: string | URL | Request, init?: RequestInit) => {
  const req = new Request(entrada, init);
  const u = new URL(req.url), c = u.pathname, q = u.searchParams;
  if (req.url.startsWith(GW)) {
    if (c !== "/v1/messages") throw new Error("pedido inesperado à IA: " + c);
    const payload = await req.json() as Linha, agente = agenteDoPedido(payload);
    quantas[agente] = (quantas[agente] ?? 0) + 1;
    chamadasDaIa.push({ agente, payload });
    // como a rede de verdade: se quem pediu desistir (prazo estourado), a espera acaba com erro
    return await Promise.race([roteiro(agente, payload, quantas[agente]), new Promise<Response>((_, falha) => {
      if (req.signal.aborted) falha(req.signal.reason);
      req.signal.addEventListener("abort", () => falha(req.signal.reason));
    })]);
  }
  if (!req.url.startsWith(SB)) throw new Error("pedido inesperado: " + req.url);
  const objeto = (req.headers.get("accept") || "").includes("vnd.pgrst.object");
  const devolve = (linhas: Linha[]) => objeto ? (linhas.length === 1 ? resposta(linhas[0]) : resposta({ code: "PGRST116", details: `${linhas.length} rows`, message: "JSON object requested" }, 406)) : resposta(linhas);
  if (c === "/auth/v1/user") {
    const p = PESSOAS[(req.headers.get("authorization") || "").replace(/^Bearer /, "")];
    return p ? resposta({ id: p.id, aud: "authenticated", role: "authenticated", email: "x@x" }) : resposta({ msg: "invalid" }, 401);
  }
  if (c === "/rest/v1/rpc/has_role") {
    const { _user_id, _role } = await req.json();
    const p = Object.values(PESSOAS).find((x) => x.id === _user_id);
    return resposta(!!p && p.papeis.includes(_role));
  }
  if (c === "/rest/v1/radar_config") return devolve([banco.config]);
  if (c === "/rest/v1/radar_imovel_dados" && req.method === "POST") {
    const novo = await req.json() as Linha;
    banco.mercado = banco.mercado.filter((l) => !(l.colecao === novo.colecao && l.imovel_id === novo.imovel_id)).concat([novo]);
    return resposta(null, 201);
  }
  if (c === "/rest/v1/radar_estudos") {
    if (req.method === "HEAD") return new Response(null, { headers: { "Content-Range": `*/${filtra(banco.estudos, q).length}` } });
    if (req.method === "GET") {
      let linhas = filtra(banco.estudos, q);
      if (q.get("order") === "criado_em.desc") linhas = linhas.slice().sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
      if (q.get("limit")) linhas = linhas.slice(0, +q.get("limit")!);
      return devolve(linhas.map((l) => structuredClone(l)));
    }
    if (req.method === "POST") {
      const novo = await req.json() as Linha;
      // o índice único do banco: um estudo rodando por imóvel
      if (banco.estudos.some((l) => l.imovel_id === novo.imovel_id && l.status === "rodando")) return resposta({ code: "23505", message: "duplicate key" }, 409);
      const agora = new Date(Date.now() + banco.estudos.length).toISOString();
      const linha: Linha = { id: crypto.randomUUID(), status: "rodando", fase: 1, rodadas: 1, venda: null, aluguel: null, bairro: null, mercado: null, investimento: null, resultado: null, uso: null, criado_em: agora, atualizado_em: agora, terminado_em: null, ...novo };
      banco.estudos.push(linha);
      return devolve([structuredClone(linha)]);
    }
    if (req.method === "PATCH") {
      const novo = await req.json() as Linha, alvo = filtra(banco.estudos, q);
      alvo.forEach((l) => Object.assign(l, structuredClone(novo)));
      return (req.headers.get("prefer") || "").includes("return=representation") ? devolve(alvo.map((l) => structuredClone(l))) : resposta(null, 204);
    }
  }
  if (c === `/storage/v1/object/public/radar/${PASTA_NO_AR}meta.json`) return new Response(await Deno.readFile(`${pasta}/meta.json`));
  if (c === `/storage/v1/object/public/radar/${PASTA_NO_AR}imoveis.json.gz`) return new Response(await Deno.readFile(`${pasta}/imoveis.json.gz`));
  if (c === "/functions/v1/radar-avaliador") {
    if (derrubarInternas) { internasRecusadas++; return resposta({ error: "fora" }, 503); }
    return funcao(req);
  }
  throw new Error(`pedido sem resposta de mentira: ${req.method} ${req.url}`);
};

Deno.env.set("SUPABASE_URL", SB);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", CHAVE);
Deno.env.set("SUPABASE_ANON_KEY", "anon");
Deno.env.set("LOVABLE_API_KEY", "chave-da-ia-de-ensaio");
Deno.env.set("LOVABLE_AI_GATEWAY_URL", GW);
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: typeof funcao) => { funcao = h; return {}; };
await import("../supabase/functions/radar-avaliador/index.ts");

let ok = 0, falhas = 0;
function confere(nome: string, cond: boolean, detalhe: unknown = "") {
  if (cond) ok++; else falhas++;
  console.log(`${cond ? "ok " : "FALHOU"} ${nome}${cond ? "" : " -> " + JSON.stringify(detalhe)?.slice(0, 900)}`);
}
async function chamar(corpo: unknown, quem = "t-admin", metodo = "POST") {
  const r = await funcao(new Request(`${SB}/functions/v1/radar-avaliador`, { method: metodo, headers: quem ? { Authorization: "Bearer " + quem } : {}, body: metodo === "POST" ? JSON.stringify(corpo) : undefined }));
  return { status: r.status, corpo: (await r.json().catch(() => ({}))) as Record<string, unknown> };
}
const estudo = (id: unknown) => banco.estudos.find((l) => l.id === id) as Record<string, any>;
function limpar() { banco.estudos.length = 0; banco.mercado.length = 0; chamadasDaIa.length = 0; for (const k in quantas) delete quantas[k]; banco.config.avaliador = {}; derrubarInternas = false; internasRecusadas = 0; }

// ---------- as respostas de cada agente
const ZAP = "https://www.zapimoveis.com.br/venda/casas/rj+marica+itaipuacu/", VIVA = "https://www.vivareal.com.br/venda/rj/marica/itaipuacu/casa_residencial/";
const FIPE = "https://www.fipe.org.br/pt-br/indices/fipezap/", QA = "https://www.quintoandar.com.br/alugar/imovel/itaipuacu-marica-rj-brasil/casa";
const NOTAS5 = (ks: string[], v: number) => Object.fromEntries(ks.map((k) => [k, v]));
const venda = () => ({
  m2: { min: 2400, provavel: 2900, max: 3500 }, valor: { min: 560000, provavel: 690000, max: 800000 }, area_usada: 240, qual_area: "privativa",
  comparaveis: [
    { p: 650000, a: 220, q: 3, onde: "Rua 34, Jardim Atlântico", fonte: "ZAP", url: ZAP },
    { p: 720000, a: 250, q: 3, onde: "Praia de Itaipuaçu", fonte: "Viva Real", url: VIVA },
    { p: "R$ 598.000", a: 200, q: 2, onde: "Rua 52", fonte: "ZAP", url: "https://zapimoveis.com.br/venda/casas/rj+marica+itaipuacu" },
    { p: 810000, a: 260, q: 4, onde: "inventado", fonte: "Site que a busca não devolveu", url: "https://exemplo-inventado.com.br/casa/123" },
    { p: 900, a: 240, q: 2, onde: "preço absurdo", fonte: "x", url: ZAP },
  ],
  indices: [{ o_que: "Preço médio do m² em Maricá", valor: "R$ 5.100 por m²", fonte: "FipeZAP", url: FIPE }],
  liquidez: "Média", prazo_venda: "6 a 12 meses", confianca: "media", porque_confianca: "Três anúncios parecidos. CPF 123.456.789-09 não deveria estar aqui.",
  notas: NOTAS5(["dados", "parecidos", "preco", "tendencia", "liquidez"], 14), resumo: "Casas parecidas pedem perto de R$ 2.900 por m².", alertas: ["Preço pedido, não fechado."],
  fontes: [{ t: "ZAP Imóveis", url: ZAP }, { t: "Inventada", url: "https://nao-veio-da-busca.com/x" }],
});
const aluguel = () => ({
  mensal: { min: 2200, provavel: 2800, max: 3400 }, m2: { min: 10, provavel: 12, max: 15 }, comparaveis: [{ p: 2700, a: 210, q: 3, onde: "Itaipuaçu", fonte: "QuintoAndar", url: QA }],
  temporada: { cabe: true, diaria: { min: 350, provavel: 480, max: 700 }, ocupacao_pct: 38, receita_mes: 5400, obs: "Mais procura no verão." },
  procura: "media", tempo_para_alugar: "1 a 3 meses", quem_aluga: "Famílias", despesas: { condominio_mes: null, iptu_ano: 1800, obs: "" },
  confianca: "media", porque_confianca: "", notas: NOTAS5(["procura", "renda", "estabilidade", "despesas", "dados"], 12), resumo: "Aluguel perto de R$ 2.800.", alertas: [], fontes: [{ t: "QuintoAndar", url: QA }],
});
const bairro = () => ({
  perfil: "Bairro de praia, residencial.", padrao: "médio", perto: { transporte: "Ônibus para Niterói.", escolas: "Municipais.", saude: "UPA de Inoã.", comercio: "Mercados na avenida." },
  seguranca: { leitura: "Não achei dado oficial do bairro.", fonte: "" }, riscos: [{ o_que: "Ruas sem asfalto alagam.", gravidade: "media", fonte: "Prefeitura" }],
  mudancas: ["Obras de drenagem."], fortes: ["Perto da praia."], fracos: ["Longe do centro."], confianca: "baixa", porque_confianca: "",
  notas: NOTAS5(["servicos", "seguranca", "acesso", "padrao", "futuro"], 10), resumo: "Bairro de praia em crescimento.", alertas: [], fontes: [],
});
const mercado = () => ({
  momento: "equilibrado", variacao_12m_pct: 6.2, de_onde_variacao: "FipeZAP, Niterói", oferta: "Muita oferta de casas.", procura: "Estável.", juros: { selic_pct: 12.25, financiamento: "a partir de 10,99% ao ano", fonte: "Caixa" },
  lancamentos: "Poucos.", epoca: "Verão puxa a procura.", perspectiva: "estável", porque_perspectiva: "Juros altos.", confianca: "media", porque_confianca: "",
  notas: NOTAS5(["oferta", "precos", "economia", "ritmo", "credito"], 11), resumo: "Mercado equilibrado.", alertas: [], fontes: [{ t: "FipeZAP", url: FIPE }],
});
const investimento = () => ({
  caminhos: [{ qual: "revender", leitura: "favoravel", porque: "O lance fica bem abaixo do valor.", precisa: ["Desocupar rápido."] }, { qual: "alugar", leitura: "depende", porque: "Renda mediana.", precisa: [] }, { qual: "voar", leitura: "favoravel", porque: "", precisa: [] }],
  melhor: "revender", riscos: [{ o_que: "Pode estar ocupado.", gravidade: "alta", como_reduzir: "Ver na rua." }], conferir: ["Matrícula.", "IPTU."],
  notas: NOTAS5(["ganho", "renda", "valorizacao", "risco", "saida"], 13), parecer: "O lance mínimo fica bem abaixo do valor estimado.", leitura: "favoravel",
});
const RESPOSTA: Record<string, () => unknown> = { venda, aluguel, bairro, mercado, investimento };
const BUSCA = [{ consulta: "casa à venda Itaipuaçu Maricá", resultados: [{ url: ZAP, title: "Casas à venda em Itaipuaçu" }, { url: VIVA, title: "Casas em Itaipuaçu" }, { url: "http://sem-https.com/x", title: "sem https" }] }, { consulta: "preço m2 Maricá", resultados: [{ url: FIPE, title: "Índice FipeZAP" }, { url: QA, title: "Casas para alugar" }] }];
const normal = (agente: string) => sse(conversa({ buscas: agente === "investimento" ? [] : BUSCA, texto: (agente === "investimento" ? "" : "Achei o seguinte {nas buscas}.\n\n") + JSON.stringify(RESPOSTA[agente]()), citar: agente === "investimento" ? undefined : FIPE }));

// =====================================================================================
// 1. quem pode
roteiro = (a) => normal(a);
confere("GET responde sem login, só com o nome e a versão", (await chamar(null, "", "GET")).corpo.servico === "radar-avaliador");
confere("sem login: 401", (await chamar({ acao: "pedir", imovel: CASA }, "")).status === 401);
confere("conta pendente: 403", (await chamar({ acao: "pedir", imovel: CASA }, "t-pendente")).status === 403);
const r1c = await chamar({ acao: "pedir", imovel: CASA }, "t-cliente");
confere("cliente comum não pede estudo enquanto é só para quem administra", r1c.status === 403 && r1c.corpo.erro === "so_admin", r1c);
confere("a chamada de agente não vale com login de pessoa", (await chamar({ acao: "agente", estudo: crypto.randomUUID(), agente: "venda" }, "t-admin")).status === 401);
confere("pedido fora do formato: 400", (await chamar({ acao: "pedir", imovel: "abc; apague tudo" })).status === 400);
confere("imóvel que não está na lista: 404", (await chamar({ acao: "pedir", imovel: "99999999999" })).corpo.erro === "fora_da_lista");
confere("até aqui a IA não foi chamada nem houve estudo criado", chamadasDaIa.length === 0 && banco.estudos.length === 0, { ia: chamadasDaIa.length, estudos: banco.estudos.length });

// 2. o caminho inteiro
const p2 = await chamar({ acao: "pedir", imovel: CASA });
confere("pedido aceito: 202 e estudo rodando", p2.status === 202 && p2.corpo.status === "rodando", p2);
await assentar();
const e2 = estudo(p2.corpo.id);
confere("o estudo termina pronto, na fase 3", e2.status === "pronto" && e2.fase === 3 && !!e2.terminado_em, { status: e2.status, fase: e2.fase });
confere("cinco chamadas à IA, uma por agente", chamadasDaIa.length === 5 && ["venda", "aluguel", "bairro", "mercado", "investimento"].every((a) => quantas[a] === 1), quantas);
confere("o quinto agente só roda depois dos outros quatro", chamadasDaIa[4].agente === "investimento");
const pv = chamadasDaIa.find((x) => x.agente === "venda")!.payload as Record<string, any>;
confere("os quatro pesquisam com a busca na web, com limite e a cidade do imóvel", pv.tools?.length === 1 && pv.tools[0].type === "web_search_20250305" && pv.tools[0].max_uses === 4 && pv.tools[0].user_location.city === "Maricá" && pv.tools[0].user_location.region === "Rio de Janeiro", pv.tools);
confere("o pedido leva o imóvel como está na lista publicada", /anúncio da Caixa nº 1444413742795/.test(pv.messages[0].content) && /Rua Nossa Senhora de Lourdes/.test(pv.messages[0].content) && /Lance mínimo: R\$ 395\.135/.test(pv.messages[0].content) && /Maricá\/RJ/.test(pv.messages[0].content), pv.messages[0].content.slice(0, 600));
const pi = chamadasDaIa[4].payload as Record<string, any>;
confere("o quinto agente não pesquisa e recebe os quatro levantamentos e as contas", !pi.tools && /VALOR DE VENDA: provável R\$ 690\.000/.test(pi.messages[0].content) && /ALUGUEL: provável R\$ 2\.800 por mês/.test(pi.messages[0].content) && /O lance mínimo fica 42,7% abaixo/.test(pi.messages[0].content), pi.messages[0].content.slice(600, 2400));
confere("as instruções proíbem pesquisar pessoas", /Não pesquise pessoas/.test(pv.system) && /Não fale de pessoas/.test(pi.system));
const dv = e2.venda.dados;
confere("valor e metro quadrado guardados como faixa", dv.valor.provavel === 690000 && dv.m2.min === 2400 && dv.qual_area === "privativa", dv.valor);
confere("anúncio com preço absurdo sai; preço escrito como texto é lido", dv.comparaveis.length === 4 && dv.comparaveis[2].p === 598000, dv.comparaveis);
confere("link que a busca devolveu fica (mesmo escrito sem www); o inventado sai", dv.comparaveis[0].url === ZAP && dv.comparaveis[2].url === ZAP && dv.comparaveis[3].url === "" && dv.comparaveis[3].onde === "inventado", dv.comparaveis.map((c: any) => c.url));
confere("fontes: só as que a busca devolveu, mais a citada no texto", e2.venda.fontes.length === 2 && e2.venda.fontes[0].url === ZAP && e2.venda.fontes[1].url === FIPE, e2.venda.fontes);
confere("página sem https não vira fonte", !JSON.stringify(e2).includes("sem-https.com"));
confere("CPF que aparecer num texto é apagado", !JSON.stringify(e2).includes("123.456.789-09") && /\[omitido\]/.test(dv.porque_confianca), dv.porque_confianca);
confere("opções com acento ou maiúscula são aceitas; fora da lista, ficam vazias", dv.liquidez === "media" && e2.bairro.dados.padrao === "medio" && e2.mercado.dados.perspectiva === "estavel" && e2.investimento.dados.caminhos.length === 2, [dv.liquidez, e2.bairro.dados.padrao, e2.mercado.dados.perspectiva]);
confere("nota de cada parte: soma das cinco notas", e2.venda.nota === 70 && e2.aluguel.nota === 60 && e2.bairro.nota === 50 && e2.mercado.nota === 55 && e2.investimento.nota === 65, [e2.venda.nota, e2.aluguel.nota, e2.bairro.nota, e2.mercado.nota, e2.investimento.nota]);
const res2 = e2.resultado;
// 70*25 + 60*20 + 50*20 + 65*20 + 55*15 = 1750+1200+1000+1300+825 = 6075 / 100 = 60,75 -> 61
confere("nota composta com os pesos 25/20/20/20/15", res2.nota === 61 && res2.grau === "B" && res2.leitura === "depende", res2);
confere("contas cruzadas: lance frente ao valor e aluguel frente ao lance", res2.desagio === 0.4273 && res2.renda_ano_lance === 0.085 && res2.caixa_vs_estudo === -0.1014, res2);
confere("consumo somado no estudo e guardado por parte", e2.uso.buscas === 8 && e2.uso.entrada === 150000 && e2.venda.uso.cache_lido === 12000 && e2.venda.uso.voltas.length === 2 && e2.venda.uso.voltas[1][0] === 29100, e2.uso);
const mer = banco.mercado[0] as Record<string, any>;
confere("os anúncios com link conferido alimentam o bloco Preço de mercado", banco.mercado.length === 1 && mer.colecao === "mercado" && mer.imovel_id === CASA && mer.dados.itens.length === 3 && mer.dados.itens.every((x: any) => x.url.startsWith("https://")), mer?.dados);

// 3. o estudo vale para todos e não é refeito à toa
const antes3 = chamadasDaIa.length;
const p3 = await chamar({ acao: "pedir", imovel: CASA }, "t-cliente");
confere("cliente que pede um imóvel já estudado recebe o estudo pronto", p3.status === 200 && p3.corpo.id === e2.id && p3.corpo.ja === true, p3);
const p3b = await chamar({ acao: "pedir", imovel: CASA, refazer: true }, "t-cliente");
confere("cliente não refaz estudo dentro da validade", p3b.corpo.id === e2.id && chamadasDaIa.length === antes3, p3b);
const p3c = await chamar({ acao: "pedir", imovel: CASA });
confere("quem administra, sem pedir para refazer, também recebe o que já existe", p3c.corpo.id === e2.id && chamadasDaIa.length === antes3);
const p3d = await chamar({ acao: "pedir", imovel: CASA, refazer: true });
await assentar();
confere("quem administra pode refazer: estudo novo, o antigo fica guardado", p3d.status === 202 && p3d.corpo.id !== e2.id && banco.estudos.length === 2 && estudo(p3d.corpo.id).status === "pronto" && chamadasDaIa.length === antes3 + 5, p3d);
e2.terminado_em = new Date(Date.now() - 31 * 864e5).toISOString(); estudo(p3d.corpo.id).terminado_em = e2.terminado_em; estudo(p3d.corpo.id).criado_em = new Date(Date.now() - 32 * 864e5).toISOString(); e2.criado_em = new Date(Date.now() - 40 * 864e5).toISOString();
banco.config.avaliador = { quem: "aprovados" };
const p3e = await chamar({ acao: "pedir", imovel: CASA }, "t-cliente");
await assentar();
confere("passada a validade (30 dias), aberto a clientes, o cliente consegue um estudo novo", p3e.status === 202 && banco.estudos.length === 3 && estudo(p3e.corpo.id).pedido_por === PESSOAS["t-cliente"].id, p3e);

// 4. limites
limpar();
banco.config.avaliador = { quem: "aprovados", por_dia: 1 };
await chamar({ acao: "pedir", imovel: CASA }, "t-cliente"); await assentar();
const p4 = await chamar({ acao: "pedir", imovel: TERRENO }, "t-cliente");
confere("teto por dia: o segundo estudo do cliente é recusado", p4.status === 429 && p4.corpo.erro === "limite_do_dia", p4);
banco.config.avaliador = { por_dia_geral: 1 };
const p4g = await chamar({ acao: "pedir", imovel: TERRENO }, "t-admin2");
confere("teto de todos somados: com o total do dia atingido, nem quem administra pede", p4g.status === 429 && p4g.corpo.erro === "limite_geral", p4g);
banco.config.avaliador = { ativo: false };
const p4b = await chamar({ acao: "pedir", imovel: TERRENO });
confere("desligado na configuração: ninguém pede", p4b.status === 403 && p4b.corpo.erro === "desligado", p4b);
confere("desligado, quem abre um imóvel já estudado ainda recebe o estudo", (await chamar({ acao: "pedir", imovel: CASA }, "t-cliente")).corpo.ja === true);

// 5. terreno: sem aluguel, pesos refeitos
limpar();
const p5 = await chamar({ acao: "pedir", imovel: TERRENO }); await assentar();
const e5 = estudo(p5.corpo.id);
confere("terreno: a parte do aluguel é pulada e a IA é chamada quatro vezes", e5.aluguel.st === "pulado" && chamadasDaIa.length === 4 && !quantas.aluguel && e5.status === "pronto", { st: e5.status, quantas });
// 70*25 + 50*20 + 65*20 + 55*15 = 1750+1000+1300+825 = 4875 / 80 = 60,9 -> 61
confere("terreno: nota composta só com as partes que existem", e5.resultado.nota === 61 && e5.resultado.partes.aluguel.st === "pulado" && e5.resultado.renda_ano_lance === null, e5.resultado);
const pi5 = chamadasDaIa.find((x) => x.agente === "investimento")!.payload as Record<string, any>;
confere("terreno: o quinto agente avalia revender ou construir", /revender, construir/.test(pi5.messages[0].content) && /ALUGUEL: não se aplica/.test(pi5.messages[0].content));
confere("terreno: o agente de venda procura terrenos", /anúncios de venda de terrenos parecidos/.test((chamadasDaIa.find((x) => x.agente === "venda")!.payload as any).messages[0].content));

// 6. falha passageira: a parte é tentada de novo sozinha, com menos buscas
limpar();
roteiro = (a, _p, n) => a === "bairro" && n === 1 ? sse(conversa({ buscas: BUSCA, texto: "Não consegui montar a resposta." })) : normal(a);
const p6 = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
const e6 = estudo(p6.corpo.id);
confere("resposta sem JSON: nova tentativa e o estudo sai pronto", e6.status === "pronto" && quantas.bairro === 2 && e6.bairro.tent === 2 && chamadasDaIa.length === 6, { st: e6.status, quantas });
const segunda = chamadasDaIa.filter((x) => x.agente === "bairro")[1].payload as Record<string, any>;
confere("a segunda tentativa usa metade das buscas", segunda.tools[0].max_uses === 2, segunda.tools);

limpar();
roteiro = (a) => a === "mercado" ? sse(conversa({ buscas: BUSCA, texto: "Resultado (ver { abaixo):\n```json\n" + JSON.stringify(mercado()) + "\n```" })) : normal(a);
const p6b = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
confere("JSON dentro de cerca de código e com chave solta no texto de antes é lido assim mesmo", estudo(p6b.corpo.id).status === "pronto" && estudo(p6b.corpo.id).mercado.tent === 1 && estudo(p6b.corpo.id).mercado.dados.momento === "equilibrado", estudo(p6b.corpo.id).mercado);

// 7. falha que não passa: estudo parcial, e depois só o que faltou é refeito
limpar();
roteiro = (a) => a === "aluguel" ? new Response(JSON.stringify({ error: { message: "upstream" } }), { status: 500, headers: { "Content-Type": "application/json" } }) : normal(a);
const p7 = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
const e7 = estudo(p7.corpo.id);
confere("uma parte falhou duas vezes: estudo parcial, com as outras quatro", e7.status === "parcial" && e7.aluguel.st === "erro" && e7.aluguel.tent === 2 && quantas.aluguel === 2 && e7.investimento.st === "ok", { st: e7.status, al: e7.aluguel, quantas });
// 70*25 + 50*20 + 65*20 + 55*15 = 4875 / 80 -> 61
confere("parcial: nota com as partes que saíram e a lista do que faltou", e7.resultado.nota === 61 && e7.resultado.faltou.join() === "aluguel" && e7.resultado.mensal === null, e7.resultado);
confere("cliente não retoma estudo enquanto é só para quem administra", (await chamar({ acao: "continuar", estudo: e7.id, forcar: true }, "t-cliente")).status === 403);
roteiro = (a) => normal(a);
const antes7 = chamadasDaIa.length;
const c7 = await chamar({ acao: "continuar", estudo: e7.id, forcar: true }); await assentar();
confere("retomar: só o aluguel e a leitura final são refeitos, e o estudo fica pronto", c7.corpo.status === "rodando" && e7.status === "pronto" && chamadasDaIa.length === antes7 + 2 && e7.rodadas === 2 && e7.aluguel.st === "ok" && e7.resultado.renda_ano_lance === 0.085, { st: e7.status, n: chamadasDaIa.length - antes7 });
confere("estudo pronto não é reaberto", (await chamar({ acao: "continuar", estudo: e7.id, forcar: true })).corpo.status === "pronto" && e7.rodadas === 2);

// 8. sem crédito na IA: não insiste
limpar();
roteiro = () => new Response(JSON.stringify({ error: { message: "Payment required", code: "payment_required" } }), { status: 402, headers: { "Content-Type": "application/json" } });
const p8 = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
const e8 = estudo(p8.corpo.id);
confere("sem crédito: uma chamada por agente, estudo em erro, quinto agente pulado", e8.status === "erro" && chamadasDaIa.length === 4 && e8.venda.erro === "sem_credito" && e8.investimento.st === "pulado" && e8.resultado.nota === null, { st: e8.status, n: chamadasDaIa.length, v: e8.venda });
e8.rodadas = 3;
confere("depois de três rodadas, não há mais retomada", (await chamar({ acao: "continuar", estudo: e8.id, forcar: true })).corpo.erro === "sem_mais_tentativas");
roteiro = (a) => normal(a);
const p8b = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
confere("estudo que terminou em erro não trava o imóvel: um pedido novo roda", p8b.status === 202 && estudo(p8b.corpo.id).status === "pronto", p8b);

// pedido recusado pela IA (400): uma segunda chance só com o essencial; se recusar de novo, não insiste
limpar();
banco.config.avaliador = { modelo: "anthropic/claude-haiku-5-5" };
const recusa400 = () => new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "cache_control: campo não aceito", param: "cache_control" } }), { status: 400, headers: { "Content-Type": "application/json", "X-Lovable-AIG-Log-ID": "log_123" } });
roteiro = (a, payload) => (payload.cache_control || payload.model !== "anthropic/claude-fable-5-1") ? recusa400() : normal(a);
const p8c = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
const e8c = estudo(p8c.corpo.id), enxuta = chamadasDaIa.filter((x) => x.agente === "venda")[1].payload as Record<string, any>;
confere("recusa 400: o pedido é refeito na mesma tentativa só com o essencial, e o estudo sai", e8c.status === "pronto" && quantas.venda === 2 && e8c.venda.tent === 1 && e8c.venda.uso.enxuto === true && e8c.venda.uso.modelo === "anthropic/claude-fable-5-1" &&
  enxuta.model === "anthropic/claude-fable-5-1" && enxuta.cache_control === undefined && enxuta.output_config === undefined && enxuta.tools[0].user_location === undefined && enxuta.tools[0].max_uses === 4, { st: e8c.status, q: quantas, uso: e8c.venda?.uso });
confere("o quinto agente, que não mandou nada de extra além do modelo, também passa", e8c.investimento.st === "ok" && quantas.investimento === 2);
limpar();
roteiro = () => recusa400();
const p8d = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
const e8d = estudo(p8d.corpo.id);
confere("recusa que continua: duas chamadas por agente e fim, com o motivo guardado", e8d.status === "erro" && chamadasDaIa.length === 8 && e8d.venda.erro === "pedido_recusado" && e8d.venda.tent === 2 && e8d.venda.detalhe === "400 request_rejected invalid_request_error param=cache_control log=log_123", { st: e8d.status, n: chamadasDaIa.length, v: e8d.venda });

// 9. turno pausado: a função devolve o que o modelo já fez e ele continua
limpar();
roteiro = (a, payload, n) => {
  if (a !== "mercado") return normal(a);
  if (n === 1) return sse(conversa({ buscas: [BUSCA[1]], texto: "Vou continuar.", parada: "pause_turn" }));
  return sse(conversa({ buscas: [], texto: JSON.stringify(mercado()) }));
};
const p9 = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
const e9 = estudo(p9.corpo.id), cont = chamadasDaIa.filter((x) => x.agente === "mercado")[1].payload as Record<string, any>;
confere("pausa: segunda chamada leva os blocos da primeira, inteiros", e9.status === "pronto" && cont.messages.length === 2 && cont.messages[1].role === "assistant" && cont.messages[1].content.length === 5 &&
  cont.messages[1].content[0].signature === "assinatura" && cont.messages[1].content[1].input.query === "preço m2 Maricá" && cont.messages[1].content[2].content[0].encrypted_content === "cifrado", cont.messages[1]?.content?.map((b: any) => b.type));
confere("pausa: a fonte vista na primeira chamada vale na resposta final e o consumo soma", e9.mercado.fontes.length === 1 && e9.mercado.fontes[0].url === FIPE && e9.mercado.uso.entrada === 60000 && e9.mercado.tent === 1, e9.mercado.fontes);

// 10. chamada que morreu no meio e chamadas repetidas
limpar();
roteiro = (a) => normal(a);
derrubarInternas = true;
const p10 = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
const e10 = estudo(p10.corpo.id);
confere("se as chamadas internas não chegam, o estudo fica esperando (nada rodou)", p10.status === 202 && e10.status === "rodando" && e10.venda === null && internasRecusadas === 4 && chamadasDaIa.length === 0, { st: e10.status, internasRecusadas });
derrubarInternas = false;
const p10b = await chamar({ acao: "pedir", imovel: CASA }, "t-admin2");
confere("outra pessoa que pede o mesmo imóvel entra no estudo em andamento", p10b.corpo.id === e10.id && p10b.corpo.ja === true && banco.estudos.length === 1, p10b);
await assentar();
confere("e o pedido dela faz o estudo andar até o fim", e10.status === "pronto" && chamadasDaIa.length === 5, { st: e10.status, n: chamadasDaIa.length });

limpar();
let segurar: (() => void) | null = null;
const travado = new Promise<void>((r) => { segurar = r; });
roteiro = async (a) => { if (a === "venda") await travado; return normal(a); };
const p11 = await chamar({ acao: "pedir", imovel: CASA });
await new Promise((r) => setTimeout(r, 60));
const e11 = estudo(p11.corpo.id);
confere("enquanto um agente demora, os outros três já gravaram", e11.venda.st === "rodando" && e11.aluguel.st === "ok" && e11.bairro.st === "ok" && e11.mercado.st === "ok" && e11.fase === 1, [e11.venda.st, e11.aluguel.st, e11.fase]);
const repetida = await funcao(new Request(`${SB}/functions/v1/radar-avaliador`, { method: "POST", headers: { Authorization: "Bearer " + CHAVE }, body: JSON.stringify({ acao: "agente", estudo: e11.id, agente: "venda" }) }));
confere("chamada repetida do mesmo agente é recusada (não roda duas vezes)", repetida.status === 409 && quantas.venda === 1);
const c11 = await chamar({ acao: "continuar", estudo: e11.id });
confere("continuar com tudo andando não dispara nada", c11.corpo.status === "rodando" && quantas.venda === 1 && chamadasDaIa.length === 4);
// a chamada da venda "morre": a linha fica como rodando há muito tempo
e11.venda = { st: "rodando", ini: new Date(Date.now() - 200_000).toISOString(), tent: 1 };
const c11b = await chamar({ acao: "continuar", estudo: e11.id });
await new Promise((r) => setTimeout(r, 30));
confere("parte parada além do prazo mais a folga: continuar dispara a segunda tentativa", c11b.corpo.status === "rodando" && e11.venda.tent === 2 && quantas.venda === 2, e11.venda);
segurar!();
await assentar();
confere("a tentativa antiga, se voltar, não grava por cima da nova; o estudo fecha uma vez só", e11.status === "pronto" && e11.venda.st === "ok" && e11.venda.tent === 2 && quantas.investimento === 1, { st: e11.status, v: e11.venda.tent, q: quantas });

// parte morta sem tentativa sobrando: o estudo fecha sem ela
limpar();
roteiro = (a) => normal(a);
banco.config.avaliador = {};
const p12 = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
const e12 = estudo(p12.corpo.id);
Object.assign(e12, { status: "rodando", fase: 1, resultado: null, terminado_em: null, investimento: null, bairro: { st: "rodando", ini: new Date(Date.now() - 300_000).toISOString(), tent: 2 } });
const antes12 = chamadasDaIa.length;
await chamar({ acao: "continuar", estudo: e12.id }); await assentar();
confere("parte morta na última tentativa vira erro e o estudo fecha parcial", e12.status === "parcial" && e12.bairro.st === "erro" && e12.bairro.erro === "timeout" && chamadasDaIa.length === antes12 + 1 && e12.resultado.faltou.join() === "bairro", { st: e12.status, b: e12.bairro, n: chamadasDaIa.length - antes12 });

// 11. o modelo demora demais: a conversa é cortada e conta como tentativa
limpar();
const relogioDeVerdade = globalThis.setTimeout;
// deno-lint-ignore no-explicit-any
(globalThis as any).setTimeout = (f: () => void, ms?: number, ...resto: unknown[]) => relogioDeVerdade(f, ms && ms >= 100_000 ? 40 : ms, ...resto);
roteiro = (a, _p, n) => a === "venda" && n === 1 ? new Promise<Response>(() => {}) : normal(a);
const p13 = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
// deno-lint-ignore no-explicit-any
(globalThis as any).setTimeout = relogioDeVerdade;
const e13 = estudo(p13.corpo.id);
confere("prazo estourado: a parte é cortada, tentada de novo e o estudo sai pronto", e13.status === "pronto" && quantas.venda === 2 && e13.venda.tent === 2, { st: e13.status, v: e13.venda?.st, q: quantas });

// 12. dois pedidos no mesmo instante
limpar();
roteiro = (a) => normal(a);
const [a14, b14] = await Promise.all([chamar({ acao: "pedir", imovel: CASA }), chamar({ acao: "pedir", imovel: CASA }, "t-admin2")]);
await assentar();
confere("dois pedidos ao mesmo tempo: um estudo só, cinco chamadas à IA", banco.estudos.length === 1 && a14.corpo.id === b14.corpo.id && chamadasDaIa.length === 5 && estudo(a14.corpo.id).status === "pronto", { n: banco.estudos.length, ia: chamadasDaIa.length, a14, b14 });

// 13. configuração: modelo, esforço e buscas vêm do banco, com trava
limpar();
banco.config.avaliador = { modelo: "anthropic/claude-haiku-5-5", esforco: "low", buscas: { venda: 99, bairro: 1 }, cache: false, validade_dias: 9999, prazo_s: 240 };
const p15 = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
const pv15 = chamadasDaIa.find((x) => x.agente === "venda")!.payload as Record<string, any>, pb15 = chamadasDaIa.find((x) => x.agente === "bairro")!.payload as Record<string, any>;
confere("modelo, esforço e buscas da configuração são usados, dentro dos limites", pv15.model === "anthropic/claude-haiku-5-5" && pv15.output_config.effort === "low" && pv15.tools[0].max_uses === 8 && pb15.tools[0].max_uses === 1 && pv15.cache_control === undefined && estudo(p15.corpo.id).venda.uso.modelo === "anthropic/claude-haiku-5-5", { m: pv15.model, t: pv15.tools });
const e15 = estudo(p15.corpo.id);
Object.assign(e15, { status: "rodando", fase: 1, resultado: null, terminado_em: null, investimento: null, venda: { st: "rodando", ini: new Date(Date.now() - 200_000).toISOString(), tent: 1 } });
const antes15 = chamadasDaIa.length;
await chamar({ acao: "continuar", estudo: e15.id }); await assentar();
confere("com prazo maior na configuração, 200 s rodando ainda não é parte morta", e15.status === "rodando" && chamadasDaIa.length === antes15 && e15.venda.tent === 1, { st: e15.status, n: chamadasDaIa.length - antes15 });
limpar();
banco.config.avaliador = { modelo: "qualquer/coisa; drop", quem: "todo mundo" };
const p16 = await chamar({ acao: "pedir", imovel: CASA }); await assentar();
confere("configuração inválida cai no padrão (modelo de fábrica, só quem administra)", (chamadasDaIa[0].payload as any).model === "anthropic/claude-fable-5-1" && (chamadasDaIa[0].payload as any).cache_control?.type === "ephemeral" && (await chamar({ acao: "pedir", imovel: TERRENO }, "t-cliente")).corpo.erro === "so_admin");

console.log(`\n${ok} ok, ${falhas} falha(s)`);
if (falhas) Deno.exit(1);
