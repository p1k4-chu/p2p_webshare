import { useEffect, useRef, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'

const SIGNALING_URL = 'http://localhost:3001'

interface UseSignalingOptions {
  onPeerJoined?: () => void
  onPeerDisconnected?: () => void
  onSignal?: (type: string, data: unknown) => void
}

export function useSignaling(options: UseSignalingOptions) {
  const socketRef = useRef<Socket | null>(null)
  const roomIdRef = useRef<string | null>(null)

  // Store latest callbacks in refs so they never go stale
  // inside socket event listeners
  const onPeerJoinedRef = useRef(options.onPeerJoined)
  const onPeerDisconnectedRef = useRef(options.onPeerDisconnected)
  const onSignalRef = useRef(options.onSignal)

  useEffect(() => {
    onPeerJoinedRef.current = options.onPeerJoined
    onPeerDisconnectedRef.current = options.onPeerDisconnected
    onSignalRef.current = options.onSignal
  })

  // Connect and set up all event listeners once
  useEffect(() => {
    const socket = io(SIGNALING_URL)
    socketRef.current = socket

    socket.on('peer-joined', () => {
      onPeerJoinedRef.current?.()
    })

    socket.on('peer-disconnected', () => {
      onPeerDisconnectedRef.current?.()
    })

    // All WebRTC signaling messages come through this single event
    socket.on('signal', ({ type, data }: { type: string; data: unknown }) => {
      onSignalRef.current?.(type, data)
    })

    return () => {
      socket.disconnect()
      socketRef.current = null
    }
  }, []) // runs once on mount

  const createRoom = useCallback((roomId: string) => {
    roomIdRef.current = roomId
    socketRef.current?.emit('create-room', { roomId })
  }, [])

  const joinRoom = useCallback((roomId: string) => {
    roomIdRef.current = roomId
    socketRef.current?.emit('join-room', { roomId })
  }, [])

  // Used to forward WebRTC negotiation messages to the other peer
  const sendSignal = useCallback((type: string, data: unknown) => {
    socketRef.current?.emit('signal', {
      roomId: roomIdRef.current,
      type,
      data,
    })
  }, [])

  return { createRoom, joinRoom, sendSignal }
}