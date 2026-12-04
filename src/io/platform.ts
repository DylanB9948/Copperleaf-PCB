// File access that works both in the Electron desktop app and in a plain browser.

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface OpenedFile {
  name: string;
  path?: string;
  text: string;
}

interface NativeApi {
  openFile(filters: FileFilter[], multi?: boolean): Promise<{ path: string; name: string; text: string }[] | null>;
  saveFile(opts: { path?: string; defaultName: string; filters: FileFilter[]; data: string | Uint8Array }): Promise<{ path: string; name: string } | null>;
  onMenu(cb: (cmd: string) => void): void;
  setDirty(dirty: boolean): void;
  setTitle(title: string): void;
  openExternal(url: string): void;
  getStartupFile(): Promise<{ path: string; name: string; text: string } | null>;
  onOpenFile(cb: (f: { path: string; name: string; text: string }) => void): void;
  readPath(path: string): Promise<{ path: string; name: string; text: string } | null>;
}

declare global {
  interface Window {
    copperleafNative?: NativeApi;
  }
}

export const native: NativeApi | undefined = typeof window !== 'undefined' ? window.copperleafNative : undefined;
export const isDesktop = !!native;

export async function openFiles(filters: FileFilter[], multi = false): Promise<OpenedFile[]> {
  if (native) return (await native.openFile(filters, multi)) ?? [];
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multi;
    input.accept = filters.flatMap((f) => f.extensions.map((e) => '.' + e)).join(',');
    input.onchange = async () => {
      const files = [...(input.files ?? [])];
      resolve(await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() }))));
    };
    input.click();
  });
}

// Browser: remember File System Access handles so "Save" overwrites in place.
const handles = new Map<string, unknown>();

export async function saveFile(defaultName: string, data: string | Uint8Array, filters: FileFilter[], path?: string): Promise<{ name: string; path?: string } | null> {
  if (native) return native.saveFile({ path, defaultName, filters, data });
  const w = window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandleLike> };
  if (w.showSaveFilePicker) {
    try {
      let handle = path ? (handles.get(path) as FileSystemFileHandleLike | undefined) : undefined;
      if (!handle) {
        handle = await w.showSaveFilePicker({
          suggestedName: defaultName,
          types: filters.map((f) => ({ description: f.name, accept: { 'application/octet-stream': f.extensions.map((e) => '.' + e) } })),
        });
      }
      const ws = await handle.createWritable();
      await ws.write(data);
      await ws.close();
      const key = 'fs:' + handle.name;
      handles.set(key, handle);
      return { name: handle.name, path: key };
    } catch (e) {
      if ((e as Error).name === 'AbortError') return null;
      // fall through to download
    }
  }
  const blob = new Blob([data as BlobPart], { type: 'application/octet-stream' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = defaultName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return { name: defaultName };
}

interface FileSystemFileHandleLike {
  name: string;
  createWritable(): Promise<{ write(d: unknown): Promise<void>; close(): Promise<void> }>;
}

export function openExternal(url: string) {
  if (native) native.openExternal(url);
  else window.open(url, '_blank', 'noopener');
}
