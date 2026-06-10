import { useState, useCallback } from 'react'
import DropZone from '../components/DropZone'
import { useSignaling } from '../hooks/useSignaling'
import { useWebRTC } from '../hooks/useWebRTC'
import type { TransferProgress } from '../hooks/useWebRTC'

function generateRoomId(): string {
  return Math.random().toString(36).substring(2, 10)
}

type Status =
  | 'idle' | 'waiting' | 'connecting' | 'connected'
  | 'transferring' | 'done' | 'error' | 'disconnected'

export default function Home() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [shareLink, setShareLink] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [roomId] = useState(generateRoomId)
  const [progress, setProgress] = useState<TransferProgress | null>(null)
  const [transferError, setTransferError] = useState('')

  // Stable forwarder so useSignaling's onSignal doesn't need handleSignal
  // at declaration time — reads it when called
  const signalForwarder = useCallback((type: string, data: unknown) => {
    handleSignal(type, data)
  }, [])

  const { sendSignal, createRoom } = useSignaling({
    onPeerJoined: () => {
      setStatus('connecting')
      startAsInitiator()
    },
    onPeerDisconnected: () => setStatus('disconnected'),
    onSignal: signalForwarder,
  })

  const { startAsInitiator, handleSignal, sendFile, cleanup } = useWebRTC(sendSignal, {
    onConnectionStateChange: (state) => {
      if (state === 'disconnected' || state === 'failed') {
        setStatus('disconnected')
        cleanup()
      }
    },
    // Channel opens → immediately start sending the file
    onDataChannelOpen: () => {
      setStatus('connected')
      if (selectedFile) {
        sendFile(selectedFile)
      }
    },
    onTransferProgress: (p) => {
      setProgress(p)
      if (status !== 'transferring') setStatus('transferring')
    },
    onTransferComplete: (success) => {
      if (success) {
        setStatus('done')
        // Update progress to show verified checkmark on sender side
        setProgress((prev) => prev ? { ...prev, verified: success } : prev)
      } else {
        setStatus('error')
        setTransferError('Transfer failed: SHA-256 mismatch on receiver side.')
      }
    },
  })

  const handleFileDrop = useCallback((file: File) => {
    setSelectedFile(file)
    setShareLink('')
    setStatus('idle')
    setProgress(null)
    setTransferError('')
  }, [])

  const handleGenerateLink = () => {
    if (!selectedFile) return
    createRoom(roomId)
    setShareLink(`${window.location.origin}/room/${roomId}`)
    setStatus('waiting')
  }

  const handleCopyLink = () => navigator.clipboard.writeText(shareLink)

  const statusConfig: Record<Status, { color: string; text: string }> = {
    idle:         { color: 'bg-gray-500',                 text: '' },
    waiting:      { color: 'bg-yellow-400 animate-pulse', text: 'Waiting for receiver to open the link...' },
    connecting:   { color: 'bg-blue-400 animate-pulse',   text: 'Peer found — establishing connection...' },
    connected:    { color: 'bg-green-400 animate-pulse',  text: 'Connected! Starting transfer...' },
    transferring: { color: 'bg-blue-400 animate-pulse',   text: 'Transferring...' },
    done:         { color: 'bg-green-400',                text: 'Transfer complete!' },
    error:        { color: 'bg-red-400',                  text: transferError || 'Transfer failed.' },
    disconnected: { color: 'bg-red-400',                  text: 'Peer disconnected.' },
  }

  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-lg space-y-8">

        <div className="text-center space-y-2">
          <h1 className="text-4xl font-bold tracking-tight">P2P WebShare</h1>
          <p className="text-gray-400 text-sm">
            Drop a file. Share the link. Direct browser-to-browser transfer.
          </p>
        </div>

        <DropZone onFileDrop={handleFileDrop} />

        {selectedFile && (
          <div className="bg-gray-800 rounded-xl p-4 space-y-1">
            <p className="text-sm font-medium text-white truncate">{selectedFile.name}</p>
            <p className="text-xs text-gray-400">
              {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
            </p>
          </div>
        )}

        {selectedFile && !shareLink && (
          <button
            onClick={handleGenerateLink}
            className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl transition-colors"
          >
            Generate Share Link
          </button>
        )}

        {shareLink && (
          <div className="space-y-4">
            <div className="bg-gray-800 rounded-xl p-4 flex items-center gap-3">
              <p className="text-sm text-indigo-300 truncate flex-1">{shareLink}</p>
              <button
                onClick={handleCopyLink}
                className="text-xs bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 rounded-lg transition-colors shrink-0"
              >
                Copy
              </button>
            </div>

            {status !== 'idle' && (
              <div className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full shrink-0 ${statusConfig[status].color}`} />
                <p className="text-sm text-gray-400">{statusConfig[status].text}</p>
              </div>
            )}

            {progress && (status === 'transferring' || status === 'done') && (
              <TransferProgressPanel progress={progress} role="sender" />
            )}
          </div>
        )}

      </div>
    </div>
  )
}

// ── Reusable progress panel — imported by Room.tsx too ───────────────────────
export function TransferProgressPanel({
  progress,
  role,
}: {
  progress: TransferProgress
  role: 'sender' | 'receiver'
}) {
  const pct = progress.percentComplete
  const chunks = role === 'sender' ? progress.chunksSent : progress.chunksReceived

  return (
    <div className="bg-gray-800 rounded-xl p-5 space-y-4">
      <div className="flex justify-between text-sm">
        <span className="text-white font-medium truncate max-w-[60%]">{progress.fileName}</span>
        <span className="text-gray-400">{(progress.fileSize / (1024 * 1024)).toFixed(2)} MB</span>
      </div>

      <div className="w-full bg-gray-700 rounded-full h-2.5">
        <div
          className="bg-indigo-500 h-2.5 rounded-full transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="flex justify-between text-xs text-gray-400">
        <span>{pct}%</span>
        <span>{progress.speedMBps > 0 ? `${progress.speedMBps} MB/s` : '—'}</span>
        <span>{chunks} / {progress.totalChunks} chunks</span>
      </div>

      {progress.verified === true && (
        <p className="text-green-400 text-xs text-center">✓ SHA-256 verified — file intact</p>
      )}
      {progress.verified === false && (
        <p className="text-red-400 text-xs text-center">✗ SHA-256 mismatch — file corrupted</p>
      )}
    </div>
  )
}