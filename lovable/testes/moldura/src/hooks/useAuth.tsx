// eslint-disable-next-line @typescript-eslint/no-explicit-any
const eu = (window as any).__eu as { id: string; admin: boolean } | null;
export const useAuth = () => ({ user: eu ? { id: eu.id } : null, loading: false, authDataLoaded: true, isAdmin: !!eu?.admin });
