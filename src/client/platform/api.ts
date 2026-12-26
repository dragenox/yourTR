// The only place the UI talks to the local service. A future mobile build can
// implement the same `api_request` command natively without changing the UI.
import { invoke, isTauri } from '@tauri-apps/api/core';

type Reply = { status: number; body: unknown };

async function send(path: string, init?: RequestInit): Promise<Reply> {
  if (isTauri()) {
    return invoke<Reply>('api_request', { method: init?.method ?? 'GET', path: `/api${path}`, body: (init?.body as string) ?? null });
  }
  const response = await fetch(`/api${path}`, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers || {}) } });
  return { status: response.status, body: await response.json() };
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const { status, body } = await send(path, init);
  if (status < 200 || status >= 300) throw new Error((body as { error?: string } | null)?.error || 'Could not save that change.');
  return body as T;
}

/** Resolves once the desktop app's local service is ready. The browser version needs no wait. */
export async function waitForService(): Promise<void> {
  if (isTauri()) await invoke('wait_for_service');
}
