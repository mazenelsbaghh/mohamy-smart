import { useCallback, useEffect, useRef, useState } from 'react';
import { finishInBackground, registerUnsavedWork } from '../utils/unsavedWork';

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
  const running = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);
  const config = useRef({ onSave, disabled, destination });
  config.current = { onSave, disabled, destination };
  const [isSaving, setSaving] = useState(false);

  const enqueue = useCallback((payload: T) => {
    const key = config.current.destination?.(payload) ?? 'draft';
    failed.current.delete(key);
    pending.current.set(key, payload);
  }, []);

  // One queue sends edits in order. It keeps going after unmount until the latest edit is sent.
  const drain = useCallback((): Promise<void> => {
    if (running.current) return running.current;
    if (config.current.disabled || !pending.current.size) return Promise.resolve();
    const send = async () => {
      while (!config.current.disabled && pending.current.size) {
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
    };
    setSaving(true);
    running.current = send().finally(() => {
      running.current = null;
      if (mounted.current) setSaving(false);
    });
    return running.current;
  }, []);

  // Failed edits go back in the queue, unless a newer edit already took their place.
  const retryFailed = useCallback(() => {
    for (const [key, payload] of failed.current) if (!pending.current.has(key)) pending.current.set(key, payload);
    failed.current.clear();
  }, []);

  const flush = useCallback(async (payload?: T) => {
    clearTimeout(timer.current);
    if (payload != null) enqueue(payload);
    else retryFailed();
    // The running queue picks this edit up, so callers do not wait for the earlier request.
    if (!running.current) await drain();
  }, [drain, enqueue, retryFailed]);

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
    const unregister = registerUnsavedWork({
      // Results held back while a job runs are already on the server.
      isDirty: () => Boolean(running.current ||
        (!config.current.disabled && (pending.current.size || failed.current.size))),
      save: async () => {
        await flush();
        await running.current;
      },
    });
    return () => {
      mounted.current = false;
      unregister();
      clearTimeout(timer.current);
      // Edits held back by a running job or a conflict must not overwrite its result.
      if (config.current.disabled) cancel();
      else retryFailed();
      finishInBackground(drain());
    };
  }, [cancel, drain, flush, retryFailed]);

  useEffect(() => {
    if (!disabled) void drain();
  }, [disabled, drain]);

  useEffect(() => {
    const reconnect = () => {
      if (!config.current.disabled && failed.current.size) void flush();
    };
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [flush]);

  return { debouncedSave, flush, cancel, isSaving };
}
