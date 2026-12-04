"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  acceptEvent,
  changeTab,
  createVerifiedRunState,
  rejectRun,
  sealRun,
  type FieldBookTab,
  type SealVerification,
  type VerifiedRunState,
} from "./reducer";

interface VerifiedRunContextValue {
  readonly state: VerifiedRunState;
  readonly accept: (event: unknown) => Promise<void>;
  readonly seal: (verification: SealVerification) => void;
  readonly reject: (reason: string) => void;
  readonly openTab: (tab: FieldBookTab) => void;
}

const VerifiedRunContext = createContext<VerifiedRunContextValue | null>(null);

export function VerifiedRunProvider({
  runId,
  cueMapVersion,
  children,
}: Readonly<{ runId: string; cueMapVersion: number; children: ReactNode }>) {
  const [state, setState] = useState(() => createVerifiedRunState({ runId, cueMapVersion }));
  const stateRef = useRef(state);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  stateRef.current = state;
  const accept = useCallback((event: unknown) => {
    const operation = queueRef.current.then(async () => {
      const next = await acceptEvent(stateRef.current, event);
      stateRef.current = next;
      setState(next);
    });
    queueRef.current = operation.catch(() => undefined);
    return operation;
  }, []);
  const seal = useCallback((verification: SealVerification) => {
    setState((current) => sealRun(current, verification));
  }, []);
  const reject = useCallback((reason: string) => {
    setState((current) => rejectRun(current, reason));
  }, []);
  const openTab = useCallback((tab: FieldBookTab) => {
    setState((current) => changeTab(current, tab));
  }, []);
  const value = useMemo(() => ({ state, accept, seal, reject, openTab }), [state, accept, seal, reject, openTab]);
  return <VerifiedRunContext.Provider value={value}>{children}</VerifiedRunContext.Provider>;
}

export function useVerifiedRun(): VerifiedRunContextValue {
  const value = useContext(VerifiedRunContext);
  if (!value) {
    throw new Error("useVerifiedRun must be used within VerifiedRunProvider");
  }
  return value;
}
