export interface EncryptedBackupEnvelope {
  format: 'TabiLedgerEncryptedBackup';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: 100000;
  salt: string;
  iv: string;
  ciphertext: string;
  createdAt: string;
}

export interface StorageHealthInfo {
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

export function generateRandomHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPin(
  pin: string,
  salt?: string,
): Promise<{ hash: string; salt: string }> {
  const effectiveSalt = salt || generateRandomHex(16);
  const encoded = new TextEncoder().encode(`${effectiveSalt}:${pin}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  const hash = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  return { hash, salt: effectiveSalt };
}

export async function verifyPin(
  pin: string,
  storedHash: string,
  salt: string,
): Promise<boolean> {
  if (!storedHash || !salt) return false;
  const { hash } = await hashPin(pin, salt);
  if (hash.length !== storedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i += 1) {
    diff |= hash.charCodeAt(i) ^ storedHash.charCodeAt(i);
  }
  return diff === 0;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const saltBuf = new Uint8Array(salt).buffer as ArrayBuffer;
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBuf,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export function isEncryptedBackupText(rawText: string): boolean {
  try {
    const parsed = JSON.parse(rawText) as Partial<EncryptedBackupEnvelope>;
    return (
      parsed?.format === 'TabiLedgerEncryptedBackup' &&
      parsed?.version === 1 &&
      typeof parsed?.ciphertext === 'string'
    );
  } catch {
    return false;
  }
}

export async function encryptBackupText(
  plainJson: string,
  password: string,
): Promise<string> {
  if (!password || password.length < 4) {
    throw new Error('Password must be at least 4 characters');
  }
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const iterations = 100000;
  const key = await deriveAesKey(password, salt, iterations, ['encrypt']);
  const plaintext = new TextEncoder().encode(plainJson);
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv).buffer as ArrayBuffer },
    key,
    plaintext,
  );

  const envelope: EncryptedBackupEnvelope = {
    format: 'TabiLedgerEncryptedBackup',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: uint8ToBase64(salt),
    iv: uint8ToBase64(iv),
    ciphertext: uint8ToBase64(new Uint8Array(encrypted)),
    createdAt: new Date().toISOString(),
  };
  return JSON.stringify(envelope, null, 2);
}

export async function decryptBackupText(
  encryptedJson: string,
  password: string,
): Promise<string> {
  let envelope: Partial<EncryptedBackupEnvelope>;
  try {
    envelope = JSON.parse(encryptedJson) as Partial<EncryptedBackupEnvelope>;
  } catch {
    throw new Error('Incorrect backup password or corrupted file');
  }
  if (
    envelope.format !== 'TabiLedgerEncryptedBackup' ||
    envelope.version !== 1 ||
    !envelope.salt ||
    !envelope.iv ||
    !envelope.ciphertext
  ) {
    throw new Error('Incorrect backup password or corrupted file');
  }

  try {
    const salt = base64ToUint8(envelope.salt);
    const iv = base64ToUint8(envelope.iv);
    const ciphertext = base64ToUint8(envelope.ciphertext);
    const iterations =
      typeof envelope.iterations === 'number' && envelope.iterations >= 1000
        ? envelope.iterations
        : 100000;
    const key = await deriveAesKey(password, salt, iterations, ['decrypt']);
    const plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv).buffer as ArrayBuffer },
      key,
      new Uint8Array(ciphertext).buffer as ArrayBuffer,
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error('Incorrect backup password or corrupted file');
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Unsupported environment
  }
  return false;
}

export async function getStorageHealthInfo(): Promise<StorageHealthInfo> {
  let persisted = false;
  let usageBytes = 0;
  let quotaBytes = 0;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (navigator.storage.persisted) {
        persisted = await navigator.storage.persisted();
      }
      if (navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        usageBytes = est.usage ?? 0;
        quotaBytes = est.quota ?? 0;
      }
    }
  } catch {
    // Ignore storage estimate failure
  }
  return { persisted, usageBytes, quotaBytes };
}
