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
  // Track whether this socket is acting as sender or receiver
  // so we can re-register the correct role after a reconnect
  const roleRef = useRef<'sender' | 'receiver' | null>(null)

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

  useEffect(() => {
    const socket = io(SIGNALING_URL, {
      // ── Reconnection settings ──────────────────────────────────────────
      // Socket.io will automatically try to reconnect if the connection drops
      // (e.g. phone screen off, tab backgrounded on mobile, network blip).
      reconnection: true,
      reconnectionAttempts: 10,        // try up to 10 times before giving up
      reconnectionDelay: 1000,         // start with 1s delay
      reconnectionDelayMax: 5000,      // cap at 5s between attempts
      timeout: 20000,                  // connection timeout
    })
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

    socket.on('room-not-found', ({ roomId }: { roomId: string }) => {
      onRoomNotFoundRef.current?.(roomId)
    })

    // ── Auto re-register room after reconnect ──────────────────────────────
    // When the socket reconnects (after mobile background / network drop),
    // the server has forgotten this socket. Re-emit the room registration
    // so the server knows who this peer is again.
    socket.on('reconnect', () => {
      console.log('[Signaling] Reconnected to server. Re-registering room...')
      const roomId = roomIdRef.current
      const role = roleRef.current
      if (!roomId || !role) return

      if (role === 'sender') {
        socket.emit('rejoin-room', { roomId })
      } else if (role === 'receiver') {
        socket.emit('join-room', { roomId })
      }
    })

    socket.on('disconnect', (reason) => {
      console.log('[Signaling] Disconnected:', reason)
    })

    socket.on('connect_error', (err) => {
      console.warn('[Signaling] Connection error:', err.message)
    })

    return () => {
      socket.disconnect()
      socketRef.current = null
    }
  }, [])

  const createRoom = useCallback((roomId: string) => {
    roomIdRef.current = roomId
    roleRef.current = 'sender'
    socketRef.current?.emit('create-room', { roomId })
  }, [])

  const joinRoom = useCallback((roomId: string) => {
    roomIdRef.current = roomId
    roleRef.current = 'receiver'
    socketRef.current?.emit('join-room', { roomId })
  }, [])

  const rejoinRoom = useCallback((roomId: string) => {
    roomIdRef.current = roomId
    roleRef.current = 'sender'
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