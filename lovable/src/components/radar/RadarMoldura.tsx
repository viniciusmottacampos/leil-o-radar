import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { BottomNav } from "@/components/layout/BottomNav";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

/**
 * Radar de Leilões dentro do aplicativo.
 *
 * A página do Radar (public/radar/index.html, gerada no repositório leil-o-radar) roda numa
 * moldura do mesmo endereço, entre o cabeçalho e a barra de baixo. Ela recebe por
 * window.__RADAR_HOSPEDE__ o cliente do Supabase (com a sessão de quem está logado), quem é a
 * pessoa e de onde ler os dados e o mapa (balde "radar", pasta da versão no ar).
 * As duas vistas são duas rotas: a apresentação e o sistema.
 */

export type VistaDoRadar = "inicio" | "radar";

const ROTAS: Record<VistaDoRadar, string> = {
  radar: "/radar-leiloes",
  inicio: "/radar-leiloes-landing-page",
};
const PAGINA = "/radar/index.html";
const BALDE = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/radar/`;

interface NoAr {
  versao: string | null;
  gz: string[];
  /** pastas dos dados e do mapa dentro do balde, como a radar-sincronizar gravou */
  data: string;
  mapa: string;
}

interface ManifestoNoAr {
  gz?: unknown;
  pastas?: { data?: unknown; mapa?: unknown } | null;
}

const PASTA_OK = /^[A-Za-z0-9._/-]{3,120}\/$/;

// As tabelas do Radar ainda não estão nos tipos gerados do banco.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const banco = supabase as any;

export function RadarMoldura({ vista }: { vista: VistaDoRadar }) {
  const { user, isAdmin, loading, authDataLoaded } = useAuth();
  const navigate = useNavigate();
  const [noAr, setNoAr] = useState<NoAr | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [montada, setMontada] = useState("");
  const [alturaDaBarra, setAlturaDaBarra] = useState(72);
  const barra = useRef<HTMLDivElement>(null);
  const hashInicial = useRef(typeof window !== "undefined" ? window.location.hash : "");

  const esperandoLogin = loading || (!!user && !authDataLoaded);
  const userId = user?.id ?? null;

  // qual versão dos dados está no ar
  useEffect(() => {
    let vivo = true;
    banco
      .from("radar_config")
      .select("versao_atual, manifesto")
      .eq("id", true)
      .maybeSingle()
      .then(({ data, error }: { data: { versao_atual: string | null; manifesto: ManifestoNoAr | null } | null; error: unknown }) => {
        if (!vivo) return;
        if (error) {
          setFalhou(true);
          return;
        }
        const gz = Array.isArray(data?.manifesto?.gz) ? (data?.manifesto?.gz as unknown[]).filter((x): x is string => typeof x === "string") : [];
        const pastas = data?.manifesto?.pastas;
        const pastaData = typeof pastas?.data === "string" && PASTA_OK.test(pastas.data) ? pastas.data : "";
        const pastaMapa = typeof pastas?.mapa === "string" && PASTA_OK.test(pastas.mapa) ? pastas.mapa : "";
        // sem as pastas não há o que mostrar: vale como "ainda sem dados"
        setNoAr({ versao: pastaData && pastaMapa ? (data?.versao_atual ?? null) : null, gz, data: pastaData, mapa: pastaMapa });
      });
    return () => {
      vivo = false;
    };
  }, []);

  // a barra de baixo é fixa: a moldura termina onde ela começa
  useEffect(() => {
    const nav = barra.current?.querySelector("nav");
    if (!nav) return;
    const medir = () => setAlturaDaBarra(Math.round(nav.getBoundingClientRect().height) || 72);
    medir();
    const olho = new ResizeObserver(medir);
    olho.observe(nav);
    return () => olho.disconnect();
  }, []);

  // muda quando muda quem está logado, a vista ou a versão dos dados: a moldura recarrega
  const chave = useMemo(
    () => (esperandoLogin || !noAr?.versao ? "" : `${vista}|${userId ?? "visitante"}|${isAdmin ? "admin" : "comum"}|${noAr.versao}`),
    [esperandoLogin, noAr, vista, userId, isAdmin],
  );

  // o que a página do Radar encontra ao abrir (precisa existir antes de a moldura ser criada)
  useEffect(() => {
    if (!chave || !noAr?.versao) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__RADAR_HOSPEDE__ = {
      versao: 1,
      vista,
      supabase,
      usuario: userId ? { id: userId, admin: isAdmin } : null,
      dados: { data: BALDE + noAr.data, mapa: BALDE + noAr.mapa, fotos: `${BALDE}fotos/`, gz: noAr.gz },
      navegar: (para: VistaDoRadar, hash: string) => {
        navigate(ROTAS[para] + (para === "radar" && /^#[\w-]+$/.test(hash || "") ? hash : ""));
      },
    };
    setMontada(chave);
    return () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (window as any).__RADAR_HOSPEDE__;
    };
  }, [chave, noAr, vista, userId, isAdmin, navigate]);

  // o endereço do aplicativo acompanha o que está aberto no Radar (ficha, Meus imóveis), para o link poder ser copiado
  const aoCarregar = (e: React.SyntheticEvent<HTMLIFrameElement>) => {
    const janela = e.currentTarget.contentWindow;
    if (!janela) return;
    const espelhar = () => {
      try {
        const hash = vista === "radar" ? janela.location.hash : "";
        window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search + hash);
      } catch {
        /* a moldura saiu do ar: fica o endereço que estava */
      }
    };
    try {
      janela.addEventListener("hashchange", espelhar);
      espelhar();
    } catch {
      /* idem */
    }
  };

  const semDados = !!noAr && !noAr.versao;
  const pronta = !!chave && montada === chave;

  return (
    <div className="fixed inset-0 flex flex-col bg-background text-foreground">
      <Header />
      <main className="relative min-h-0 flex-1" style={{ marginBottom: alturaDaBarra }}>
        {pronta ? (
          <iframe
            key={chave}
            title="Radar de Leilões"
            src={PAGINA + (vista === "radar" ? hashInicial.current : "")}
            onLoad={aoCarregar}
            allow="clipboard-write; fullscreen; geolocation"
            className="absolute inset-0 h-full w-full border-0 bg-black"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            {falhou ? (
              <>
                <p className="text-sm font-semibold">O Radar de Leilões não carregou.</p>
                <p className="max-w-sm text-sm text-muted-foreground">Confira a internet e recarregue a página.</p>
              </>
            ) : semDados ? (
              <>
                <p className="text-sm font-semibold">A lista de imóveis ainda está sendo preparada.</p>
                <p className="max-w-sm text-sm text-muted-foreground">Volte em alguns minutos.</p>
                {isAdmin && (
                  <Link to="/admin/radar-leiloes" className="text-sm font-medium text-primary underline underline-offset-4">
                    Ver a situação no Admin
                  </Link>
                )}
              </>
            ) : (
              <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Carregando" />
            )}
          </div>
        )}
      </main>
      <div ref={barra}>
        <BottomNav />
      </div>
    </div>
  );
}
