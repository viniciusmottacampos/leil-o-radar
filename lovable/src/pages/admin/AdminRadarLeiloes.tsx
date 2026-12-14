import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ExternalLink, Loader2, RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

/**
 * Admin do Radar de Leilões: o que está no ar e o envio da lista da Caixa.
 *
 * A lista enviada aqui fica no balde privado "radar-privado" e numa linha de radar_listas.
 * O processamento (comparar com a lista anterior, localizar cada imóvel, montar os dados e o mapa)
 * roda no GitHub Actions do repositório do Radar, que publica o resultado; a função
 * radar-sincronizar copia o resultado para o balde "radar" e troca a versão no ar.
 */

interface Manifesto {
  lista?: { data_geracao?: string; imoveis?: number };
  gerado_em?: string;
  arquivos?: unknown[];
}
interface Config {
  versao_atual: string | null;
  manifesto: Manifesto | null;
  publicado_em: string | null;
  conferido_em: string | null;
  copia_estado: { feitos?: number; total?: number; erro?: string } | null;
}
interface Lista {
  id: string;
  nome_original: string | null;
  bytes: number | null;
  data_geracao: string | null;
  imoveis: number | null;
  enviada_em: string;
  status: "pendente" | "processando" | "publicada" | "recusada" | "erro" | "substituida";
  detalhe: string | null;
  resumo: { novos?: number; removidos?: number; alterados?: number; total?: number } | null;
}
interface RespostaDaSincronia {
  em_dia?: boolean;
  continua?: boolean;
  ocupado?: boolean;
  feitos?: number;
  total?: number;
  erro?: string;
}

// As tabelas do Radar ainda não estão nos tipos gerados do banco.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const banco = supabase as any;

const SITUACAO: Record<Lista["status"], { texto: string; cor: "default" | "secondary" | "destructive" | "outline" }> = {
  pendente: { texto: "Na fila", cor: "secondary" },
  processando: { texto: "Processando", cor: "secondary" },
  publicada: { texto: "No ar", cor: "default" },
  recusada: { texto: "Recusada", cor: "destructive" },
  erro: { texto: "Falhou", cor: "destructive" },
  substituida: { texto: "Substituída", cor: "outline" },
};

const numero = (n: number | null | undefined) => (typeof n === "number" ? n.toLocaleString("pt-BR") : "—");
const dia = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("pt-BR");
};
const diaEHora = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};

/** Confere, pelo começo do arquivo, se é a lista de imóveis que o site da Caixa entrega. */
export function lerCabecalhoDaLista(texto: string): { ok: boolean; dataGeracao: string | null } {
  const ehLista = /Lista de Im.{1,2}veis da Caixa/i.test(texto) && /N.{0,3}\s*do\s+im.{1,2}vel\s*;\s*UF\s*;\s*Cidade/i.test(texto);
  const m = /Data de gera\S{1,6}o:\s*;?\s*(\d{2})\/(\d{2})\/(\d{4})/i.exec(texto);
  return { ok: ehLista, dataGeracao: m ? `${m[3]}-${m[2]}-${m[1]}` : null };
}

export default function AdminRadarLeiloes() {
  const { isAdmin, user } = useAuth();
  const [config, setConfig] = useState<Config | null>(null);
  const [listas, setListas] = useState<Lista[]>([]);
  const [carregou, setCarregou] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [copia, setCopia] = useState<{ feitos: number; total: number } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const campo = useRef<HTMLInputElement>(null);

  const carregar = useCallback(async () => {
    const [c, l] = await Promise.all([
      banco.from("radar_config").select("versao_atual, manifesto, publicado_em, conferido_em, copia_estado").eq("id", true).maybeSingle(),
      banco
        .from("radar_listas")
        .select("id, nome_original, bytes, data_geracao, imoveis, enviada_em, status, detalhe, resumo")
        .order("enviada_em", { ascending: false })
        .limit(12),
    ]);
    if (!c.error) setConfig((c.data as Config | null) ?? null);
    if (!l.error) setListas((l.data as Lista[] | null) ?? []);
    setCarregou(true);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    carregar();
    const relogio = window.setInterval(carregar, 30000);
    return () => window.clearInterval(relogio);
  }, [isAdmin, carregar]);

  const buscarAtualizacao = async () => {
    setBuscando(true);
    try {
      for (let volta = 0; volta < 60; volta++) {
        const { data, error } = await supabase.functions.invoke("radar-sincronizar", { body: { origem: "admin" } });
        if (error) throw error;
        const r = (data ?? {}) as RespostaDaSincronia;
        if (r.erro) throw new Error(r.erro);
        setCopia(typeof r.total === "number" && r.total > 0 ? { feitos: r.feitos ?? 0, total: r.total } : null);
        if (!r.continua) {
          toast.success(r.em_dia ? "Os dados do Radar já estão em dia." : "Dados do Radar atualizados.");
          break;
        }
        // outra cópia já está em andamento (o agendamento, por exemplo): acompanha sem atropelar
        if (r.ocupado) await new Promise((ok) => window.setTimeout(ok, 5000));
      }
    } catch (e) {
      toast.error("Não foi possível buscar a atualização agora.", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBuscando(false);
      setCopia(null);
      carregar();
    }
  };

  const enviar = async (arquivo: File) => {
    if (!user) return;
    if (!/\.csv$/i.test(arquivo.name)) {
      toast.error("Envie o arquivo .csv como veio do site da Caixa.", { description: "Planilha salva em outro formato (xlsx) perde informação dos imóveis." });
      return;
    }
    if (arquivo.size > 30 * 1024 * 1024) {
      toast.error("O arquivo passa de 30 MB. A lista nacional da Caixa tem perto de 8 MB.");
      return;
    }
    setEnviando(true);
    try {
      const texto = new TextDecoder("windows-1252").decode(await arquivo.arrayBuffer());
      const cabecalho = lerCabecalhoDaLista(texto.slice(0, 6000));
      if (!cabecalho.ok) {
        toast.error("Esse arquivo não é a lista de imóveis da Caixa.", { description: "No site da Caixa, baixe a “Lista completa de imóveis” e envie o arquivo sem abrir nem salvar de novo." });
        return;
      }
      const imoveis = texto.split(/\r?\n/).filter((linha) => /^\s*\d{4,20}\s*;/.test(linha)).length;
      if (!imoveis) {
        toast.error("A lista veio sem imóveis. A Caixa às vezes publica o arquivo vazio; tente baixar de novo mais tarde.");
        return;
      }
      const caminho = `listas/${cabecalho.dataGeracao ?? "sem-data"}-${Date.now()}.csv`;
      const subida = await supabase.storage.from("radar-privado").upload(caminho, arquivo, { contentType: "text/csv", upsert: false });
      if (subida.error) throw subida.error;
      const linha = await banco.from("radar_listas").insert({
        arquivo: caminho,
        nome_original: arquivo.name.slice(0, 200),
        bytes: arquivo.size,
        data_geracao: cabecalho.dataGeracao,
        imoveis,
        enviada_por: user.id,
      });
      if (linha.error) throw linha.error;
      toast.success(`Lista recebida: ${numero(imoveis)} imóveis.`, { description: "O processamento começa em até 20 minutos e leva cerca de meia hora." });
      carregar();
    } catch (e) {
      toast.error("A lista não foi enviada.", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setEnviando(false);
      if (campo.current) campo.current.value = "";
    }
  };

  if (!isAdmin) {
    return <p className="text-sm text-muted-foreground">Só administradores acessam o Radar de Leilões aqui.</p>;
  }

  const lista = config?.manifesto?.lista;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Radar de Leilões</h1>
        <p className="text-sm text-muted-foreground">A lista de imóveis da Caixa que o Radar mostra e o envio da lista nova.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">No ar agora</CardTitle>
          <CardDescription>O que as pessoas veem em /radar-leiloes.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!carregou ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : config?.versao_atual ? (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-muted-foreground">Lista da Caixa de</dt>
                <dd className="font-medium">{dia(lista?.data_geracao)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Imóveis</dt>
                <dd className="font-medium tabular-nums">{numero(lista?.imoveis)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Entrou no ar em</dt>
                <dd className="font-medium">{diaEHora(config.publicado_em)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Última conferência</dt>
                <dd className="font-medium">{diaEHora(config.conferido_em)}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">Ainda não há lista no ar. Use o botão abaixo para trazer a que está publicada no repositório do Radar.</p>
          )}
          {config?.copia_estado?.erro && <p className="text-sm text-destructive">Última tentativa: {config.copia_estado.erro}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={buscarAtualizacao} disabled={buscando} variant="outline">
              {buscando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              {buscando ? (copia ? `Copiando ${copia.feitos} de ${copia.total} arquivos` : "Conferindo") : "Buscar atualização agora"}
            </Button>
            <Link to="/radar-leiloes" className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
              Abrir o Radar <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            <Link to="/radar-leiloes-landing-page" className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
              Abrir a apresentação <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
          <p className="text-xs text-muted-foreground">O aplicativo também confere sozinho, a cada 10 minutos, se há lista nova processada.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Enviar a lista da Caixa</CardTitle>
          <CardDescription>
            O arquivo .csv da “Lista completa de imóveis”, como veio do site da Caixa. Entra o que é novo, sai o que saiu e o que continua não se repete.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <input
            ref={campo}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const arquivo = e.target.files?.[0];
              if (arquivo) enviar(arquivo);
            }}
          />
          <Button onClick={() => campo.current?.click()} disabled={enviando}>
            {enviando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            {enviando ? "Enviando" : "Escolher o arquivo"}
          </Button>
          <p className="text-xs text-muted-foreground">
            Depois do envio, o processamento localiza no mapa os imóveis que entraram e monta os dados. Leva de 30 a 60 minutos, e o Radar troca para a lista nova sozinho.
          </p>

          {listas.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Enviada em</th>
                    <th className="py-2 pr-3 font-medium">Lista de</th>
                    <th className="py-2 pr-3 font-medium">Imóveis</th>
                    <th className="py-2 pr-3 font-medium">Situação</th>
                    <th className="py-2 font-medium">O que aconteceu</th>
                  </tr>
                </thead>
                <tbody>
                  {listas.map((l) => (
                    <tr key={l.id} className="border-b last:border-0 align-top">
                      <td className="py-2 pr-3 whitespace-nowrap">{diaEHora(l.enviada_em)}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{dia(l.data_geracao)}</td>
                      <td className="py-2 pr-3 tabular-nums">{numero(l.resumo?.total ?? l.imoveis)}</td>
                      <td className="py-2 pr-3">
                        <Badge variant={SITUACAO[l.status]?.cor ?? "outline"}>{SITUACAO[l.status]?.texto ?? l.status}</Badge>
                      </td>
                      <td className="py-2 text-muted-foreground">
                        {l.resumo && (l.resumo.novos != null || l.resumo.removidos != null)
                          ? `${numero(l.resumo.novos)} entraram, ${numero(l.resumo.removidos)} saíram, ${numero(l.resumo.alterados)} mudaram. `
                          : ""}
                        {l.detalhe ?? ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
