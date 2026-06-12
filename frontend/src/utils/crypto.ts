// ─── SHA-256 ──────────────────────────────────────────
export async function computeSHA256(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer()
  const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ─── AES-GCM Key Generation ───────────────────────────────────────────────────
// Generates a fresh 256-bit AES-GCM key. Called once per transfer on the sender.
export async function generateEncryptionKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,          // extractable — we need to export it into the URL
    ['encrypt', 'decrypt']
  )
}

// ─── Key Export / Import ──────────────────────────────────────────────────────
// Converts CryptoKey → base64 string (for embedding in URL hash)
export async function exportKeyToBase64(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey('raw', key)
  return btoa(String.fromCharCode(...new Uint8Array(raw)))
}

// Converts base64 string (from URL hash) → CryptoKey
export async function importKeyFromBase64(base64: string): Promise<CryptoKey> {
  const raw = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  return crypto.subtle.importKey(
    'raw',
    raw,
    { name: 'AES-GCM', length: 256 },
    false,         // not extractable on receiver side
    ['decrypt']
  )
}

// ─── Encrypt a chunk ──────────────────────────────────────────────────────────
// Returns: [12-byte IV] + [encrypted data]
// The IV is prepended so the receiver can extract it without any extra signaling.
export async function encryptChunk(key: CryptoKey, chunk: ArrayBuffer): Promise<ArrayBuffer> {
  const iv = crypto.getRandomValues(new Uint8Array(12)) // 96-bit IV, AES-GCM standard
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    chunk
  )
  // Combine: iv (12 bytes) + encrypted payload
  const result = new Uint8Array(12 + encrypted.byteLength)
  result.set(iv, 0)
  result.set(new Uint8Array(encrypted), 12)
  return result.buffer
}

// ─── Decrypt a chunk ──────────────────────────────────────────────────────────
// Expects the format produced by encryptChunk: [12-byte IV] + [encrypted data]
export async function decryptChunk(key: CryptoKey, data: ArrayBuffer): Promise<ArrayBuffer> {
  const iv = data.slice(0, 12)
  const encrypted = data.slice(12)
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    encrypted
  )
}