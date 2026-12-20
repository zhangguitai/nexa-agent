import { useToastStore } from "../store/useToastStore";
import { Icon } from "./Icon";

export function ToastRegion() {
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);

  return (
    <div className="toast-region" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={"toast visible " + toast.tone}>
          <span className="toast-icon">
            <Icon
              name={
                toast.tone === "success"
                  ? "circle-check"
                  : toast.tone === "warning"
                    ? "triangle-alert"
                    : "info"
              }
              size={18}
            />
          </span>
          <span>
            <strong>{toast.title}</strong>
            {toast.detail ? <small>{toast.detail}</small> : null}
          </span>
          <button type="button" aria-label="关闭提示" onClick={() => dismiss(toast.id)}>
            <Icon name="x" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
