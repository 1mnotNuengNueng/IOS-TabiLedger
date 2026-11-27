import type { Category, CurrencyCode, ReceiptOcrMetadata } from '../types/models';

/**
 * Normalizes dates returned by receipt OCR across:
 * - ISO: 2026-05-12 / 2026/05/12
 * - Japanese Reiwa: 令和8年5月12日, R8.5.12, R08/05/12 (Reiwa 1 = 2019 -> year = 2018 + N)
 * - Thai Buddhist Era: 2569-05-12, 12/05/2569, 12-05-2569
 * - DD/MM/YYYY with 4-digit CE year
 */
export function normalizeDetectedDate(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const s = raw.trim();
  if (!s) return undefined;

  // 1. Japanese Reiwa: 令和8年5月12日 or R8.5.12 or R08/05/12
  const reiwaMatch = s.match(/(?:令和|R)\s*(\d{1,2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})/i);
  if (reiwaMatch) {
    const rYear = Number.parseInt(reiwaMatch[1], 10);
    const month = Number.parseInt(reiwaMatch[2], 10);
    const day = Number.parseInt(reiwaMatch[3], 10);
    const ceYear = 2018 + rYear;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${ceYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 2. YYYY-MM-DD or YYYY/MM/DD or YYYY年MM月DD日 (CE or Buddhist Era >= 2400)
  const ymdMatch = s.match(/(\d{4})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})/);
  if (ymdMatch) {
    let year = Number.parseInt(ymdMatch[1], 10);
    const month = Number.parseInt(ymdMatch[2], 10);
    const day = Number.parseInt(ymdMatch[3], 10);
    if (year >= 2400) year -= 543;
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 3. DD/MM/YYYY or DD-MM-YYYY (Thai slips often use DD/MM/2569)
  const dmyMatch = s.match(/(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{4})/);
  if (dmyMatch) {
    const day = Number.parseInt(dmyMatch[1], 10);
    const month = Number.parseInt(dmyMatch[2], 10);
    let year = Number.parseInt(dmyMatch[3], 10);
    if (year >= 2400) year -= 543;
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return undefined;
}

function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fenced ? fenced[1].trim() : trimmed;
}

export function parseAiOcrJsonResponse(
  rawText: string,
  categories: Category[],
): ReceiptOcrMetadata {
  const cleaned = stripMarkdownCodeFences(rawText);
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const braceStart = cleaned.indexOf('{');
    const braceEnd = cleaned.lastIndexOf('}');
    if (braceStart !== -1 && braceEnd > braceStart) {
      try {
        parsed = JSON.parse(cleaned.slice(braceStart, braceEnd + 1)) as Record<string, unknown>;
      } catch {
        parsed = {};
      }
    }
  }

  const rawCurrency = String(parsed.currency ?? '').toUpperCase();
  const detectedCurrency: CurrencyCode | undefined =
    rawCurrency === 'JPY' || rawCurrency === 'THB' ? rawCurrency : undefined;

  const rawAmount = parsed.amount;
  const parsedAmount =
    typeof rawAmount === 'number'
      ? rawAmount
      : Number.parseFloat(String(rawAmount ?? '').replace(/[,¥฿\s]/g, ''));

  const detectedAmount =
    Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : undefined;

  const detectedDate = normalizeDetectedDate(
    typeof parsed.receiptDate === 'string'
      ? parsed.receiptDate
      : typeof parsed.date === 'string'
        ? parsed.date
        : undefined,
  );

  const detectedMerchant =
    typeof parsed.merchant === 'string' && parsed.merchant.trim()
      ? parsed.merchant.trim()
      : undefined;

  const rawCatId =
    typeof parsed.categoryId === 'string' ? parsed.categoryId.trim() : '';
  const validCat = categories.find((c) => c.id === rawCatId);

  return {
    rawText,
    detectedMerchant,
    detectedAmount,
    detectedCurrency,
    detectedDate,
    suggestedCategoryId: validCat?.id,
    taxSummary:
      typeof parsed.taxSummary === 'string' && parsed.taxSummary.trim()
        ? parsed.taxSummary.trim()
        : undefined,
    summaryNote:
      typeof parsed.summaryNote === 'string' && parsed.summaryNote.trim()
        ? parsed.summaryNote.trim()
        : undefined,
    provider: 'gemini-2.5-flash',
    scannedAt: new Date().toISOString(),
  };
}

async function dataUrlToJpegBase64(dataUrl: string): Promise<{ mimeType: string; base64: string }> {
  if (!dataUrl.startsWith('data:image/svg+xml')) {
    const comma = dataUrl.indexOf(',');
    const header = comma !== -1 ? dataUrl.slice(0, comma) : '';
    const mimeMatch = header.match(/data:([^;]+)/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const base64 = comma !== -1 ? dataUrl.slice(comma + 1) : dataUrl;
    return { mimeType, base64 };
  }

  // Convert SVG sample receipt to raster JPEG via canvas for Gemini Vision compatibility
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width || 540;
      canvas.height = img.height || 760;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const jpegUrl = canvas.toDataURL('image/jpeg', 0.9);
      resolve({
        mimeType: 'image/jpeg',
        base64: jpegUrl.split(',')[1] ?? '',
      });
    };
    img.onerror = () => reject(new Error('Failed to rasterize SVG receipt'));
    img.src = dataUrl;
  });
}

export async function analyzeReceiptWithGemini(
  dataUrl: string,
  apiKey: string,
  categories: Category[],
): Promise<ReceiptOcrMetadata> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Gemini API Key is not configured');
  }

  const { mimeType, base64 } = await dataUrlToJpegBase64(dataUrl);
  const categoryList = categories
    .filter((c) => c.type === 'expense')
    .map((c) => `${c.id}: ${c.nameEn} (${c.nameTh})`)
    .join('\n');

  const prompt = [
    'Analyze this receipt, Japanese レシート/領収書, flight e-ticket, or Thai bank transfer slip.',
    'Extract accurate financial fields in strict JSON only:',
    '{',
    '  "merchant": "store, airline, dormitory, or payee name",',
    '  "amount": 1234.50,',
    '  "currency": "JPY" or "THB",',
    '  "receiptDate": "YYYY-MM-DD (convert Japanese Reiwa e.g. 令和8年=2026 and Thai Buddhist Era e.g. 2569=2026 into Gregorian YYYY-MM-DD)",',
    '  "categoryId": "best matching ID from list below",',
    '  "taxSummary": "e.g. 消費税10% ¥120 or VAT 7% if shown, else empty",',
    '  "summaryNote": "brief 1-line summary of purchased items"',
    '}',
    '',
    'Available categoryId values:',
    categoryList,
  ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(cleanKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            { inlineData: { mimeType, data: base64 } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API (${res.status}): ${errText.slice(0, 180) || res.statusText}`);
  }

  const payload = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  if (!rawText) {
    throw new Error('Gemini API returned empty receipt analysis');
  }
  return parseAiOcrJsonResponse(rawText, categories);
}
