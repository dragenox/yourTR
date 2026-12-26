// Browser dialogs and printing behave differently inside desktop webviews.
import { invoke, isTauri } from '@tauri-apps/api/core';

export async function confirmAction(message: string): Promise<boolean> {
  if (!isTauri()) return window.confirm(message);
  const { confirm } = await import('@tauri-apps/plugin-dialog');
  return confirm(message, { title: 'YourTR', kind: 'warning' });
}

export async function printPage(): Promise<void> {
  if (isTauri()) await invoke('print_page');
  else window.print();
}
