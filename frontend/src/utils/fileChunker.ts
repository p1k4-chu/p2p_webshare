export const CHUNK_SIZE = 16 * 1024 // 16KB

export function getTotalChunks(fileSize: number): number {
  return Math.ceil(fileSize / CHUNK_SIZE)
}

export async function getChunk(file: File, index: number): Promise<ArrayBuffer> {
  const start = index * CHUNK_SIZE
  const end = Math.min(start + CHUNK_SIZE, file.size)
  return file.slice(start, end).arrayBuffer()
}