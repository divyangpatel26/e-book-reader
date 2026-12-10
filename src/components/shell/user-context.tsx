"use client";
import { createContext, useContext } from "react";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  role?: string;
}

const Ctx = createContext<CurrentUser | null>(null);

export function UserProvider({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  return <Ctx.Provider value={user}>{children}</Ctx.Provider>;
}

export function useUser() {
  const u = useContext(Ctx);
  if (!u) throw new Error("useUser must be used inside UserProvider");
  return u;
}
