import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { compressReceiptImage } from '../db/imageUtils';

export interface CapturedPhoto {
  fileName: string;
  mimeType: string;
  dataUrl: string;
  thumbnailUrl: string;
  sizeBytes: number;
}

function pickViaFileInput(captureCamera: boolean): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (captureCamera) {
      input.setAttribute('capture', 'environment');
    }
    input.onchange = () => {
      const file = input.files?.[0] ?? null;
      resolve(file);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function captureReceiptPhoto(
  mode: 'camera' | 'gallery',
): Promise<CapturedPhoto | null> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  if (Capacitor.isNativePlatform()) {
    try {
      const photo = await Camera.getPhoto({
        quality: 85,
        allowEditing: false,
        resultType: CameraResultType.DataUrl,
        source: mode === 'camera' ? CameraSource.Camera : CameraSource.Photos,
        correctOrientation: true,
      });
      if (!photo.dataUrl) return null;
      const compressed = await compressReceiptImage(photo.dataUrl);
      return {
        fileName: `receipt_${timestamp}.jpg`,
        mimeType: compressed.mimeType,
        dataUrl: compressed.dataUrl,
        thumbnailUrl: compressed.thumbnailUrl,
        sizeBytes: compressed.sizeBytes,
      };
    } catch {
      return null;
    }
  }

  const file = await pickViaFileInput(mode === 'camera');
  if (!file) return null;
  const compressed = await compressReceiptImage(file);
  const safeBase = file.name.replace(/\.[^.]+$/, '') || `receipt_${timestamp}`;
  return {
    fileName: `${safeBase}.jpg`,
    mimeType: compressed.mimeType,
    dataUrl: compressed.dataUrl,
    thumbnailUrl: compressed.thumbnailUrl,
    sizeBytes: compressed.sizeBytes,
  };
}

export async function processDroppedImageFiles(files: FileList | File[]): Promise<CapturedPhoto[]> {
  const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
  const results: CapturedPhoto[] = [];
  for (const f of list) {
    const compressed = await compressReceiptImage(f);
    const safeBase = f.name.replace(/\.[^.]+$/, '') || `receipt_${Date.now()}`;
    results.push({
      fileName: `${safeBase}.jpg`,
      mimeType: compressed.mimeType,
      dataUrl: compressed.dataUrl,
      thumbnailUrl: compressed.thumbnailUrl,
      sizeBytes: compressed.sizeBytes,
    });
  }
  return results;
}
