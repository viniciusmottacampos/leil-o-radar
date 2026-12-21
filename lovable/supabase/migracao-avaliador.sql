-- Radar de Leilões: estudo de mercado por imóvel (função radar-avaliador)
-- Só acrescenta: uma tabela nova e uma coluna em radar_config. Não altera o que já existe.

-- ---------------------------------------------------------------------------
-- 1. Um estudo de mercado de um imóvel. A função radar-avaliador cria e conclui (com a chave de
--    serviço); pelo aplicativo ninguém grava. O estudo vale para todos que usam o Radar.
--      entrada       o imóvel como estava na lista publicada quando o estudo foi pedido
--      venda, aluguel, bairro, mercado, investimento
--                    a parte de cada agente: { "st": "rodando" | "ok" | "erro" | "pulado", "ini", "em", "tent",
--                    "dados": { ... }, "nota": 0 a 100, "fontes": [ { "t", "url" } ], "uso": { ... }, "erro" }
--      resultado     nota composta, grau, contas cruzadas e avisos
--      uso           consumo somado (tokens e buscas), para acompanhar o custo
--      fase          1: os quatro levantamentos; 2: a leitura final; 3: terminado
create table if not exists public.radar_estudos (
  id uuid primary key default gen_random_uuid(),
  imovel_id text not null check (imovel_id ~ '^[0-9]{4,20}$'),
  pedido_por uuid references auth.users (id) on delete set null,
  status text not null default 'rodando' check (status in ('rodando', 'pronto', 'parcial', 'erro')),
  fase smallint not null default 1 check (fase between 1 and 3),
  rodadas smallint not null default 1,
  entrada jsonb not null check (pg_column_size(entrada) < 20000),
  versao_lista text,
  venda jsonb check (pg_column_size(venda) < 200000),
  aluguel jsonb check (pg_column_size(aluguel) < 200000),
  bairro jsonb check (pg_column_size(bairro) < 200000),
  mercado jsonb check (pg_column_size(mercado) < 200000),
  investimento jsonb check (pg_column_size(investimento) < 200000),
  resultado jsonb,
  uso jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  terminado_em timestamptz
);
create index if not exists radar_estudos_imovel on public.radar_estudos (imovel_id, criado_em desc);
create index if not exists radar_estudos_pessoa on public.radar_estudos (pedido_por, criado_em desc);
create index if not exists radar_estudos_dia on public.radar_estudos (criado_em desc);
-- só um estudo em andamento por imóvel: dois pedidos ao mesmo tempo caem no mesmo estudo
create unique index if not exists radar_estudos_um_por_vez on public.radar_estudos (imovel_id) where status = 'rodando';

alter table public.radar_estudos enable row level security;
grant select on public.radar_estudos to authenticated;
grant all on public.radar_estudos to service_role;

-- Lê quem tem a conta aprovada no aplicativo (a mesma regra da leitura da matrícula por IA).
create policy "radar_estudos: contas aprovadas leem" on public.radar_estudos
  for select to authenticated
  using (
    (select public.has_role((select auth.uid()), 'admin'::public.app_role))
    or (select public.has_role((select auth.uid()), 'gerente'::public.app_role))
    or (select public.has_role((select auth.uid()), 'user'::public.app_role))
  );

-- ---------------------------------------------------------------------------
-- 2. Configuração do avaliador, na linha única de radar_config (que todos leem; não guarda segredo).
--    Tudo é opcional; vazio vale o padrão da função:
--      { "ativo": true, "quem": "admin" | "aprovados", "por_dia": 3, "por_dia_admin": 20, "por_dia_geral": 40,
--        "validade_dias": 30, "modelo": "anthropic/claude-fable-5-1", "esforco": "low" | "medium" | "high",
--        "buscas": { "venda": 4, "aluguel": 3, "bairro": 3, "mercado": 3 }, "cache": true, "prazo_s": 118 }
alter table public.radar_config add column if not exists avaliador jsonb not null default '{}'::jsonb;
