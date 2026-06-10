import { useEffect, useState, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import { useSignaling } from '../hooks/useSignaling'
import { useWebRTC } from '../hooks/useWebRTC'

type Status = 'connecting' | 'handshaking' | 'connected' | 'error' | 'disconnected'

export default function Room() {
  const { roomId } = useParams<{ roomId: string }>()
  const [status, setStatus] = useState<Status>('connecting')

  const onSignalHandler = useCallback((type: string, data: unknown) => {
    handleSignal(type, data)
  }, [])  // handleSignal reference is stable — safe to use after declaration below

  const { joinRoom, sendSignal } = useSignaling({
    onPeerDisconnected: () => setStatus('disconnected'),
    onSignal: onSignalHandler,
  })

  const { handleSignal, cleanup } = useWebRTC(sendSignal, {
    onConnectionStateChange: (state) => {
      if (state === 'connected') setStatus('connected')
      if (state === 'disconnected' || state === 'failed') {
        setStatus('disconnected')
        cleanup()
      }
    },
    onDataChannelOpen: () => {
      console.log('[Room] Data channel open — ready to receive')
      setStatus('connected')
    },
    onDataChannelMessage: (event) => {
      // Phase 3 will handle incoming messages
      console.log('[Room] Message received:', event.data)
    },
  })

  useEffect(() => {
    if (!roomId) return
    joinRoom(roomId)
    setStatus('handshaking')
    return () => cleanup()
  }, [roomId])

  const statusConfig = {
    connecting:  { color: 'bg-yellow-400 animate-pulse', text: 'Connecting to room...' },
    handshaking: { color: 'bg-blue-400 animate-pulse',   text: 'Room found — establishing secure connection...' },
    connected:   { color: 'bg-green-400',                text: 'Connected! Waiting for file transfer to begin.' },
    error:       { color: 'bg-red-400',                  text: 'Room not found. The link may be invalid or expired.' },
    disconnected:{ color: 'bg-red-400',                  text: 'Sender has disconnected.' },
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

      </div>
    </div>
  )
}