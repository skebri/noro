// Per-request storefront config (multi-tenant). Each LP/market supplies values
// that override the try.noro defaults (constants.ts), provided via React Context
// so SSR stays request-safe (no module-level mutation).
import { createContext, useContext, type ReactNode } from 'react';
import * as C from './constants';

export type SfConfig = Record<string, any>;

// Defaults = the original try.noro constants. An LP that overrides nothing
// renders identically to try.noro.
export const DEFAULTS: SfConfig = { ...C };

const ConfigContext = createContext<SfConfig>(DEFAULTS);

export function ConfigProvider({ value, children }: { value?: SfConfig; children: ReactNode }) {
  return <ConfigContext.Provider value={{ ...DEFAULTS, ...(value || {}) }}>{children}</ConfigContext.Provider>;
}

export function useConfig(): SfConfig {
  return useContext(ConfigContext);
}
