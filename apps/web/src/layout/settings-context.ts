import { createContext, useContext } from "react";

/** Dentro de Configurações o título de cada aba vira um subtítulo (um só h1 na tela). */
export const InSettings = createContext(false);
export const useInSettings = () => useContext(InSettings);
