import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

/**
 * Radar de Leilões: a próxima lista da Caixa esperando processamento.
 *
 * O processamento roda no GitHub Actions do repositório do Radar, que pergunta aqui de tempos em
 * tempos se chegou lista nova. A resposta traz um endereço temporário para baixar o arquivo.
 * A lista da Caixa é sempre o retrato inteiro do dia: havendo mais de uma esperando, vale a mais
 * nova, e as outras vão em "outras" para o processamento dar baixa nelas.
 * É pública e só lê: não muda a situação de nenhuma lista (quem muda é a radar-sincronizar, pelo
 * relato que o processamento publica). O arquivo é a lista de imóveis que a própria Caixa publica.
 */

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data, error } = await admin
    .from("radar_listas")
    .select("id, arquivo, nome_original, data_geracao, imoveis, enviada_em")
    .eq("status", "pendente")
    .order("data_geracao", { ascending: false, nullsFirst: false })
    .order("enviada_em", { ascending: false })
    .limit(20);
  if (error) return json({ erro: "A fila não respondeu." }, 500);
  const lista = data?.[0];
  if (!lista) return json({});
  const assinado = await admin.storage.from("radar-privado").createSignedUrl(lista.arquivo, 3 * 60 * 60);
  if (assinado.error || !assinado.data?.signedUrl) return json({ erro: "O arquivo da lista não foi encontrado." }, 500);
  return json({
    id: lista.id,
    url: assinado.data.signedUrl,
    nome: lista.nome_original,
    data_geracao: lista.data_geracao,
    imoveis: lista.imoveis,
    enviada_em: lista.enviada_em,
    outras: (data ?? []).slice(1).map((l) => l.id),
  });
});
