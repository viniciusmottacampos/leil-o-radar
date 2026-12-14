-- Radar de Leilões dentro do MCF Capital App
-- Tabelas, baldes e políticas. Só acrescenta: não altera nada que já existe.
-- Quem é administrador vem de public.has_role(auth.uid(), 'admin').

-- ---------------------------------------------------------------------------
-- 1. O que cada pessoa guarda de cada imóvel (Meus imóveis: etapa, teto, dívidas,
--    lista de conferência, notas, análise da matrícula). Uma linha por pessoa e imóvel.
--    "dados" é o mesmo objeto que a página do Radar monta; ela junta e grava inteiro.
create table if not exists public.radar_meus_imoveis (
  user_id uuid not null references auth.users (id) on delete cascade,
  imovel_id text not null check (imovel_id ~ '^[0-9]{4,20}$'),
  dados jsonb not null default '{}'::jsonb check (pg_column_size(dados) < 400000),
  atualizado_em timestamptz not null default now(),
  primary key (user_id, imovel_id)
);
alter table public.radar_meus_imoveis enable row level security;

create policy "radar_meus_imoveis: a pessoa le os seus" on public.radar_meus_imoveis
  for select to authenticated using (auth.uid() = user_id);
create policy "radar_meus_imoveis: a pessoa cria os seus" on public.radar_meus_imoveis
  for insert to authenticated with check (auth.uid() = user_id);
create policy "radar_meus_imoveis: a pessoa altera os seus" on public.radar_meus_imoveis
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "radar_meus_imoveis: a pessoa apaga os seus" on public.radar_meus_imoveis
  for delete to authenticated using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 2. O que vale para todos, por imóvel. Três coleções:
--      fotos   { "itens": [ { "id": "<arquivo em radar/fotos/>", "em": <ms> } ], "em": <ms> }
--      locais  { "la": <latitude>, "lo": <longitude>, "em": <ms> }      posição conferida
--      mercado { "em": <ms>, "busca": "...", "obs": "...",
--                "itens": [ { "p": preço, "a": área m², "q": quartos, "onde": "...", "fonte": "...", "url": "https://..." } ] }
--    Todos leem. Só administrador grava pelo aplicativo; funções com a chave de serviço
--    (agentes que buscam fotos ou preços) gravam direto.
create table if not exists public.radar_imovel_dados (
  colecao text not null check (colecao in ('fotos', 'locais', 'mercado')),
  imovel_id text not null check (imovel_id ~ '^[0-9]{4,20}$'),
  dados jsonb not null default '{}'::jsonb check (pg_column_size(dados) < 400000),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references auth.users (id) on delete set null,
  primary key (colecao, imovel_id)
);
alter table public.radar_imovel_dados enable row level security;

create policy "radar_imovel_dados: todos leem" on public.radar_imovel_dados
  for select to anon, authenticated using (true);
create policy "radar_imovel_dados: admin cria" on public.radar_imovel_dados
  for insert to authenticated with check (public.has_role(auth.uid(), 'admin'::public.app_role));
create policy "radar_imovel_dados: admin altera" on public.radar_imovel_dados
  for update to authenticated using (public.has_role(auth.uid(), 'admin'::public.app_role))
  with check (public.has_role(auth.uid(), 'admin'::public.app_role));
create policy "radar_imovel_dados: admin apaga" on public.radar_imovel_dados
  for delete to authenticated using (public.has_role(auth.uid(), 'admin'::public.app_role));

-- ---------------------------------------------------------------------------
-- 3. Pedidos de leitura por IA (análise da matrícula). A função radar-ia cria e conclui;
--    a pessoa só acompanha os seus. O texto enviado não fica guardado.
create table if not exists public.radar_ia_pedidos (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  nivel text not null default 'default',
  status text not null default 'lendo' check (status in ('lendo', 'pronto', 'erro', 'cancelado')),
  resposta jsonb,
  erro text,
  imagens integer not null default 0,
  caracteres integer not null default 0,
  criado_em timestamptz not null default now(),
  terminado_em timestamptz
);
create index if not exists radar_ia_pedidos_pessoa on public.radar_ia_pedidos (user_id, criado_em desc);
alter table public.radar_ia_pedidos enable row level security;

create policy "radar_ia_pedidos: a pessoa acompanha os seus" on public.radar_ia_pedidos
  for select to authenticated using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 4. Qual versão dos dados está no ar e de onde ela vem. Linha única.
--    A função radar-sincronizar lê o manifesto publicado no repositório do Radar,
--    copia os arquivos para o balde "radar" e troca versao_atual. Guarda também o manifesto
--    anterior: os dados e o mapa da versão anterior ficam no balde até a troca seguinte.
create table if not exists public.radar_config (
  id boolean primary key default true check (id),
  repositorio text not null default 'viniciusmottacampos/leil-o-radar',
  ramo text not null default 'publicado',
  ramo_estado text not null default 'estado',
  versao_atual text,
  versao_anterior text,
  manifesto jsonb,
  manifesto_anterior jsonb,
  publicado_em timestamptz,
  copia_estado jsonb,
  conferido_em timestamptz
);
insert into public.radar_config (id) values (true) on conflict (id) do nothing;
alter table public.radar_config enable row level security;

create policy "radar_config: todos leem" on public.radar_config
  for select to anon, authenticated using (true);

-- ---------------------------------------------------------------------------
-- 5. Listas da Caixa enviadas pelo Admin (o arquivo fica em radar-privado/listas/).
create table if not exists public.radar_listas (
  id uuid primary key default gen_random_uuid(),
  arquivo text not null check (arquivo ~ '^listas/[A-Za-z0-9._-]{5,80}$'),
  nome_original text,
  bytes bigint,
  data_geracao date,
  imoveis integer,
  enviada_por uuid references auth.users (id) on delete set null,
  enviada_em timestamptz not null default now(),
  status text not null default 'pendente'
    check (status in ('pendente', 'processando', 'publicada', 'recusada', 'erro', 'substituida')),
  detalhe text,
  resumo jsonb,
  versao text,
  atualizada_em timestamptz not null default now()
);
create index if not exists radar_listas_fila on public.radar_listas (status, enviada_em);
alter table public.radar_listas enable row level security;

create policy "radar_listas: admin le" on public.radar_listas
  for select to authenticated using (public.has_role(auth.uid(), 'admin'::public.app_role));
create policy "radar_listas: admin envia" on public.radar_listas
  for insert to authenticated
  with check (public.has_role(auth.uid(), 'admin'::public.app_role) and enviada_por = auth.uid() and status = 'pendente');

-- ---------------------------------------------------------------------------
-- 6. Baldes de arquivos
--    radar          (público): pub/<versão>/data/ (dados no ar), mapa/<recorte>/ (pacotes do mapa) e fotos/ (fotos dos imóveis)
--    radar-privado  (fechado): listas/ (arquivos da Caixa enviados) e ia/<pessoa>/<pedido>/ (páginas da matrícula a caminho da IA)
insert into storage.buckets (id, name, public, file_size_limit)
values ('radar', 'radar', true, 20971520), ('radar-privado', 'radar-privado', false, 31457280)
on conflict (id) do nothing;

create policy "radar: admin sobe fotos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'radar' and (storage.foldername(name))[1] = 'fotos' and public.has_role(auth.uid(), 'admin'::public.app_role));
create policy "radar: admin apaga fotos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'radar' and (storage.foldername(name))[1] = 'fotos' and public.has_role(auth.uid(), 'admin'::public.app_role));

create policy "radar-privado: admin envia listas" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'radar-privado' and (storage.foldername(name))[1] = 'listas' and public.has_role(auth.uid(), 'admin'::public.app_role));
create policy "radar-privado: admin le listas" on storage.objects
  for select to authenticated
  using (bucket_id = 'radar-privado' and (storage.foldername(name))[1] = 'listas' and public.has_role(auth.uid(), 'admin'::public.app_role));
create policy "radar-privado: a pessoa envia paginas para a IA" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'radar-privado' and (storage.foldername(name))[1] = 'ia' and (storage.foldername(name))[2] = auth.uid()::text);
create policy "radar-privado: a pessoa le as proprias paginas" on storage.objects
  for select to authenticated
  using (bucket_id = 'radar-privado' and (storage.foldername(name))[1] = 'ia' and (storage.foldername(name))[2] = auth.uid()::text);
