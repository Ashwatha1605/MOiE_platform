import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Flag, Info, Trophy, X } from "lucide-react";

const ToastCtx = createContext({ push: () => {} });

const ICONS = {
  success: CheckCircle2,
  unlock: Trophy,
  info: Info,
  error: AlertTriangle,
  mission: Flag,
};

const TITLES = {
  success: "Done",
  unlock: "Achievement unlocked",
  info: "Heads up",
  error: "Something went wrong",
  mission: "Mission update",
};

/**
 * App-wide toast host.
 *   const toast = useToast();
 *   toast.push({ kind: "unlock", title: "Locked In", body: "Hold a 7-day streak." });
 */
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id) => {
    setItems((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 260);
  }, []);

  const push = useCallback(
    ({ kind = "success", title, body, ttl = 5200 }) => {
      const id = ++idRef.current;
      setItems((prev) => [...prev.slice(-3), { id, kind, title: title || TITLES[kind], body }]);
      if (ttl > 0) setTimeout(() => dismiss(id), ttl);
      return id;
    },
    [dismiss]
  );

  const value = useMemo(() => ({ push, dismiss }), [push, dismiss]);

  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="toast-host" role="region" aria-label="Notifications" aria-live="polite">
        {items.map((t) => {
          const Icon = ICONS[t.kind] || CheckCircle2;
          return (
            <div key={t.id} className={`toast ${t.leaving ? "is-leaving" : ""}`} data-kind={t.kind}>
              <span className="t-icon">
                <Icon size={16} />
              </span>
              <div className="grow">
                <div className="t-title">{t.title}</div>
                {t.body && <div className="t-body">{t.body}</div>}
              </div>
              <button type="button" className="btn btn-ghost btn-icon btn-xs" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
                <X size={13} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}
