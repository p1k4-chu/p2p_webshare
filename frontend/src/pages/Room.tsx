import { useEffect, useState, useCallback, useRef } from 'react'
import { useParams } from 'react-router-dom'
import { useSignaling } from '../hooks/useSignaling'
import { useWebRTC } from '../hooks/useWebRTC'
import type { TransferProgress } from '../hooks/useWebRTC'
import { TransferProgressPanel } from '../components/TransferProgressPanel'
import { importKeyFromBase64 } from '../utils/crypto'

type Status =
  | 'connecting' | 'handshaking' | 'connected'
  | 'receiving' | 'verifying' | 'done' | 'error'
  | 'disconnected' | 'not-found' | 'timeout'

export default function Room() {
  const { roomId } = useParams<{ roomId: string }>()
  const [status, setStatus] = useState<Status>('connecting')
  const [progress, setProgress] = useState<TransferProgress | null>(null)
  const [transferError, setTransferError] = useState('')
  const [tabWarning, setTabWarning] = useState(false)
  const [slowHandshake, setSlowHandshake] = useState(false)
  const handshakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Holds the ready-to-download blob after transfer + verification
  const [downloadBlob, setDownloadBlob] = useState<{ blob: Blob; fileName: string } | null>(null)

  // Encryption key — parsed from URL hash once on mount
  const encryptionKeyRef = useRef<CryptoKey | null>(null)
  const [isEncrypted, setIsEncrypted] = useState(false)

  // Parse the key from URL hash on mount
  useEffect(() => {
    const hash = window.location.hash // e.g. "#key=base64string"
    const match = hash.match(/[#&]key=([^&]+)/)
    if (match) {
      const keyBase64 = match[1]
      setIsEncrypted(true)
      importKeyFromBase64(keyBase64)
        .then((key) => {
          encryptionKeyRef.current = key
          console.log('[Crypto] Decryption key loaded from URL hash.')
        })
        .catch((err) => {
          console.error('[Crypto] Failed to import key from URL hash:', err)
        })
    }
  }, [])

  useEffect(() => {
    const handleVisibility = () => {
      if (
        document.visibilityState === 'hidden' &&
        (status === 'receiving' || status === 'connected')
      ) {
        setTabWarning(true)
      } else {
        setTabWarning(false)
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [status])

  const onSignalHandler = useCallback((type: string, data: unknown) => {
    handleSignal(type, data)
  }, [])

  const { joinRoom, sendSignal } = useSignaling({
    onPeerDisconnected: () => {
      setStatus('disconnected')
      cleanup()
    },
    onSignal: onSignalHandler,
    onRoomNotFound: () => {
      setStatus('not-found')
    },
  })

  const { handleSignal, cleanup } = useWebRTC(sendSignal, {
    encryptionKeyRef,
    onConnectionStateChange: (state) => {
      if (state === 'disconnected' || state === 'failed') {
        setStatus('disconnected')
        cleanup()
      }
    },
    onDataChannelOpen: () => {
      if (handshakeTimerRef.current) {
        clearTimeout(handshakeTimerRef.current)
        handshakeTimerRef.current = null
      }
      setSlowHandshake(false)
      setStatus('connected')
    },
    onTransferProgress: (p) => {
      setProgress(p)
      if (p.percentComplete === 100 && p.verified === null) {
        setStatus('verifying')
      } else if (p.percentComplete < 100) {
        setStatus('receiving')
      }
    },
    onTransferComplete: (success, fileName) => {
      if (success) {
        setStatus('done')
      } else {
        setStatus('error')
        setTransferError(`SHA-256 mismatch — "${fileName}" may be corrupted.`)
      }
    },
    onMetadataTimeout: () => {
      setStatus('timeout')
      cleanup()
    },
    // NEW: blob is ready — store it for the download button
    onBlobReady: (blob, fileName) => {
      setDownloadBlob({ blob, fileName })
    },
  })

  useEffect(() => {
    if (!roomId) return
    joinRoom(roomId)
    setStatus('handshaking')

    handshakeTimerRef.current = setTimeout(() => {
      setSlowHandshake(true)
    }, 10_000)

    return () => {
      if (handshakeTimerRef.current) clearTimeout(handshakeTimerRef.current)
      cleanup()
    }
  }, [roomId])

  const handleDownload = () => {
    if (!downloadBlob) return
    const url = URL.createObjectURL(downloadBlob.blob)
    const a = document.createElement('a')
    a.href = url
    a.download = downloadBlob.fileName
    a.click()
    URL.revokeObjectURL(url)
  }

  const statusConfig: Record<Status, { color: string; text: string }> = {
    connecting:   { color: 'bg-yellow-400 animate-pulse', text: 'Connecting to room...' },
    handshaking:  { color: 'bg-blue-400 animate-pulse',   text: 'Room found — establishing secure connection...' },
    connected:    { color: 'bg-green-400 animate-pulse',  text: 'Connected! Waiting for transfer to begin...' },
    receiving:    { color: 'bg-blue-400 animate-pulse',   text: 'Receiving file...' },
    verifying:    { color: 'bg-yellow-400 animate-pulse', text: 'Verifying file integrity (SHA-256)...' },
    done:         { color: 'bg-green-400',                text: 'Transfer complete! File is ready to download.' },
    error:        { color: 'bg-red-400',                  text: transferError || 'Transfer failed.' },
    disconnected: { color: 'bg-red-400',                  text: 'Sender has disconnected.' },
    'not-found':  { color: 'bg-red-400',                  text: 'This link has expired or the sender has left.' },
    timeout:      { color: 'bg-red-400',                  text: 'Connected but no file arrived — sender may have crashed.' },
  }

  const showProgress =
    progress !== null &&
    (status === 'receiving' || status === 'verifying' || status === 'done' || status === 'error')

  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-lg space-y-6 text-center">

        <h1 className="text-4xl font-bold tracking-tight">P2P WebShare</h1>
        <p className="text-gray-400 text-sm">
          Room: <span className="text-indigo-400 font-mono">{roomId}</span>
        </p>

        {isEncrypted && (
          <p className="text-xs text-indigo-400">🔐 End-to-end encrypted with AES-256-GCM</p>
        )}

        {tabWarning && (
          <div className="bg-yellow-900/50 border border-yellow-600 rounded-xl px-4 py-3 text-yellow-300 text-sm">
            ⚠️ Keep this tab active during transfer — browsers may throttle background tabs.
          </div>
        )}

        <div className="bg-gray-800 rounded-xl p-8 space-y-4">
          <div className={`w-4 h-4 rounded-full mx-auto ${statusConfig[status].color}`} />
          <p className="text-lg font-medium">{statusConfig[status].text}</p>

          {slowHandshake && status === 'handshaking' && (
            <p className="text-xs text-gray-500">
              Still waiting… make sure the sender has the link open and hasn't closed the tab.
            </p>
          )}

          {status === 'not-found' && (
            <p className="text-sm text-gray-400">
              Ask the sender for a new link — this room no longer exists.
            </p>
          )}
          {status === 'disconnected' && (
            <p className="text-sm text-gray-400">
              The sender may rejoin with the same link. Refresh this page to retry.
            </p>
          )}
          {status === 'timeout' && (
            <p className="text-sm text-gray-400">
              Try refreshing this page. If the problem persists, ask the sender for a new link.
            </p>
          )}

          {/* Download button — appears once file is verified and ready */}
          {status === 'done' && downloadBlob && (
            <button
              onClick={handleDownload}
              className="w-full bg-green-600 hover:bg-green-500 text-white font-semibold py-3 rounded-xl transition-colors mt-2"
            >
              ⬇ Save file {downloadBlob.fileName}
            </button>
          )}
        </div>

        {showProgress && (
          <TransferProgressPanel progress={progress!} role="receiver" />
        )}

      </div>
    </div>
  )
}