import { useState, useCallback, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import DropZone from '../components/DropZone'
import { TransferProgressPanel } from '../components/TransferProgressPanel'
import { QRCode } from '../components/QRCode'
import { useSignaling } from '../hooks/useSignaling'
import { useWebRTC } from '../hooks/useWebRTC'
import { generateEncryptionKey, exportKeyToBase64 } from '../utils/crypto'
import type { TransferProgress } from '../hooks/useWebRTC'

function generateRoomId(): string {
  return Math.random().toString(36).substring(2, 10)
}

type Status =
  | 'idle' | 'waiting' | 'connecting' | 'connected'
  | 'transferring' | 'done' | 'error' | 'disconnected'

export default function Home() {
  const navigate = useNavigate()

  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [shareLink, setShareLink] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [roomId] = useState(generateRoomId)
  const [progress, setProgress] = useState<TransferProgress | null>(null)
  const [transferError, setTransferError] = useState('')
  const [copied, setCopied] = useState(false)
  const [showQR, setShowQR] = useState(false)
  const [tabWarning, setTabWarning] = useState(false)
  const [encryptionEnabled, setEncryptionEnabled] = useState(true)
  const [joinRoomInput, setJoinRoomInput] = useState('')

  const encryptionKeyRef = useRef<CryptoKey | null>(null)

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
    encryptionKeyRef,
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
    encryptionKeyRef.current = null
  }, [])

  const handleGenerateLink = async () => {
    if (!selectedFile) return

    let link = `${window.location.origin}/room/${roomId}`

    if (encryptionEnabled) {
      const key = await generateEncryptionKey()
      encryptionKeyRef.current = key
      const keyBase64 = await exportKeyToBase64(key)
      link = `${link}#key=${keyBase64}`
    } else {
      encryptionKeyRef.current = null
    }

    createRoom(roomId)
    setShareLink(link)
    setStatus('waiting')
  }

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

  const handleJoinRoom = () => {
    const id = joinRoomInput.trim()
    if (!id) return
    navigate(`/room/${id}`)
  }

  const statusConfig: Record<Status, { color: string; text: string }> = {
    idle:         { color: 'bg-gray-500',                 text: '' },
    waiting:      { color: 'bg-yellow-400 animate-pulse', text: 'Waiting for receiver to open the link...' },
    connecting:   { color: 'bg-blue-400 animate-pulse',   text: 'Peer found — establishing connection...' },
    connected:    { color: 'bg-green-400 animate-pulse',  text: 'Connected! Starting transfer...' },
    transferring: { color: 'bg-blue-400 animate-pulse',   text: 'Transferring...' },
    done:         { color: 'bg-green-400',                text: encryptionEnabled ? 'Transfer complete! 🔐 Encrypted.' : 'Transfer complete!' },
    error:        { color: 'bg-red-400',                  text: transferError || 'Transfer failed.' },
    disconnected: { color: 'bg-red-400',                  text: 'Peer disconnected.' },
  }

  const showProgress =
    progress !== null && (status === 'transferring' || status === 'done' || status === 'error')

  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-lg space-y-8">

        {/* Header */}
        <div className="text-center space-y-2">
          <h1 className="text-4xl font-bold tracking-tight">P2P WebShare</h1>
          <p className="text-gray-400 text-sm">
            Drop a file. Share the link. Direct browser-to-browser transfer.
          </p>
        </div>

        {tabWarning && (
          <div className="bg-yellow-900/50 border border-yellow-600 rounded-xl px-4 py-3 text-yellow-300 text-sm text-center">
            ⚠️ Keep this tab active during transfer — browsers may throttle background tabs.
          </div>
        )}

        {/* Drop zone */}
        <DropZone onFileDrop={handleFileDrop} />

        {selectedFile && (
          <div className="bg-gray-800 rounded-xl p-4 space-y-1">
            <p className="text-sm font-medium text-white truncate">{selectedFile.name}</p>
            <p className="text-xs text-gray-400">
              {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
            </p>
          </div>
        )}

        {/* Encryption toggle — only shown before link is generated */}
        {selectedFile && !shareLink && (
          <div className="bg-gray-800 rounded-xl p-4 flex items-center justify-between">
            <div>
              <p className="text-sm text-white font-medium">End-to-end encryption</p>
              <p className="text-xs text-gray-400 mt-0.5">
                {encryptionEnabled
                  ? 'AES-256-GCM. Key embedded in URL — never sent to server.'
                  : 'Disabled. Anyone with the Room ID can receive the file.'}
              </p>
            </div>
            {/* Toggle switch */}
            <button
              onClick={() => setEncryptionEnabled((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                encryptionEnabled ? 'bg-indigo-600' : 'bg-gray-600'
              }`}
              aria-label="Toggle encryption"
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                  encryptionEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        )}

        {selectedFile && !shareLink && (
          <button
            onClick={handleGenerateLink}
            className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl transition-colors"
          >
            {encryptionEnabled ? '🔐 Generate Encrypted Share Link' : 'Generate Share Link'}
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
                {copied ? 'Copied!' : 'Copy'}
              </button>
              <button
                onClick={() => setShowQR((v) => !v)}
                className="text-xs bg-gray-700 hover:bg-gray-600 px-3 py-1.5 rounded-lg transition-colors shrink-0"
              >
                QR
              </button>
            </div>

            {showQR && (
              <div className="flex justify-center bg-gray-800 rounded-xl p-4">
                <QRCode value={shareLink} size={160} />
              </div>
            )}

            {/* Encryption notice */}
            {encryptionEnabled && (
              <div className="bg-gray-900 border border-indigo-800 rounded-xl px-4 py-2">
                <p className="text-xs text-indigo-300">
                  🔐 The decryption key is in the URL after <code className="text-indigo-400">#</code> — it never leaves the browser and is never sent to any server. Share the full link, not just the Room ID.
                </p>
              </div>
            )}

            {status !== 'idle' && (
              <div className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full shrink-0 ${statusConfig[status].color}`} />
                <p className="text-sm text-gray-400">{statusConfig[status].text}</p>
              </div>
            )}

            {status === 'disconnected' && (
              <button
                onClick={handleReshare}
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl transition-colors"
              >
                Re-share (receiver can rejoin with same link)
              </button>
            )}

            {showProgress && (
              <TransferProgressPanel progress={progress!} role="sender" />
            )}
          </div>
        )}

        {/* Divider */}
        <div className="flex items-center gap-4">
          <div className="flex-1 h-px bg-gray-700" />
          <span className="text-xs text-gray-500 uppercase tracking-widest">or join a room</span>
          <div className="flex-1 h-px bg-gray-700" />
        </div>

        {/* Join section */}
        <div className="bg-gray-800 rounded-xl p-4 space-y-3">
          <p className="text-sm text-gray-300">Have a Room ID? Enter it to receive a file.</p>
          <div className="flex gap-2">
            <input
              type="text"
              value={joinRoomInput}
              onChange={(e) => setJoinRoomInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleJoinRoom()}
              placeholder="e.g. abc12345"
              className="flex-1 bg-gray-700 text-white text-sm rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500 placeholder-gray-500 font-mono"
            />
            <button
              onClick={handleJoinRoom}
              disabled={!joinRoomInput.trim()}
              className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
            >
              Join
            </button>
          </div>
          <p className="text-xs text-gray-500">
            Note: For encrypted transfers, use the full share link — the encryption key is embedded in the URL.
          </p>
        </div>

      </div>
    </div>
  )
}