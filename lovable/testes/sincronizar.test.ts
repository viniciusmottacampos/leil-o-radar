// Ensaio da função radar-sincronizar fora do aplicativo: o banco, o balde e o GitHub são de mentira
// (um "fetch" que responde de memória e das pastas locais), a função é a de verdade.
//
//   deno run -A sincronizar.test.ts PASTA_PUBLICADA
//   PASTA_PUBLICADA: a saída do app/publicar.py (dados/ com o manifesto e mapa/ com os pacotes)
//
// Não vai para o aplicativo: fica só no repositório do Radar.

const pasta = Deno.args[0];
if (!pasta) throw new Error("uso: sincronizar.test.ts PASTA_PUBLICADA");
const SB = "http://sb.local";
const RAW = "https://raw.githubusercontent.com/viniciusmottacampos/leil-o-radar/";
const enc = new TextEncoder();

type Linha = Record<string, unknown>;
const banco = {
  config: { id: true, repositorio: "viniciusmottacampos/leil-o-radar", ramo: "publicado", ramo_estado: "estado", versao_atual: null, versao_anterior: null, manifesto: null, manifesto_anterior: null, publicado_em: null, copia_estado: null, conferido_em: null } as Linha,
  listas: [] as Linha[],
};
const balde = new Map<string, Uint8Array>();
// cada ramo do GitHub de mentira: caminho -> bytes (ou undefined = 404)
const ramos: Record<string, (caminho: string) => Promise<Uint8Array | undefined>> = {};
const conta = { baixados: 0, copiados: 0, enviados: 0, apagados: 0, cadeia: 0 };
const REFS = "https://github.com/viniciusmottacampos/leil-o-radar.git/info/refs";
const PARTIDA = "https://api.github.com/repos/viniciusmottacampos/leil-o-radar/actions/workflows/lista.yml/dispatches";
// o servidor git de mentira: a ponta de cada ramo é um commit inventado a partir do nome
const git = { fora: false, pedidos: 0, porCommit: 0, porNome: 0, atrasoPorNome: null as null | ((caminho: string) => Promise<Uint8Array | undefined>) };
const commits = new Map<string, string>();
const partidas: { auth: string | null; corpo: unknown }[] = [];
let respostaDaPartida = 204;

const doDisco = (raiz: string) => async (caminho: string) => {
  try {
    return await Deno.readFile(`${raiz}/${caminho}`);
  } catch {
    return undefined;
  }
};
const resposta = (corpo: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

function filtra(linhas: Linha[], q: URLSearchParams) {
  return linhas.filter((l) => {
    for (const [campo, regra] of q) {
      if (campo === "select") continue;
      const v = l[campo] == null ? null : String(l[campo]);
      if (campo === "order" || campo === "limit" || campo === "offset") continue;
      if (regra === "is.null" && v !== null) return false;
      if (regra.startsWith("lt.") && !(v !== null && v < regra.slice(3))) return false;
      if (regra.startsWith("eq.") && v !== regra.slice(3)) return false;
      if (regra.startsWith("neq.") && (v === null || v === regra.slice(4))) return false;
      if (regra.startsWith("in.(") && !regra.slice(4, -1).split(",").map((s) => s.replace(/^"|"$/g, "")).includes(v ?? "")) return false;
    }
    return true;
  });
}

globalThis.fetch = async (entrada: string | URL | Request, init?: RequestInit) => {
  const req = new Request(entrada, init);
  const u = new URL(req.url);
  if (req.url.startsWith(RAW)) {
    const [ref, ...resto] = u.pathname.split("/").slice(3);
    const porCommit = /^[0-9a-f]{40}$/.test(ref), ramo = porCommit ? commits.get(ref) ?? "" : ref;
    if (porCommit) git.porCommit++;
    else git.porNome++;
    // pelo nome do ramo, o GitHub pode entregar a cópia de minutos atrás
    const fonte = !porCommit && git.atrasoPorNome && ramo === "publicado" ? git.atrasoPorNome : ramos[ramo];
    const bytes = fonte ? await fonte(resto.join("/")) : undefined;
    if (!bytes) return new Response("404", { status: 404 });
    conta.baixados++;
    return new Response(bytes);
  }
  if (req.url.startsWith(REFS)) {
    git.pedidos++;
    if (git.fora) return new Response("fora do ar", { status: 503 });
    const pacote = (linha: string) => (linha.length + 4).toString(16).padStart(4, "0") + linha;
    let corpo = pacote("# service=git-upload-pack\n") + "0000" + pacote("0".repeat(39) + "1 HEAD\0multi_ack side-band-64k symref=HEAD:refs/heads/main agent=git/github\n");
    for (const nome of Object.keys(ramos)) {
      const commit = (await sha(enc.encode("ramo:" + nome))).slice(0, 40);
      commits.set(commit, nome);
      corpo += pacote(`${commit} refs/heads/${nome}\n`);
    }
    return new Response(corpo + "0000", { headers: { "Content-Type": "application/x-git-upload-pack-advertisement" } });
  }
  if (req.url === PARTIDA) {
    partidas.push({ auth: req.headers.get("authorization"), corpo: await req.json() });
    return respostaDaPartida === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify({ message: "Bad credentials" }), { status: respostaDaPartida });
  }
  if (!req.url.startsWith(SB)) throw new Error("pedido inesperado: " + req.url);
  const c = u.pathname;
  if (c === "/rest/v1/radar_config") {
    if (req.method === "GET") return resposta((req.headers.get("accept") || "").includes("vnd.pgrst.object") ? banco.config : [banco.config]);
    Object.assign(banco.config, await req.json());
    return resposta(null, 204);
  }
  if (c === "/rest/v1/radar_listas" && req.method === "PATCH") {
    const novo = await req.json();
    const alvo = filtra(banco.listas, u.searchParams);
    alvo.forEach((l) => Object.assign(l, novo));
    return (req.headers.get("prefer") || "").includes("return=representation") ? resposta(alvo.map((l) => ({ id: l.id }))) : resposta(null, 204);
  }
  if (c === "/rest/v1/radar_listas" && req.method === "GET") {
    const linhas = filtra(banco.listas, u.searchParams).sort((a, b) => String(b.enviada_em ?? "").localeCompare(String(a.enviada_em ?? "")));
    const limite = Number(u.searchParams.get("limit")) || linhas.length;
    return resposta(linhas.slice(0, limite));
  }
  if (c === "/storage/v1/object/list/radar") {
    const { prefix, limit = 100, offset = 0 } = await req.json();
    const base = prefix.replace(/\/+$/, "") + "/";
    const nomes = new Map<string, boolean>();
    for (const k of balde.keys()) {
      if (!k.startsWith(base)) continue;
      const resto = k.slice(base.length).split("/");
      nomes.set(resto[0], resto.length === 1);
    }
    const itens = [...nomes].sort().map(([name, arquivo]) => ({ name, id: arquivo ? "x" : null }));
    return resposta(itens.slice(offset, offset + limit));
  }
  if (c === "/storage/v1/object/copy") {
    const { sourceKey, destinationKey } = await req.json();
    const de = balde.get(sourceKey);
    if (!de || balde.has(destinationKey)) return resposta({ error: "copy", message: de ? "já existe" : "não achei" }, 400);
    balde.set(destinationKey, de);
    conta.copiados++;
    return resposta({ Key: "radar/" + destinationKey });
  }
  if (c.startsWith("/storage/v1/object/radar/") && req.method === "POST") {
    const chave = decodeURIComponent(c.slice("/storage/v1/object/radar/".length));
    if (balde.has(chave) && req.headers.get("x-upsert") !== "true") return resposta({ error: "Duplicate", message: "já existe" }, 400);
    let bytes: Uint8Array;
    if ((req.headers.get("content-type") || "").includes("multipart/form-data")) {
      const parte = [...(await req.formData()).values()].find((v) => v instanceof Blob) as Blob;
      bytes = new Uint8Array(await parte.arrayBuffer());
    } else bytes = new Uint8Array(await req.arrayBuffer());
    balde.set(chave, bytes);
    conta.enviados++;
    return resposta({ Key: "radar/" + chave });
  }
  if (c === "/storage/v1/object/radar" && req.method === "DELETE") {
    const { prefixes } = await req.json();
    for (const p of prefixes) if (balde.delete(p)) conta.apagados++;
    return resposta([]);
  }
  if (c === "/functions/v1/radar-sincronizar") {
    conta.cadeia++;
    return resposta({});
  }
  throw new Error(`pedido sem resposta de mentira: ${req.method} ${req.url}`);
};

Deno.env.set("SUPABASE_URL", SB);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "chave-de-ensaio");
let funcao: (req: Request) => Promise<Response> = () => Promise.reject(new Error("a função não registrou o atendimento"));
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: typeof funcao) => {
  funcao = h;
  return {};
};
await import("../supabase/functions/radar-sincronizar/index.ts");

let ok = 0, falhas = 0;
function confere(nome: string, cond: boolean, detalhe: unknown = "") {
  if (cond) ok++;
  else falhas++;
  console.log(`${cond ? "ok " : "FALHOU"} ${nome}${cond ? "" : " -> " + JSON.stringify(detalhe)}`);
}
async function chamar(corpo: unknown = { origem: "admin" }, logoDepois = false) {
  if (!logoDepois) banco.config.conferido_em = null; // como se a conferência anterior fosse antiga
  const r = await funcao(new Request(`${SB}/functions/v1/radar-sincronizar`, { method: "POST", body: JSON.stringify(corpo) }));
  return (await r.json()) as Record<string, unknown>;
}
async function ateOFim(corpo: unknown = { origem: "admin" }) {
  let n = 0, r: Record<string, unknown> = {};
  do {
    r = await chamar(corpo);
    n++;
  } while (r.continua && n < 30);
  return { r, n };
}
async function sha(b: Uint8Array) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b.slice().buffer))].map((x) => x.toString(16).padStart(2, "0")).join("");
}

type Arq = { caminho: string; bytes: number; sha256: string };
type Man = { versao: string; lista_id?: string | null; gz: string[]; mapa: { id: string; ramo: string }; arquivos: Arq[] };
const man1 = JSON.parse(await Deno.readTextFile(`${pasta}/dados/manifesto.json`)) as Man;
const deDados = doDisco(`${pasta}/dados`);
const deMapa = doDisco(`${pasta}/mapa`);
let manifestoNoAr: Man = man1;
const trocados = new Map<string, Uint8Array>(); // arquivos de dados que uma versão de ensaio mudou
ramos.publicado = async (c) => c === "manifesto.json" ? enc.encode(JSON.stringify(manifestoNoAr)) : trocados.get(c) ?? await deDados(c);
ramos[man1.mapa.ramo] = deMapa;
let estado: unknown = null;
ramos.estado = (c) => Promise.resolve(c === "estado.json" && estado ? enc.encode(JSON.stringify(estado)) : undefined);

/** Uma versão nova de ensaio: os mesmos arquivos, com um dos de dados trocado. */
async function versaoNova(nome: string, mudar: string, extra: Partial<Man> = {}): Promise<Man> {
  const original = (await deDados(mudar))!;
  const novo = new Uint8Array(original.length + nome.length);
  novo.set(original);
  novo.set(enc.encode(" ".repeat(nome.length)), original.length);
  trocados.clear(); // cada versão de ensaio parte dos arquivos originais
  trocados.set(mudar, novo);
  const arquivos = man1.arquivos.map((a) => a.caminho === mudar ? { ...a } : a);
  const a = arquivos.find((x) => x.caminho === mudar)!;
  a.bytes = novo.length;
  a.sha256 = await sha(novo);
  return { ...man1, versao: nome, arquivos, ...extra };
}

// 1. primeira carga: nada no aplicativo
const t0 = Date.now();
const primeira = await ateOFim();
confere("primeira carga termina sem erro", !primeira.r.erro && primeira.r.em_dia === false, primeira.r);
confere("precisou de mais de uma chamada (teto de bytes por chamada)", primeira.n >= 3, primeira.n);
confere("a versão no ar é a do manifesto", banco.config.versao_atual === man1.versao, banco.config.versao_atual);
const guardado = banco.config.manifesto as { pastas: { data: string; mapa: string } };
confere("as pastas ficam gravadas com a versão", guardado.pastas.data === `pub/${man1.versao}/data/` && guardado.pastas.mapa === `mapa/${man1.mapa.id}/`, guardado.pastas);
let certos = 0;
for (const a of man1.arquivos) {
  const k = a.caminho.startsWith("mapa/") ? guardado.pastas.mapa + a.caminho.slice(5) : guardado.pastas.data + a.caminho.slice(5);
  const b = balde.get(k);
  if (b && b.length === a.bytes && (await sha(b)) === a.sha256) certos++;
}
confere("todos os arquivos estão no balde, iguais ao manifesto", certos === man1.arquivos.length && balde.size === man1.arquivos.length, { certos, balde: balde.size, esperado: man1.arquivos.length });
confere("o estado da cópia foi limpo", banco.config.copia_estado === null, banco.config.copia_estado);
console.log(`   (${primeira.n} chamadas, ${conta.baixados} downloads, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);

// 2. de novo: em dia, sem baixar nada além do manifesto
const antes2 = { ...conta };
const r2 = await chamar();
confere("segunda conferência: em dia", r2.em_dia === true && r2.continua === false, r2);
confere("em dia não copia nada", conta.enviados === antes2.enviados && conta.copiados === antes2.copiados);
const antes2b = conta.baixados;
const r2b = await chamar({ origem: "qualquer" }, true);
confere("chamada repetida em seguida não vai ao GitHub", r2b.recente === true && conta.baixados === antes2b, r2b);

// 3. versão nova só nos dados: o mapa não é copiado de novo
const man2 = await versaoNova("20261210-ensaio0002", "data/mercado.json", { lista_id: "11111111-1111-4111-8111-111111111111" });
manifestoNoAr = man2;
banco.listas.push({ id: "11111111-1111-4111-8111-111111111111", status: "processando", versao: null });
banco.listas.push({ id: "99999999-9999-4999-8999-999999999999", status: "publicada", versao: man1.versao });
const antes3 = { ...conta };
const r3 = await ateOFim();
const nDados = man1.arquivos.filter((a) => a.caminho.startsWith("data/")).length;
confere("versão 2 no ar", banco.config.versao_atual === man2.versao && banco.config.versao_anterior === man1.versao, r3.r);
confere("só o arquivo que mudou foi baixado; os outros dados foram copiados dentro do balde", conta.enviados - antes3.enviados === 1 && conta.copiados - antes3.copiados === nDados - 1, { enviados: conta.enviados - antes3.enviados, copiados: conta.copiados - antes3.copiados });
confere("os dados da versão anterior continuam guardados", balde.has(`pub/${man1.versao}/data/imoveis.json`) && balde.has(`pub/${man2.versao}/data/imoveis.json`));
confere("a lista da versão nova fica 'publicada' e a de antes 'substituida'", banco.listas[0].status === "publicada" && banco.listas[0].versao === man2.versao && banco.listas[1].status === "substituida", banco.listas);

// 4. arquivo que não bate (o GitHub entregou o de antes): não troca, e a próxima tentativa conserta
const man3 = await versaoNova("20261211-ensaio0003", "data/referencias.json");
manifestoNoAr = man3;
const bom = trocados.get("data/referencias.json")!;
trocados.set("data/referencias.json", (await deDados("data/referencias.json"))!);
const r4 = await chamar();
confere("arquivo diferente do manifesto: erro e nada muda no ar", typeof r4.erro === "string" && banco.config.versao_atual === man2.versao, r4);
trocados.set("data/referencias.json", bom);
const r4b = await ateOFim();
confere("na tentativa seguinte a versão 3 entra", banco.config.versao_atual === man3.versao && !r4b.r.erro, r4b.r);
confere("os dados da versão 1 foram apagados, os da 2 ficam", !balde.has(`pub/${man1.versao}/data/imoveis.json`) && balde.has(`pub/${man2.versao}/data/imoveis.json`) && balde.has(`pub/${man3.versao}/data/imoveis.json`));
confere("o mapa continua no lugar", balde.has(`mapa/${man1.mapa.id}/indice.json`));

// 5. mapa novo (outro recorte): pasta nova; o antigo sai quando nenhuma das duas versões guardadas usa
const man4 = await versaoNova("20261212-ensaio0004", "data/meta.json", { mapa: { id: "1212-novomapa", ramo: "mapa-1212" } });
ramos["mapa-1212"] = deMapa;
manifestoNoAr = man4;
const antes5 = { ...conta };
await ateOFim();
const nMapa = man1.arquivos.length - nDados;
confere("versão 4 no ar com o mapa novo", banco.config.versao_atual === man4.versao && balde.has("mapa/1212-novomapa/indice.json"));
confere("pacotes iguais vieram por cópia dentro do balde, sem baixar", conta.copiados - antes5.copiados >= nMapa, { copiados: conta.copiados - antes5.copiados, nMapa });
confere("o mapa antigo fica enquanto a versão anterior usa", balde.has(`mapa/${man1.mapa.id}/indice.json`));
const man5 = await versaoNova("20261213-ensaio0005", "data/mercado.json", { mapa: { id: "1212-novomapa", ramo: "mapa-1212" } });
manifestoNoAr = man5;
await ateOFim();
confere("versão 5 no ar; mapa antigo apagado; mapa novo inteiro", banco.config.versao_atual === man5.versao && ![...balde.keys()].some((k) => k.startsWith(`mapa/${man1.mapa.id}/`)) && [...balde.keys()].filter((k) => k.startsWith("mapa/1212-novomapa/")).length === nMapa);
confere("no balde só há duas versões de dados e um mapa", new Set([...balde.keys()].map((k) => k.split("/").slice(0, 2).join("/"))).size === 3, [...new Set([...balde.keys()].map((k) => k.split("/").slice(0, 2).join("/")))]);

// 6. relato do processamento (estado.json)
banco.listas.length = 0;
banco.listas.push({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", status: "pendente" }, { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "pendente" }, { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", status: "pendente" }, { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", status: "pendente" });
estado = { listas: {
  "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa": { status: "recusada", detalhe: "A lista é mais antiga que a que está no ar." },
  "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb": { status: "publicada", versao: "20261299-aindanaoveio", resumo: { total: 5 } },
  "cccccccc-cccc-4ccc-8ccc-cccccccccccc": { status: "publicada", versao: man5.versao, resumo: { total: 7, novos: 1 } },
  "dddddddd-dddd-4ddd-8ddd-dddddddddddd": { status: "substituida" },
  "não-é-uuid": { status: "erro" },
} };
await chamar();
const [la, lb, lc, ld] = banco.listas;
confere("relato: recusada com o motivo", la.status === "recusada" && String(la.detalhe).includes("antiga"), la);
confere("relato: publicada de versão que ainda não chegou segue 'processando'", lb.status === "processando", lb);
confere("relato: publicada da versão no ar vira 'publicada', com o resumo", lc.status === "publicada" && (lc.resumo as { total: number }).total === 7, lc);
confere("relato: substituída", ld.status === "substituida", ld);

// 7. uma cópia por vez; manifesto torto; agendamento encadeia
banco.config.copia_estado = { trabalhando: true, batida_em: new Date().toISOString(), feitos: 3, total: 9 };
const r7 = await chamar();
confere("outra cópia em andamento: responde ocupado", r7.ocupado === true && r7.continua === true, r7);
banco.config.copia_estado = { trabalhando: true, batida_em: new Date(Date.now() - 90_000).toISOString() };
const r7b = await chamar();
confere("cópia parada há mais de 40 s não trava", r7b.em_dia === true, r7b);
for (const torto of [{ ...man5, versao: "../x" }, { ...man5, arquivos: [{ caminho: "../../segredo", bytes: 1, sha256: "0".repeat(64) }] }, { ...man5, arquivos: man5.arquivos.filter((a) => a.caminho !== "data/imoveis.json") }, { ...man5, mapa: { id: "a/b", ramo: "x" } }, { ...man5, versao: "20261214-semmapa", mapa: undefined }]) {
  manifestoNoAr = torto as Man;
  const r = await chamar();
  if (!(typeof r.erro === "string" && banco.config.versao_atual === man5.versao)) confere("manifesto fora do formato é recusado", false, { versao: torto.versao, r });
}
confere("manifestos fora do formato são recusados e nada muda no ar", banco.config.versao_atual === man5.versao);
const man6 = await versaoNova("20261214-ensaio0006", "data/imoveis.json", { mapa: { id: "1214-outromapa", ramo: "mapa-1214" } });
// recorte com todos os pacotes diferentes: tudo precisa ser baixado, em mais de uma chamada
const outros = new Map<string, Uint8Array>();
man6.arquivos = await Promise.all(man6.arquivos.map(async (a) => {
  if (!a.caminho.startsWith("mapa/")) return a;
  const b = (await deMapa(a.caminho))!;
  const n = new Uint8Array(b.length + 1);
  n.set(b);
  n[b.length] = 32;
  outros.set(a.caminho, n);
  return { caminho: a.caminho, bytes: n.length, sha256: await sha(n) };
}));
ramos["mapa-1214"] = (c) => Promise.resolve(outros.get(c));
manifestoNoAr = man6;
const antes7 = conta.cadeia;
const r7c = await chamar({ origem: "cron" });
confere("pelo agendamento, o que sobra segue em outra chamada", r7c.continua === true && conta.cadeia === antes7 + 1, { r7c, cadeia: conta.cadeia - antes7 });
await ateOFim({ origem: "cadeia", cadeia: 1 });
confere("versão 6 no ar depois da cadeia", banco.config.versao_atual === man6.versao && balde.has("mapa/1214-outromapa/indice.json"), banco.config.copia_estado);

confere("até aqui, tudo foi lido pelo commit de cada ramo, nunca pelo nome", git.porCommit > 0 && git.porNome === 0 && git.pedidos > 0, { ...git });

// 8. o que acabou de ser publicado entra na hora: pelo nome do ramo o GitHub ainda entrega a versão de antes
const man7 = await versaoNova("20261215-ensaio0007", "data/mercado.json", { mapa: man6.mapa });
man7.arquivos = man7.arquivos.map((a) => a.caminho.startsWith("mapa/") ? man6.arquivos.find((x) => x.caminho === a.caminho)! : a);
git.atrasoPorNome = (c) => c === "manifesto.json" ? Promise.resolve(enc.encode(JSON.stringify(man6))) : ramos.publicado(c);
manifestoNoAr = man7;
const r8 = await ateOFim({ origem: "processamento" });
confere("versão 7 no ar na mesma hora, apesar do atraso do endereço por nome", banco.config.versao_atual === man7.versao && !r8.r.erro, r8.r);
confere("a resposta diz qual versão ficou no ar", r8.r.versao === man7.versao, r8.r);

// 9. o servidor git não respondeu: vale o caminho antigo, pelo nome do ramo
git.fora = true;
git.atrasoPorNome = null;
const antes9 = git.porNome;
const man8 = await versaoNova("20261216-ensaio0008", "data/referencias.json", { mapa: man6.mapa });
man8.arquivos = man8.arquivos.map((a) => a.caminho.startsWith("mapa/") ? man6.arquivos.find((x) => x.caminho === a.caminho)! : a);
manifestoNoAr = man8;
await ateOFim();
confere("sem a lista de pontas, a versão 8 entra pelo nome do ramo", banco.config.versao_atual === man8.versao && git.porNome > antes9, { versao: banco.config.versao_atual, porNome: git.porNome - antes9 });
git.fora = false;

// 10. lista na fila: a função chama o processamento no GitHub (com o segredo) e não chama duas vezes
const agoraIso = () => new Date().toISOString();
const naFila = (id: string, extra: Linha = {}): Linha => ({ id, status: "pendente", detalhe: null, enviada_em: agoraIso(), atualizada_em: agoraIso(), data_geracao: "2026-12-19", ...extra });
banco.listas.length = 0;
estado = null;
banco.listas.push(naFila("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"));
const r10a = await chamar({ origem: "envio" });
confere("sem o segredo, não chama o GitHub e a lista segue na fila", partidas.length === 0 && r10a.partida === undefined && banco.listas[0].detalhe === null, { r10a, partidas });
Deno.env.set("RADAR_GITHUB_PARTIDA", "github_pat_ensaio");
const r10b = await chamar({ origem: "envio" });
confere("com o segredo, uma chamada ao processamento, no ramo main", partidas.length === 1 && partidas[0].auth === "Bearer github_pat_ensaio" && (partidas[0].corpo as { ref: string }).ref === "main" && r10b.partida === "chamado", { r10b, partidas });
confere("a lista fica marcada com a hora da chamada", /^Processamento chamado às \d{2}:\d{2}\.$/.test(String(banco.listas[0].detalhe)) && banco.listas[0].status === "pendente", banco.listas[0]);
const r10c = await chamar({ origem: "cron" });
confere("chamada seguinte não dá outra partida", partidas.length === 1 && r10c.partida === "esperando", { r10c, n: partidas.length });
const [r10d, r10e] = await Promise.all([chamar({ origem: "cron" }, true), chamar({ origem: "envio" }, true)]);
confere("duas chamadas juntas também não", partidas.length === 1, { r10d, r10e, n: partidas.length });
banco.listas[0].atualizada_em = new Date(Date.now() - 7 * 60_000).toISOString();
const r10f = await chamar({ origem: "cron" });
confere("sem resposta do processamento em 6 minutos, chama de novo", partidas.length === 2 && r10f.partida === "chamado", { r10f, n: partidas.length });
// duas listas novas chegando juntas: uma partida só
banco.listas.length = 0;
banco.listas.push(naFila("ffffffff-ffff-4fff-8fff-ffffffffffff"));
const juntas = await Promise.all([chamar({ origem: "envio" }, true), chamar({ origem: "cron" }, true)]);
confere("envio e agendamento ao mesmo tempo: uma partida", partidas.length === 3 && juntas.filter((r) => r.partida === "chamado").length === 1, { juntas, n: partidas.length });
// o processamento avisou que começou: nada de nova partida
estado = { listas: { "ffffffff-ffff-4fff-8fff-ffffffffffff": { status: "processando", detalhe: "Em processamento desde 20:22 (rodada 9)." } } };
await chamar({ origem: "cron" });
banco.listas[0].atualizada_em = new Date(Date.now() - 30 * 60_000).toISOString();
await chamar({ origem: "cron" });
confere("lista em processamento não recebe nova partida", partidas.length === 3 && banco.listas[0].status === "processando" && String(banco.listas[0].detalhe).startsWith("Em processamento"), banco.listas[0]);
// token recusado: a lista conta o motivo, sem o token, e a função segue o trabalho dela
banco.listas.length = 0;
estado = null;
banco.listas.push(naFila("12121212-1212-4121-8121-121212121212"));
respostaDaPartida = 401;
const r10g = await chamar({ origem: "envio" });
const det = String(banco.listas[0].detalhe);
confere("token recusado: a lista diz o motivo e não guarda o token", r10g.partida === "recusado" && det.includes("não vale mais") && !det.includes("github_pat") && banco.listas[0].status === "pendente" && r10g.em_dia === true, { r10g, det });
respostaDaPartida = 204;
Deno.env.delete("RADAR_GITHUB_PARTIDA");

console.log(`\n${ok} ok, ${falhas} falhas`);
Deno.exit(falhas ? 1 : 0);
