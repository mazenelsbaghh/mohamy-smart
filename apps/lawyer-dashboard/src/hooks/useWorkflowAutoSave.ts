import { useCallback, useEffect, useRef, useState } from 'react';

interface AutoSaveConfig<T> {
  delay?: number;
  mode?: 'debounced' | 'immediate';
  onSave: (payload: T) => Promise<void>;
  destination?: (payload: T) => string;
  disabled?: boolean;
}

export function useWorkflowAutoSave<T = unknown>({
  delay = 2000, mode = 'debounced', onSave, disabled = false, destination,
}: AutoSaveConfig<T>) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef(new Map<string, T>());
  const failed = useRef(new Map<string, T>());
  const saved = useRef(new Map<string, string>());
  const busy = useRef(false);
  const mounted = useRef(true);
  const config = useRef({ onSave, disabled, destination });
  config.current = { onSave, disabled, destination };
  const [isSaving, setSaving] = useState(false);

  const enqueue = useCallback((payload: T) => {
    const key = config.current.destination?.(payload) ?? 'draft';
    failed.current.delete(key);
    pending.current.set(key, payload);
  }, []);

  const drain = useCallback(async () => {
    if (busy.current || config.current.disabled || !pending.current.size) return;
    busy.current = true;
    setSaving(true);
    try {
      while (mounted.current && !config.current.disabled && pending.current.size) {
        const [key, payload] = pending.current.entries().next().value!;
        pending.current.delete(key);
        const digest = JSON.stringify(payload);
        if (saved.current.get(key) === digest) continue;
        try {
          await config.current.onSave(payload);
          saved.current.set(key, digest);
        } catch {
          // Failed requests wait for a retry. A newer edit supersedes the failed one.
          saved.current.delete(key);
          if (!pending.current.has(key)) failed.current.set(key, payload);
        }
      }
    } finally {
      busy.current = false;
      if (mounted.current) setSaving(false);
    }
  }, []);

  const flush = useCallback(async (payload?: T) => {
    clearTimeout(timer.current);
    if (payload != null) enqueue(payload);
    else for (const retry of failed.current.values()) enqueue(retry);
    await drain();
  }, [drain, enqueue]);

  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    pending.current.clear();
    failed.current.clear();
    saved.current.clear();
  }, []);

  const debouncedSave = useCallback((payload: T) => {
    enqueue(payload);
    clearTimeout(timer.current);
    if (mode === 'immediate') void drain();
    else timer.current = setTimeout(() => void drain(), delay);
  }, [delay, drain, enqueue, mode]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; cancel(); };
  }, [cancel]);

  useEffect(() => {
    if (!disabled) void drain();
  }, [disabled, drain]);

  return { debouncedSave, flush, cancel, isSaving };
}
