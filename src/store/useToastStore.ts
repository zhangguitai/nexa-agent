import { create } from "zustand";
import type { ToastItem, ToastTone } from "../types";

interface ToastStore {
  toasts: ToastItem[];
  push: (title: string, detail?: string, tone?: ToastTone) => void;
  dismiss: (id: string) => void;
}

export const useToastStore = create<ToastStore>((set, get) => ({
  toasts: [],
  push: (title, detail, tone = "neutral") => {
    const id = "toast-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
    set((state) => ({ toasts: [...state.toasts, { id, title, detail, tone }].slice(-5) }));
    window.setTimeout(() => {
      if (get().toasts.some((toast) => toast.id === id)) {
        set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
      }
    }, 3600);
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));
