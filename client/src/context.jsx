import { createContext, useContext } from 'react';
export const AuthCtx = createContext({ user: null, setUser: () => {} });
export const useAuth = () => useContext(AuthCtx);
export const ConcursoCtx = createContext(null);
/** { cid, api, info: {concurso, settings, ai, disciplines}, reloadInfo } */
export const useConcurso = () => useContext(ConcursoCtx);
