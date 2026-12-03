'use client';

import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react';

interface ConfirmState {
  title: string;
  body: string;
  danger?: boolean;
}

const ConfirmContext = createContext<(opts: ConfirmState) => Promise<boolean>>(() =>
  Promise.resolve(false),
);

/** 声明式确认框：`if (await confirm({ title, body })) ...`，替代原生 confirm() */
export function useConfirm() {
  return useContext(ConfirmContext);
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ConfirmState | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const confirm = useCallback((opts: ConfirmState) => {
    setState(opts);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const settle = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setState(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <div className="modal-backdrop" onClick={() => settle(false)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={state.title}
            onClick={(e) => e.stopPropagation()}
          >
            <h3>{state.title}</h3>
            <div className="modal-body">{state.body}</div>
            <div className="modal-footer">
              <button className="secondary" onClick={() => settle(false)}>取消</button>
              <button className={state.danger ? 'danger' : ''} onClick={() => settle(true)}>
                确定
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
