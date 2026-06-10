import { useEffect, useState, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import { useSignaling } from '../hooks/useSignaling'
import { useWebRTC } from '../hooks/useWebRTC'
import type { TransferProgress } from '../hooks/useWebRTC'
import { TransferProgressPanel } from './Home'

type Status =
  | 'connecting' | 'handshaking' | 'connected'
  | 'receiving' | 'verifying' | 'done' | 'error' | 'disconnected'

export default function Room() {
  const { roomId } = useParams<{ roomId: string }>()
  const [status, setStatus] = useState<Status>('connecting')
  const [progress, setProgress] = useState<TransferProgress | null>(null)
  const [transferError, setTransferError] = useState('')

  const onSignalHandler = useCallback((type: string, data: unknown) => {
    handleSignal(type, data)
  }, [])

  const { joinRoom, sendSignal } = useSignaling({
    onPeerDisconnected: () => setStatus('disconnected'),
    onSignal: onSignalHandler,
  })

  const { handleSignal, cleanup } = useWebRTC(sendSignal, {
    onConnectionStateChange: (state) => {
      if (state === 'disconnected' || state === 'failed') {
        setStatus('disconnected')
        cleanup()
      }
    },
    onDataChannelOpen: () => {
      setStatus('connected')
    },
    onTransferProgress: (p) => {
      setProgress(p)
      // Switch to 'verifying' on the final progress tick before done fires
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
  })

  useEffect(() => {
    if (!roomId) return
    joinRoom(roomId)
    setStatus('handshaking')
    return () => cleanup()
  }, [roomId])

  const statusConfig: Record<Status, { color: string; text: string }> = {
    connecting:   { color: 'bg-yellow-400 animate-pulse', text: 'Connecting to room...' },
    handshaking:  { color: 'bg-blue-400 animate-pulse',   text: 'Room found — establishing secure connection...' },
    connected:    { color: 'bg-green-400 animate-pulse',  text: 'Connected! Waiting for transfer to begin...' },
    receiving:    { color: 'bg-blue-400 animate-pulse',   text: 'Receiving file...' },
    verifying:    { color: 'bg-yellow-400 animate-pulse', text: 'Verifying file integrity (SHA-256)...' },
    done:         { color: 'bg-green-400',                text: 'Transfer complete! Your download has started.' },
    error:        { color: 'bg-red-400',                  text: transferError || 'Transfer failed.' },
    disconnected: { color: 'bg-red-400',                  text: 'Sender has disconnected.' },
  }

  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-lg space-y-6 text-center">

        <h1 className="text-4xl font-bold tracking-tight">P2P WebShare</h1>
        <p className="text-gray-400 text-sm">
          Room: <span className="text-indigo-400 font-mono">{roomId}</span>
        </p>

        <div className="bg-gray-800 rounded-xl p-8 space-y-4">
          <div className={`w-4 h-4 rounded-full mx-auto ${statusConfig[status].color}`} />
          <p className="text-lg font-medium">{statusConfig[status].text}</p>
        </div>

        {progress && (status === 'receiving' || status === 'verifying' || status === 'done') && (
          <TransferProgressPanel progress={progress} role="receiver" />
        )}

      </div>
    </div>
  )
}