import { useState, useCallback, useEffect } from 'react'
import DropZone from '../components/DropZone'
import { TransferProgressPanel } from '../components/TransferProgressPanel'
import { QRCode } from '../components/QRCode'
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
  const [copied, setCopied] = useState(false)
  const [showQR, setShowQR] = useState(false)
  const [tabWarning, setTabWarning] = useState(false)

  // Visibility warning: browsers may throttle background tabs mid-transfer
  useEffect(() => {
    const handleVisibility = () => {
      if (
        document.visibilityState === 'hidden' &&
        (status === 'transferring' || status === 'connected')
      ) {
        setTabWarning(true)
      } else {
        setTabWarning(false)
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [status])

  const signalForwarder = useCallback((type: string, data: unknown) => {
    handleSignal(type, data)
  }, [])

  const { sendSignal, createRoom, rejoinRoom } = useSignaling({
    onPeerJoined: () => {
      setStatus('connecting')
      startAsInitiator()
    },
    onPeerDisconnected: () => {
      setStatus('disconnected')
      cleanup()
    },
    onSignal: signalForwarder,
  })

  const { startAsInitiator, handleSignal, sendFile, cleanup } = useWebRTC(sendSignal, {
    onConnectionStateChange: (state) => {
      if (state === 'disconnected' || state === 'failed') {
        setStatus('disconnected')
        cleanup()
      }
    },
    onDataChannelOpen: () => {
      setStatus('connected')
      if (selectedFile) sendFile(selectedFile)
    },
    onTransferProgress: (p) => {
      setProgress(p)
      if (status !== 'transferring') setStatus('transferring')
    },
    onTransferComplete: (success) => {
      setStatus(success ? 'done' : 'error')
      if (success) {
        setProgress((prev) => prev ? { ...prev, verified: true } : prev)
      } else {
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
    setTabWarning(false)
  }, [])

  const handleGenerateLink = () => {
    if (!selectedFile) return
    createRoom(roomId)
    setShareLink(`${window.location.origin}/room/${roomId}`)
    setStatus('waiting')
  }

  // Re-share: re-register the same room and wait for the receiver to rejoin.
  // The share link URL hasn't changed so the receiver just needs to refresh.
  const handleReshare = () => {
    cleanup()
    setProgress(null)
    setTransferError('')
    setTabWarning(false)
    rejoinRoom(roomId)
    setStatus('waiting')
  }

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareLink)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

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

  const showProgress =
    progress !== null && (status === 'transferring' || status === 'done' || status === 'error')

  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-lg space-y-8">

        <div className="text-center space-y-2">
          <h1 className="text-4xl font-bold tracking-tight">P2P WebShare</h1>
          <p className="text-gray-400 text-sm">
            Drop a file. Share the link. Direct browser-to-browser transfer.
          </p>
        </div>

        {/* Tab-hidden warning */}
        {tabWarning && (
          <div className="bg-yellow-900/50 border border-yellow-600 rounded-xl px-4 py-3 text-yellow-300 text-sm text-center">
            ⚠️ Keep this tab active during transfer — browsers may throttle background tabs.
          </div>
        )}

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
            {/* Link row */}
            <div className="bg-gray-800 rounded-xl p-4 flex items-center gap-3">
              <p className="text-sm text-indigo-300 truncate flex-1">{shareLink}</p>
              <button
                onClick={handleCopyLink}
                className="text-xs bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 rounded-lg transition-colors shrink-0"
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
              <button
                onClick={() => setShowQR((v) => !v)}
                className="text-xs bg-gray-700 hover:bg-gray-600 px-3 py-1.5 rounded-lg transition-colors shrink-0"
              >
                QR
              </button>
            </div>

            {/* QR code */}
            {showQR && (
              <div className="flex justify-center bg-gray-800 rounded-xl p-4">
                <QRCode value={shareLink} size={160} />
              </div>
            )}

            {/* Status indicator */}
            {status !== 'idle' && (
              <div className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full shrink-0 ${statusConfig[status].color}`} />
                <p className="text-sm text-gray-400">{statusConfig[status].text}</p>
              </div>
            )}

            {/* Re-share button after disconnect */}
            {status === 'disconnected' && (
              <button
                onClick={handleReshare}
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl transition-colors"
              >
                Re-share (receiver can rejoin with same link)
              </button>
            )}

            {/* Progress panel */}
            {showProgress && (
              <TransferProgressPanel progress={progress!} role="sender" />
            )}
          </div>
        )}

      </div>
    </div>
  )
}