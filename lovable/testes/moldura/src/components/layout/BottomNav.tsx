// parecido com a barra de baixo do aplicativo: presa ao fundo da tela, 72 px
export const BottomNav = () => <nav id="barra-app" className="fixed bottom-0 left-0 right-0 z-50 flex h-[72px] items-center justify-around border-t border-border bg-card text-xs">{["Início", "Carteira", "Hub", "Perfil"].map((t) => <span key={t}>{t}</span>)}</nav>;
