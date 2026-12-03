import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";

type Tone = "good" | "critical" | "accent";
interface Item {
  id: number;
  title: string;
  message?: string | undefined;
  tone: Tone;
}

const Ctx = createContext<(title: string, opts?: { message?: string; tone?: Tone }) => void>(() => {});
const marks: Record<Tone, string> = { good: "bg-good", critical: "bg-critical", accent: "bg-accent" };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const push = useCallback((title: string, opts?: { message?: string; tone?: Tone }) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs, { id, title, message: opts?.message, tone: opts?.tone ?? "good" }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div aria-live="polite" className="fixed bottom-6 right-6 flex flex-col gap-2 z-50">
        <AnimatePresence>
          {items.map((i) => (
            <motion.div
              key={i.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
              className="flex gap-3 items-start w-[360px] px-4 py-3.5 bg-surface border border-border rounded-lg shadow-float"
            >
              <span className={`size-2 rounded-full mt-1.5 shrink-0 ${marks[i.tone]}`} aria-hidden />
              <div>
                <div className="font-semibold">{i.title}</div>
                {i.message && <div className="text-label font-normal text-text-muted">{i.message}</div>}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
