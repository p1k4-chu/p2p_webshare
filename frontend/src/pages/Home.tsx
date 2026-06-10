import { useState, useCallback } from 'react'
import DropZone from '../components/DropZone'
import { useSignaling } from '../hooks/useSignaling'
import { useWebRTC } from '../hooks/useWebRTC'

function generateRoomId(): string {
  return Math.random().toString(36).substring(2, 10)
}

type Status = 'idle' | 'waiting' | 'connecting' | 'connected' | 'disconnected'

export default function Home() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [shareLink, setShareLink] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [roomId] = useState(generateRoomId)

  // ── Step 1: declare a stable ref-based signal forwarder ─────
  // We need to pass onSignal to useSignaling, but handleSignal
  // comes from useWebRTC which isn't declared yet.
  // Solution: use a callback that reads handleSignal at call time,
  // not at declaration time — by the time it's called, everything is ready.
  const signalForwarder = useCallback((type: string, data: unknown) => {
    handleSignal(type, data)
  }, [])

  // ── Step 2: useSignaling — uses signalForwarder, not handleSignal directly
  const { sendSignal, createRoom } = useSignaling({
    onPeerJoined: () => {
      setStatus('connecting')
      startAsInitiator()
    },
    onPeerDisconnected: () => setStatus('disconnected'),
    onSignal: signalForwarder,
  })

  // ── Step 3: useWebRTC — declared after useSignaling, no issue now
  const { startAsInitiator, handleSignal, cleanup } = useWebRTC(sendSignal, {
    onConnectionStateChange: (state) => {
      if (state === 'connected') setStatus('connected')
      if (state === 'disconnected' || state === 'failed') {
        setStatus('disconnected')
        cleanup()
      }
    },
    onDataChannelOpen: () => {
      console.log('[Home] Data channel is open — ready to send file')
      setStatus('connected')
    },
    onDataChannelMessage: (event) => {
      console.log('[Home] Message received:', event.data)
    },
  })

  const handleFileDrop = useCallback((file: File) => {
    setSelectedFile(file)
    setShareLink('')
    setStatus('idle')
  }, [])

  const handleGenerateLink = () => {
    if (!selectedFile) return
    createRoom(roomId)
    const link = `${window.location.origin}/room/${roomId}`
    setShareLink(link)
    setStatus('waiting')
  }

  const handleCopyLink = () => navigator.clipboard.writeText(shareLink)

  const statusConfig = {
    idle:         { color: 'bg-gray-500',                 text: '' },
    waiting:      { color: 'bg-yellow-400 animate-pulse', text: 'Waiting for receiver to open the link...' },
    connecting:   { color: 'bg-blue-400 animate-pulse',   text: 'Peer found — establishing WebRTC connection...' },
    connected:    { color: 'bg-green-400',                text: 'Connected! Ready to transfer.' },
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
          <div className="space-y-3">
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
          </div>
        )}

      </div>
    </div>
  )
}