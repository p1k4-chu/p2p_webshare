import { useEffect, useRef, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'

const SIGNALING_URL = import.meta.env.VITE_SIGNALING_URL ?? 'http://localhost:3001'

interface UseSignalingOptions {
  onPeerJoined?: () => void
  onPeerDisconnected?: () => void
  onSignal?: (type: string, data: unknown) => void
  onRoomNotFound?: (roomId: string) => void
}

export function useSignaling(options: UseSignalingOptions) {
  const socketRef = useRef<Socket | null>(null)
  const roomIdRef = useRef<string | null>(null)

  // Callback refs — never go stale inside socket listeners
  const onPeerJoinedRef = useRef(options.onPeerJoined)
  const onPeerDisconnectedRef = useRef(options.onPeerDisconnected)
  const onSignalRef = useRef(options.onSignal)
  const onRoomNotFoundRef = useRef(options.onRoomNotFound)

  useEffect(() => {
    onPeerJoinedRef.current = options.onPeerJoined
    onPeerDisconnectedRef.current = options.onPeerDisconnected
    onSignalRef.current = options.onSignal
    onRoomNotFoundRef.current = options.onRoomNotFound
  })

  // Connect once on mount and register all server-event listeners
  useEffect(() => {
    const socket = io(SIGNALING_URL)
    socketRef.current = socket

    socket.on('peer-joined', () => {
      onPeerJoinedRef.current?.()
    })

    socket.on('peer-disconnected', () => {
      onPeerDisconnectedRef.current?.()
    })

    socket.on('signal', ({ type, data }: { type: string; data: unknown }) => {
      onSignalRef.current?.(type, data)
    })

    // Fired when a receiver opens a link for a room that no longer exists
    socket.on('room-not-found', ({ roomId }: { roomId: string }) => {
      onRoomNotFoundRef.current?.(roomId)
    })

    return () => {
      socket.disconnect()
      socketRef.current = null
    }
  }, [])

  const createRoom = useCallback((roomId: string) => {
    roomIdRef.current = roomId
    socketRef.current?.emit('create-room', { roomId })
  }, [])

  const joinRoom = useCallback((roomId: string) => {
    roomIdRef.current = roomId
    socketRef.current?.emit('join-room', { roomId })
  }, [])

  // Sender re-registers after a disconnect — same roomId, new socket session
  const rejoinRoom = useCallback((roomId: string) => {
    roomIdRef.current = roomId
    socketRef.current?.emit('rejoin-room', { roomId })
  }, [])

  const sendSignal = useCallback((type: string, data: unknown) => {
    socketRef.current?.emit('signal', {
      roomId: roomIdRef.current,
      type,
      data,
    })
  }, [])

  return { createRoom, joinRoom, rejoinRoom, sendSignal }
}