import type { TransferProgress } from '../hooks/useWebRTC'

function formatETA(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '—'
  if (seconds < 60) return `${Math.ceil(seconds)}s`
  return `${Math.floor(seconds / 60)}m ${Math.ceil(seconds % 60)}s`
}

export function TransferProgressPanel({
  progress,
  role,
}: {
  progress: TransferProgress
  role: 'sender' | 'receiver'
}) {
  const pct = progress.percentComplete
  const chunks = role === 'sender' ? progress.chunksSent : progress.chunksReceived

  // ETA: bytes remaining ÷ current speed
  const bytesRemaining = progress.fileSize * (1 - pct / 100)
  const speedBps = progress.speedMBps * 1_000_000
  const etaSeconds = speedBps > 0 ? bytesRemaining / speedBps : Infinity

  const isDone = pct === 100 && progress.verified !== null
  const isVerified = progress.verified === true
  const isFailed = progress.verified === false

  return (
    <div className="bg-gray-800 rounded-xl p-5 space-y-4">
      {/* File info */}
      <div className="flex justify-between text-sm">
        <span className="text-white font-medium truncate max-w-[60%]">
          {progress.fileName}
        </span>
        <span className="text-gray-400">
          {(progress.fileSize / (1024 * 1024)).toFixed(2)} MB
        </span>
      </div>

      {/* Progress bar */}
      <div className="w-full bg-gray-700 rounded-full h-2.5">
        <div
          className={`h-2.5 rounded-full transition-all duration-300 ${
            isFailed ? 'bg-red-500' : isVerified ? 'bg-green-500' : 'bg-indigo-500'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Stats row */}
      <div className="flex justify-between text-xs text-gray-400">
        <span>{pct}%</span>
        <span>{progress.speedMBps > 0 ? `${progress.speedMBps} MB/s` : '—'}</span>
        {!isDone && (
          <span>ETA {formatETA(etaSeconds)}</span>
        )}
        {isDone && (
          <span>{chunks} / {progress.totalChunks} chunks</span>
        )}
      </div>

      {/* Verification result banner */}
      {isVerified && (
        <div className="flex items-center justify-center gap-2 bg-green-900/40 border border-green-700 rounded-lg py-2 px-3">
          <span className="text-green-400 text-sm font-medium">
            ✓ SHA-256 verified — file is intact
          </span>
        </div>
      )}
      {isFailed && (
        <div className="flex items-center justify-center gap-2 bg-red-900/40 border border-red-700 rounded-lg py-2 px-3">
          <span className="text-red-400 text-sm font-medium">
            ✗ SHA-256 mismatch — file may be corrupted
          </span>
        </div>
      )}
    </div>
  )
}