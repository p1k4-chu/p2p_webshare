import { useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { io } from 'socket.io-client'
import DropZone from '../components/DropZone'

const SIGNALING_URL = 'http://localhost:3001'

function generateRoomId(): string {
  return Math.random().toString(36).substring(2, 10)
}

export default function Home() {
  const navigate = useNavigate()
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [shareLink, setShareLink] = useState<string>('')
  const [status, setStatus] = useState<string>('idle')

  const handleFileDrop = useCallback((file: File) => {
    setSelectedFile(file)
    setShareLink('')
    setStatus('idle')
  }, [])

  const handleGenerateLink = () => {
    if (!selectedFile) return

    const roomId = generateRoomId()
    const socket = io(SIGNALING_URL)

    socket.on('connect', () => {
      console.log('Connected to signaling server:', socket.id)
      socket.emit('create-room', { roomId })
    })

    socket.on('room-created', () => {
      const link = `${window.location.origin}/room/${roomId}`
      setShareLink(link)
      setStatus('waiting')
      console.log('Room created. Share link:', link)
    })

    socket.on('peer-joined', () => {
      setStatus('peer-joined')
      console.log('A receiver has joined the room!')
    })

    socket.on('peer-disconnected', () => {
      setStatus('peer-disconnected')
    })
  }

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareLink)
  }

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

        {/* Drop Zone */}
        <DropZone onFileDrop={handleFileDrop} />

        {/* File Info */}
        {selectedFile && (
          <div className="bg-gray-800 rounded-xl p-4 space-y-1">
            <p className="text-sm font-medium text-white truncate">{selectedFile.name}</p>
            <p className="text-xs text-gray-400">
              {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
            </p>
          </div>
        )}

        {/* Generate Link Button */}
        {selectedFile && !shareLink && (
          <button
            onClick={handleGenerateLink}
            className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-3 rounded-xl transition-colors"
          >
            Generate Share Link
          </button>
        )}

        {/* Share Link */}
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

            {/* Status Badge */}
            <div className="flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full ${
                status === 'peer-joined' ? 'bg-green-400' :
                status === 'peer-disconnected' ? 'bg-red-400' : 'bg-yellow-400 animate-pulse'
              }`} />
              <p className="text-sm text-gray-400">
                {status === 'waiting' && 'Waiting for receiver to open the link...'}
                {status === 'peer-joined' && 'Receiver connected! Ready to transfer.'}
                {status === 'peer-disconnected' && 'Receiver disconnected.'}
              </p>
            </div>
          </div>
        )}

      </div>
    </div>
  )
}