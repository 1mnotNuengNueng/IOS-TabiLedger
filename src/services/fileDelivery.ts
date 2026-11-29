import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Detect iOS/iPadOS browsers (including iPadOS desktop-mode Safari). */
export function isIosWebBrowser(nav?: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>): boolean {
  const target = nav ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  if (!target) return false;
  if (/iPad|iPhone|iPod/i.test(target.userAgent)) return true;
  return target.platform === 'MacIntel' && (target.maxTouchPoints ?? 0) > 1;
}

function triggerAnchorDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Deliver an exported/backup binary file across Capacitor native, iOS PWA/Safari Share Sheet,
 * and standard desktop/Android browser downloads.
 */
export async function deliverBytesFile(
  fileName: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const saved = await Filesystem.writeFile({
      path: fileName,
      data: bytesToBase64(bytes),
      directory: Directory.Cache,
    });
    await Share.share({
      title: fileName,
      url: saved.uri,
      dialogTitle: fileName,
    });
    return;
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });

  if (
    isIosWebBrowser() &&
    typeof File !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function'
  ) {
    try {
      const file = new File([blob], fileName, { type: mimeType });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: fileName });
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      // Fall back to anchor download if Web Share rejects for non-user-cancel reasons.
    }
  }

  triggerAnchorDownload(blob, fileName);
}

/** Deliver a UTF-8 text file (JSON, encrypted .tlbackup, .ics, etc.). */
export async function deliverTextFile(
  fileName: string,
  content: string,
  mimeType: string,
): Promise<void> {
  const bytes = new TextEncoder().encode(content);
  await deliverBytesFile(fileName, bytes, mimeType);
}
