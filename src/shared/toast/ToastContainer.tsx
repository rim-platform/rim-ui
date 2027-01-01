import { useOwnWindow } from "../ui/ownWindow";
import { Z } from "../ui/zIndex";
import { useActiveWindowId } from "../utils/appWindows";
import { useToastStore } from "./useToastStore";
import { ToastItem } from "./ToastItem";

/** The toasts, in the one RIM window the person used last. */
export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);

  const { id } = useOwnWindow();
  const active = useActiveWindowId();

  if (toasts.length === 0 || id !== active) return null;

  return (
    <div
      className="fixed bottom-24 right-4 flex flex-col-reverse gap-2"
      style={{ zIndex: Z.TOAST }}
    >
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} />
      ))}
    </div>
  );
}
