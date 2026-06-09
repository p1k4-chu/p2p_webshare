import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { io } from 'socket.io-client'

const SIGNALING_URL = 'http://localhost:3001'

export default function Room() {
  const { roomId } = useParams<{ roomId: string }>()
  const [status, setStatus] = useState<string>('connecting')

  useEffect(() => {
    if (!roomId) return

    const socket = io(SIGNALING_URL)

    socket.on('connect', () => {
      console.log('Receiver connected to signaling server:', socket.id)
      socket.emit('join-room', { roomId })
    })

    socket.on('room-joined', () => {
      setStatus('joined')
      console.log('Successfully joined room:', roomId)
    })

    socket.on('room-error', ({ message }: { message: string }) => {
      setStatus('error')
      console.error('Room error:', message)
    })

    socket.on('peer-disconnected', () => {
      setStatus('sender-disconnected')
    })

    return () => {
      socket.disconnect()
    }
  }, [roomId])

  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-lg space-y-6 text-center">

        <h1 className="text-4xl font-bold tracking-tight">P2P WebShare</h1>
        <p className="text-gray-400 text-sm">Room: <span className="text-indigo-400 font-mono">{roomId}</span></p>

        <div className="bg-gray-800 rounded-xl p-8 space-y-4">
          <div className={`w-4 h-4 rounded-full mx-auto ${
            status === 'joined' ? 'bg-green-400' :
            status === 'error' || status === 'sender-disconnected' ? 'bg-red-400' :
            'bg-yellow-400 animate-pulse'
          }`} />
          <p className="text-lg font-medium">
            {status === 'connecting' && 'Connecting to room...'}
            {status === 'joined' && 'Connected to sender! Ready to receive.'}
            {status === 'error' && 'Room not found. The link may be invalid.'}
            {status === 'sender-disconnected' && 'Sender has disconnected.'}
          </p>
          <p className="text-sm text-gray-500">
            {status === 'joined' && 'File transfer will begin shortly.'}
          </p>
        </div>

      </div>
    </div>
  )
}