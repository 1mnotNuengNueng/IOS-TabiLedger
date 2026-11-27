export interface CompressedImageResult {
  dataUrl: string;
  thumbnailUrl: string;
  sizeBytes: number;
  mimeType: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function drawScaled(img: HTMLImageElement, maxSide: number, quality: number): string {
  const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round((img.width || 1) * scale));
  const height = Math.max(1, Math.round((img.height || 1) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((base64.length * 3) / 4);
}

export async function compressReceiptImage(
  input: File | Blob | string,
): Promise<CompressedImageResult> {
  const rawUrl = typeof input === 'string' ? input : await readBlobAsDataUrl(input);
  try {
    const img = await loadImage(rawUrl);
    const dataUrl = drawScaled(img, 1600, 0.82);
    const thumbnailUrl = drawScaled(img, 320, 0.72);
    return {
      dataUrl,
      thumbnailUrl,
      sizeBytes: estimateDataUrlBytes(dataUrl),
      mimeType: 'image/jpeg',
    };
  } catch {
    return {
      dataUrl: rawUrl,
      thumbnailUrl: rawUrl,
      sizeBytes: estimateDataUrlBytes(rawUrl),
      mimeType: 'image/jpeg',
    };
  }
}

export interface SampleReceiptMeta {
  voucherCode: string;
  merchant: string;
  subtitle: string;
  date: string;
  amountLabel: string;
  thbLabel: string;
  categoryLabel: string;
  accentHex?: string;
}

/**
 * Generates a realistic high-resolution receipt preview image (SVG data URI)
 * for demo transactions so Receipt Inspector, Print Sheet, and ZIP bundles work immediately.
 */
export function generateSampleReceiptDataUrl(meta: SampleReceiptMeta): string {
  const accent = meta.accentHex || '#4F46E5';
  const escapeXml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="760" viewBox="0 0 540 760">
  <rect width="540" height="760" fill="#F1F5F9"/>
  <rect x="42" y="34" width="456" height="692" rx="14" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>
  <rect x="42" y="34" width="456" height="84" rx="14" fill="${accent}"/>
  <rect x="42" y="96" width="456" height="22" fill="${accent}"/>
  <text x="72" y="76" font-family="sans-serif" font-size="22" font-weight="700" fill="#FFFFFF">領収書 / RECEIPT</text>
  <text x="468" y="76" text-anchor="end" font-family="monospace" font-size="18" font-weight="700" fill="#E0E7FF">${escapeXml(meta.voucherCode)}</text>
  <text x="72" y="160" font-family="sans-serif" font-size="24" font-weight="700" fill="#0F172A">${escapeXml(meta.merchant)}</text>
  <text x="72" y="190" font-family="sans-serif" font-size="15" fill="#475569">${escapeXml(meta.subtitle)}</text>
  <line x1="72" y1="220" x2="468" y2="220" stroke="#CBD5E1" stroke-dasharray="6 6" stroke-width="2"/>
  <text x="72" y="262" font-family="sans-serif" font-size="14" fill="#64748B">RECEIPT DATE</text>
  <text x="468" y="262" text-anchor="end" font-family="monospace" font-size="16" font-weight="600" fill="#0F172A">${escapeXml(meta.date)}</text>
  <text x="72" y="302" font-family="sans-serif" font-size="14" fill="#64748B">CATEGORY</text>
  <text x="468" y="302" text-anchor="end" font-family="sans-serif" font-size="15" font-weight="600" fill="#0F172A">${escapeXml(meta.categoryLabel)}</text>
  <text x="72" y="342" font-family="sans-serif" font-size="14" fill="#64748B">VOUCHER REF</text>
  <text x="468" y="342" text-anchor="end" font-family="monospace" font-size="15" font-weight="600" fill="${accent}">${escapeXml(meta.voucherCode)}</text>
  <line x1="72" y1="382" x2="468" y2="382" stroke="#CBD5E1" stroke-dasharray="6 6" stroke-width="2"/>
  <rect x="72" y="410" width="396" height="122" rx="12" fill="#F8FAFC" stroke="#E2E8F0"/>
  <text x="96" y="446" font-family="sans-serif" font-size="14" font-weight="600" fill="#64748B">TOTAL AMOUNT</text>
  <text x="96" y="494" font-family="sans-serif" font-size="38" font-weight="700" fill="#0F172A">${escapeXml(meta.amountLabel)}</text>
  <text x="444" y="492" text-anchor="end" font-family="sans-serif" font-size="18" font-weight="600" fill="#475569">${escapeXml(meta.thbLabel)}</text>
  <rect x="72" y="564" width="396" height="54" rx="10" fill="#ECFDF5" stroke="#A7F3D0"/>
  <text x="270" y="597" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="700" fill="#047857">VERIFIED SAMPLE RECEIPT • AUDIT READY</text>
  <text x="270" y="672" text-anchor="middle" font-family="monospace" font-size="13" fill="#94A3B8">TABILEDGER VAULT • ${escapeXml(meta.voucherCode)} • ${escapeXml(meta.date)}</text>
</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
