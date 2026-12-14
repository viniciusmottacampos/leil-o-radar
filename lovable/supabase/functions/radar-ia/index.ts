import type {} from "../_shared/ai-gateway/models.d.ts";
import { streamMessage, GatewayError } from "npm:@lovable.dev/ai-gateway";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3.23.8";

/**
 * Radar de Leilões: leitura de documento por IA (a análise da matrícula do imóvel).
 *
 * A página do Radar monta a pergunta (texto e, se o PDF é escaneado, as páginas em imagem, que ela
 * sobe antes para radar-privado/ia/<pessoa>/<pedido>/). Esta função confere quem pede, registra o
 * pedido em radar_ia_pedidos, chama o modelo em segundo plano e grava a resposta (um objeto JSON).
 * A página acompanha o pedido pela tabela. O texto e as imagens não ficam guardados.
 */

const MODELO = "anthropic/claude-fable-5-1" as const;
const BALDE = "radar-privado";
const POR_DIA = 40; // pedidos por pessoa em 24 horas (uma matrícula longa usa até 7)
const SISTEMA =
  "Você recebe um pedido de leitura de documento de um imóvel brasileiro e devolve um único objeto JSON, exatamente no formato que o pedido descreve. " +
  "Não escreva nada antes nem depois do JSON e não use cercas de código.";

const Corpo = z.union([
  z.object({ cancelar: z.string().uuid() }),
  z.object({
    pedido: z.string().uuid(),
    texto: z.string().min(1).max(400_000),
    imagens: z.array(z.string().max(200)).max(24).default([]),
    nivel: z.enum(["quick", "default", "complex"]).default("default"),
  }),
]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function base64(bytes: Uint8Array) {
  let binario = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}

function extrairJson(texto: string): unknown {
  let t = texto.trim();
  const cerca = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t);
  if (cerca) t = cerca[1];
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("invalid_json");
  try {
    return JSON.parse(t.slice(a, b + 1));
  } catch {
    throw new Error("invalid_json");
  }
}

function codigoDoErro(e: unknown) {
  if (e instanceof GatewayError) {
    if (e.code === "payment_required" || e.httpStatus === 402 || e.httpStatus === 429) return "rate_limited";
    if (e.httpStatus === 413) return "prompt_too_large";
    return "empty_completion";
  }
  if (e instanceof Error && ["invalid_json", "image_rejected", "empty_completion"].includes(e.message)) return e.message;
  return "empty_completion";
}

async function ler(admin: SupabaseClient, texto: string, imagens: string[], nivel: "quick" | "default" | "complex") {
  const content: unknown[] = [];
  for (const caminho of imagens) {
    const { data, error } = await admin.storage.from(BALDE).download(caminho);
    if (error || !data) throw new Error("image_rejected");
    const bytes = new Uint8Array(await data.arrayBuffer());
    const tipo = /\.png$/i.test(caminho) ? "image/png" : /\.webp$/i.test(caminho) ? "image/webp" : "image/jpeg";
    content.push({ type: "image", source: { type: "base64", media_type: tipo, data: base64(bytes) } });
  }
  content.push({ type: "text", text: texto });
  const stream = await streamMessage({
    model: MODELO,
    max_tokens: 48000,
    system: SISTEMA,
    thinking: { type: "adaptive" },
    output_config: { effort: nivel === "complex" ? "high" : nivel === "quick" ? "low" : "medium" },
    // deno-lint-ignore no-explicit-any
    messages: [{ role: "user", content: content as any }],
  });
  let saida = "";
  for await (const ev of stream) {
    // deno-lint-ignore no-explicit-any
    const e = ev as any;
    if (e.type === "content_block_delta" && e.delta?.type === "text_delta") saida += e.delta.text;
  }
  if (!saida.trim()) throw new Error("empty_completion");
  return extrairJson(saida);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = Deno.env.get("SUPABASE_URL")!;
  const auth = req.headers.get("Authorization") ?? "";
  const daPessoa = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await daPessoa.auth.getUser();
  if (!u?.user) return json({ error: "Não autenticado" }, 401);
  const pessoa = u.user.id;

  const lido = Corpo.safeParse(await req.json().catch(() => ({})));
  if (!lido.success) return json({ error: "Pedido fora do formato" }, 400);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // só quem tem a conta aprovada no aplicativo (cadastro pendente não usa a IA)
  const papeis = await Promise.all(["admin", "gerente", "user"].map((papel) => admin.rpc("has_role", { _user_id: pessoa, _role: papel })));
  if (!papeis.some((p) => p.data === true)) return json({ error: "Conta ainda não aprovada" }, 403);

  if ("cancelar" in lido.data) {
    await admin.from("radar_ia_pedidos").update({ status: "cancelado", terminado_em: new Date().toISOString() })
      .eq("id", lido.data.cancelar).eq("user_id", pessoa).eq("status", "lendo");
    return json({ ok: true });
  }

  const { pedido, texto, imagens, nivel } = lido.data;
  const pasta = `ia/${pessoa}/${pedido}/`;
  if (imagens.some((c) => !c.startsWith(pasta) || c.includes(".."))) return json({ error: "Imagem fora da pasta do pedido" }, 400);

  // respostas antigas da pessoa saem da tabela; pedido parado há muito tempo é dado como perdido
  const haDuasHoras = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  await admin.from("radar_ia_pedidos").update({ resposta: null }).eq("user_id", pessoa).lt("criado_em", haDuasHoras).not("resposta", "is", null);
  await admin.from("radar_ia_pedidos").update({ status: "erro", erro: "empty_completion" }).eq("user_id", pessoa).eq("status", "lendo")
    .lt("criado_em", new Date(Date.now() - 20 * 60 * 1000).toISOString());

  const ontem = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await admin.from("radar_ia_pedidos").select("id", { count: "exact", head: true }).eq("user_id", pessoa).gte("criado_em", ontem);
  if ((count ?? 0) >= POR_DIA) return json({ erro: "rate_limited" }, 429);

  const criado = await admin.from("radar_ia_pedidos").insert({ id: pedido, user_id: pessoa, nivel, status: "lendo", imagens: imagens.length, caracteres: texto.length });
  if (criado.error) return json({ error: "Pedido repetido ou inválido" }, 409);

  const trabalho = (async () => {
    let patch: Record<string, unknown>;
    try {
      const resposta = await ler(admin, texto, imagens, nivel);
      patch = { status: "pronto", resposta, erro: null };
    } catch (e) {
      console.error("radar-ia erro", e instanceof Error ? e.message : e);
      patch = { status: "erro", erro: codigoDoErro(e) };
    }
    // se a pessoa cancelou no meio, a resposta é descartada
    await admin.from("radar_ia_pedidos").update({ ...patch, terminado_em: new Date().toISOString() }).eq("id", pedido).eq("status", "lendo");
    if (imagens.length) await admin.storage.from(BALDE).remove(imagens);
  })();
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(trabalho);
  else await trabalho;

  return json({ id: pedido }, 202);
});
