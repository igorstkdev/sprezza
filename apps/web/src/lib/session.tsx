import { createContext, useContext, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Capability, PublicUser } from "@sprezza/shared";
import { api, ApiError } from "./api";

interface Session {
  user: PublicUser;
  capabilities: Capability[];
}

interface SessionState {
  session: Session | null;
  loading: boolean;
  refresh: () => Promise<void>;
  can: (c: Capability) => boolean;
}

const Ctx = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["session"],
    queryFn: async () => {
      try {
        return await api<Session>("GET", "/api/auth/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    retry: false,
  });
  const session = q.data ?? null;
  const value: SessionState = {
    session,
    loading: q.isLoading,
    refresh: async () => {
      await qc.invalidateQueries({ queryKey: ["session"] });
    },
    // Só esconde ações; quem decide é o servidor (NUC-01).
    can: (c) => session?.capabilities.includes(c) ?? false,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession fora do SessionProvider");
  return v;
}
