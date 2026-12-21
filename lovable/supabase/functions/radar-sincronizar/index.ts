import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

/**
 * Radar de Leilões: traz para o aplicativo os dados publicados no repositório do Radar.
 *
 * O processamento da lista da Caixa roda no GitHub Actions e publica, no ramo "publicado" do
 * repositório, os dados prontos com um manifesto (versão, arquivos, tamanho e SHA-256 de cada um).
 * Os pacotes do mapa, que só mudam quando o mapa é recortado de novo, ficam em outro ramo, que o
 * manifesto indica. Esta função lê o manifesto, copia para o balde "radar" o que ainda falta
 * (dados em pub/<versão>/data/, mapa em mapa/<recorte>/), confere cada arquivo pelo SHA-256 e, com
 * tudo no lugar, troca a versão no ar em radar_config. Também atualiza a situação das listas
 * enviadas (radar_listas) pelo relato que o processamento publica (estado.json).
 *
 * Lista nova esperando na fila: com o segredo RADAR_GITHUB_PARTIDA (um token do GitHub que só tem a
 * permissão de Actions neste repositório), a função chama o processamento na hora, em vez de esperar
 * o relógio do GitHub Actions, que atrasa horas. Sem o segredo, nada muda: a lista espera o relógio.
 *
 * É pública e não recebe parâmetro que mude o que ela faz: a origem (repositório e ramos) vem de
 * radar_config. Pode ser chamada pelo Admin (no envio da lista e no botão), pelo agendamento e pelo
 * próprio processamento.
 */

const BALDE = "radar";
const PRAZO_MS = 55_000; // quanto trabalha por chamada
const BYTES_POR_CHAMADA = 70 * 1024 * 1024; // quanto baixa por chamada
const JUNTOS = 4; // arquivos copiados ao mesmo tempo
const MAX_ARQUIVOS = 500;
const CAMINHO_OK = /^(data|mapa)\/[A-Za-z0-9._-]{1,80}$/;
const NOME_OK = /^[A-Za-z0-9._-]{3,40}$/;
const SHA_OK = /^[0-9a-f]{64}$/;
const UUID_OK = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REPO_OK = /^[A-Za-z0-9._-]{1,60}\/[A-Za-z0-9._-]{1,80}$/;
const FLUXO = "lista.yml"; // o processamento da lista, no repositório do Radar
const RAMO_DO_FLUXO = "main";
const MARCA_DA_PARTIDA = "Processamento chamado";
const PARTIDA_DE_NOVO_MS = 6 * 60_000; // chamada sem resposta do processamento: tenta de novo depois disso

interface Arquivo {
  caminho: string;
  bytes: number;
  sha256: string;
}
interface Manifesto {
  versao: string;
  gerado_em?: string;
  lista?: { data_geracao?: string; imoveis?: number };
  lista_id?: string | null;
  gz?: string[];
  mapa?: { id: string; ramo: string };
  pastas?: { data: string; mapa: string };
  arquivos: Arquivo[];
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

async function sha256(dados: ArrayBuffer) {
  const d = await crypto.subtle.digest("SHA-256", dados);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function manifestoValido(m: unknown): m is Manifesto {
  const x = m as Manifesto;
  if (!x || typeof x.versao !== "string" || !NOME_OK.test(x.versao) || !Array.isArray(x.arquivos)) return false;
  if (x.arquivos.length === 0 || x.arquivos.length > MAX_ARQUIVOS) return false;
  const certos = x.arquivos.every((a) =>
    a && typeof a.caminho === "string" && CAMINHO_OK.test(a.caminho) && typeof a.sha256 === "string" && SHA_OK.test(a.sha256) && Number.isFinite(a.bytes) && a.bytes > 0
  );
  if (!certos || new Set(x.arquivos.map((a) => a.caminho)).size !== x.arquivos.length) return false;
  if (!x.arquivos.some((a) => a.caminho === "data/imoveis.json")) return false;
  const temMapa = x.arquivos.some((a) => a.caminho.startsWith("mapa/"));
  const mapaCerto = !!x.mapa && typeof x.mapa.id === "string" && NOME_OK.test(x.mapa.id) && typeof x.mapa.ramo === "string" && NOME_OK.test(x.mapa.ramo);
  return temMapa ? mapaCerto : x.mapa === undefined || mapaCerto;
}

/** Onde cada arquivo do manifesto fica no balde. O mapa tem pasta própria: versões seguidas dos dados usam o mesmo. */
function noBalde(m: Manifesto, caminho: string) {
  return caminho.startsWith("mapa/") ? `mapa/${m.mapa!.id}/${caminho.slice(5)}` : `pub/${m.versao}/${caminho}`;
}

async function listar(admin: SupabaseClient, pasta: string) {
  const nomes: string[] = [];
  for (let de = 0; de < 5000; de += 1000) {
    const { data } = await admin.storage.from(BALDE).list(pasta, { limit: 1000, offset: de });
    (data ?? []).forEach((o) => nomes.push(o.name));
    if (!data || data.length < 1000) break;
  }
  return nomes;
}

/** O que já está copiado para esta versão (pelo caminho do manifesto). */
async function copiados(admin: SupabaseClient, m: Manifesto) {
  const tem = new Set<string>();
  (await listar(admin, `pub/${m.versao}/data`)).forEach((n) => tem.add(`data/${n}`));
  if (m.mapa) (await listar(admin, `mapa/${m.mapa.id}`)).forEach((n) => tem.add(`mapa/${n}`));
  return tem;
}

/** Apaga o que ficou velho: ficam os dados e o mapa da versão no ar e da anterior. */
async function limpar(admin: SupabaseClient, atual: Manifesto | null, anterior: Manifesto | null, ate: number) {
  const grupos: [string, (string | undefined)[], string][] = [
    ["pub", [atual?.versao, anterior?.versao], "/data"],
    ["mapa", [atual?.mapa?.id, anterior?.mapa?.id], ""],
  ];
  for (const [raiz, manter, sub] of grupos) {
    const { data: pastas } = await admin.storage.from(BALDE).list(raiz, { limit: 200 });
    for (const p of pastas ?? []) {
      if (!p.name || manter.includes(p.name) || !NOME_OK.test(p.name)) continue;
      const pasta = `${raiz}/${p.name}${sub}`;
      const caminhos = (await listar(admin, pasta)).map((n) => `${pasta}/${n}`);
      for (let i = 0; i < caminhos.length; i += 100) {
        if (Date.now() > ate) return false;
        await admin.storage.from(BALDE).remove(caminhos.slice(i, i + 100));
      }
    }
  }
  return true;
}

/** O relato do processamento (estado.json) vira a situação de cada lista enviada. */
async function atualizarListas(admin: SupabaseClient, endereco: string, cab: HeadersInit, versaoNoAr: string | null) {
  const r = await fetch(`${endereco}?t=${Date.now()}`, { headers: cab });
  if (!r.ok) return;
  const estado = (await r.json()) as { listas?: Record<string, { status?: string; detalhe?: string; resumo?: unknown; versao?: string }> };
  const entradas = Object.entries(estado?.listas ?? {}).filter(([id]) => UUID_OK.test(id)).slice(-40);
  for (const [id, e] of entradas) {
    let status = String(e?.status ?? "");
    if (!["processando", "recusada", "erro", "publicada", "substituida"].includes(status)) continue;
    // "publicada" só vale quando a versão dela é a que está no ar aqui; até lá, segue processando
    if (status === "publicada" && (!e.versao || e.versao !== versaoNoAr)) status = "processando";
    const novo: Record<string, unknown> = { status, atualizada_em: new Date().toISOString() };
    if (typeof e.detalhe === "string") novo.detalhe = e.detalhe.slice(0, 600);
    if (e.resumo && typeof e.resumo === "object") novo.resumo = e.resumo;
    if (typeof e.versao === "string" && NOME_OK.test(e.versao)) novo.versao = e.versao;
    await admin.from("radar_listas").update(novo).eq("id", id).in("status", ["pendente", "processando"]);
  }
}

/**
 * A ponta (commit) de cada ramo do repositório, lida do servidor git do GitHub: é a resposta do momento.
 * O endereço "raw" por nome de ramo guarda cópia por uns cinco minutos; pelo commit, entrega na hora o que
 * acabou de ser publicado. Se a leitura falhar, devolve vazio e a função segue pelos nomes dos ramos.
 */
async function pontasDosRamos(repositorio: string, tokenDeLeitura: string | undefined): Promise<Map<string, string>> {
  const pontas = new Map<string, string>();
  try {
    const cab: Record<string, string> = { "User-Agent": "git/2.43.0" };
    if (tokenDeLeitura) cab.Authorization = `Basic ${btoa(`x-access-token:${tokenDeLeitura}`)}`;
    const r = await fetch(`https://github.com/${repositorio}.git/info/refs?service=git-upload-pack`, { headers: cab, signal: AbortSignal.timeout(8000) });
    if (!r.ok) {
      await r.body?.cancel();
      return pontas;
    }
    const texto = (await r.text()).slice(0, 400_000);
    for (const m of texto.matchAll(/([0-9a-f]{40}) refs\/heads\/([A-Za-z0-9._-]{1,80})(?=[\n\0])/g)) pontas.set(m[2], m[1]);
  } catch {
    // sem a lista de pontas, vale o caminho antigo
  }
  return pontas;
}

/**
 * Há lista na fila e o processamento ainda não foi chamado para ela: chama o GitHub Actions.
 * A marca fica na própria linha da lista (detalhe e atualizada_em), e quem marca primeiro é quem chama:
 * o envio pelo Admin e o agendamento podem chegar juntos sem dar duas partidas.
 */
async function darPartida(admin: SupabaseClient, repositorio: string): Promise<"chamado" | "esperando" | "recusado" | null> {
  const token = Deno.env.get("RADAR_GITHUB_PARTIDA");
  if (!token) return null;
  const { data } = await admin.from("radar_listas").select("id, detalhe, atualizada_em").eq("status", "pendente")
    .order("data_geracao", { ascending: false, nullsFirst: false }).order("enviada_em", { ascending: false }).limit(1);
  const l = (data ?? [])[0] as { id: string; detalhe: string | null; atualizada_em: string } | undefined;
  if (!l) return null;
  const agora = new Date();
  const corte = new Date(agora.getTime() - PARTIDA_DE_NOVO_MS).toISOString();
  const hora = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(agora);
  const marca = { detalhe: `${MARCA_DA_PARTIDA} às ${hora}.`, atualizada_em: agora.toISOString() };
  const minha = admin.from("radar_listas").update(marca).eq("id", l.id).eq("status", "pendente");
  const dona = l.detalhe == null ? await minha.is("detalhe", null).select("id")
    : Date.parse(l.atualizada_em) < Date.parse(corte) ? await minha.lt("atualizada_em", corte).select("id")
    : null;
  if (!dona || dona.error || !dona.data?.length) return "esperando";

  let status = 0;
  try {
    const r = await fetch(`https://api.github.com/repos/${repositorio}/actions/workflows/${FLUXO}/dispatches`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        "User-Agent": "radar-leiloes",
      },
      body: JSON.stringify({ ref: RAMO_DO_FLUXO }),
      signal: AbortSignal.timeout(10_000),
    });
    status = r.status;
    await r.body?.cancel();
  } catch {
    status = 0;
  }
  if (status >= 200 && status < 300) return "chamado";
  const motivo = status === 401 ? "o token do GitHub não vale mais (venceu ou foi apagado)"
    : status === 403 || status === 404 ? "o token do GitHub não tem a permissão de Actions neste repositório"
    : status ? `o GitHub respondeu ${status}` : "o GitHub não respondeu";
  await admin.from("radar_listas").update({
    detalhe: `Não consegui chamar o processamento: ${motivo}. A lista entra na próxima rodada automática do GitHub, que pode demorar horas.`,
    atualizada_em: new Date().toISOString(),
  }).eq("id", l.id).eq("status", "pendente");
  return "recusado";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const inicio = Date.now();
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const corpo = (await req.json().catch(() => ({}))) as { origem?: string; cadeia?: number };
  const cadeia = Number(corpo?.cadeia) || 0;
  const agora = () => new Date().toISOString();

  const { data: cfg, error } = await admin.from("radar_config").select("*").eq("id", true).maybeSingle();
  if (error || !cfg) return json({ erro: "A configuração do Radar não foi encontrada." }, 500);
  const noAr = (cfg.manifesto ?? null) as Manifesto | null;
  const antes = (cfg.manifesto_anterior ?? null) as Manifesto | null;
  if (typeof cfg.repositorio !== "string" || !REPO_OK.test(cfg.repositorio)) return json({ erro: "O repositório do Radar na configuração está fora do formato." }, 500);

  // lista na fila: chama o processamento antes de qualquer outra coisa (é o que a pessoa está esperando)
  const partida = await darPartida(admin, cfg.repositorio).catch(() => null);
  const sai = (corpo: Record<string, unknown>, status = 200) => json(partida ? { ...corpo, partida } : corpo, status);

  // uma cópia por vez: outra chamada deu sinal de vida há menos de 40 s
  const estado = (cfg.copia_estado ?? {}) as { trabalhando?: boolean; batida_em?: string; feitos?: number; total?: number; limpar?: boolean };
  if (estado.trabalhando && estado.batida_em && Date.now() - Date.parse(estado.batida_em) < 40_000) {
    return sai({ continua: true, ocupado: true, feitos: estado.feitos ?? 0, total: estado.total ?? 0 });
  }

  // conferência feita há instantes e nada pendente: não vai ao GitHub de novo
  if (!cfg.copia_estado && cfg.conferido_em && Date.now() - Date.parse(cfg.conferido_em) < 15_000) {
    return sai({ continua: false, em_dia: true, versao: cfg.versao_atual, recente: true });
  }

  const raw = `https://raw.githubusercontent.com/${cfg.repositorio}/`;
  const cab: HeadersInit = {};
  const token = Deno.env.get("RADAR_GITHUB_TOKEN"); // só é preciso se o repositório do Radar ficar privado
  if (token) cab.Authorization = `Bearer ${token}`;
  // cada ramo é lido pelo commit em que ele está agora; sem a lista de pontas, pelo nome (com a demora do GitHub)
  const pontas = await pontasDosRamos(cfg.repositorio, token);
  const de = (ramo: string) => `${raw}${pontas.get(ramo) ?? ramo}/`;

  await atualizarListas(admin, `${de(cfg.ramo_estado)}estado.json`, cab, cfg.versao_atual).catch(() => undefined);

  let man: Manifesto;
  try {
    const r = await fetch(`${de(cfg.ramo)}manifesto.json?t=${Date.now()}`, { headers: cab });
    if (!r.ok) throw new Error(`o manifesto respondeu ${r.status}`);
    const lido = await r.json();
    if (!manifestoValido(lido)) throw new Error("o manifesto veio fora do formato");
    man = lido;
  } catch (e) {
    const motivo = e instanceof Error ? e.message : "o manifesto não chegou";
    await admin.from("radar_config").update({ conferido_em: agora(), copia_estado: { erro: motivo } }).eq("id", true);
    return sai({ continua: false, erro: motivo }, 200);
  }

  if (man.versao === cfg.versao_atual) {
    let falta = false;
    if (estado.limpar) falta = !(await limpar(admin, noAr, antes, inicio + 30_000));
    await admin.from("radar_config").update({ conferido_em: agora(), copia_estado: falta ? { limpar: true } : null }).eq("id", true);
    return sai({ continua: false, em_dia: true, versao: man.versao });
  }

  const tem = await copiados(admin, man);
  const fila = man.arquivos.filter((a) => !tem.has(a.caminho));
  const total = man.arquivos.length;
  let feitos = total - fila.length;
  let baixados = 0;
  let falhou = "";
  let ultimaBatida = 0;

  const bater = async (trabalhando: boolean) => {
    ultimaBatida = Date.now();
    await admin.from("radar_config").update({ copia_estado: { versao: man.versao, feitos, total, trabalhando, batida_em: agora(), erro: falhou || null } }).eq("id", true);
  };
  await bater(true);

  // arquivo igual a um da versão no ar (mesmo SHA-256): copia dentro do balde, sem baixar de novo
  const iguais = new Map<string, string>();
  if (noAr && manifestoValido(noAr)) for (const a of noAr.arquivos) iguais.set(a.sha256, noBalde(noAr, a.caminho));

  const um = async (a: Arquivo) => {
    const destino = noBalde(man, a.caminho);
    const igual = iguais.get(a.sha256);
    if (igual && igual !== destino) {
      const c = await admin.storage.from(BALDE).copy(igual, destino);
      if (!c.error) return;
    }
    const ramo = a.caminho.startsWith("mapa/") ? man.mapa!.ramo : cfg.ramo;
    baixados += a.bytes;
    const r = await fetch(`${de(ramo)}${a.caminho}?v=${man.versao}`, { headers: cab });
    if (!r.ok) throw new Error(`${a.caminho}: o GitHub respondeu ${r.status}`);
    const dados = await r.arrayBuffer();
    // o GitHub guarda cópia do endereço por alguns minutos: logo depois de uma publicação pode vir o arquivo de antes
    if (dados.byteLength !== a.bytes || (await sha256(dados)) !== a.sha256) throw new Error(`${a.caminho}: o GitHub ainda não entregou o arquivo desta versão; a próxima conferência tenta de novo`);
    const s = await admin.storage.from(BALDE).upload(destino, dados, {
      contentType: a.caminho.endsWith(".gz") ? "application/gzip" : "application/json",
      cacheControl: "31536000",
      upsert: true,
    });
    if (s.error) throw new Error(`${a.caminho}: ${s.error.message}`);
  };
  const operario = async () => {
    while (fila.length && !falhou && Date.now() - inicio < PRAZO_MS && baixados < BYTES_POR_CHAMADA) {
      const a = fila.shift()!;
      try {
        await um(a);
        feitos++;
      } catch (e) {
        fila.unshift(a);
        falhou = e instanceof Error ? e.message : "falha ao copiar";
      }
      if (Date.now() - ultimaBatida > 12_000) await bater(true);
    }
  };
  await Promise.all(Array.from({ length: JUNTOS }, operario));

  if (falhou || fila.length) {
    await bater(false);
    await admin.from("radar_config").update({ conferido_em: agora() }).eq("id", true);
    if (falhou) return sai({ continua: false, erro: falhou, feitos, total, versao: man.versao });
    if (corpo?.origem !== "admin" && cadeia < 20) {
      const segue = fetch(`${url}/functions/v1/radar-sincronizar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ origem: "cadeia", cadeia: cadeia + 1 }),
      }).then((r) => r.body?.cancel()).catch(() => undefined);
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      if (rt?.waitUntil) rt.waitUntil(segue);
    }
    return sai({ continua: true, feitos, total, versao: man.versao });
  }

  // tudo copiado e conferido: troca a versão no ar
  const guardado: Manifesto = {
    versao: man.versao,
    gerado_em: man.gerado_em,
    lista: man.lista,
    lista_id: man.lista_id ?? null,
    gz: Array.isArray(man.gz) ? man.gz.filter((g) => typeof g === "string" && CAMINHO_OK.test(g)) : [],
    mapa: man.mapa,
    pastas: { data: `pub/${man.versao}/data/`, mapa: man.mapa ? `mapa/${man.mapa.id}/` : "" },
    arquivos: man.arquivos,
  };
  const troca = await admin.from("radar_config").update({
    versao_atual: man.versao,
    versao_anterior: cfg.versao_atual,
    manifesto: guardado,
    manifesto_anterior: noAr,
    publicado_em: agora(),
    conferido_em: agora(),
    copia_estado: { limpar: true },
  }).eq("id", true);
  if (troca.error) return sai({ continua: false, erro: troca.error.message, feitos, total });
  await admin.from("radar_listas").update({ status: "substituida", atualizada_em: agora() }).eq("status", "publicada").neq("versao", man.versao);
  if (man.lista_id && UUID_OK.test(man.lista_id)) {
    await admin.from("radar_listas").update({ status: "publicada", versao: man.versao, atualizada_em: agora() }).eq("id", man.lista_id);
  }
  const limpo = await limpar(admin, guardado, noAr, inicio + PRAZO_MS + 25_000);
  if (limpo) await admin.from("radar_config").update({ copia_estado: null }).eq("id", true);
  return sai({ continua: false, em_dia: false, versao: man.versao, feitos, total });
});
