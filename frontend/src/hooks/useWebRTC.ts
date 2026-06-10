import { useRef, useCallback } from 'react'

// Google's free public STUN server
// Helps each peer discover its own public IP address
const ICE_SERVERS = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
}

interface UseWebRTCOptions {
  onConnectionStateChange?: (state: string) => void
  onDataChannelOpen?: (channel: RTCDataChannel) => void
  onDataChannelMessage?: (event: MessageEvent) => void
}

export function useWebRTC(
  sendSignal: (type: string, data: unknown) => void,
  options: UseWebRTCOptions
) {
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null)
  const dataChannelRef = useRef<RTCDataChannel | null>(null)

  // ICE candidates that arrived before remote description was set
  // We buffer them and add them once the remote description is ready
  const iceCandidateBuffer = useRef<RTCIceCandidateInit[]>([])
  const remoteDescriptionSet = useRef(false)

  const onConnectionStateChangeRef = useRef(options.onConnectionStateChange)
  const onDataChannelOpenRef = useRef(options.onDataChannelOpen)
  const onDataChannelMessageRef = useRef(options.onDataChannelMessage)

  // Keep refs current without re-creating the WebRTC setup
  const updateRefs = useCallback(() => {
    onConnectionStateChangeRef.current = options.onConnectionStateChange
    onDataChannelOpenRef.current = options.onDataChannelOpen
    onDataChannelMessageRef.current = options.onDataChannelMessage
  }, [options.onConnectionStateChange, options.onDataChannelOpen, options.onDataChannelMessage])
  updateRefs()

  // Shared setup applied to every RTCPeerConnection regardless of role
  const setupPeerConnection = useCallback((pc: RTCPeerConnection) => {

    // Fires whenever a new ICE candidate is discovered locally
    // We forward it to the other peer via the signaling server
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal('ice-candidate', event.candidate.toJSON())
      }
    }

    // Fires when the overall connection state changes
    pc.onconnectionstatechange = () => {
      console.log('[WebRTC] Connection state:', pc.connectionState)
      onConnectionStateChangeRef.current?.(pc.connectionState)
    }

    pc.oniceconnectionstatechange = () => {
      console.log('[WebRTC] ICE state:', pc.iceConnectionState)
    }

  }, [sendSignal])

  // ── SENDER calls this after peer-joined ─────────────────────
  const startAsInitiator = useCallback(async () => {
    const pc = new RTCPeerConnection(ICE_SERVERS)
    peerConnectionRef.current = pc
    setupPeerConnection(pc)

    // Sender creates the data channel
    // The receiver gets it via the ondatachannel event (below in handleSignal)
    const channel = pc.createDataChannel('fileTransfer')
    dataChannelRef.current = channel

    channel.onopen = () => {
      console.log('[DataChannel] Open (sender)')
      onDataChannelOpenRef.current?.(channel)
    }
    channel.onmessage = (e) => onDataChannelMessageRef.current?.(e)
    channel.onerror = (e) => console.error('[DataChannel] Error:', e)

    // Create offer → set as local description → send to receiver
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    sendSignal('offer', offer)
    console.log('[WebRTC] Offer sent')

  }, [setupPeerConnection, sendSignal])

  // ── Handles all incoming signaling messages ──────────────────
  const handleSignal = useCallback(async (type: string, data: unknown) => {
    console.log('[Signal received]', type)

    if (type === 'offer') {
      // ── RECEIVER handles the offer ───────────────────────────
      const pc = new RTCPeerConnection(ICE_SERVERS)
      peerConnectionRef.current = pc
      setupPeerConnection(pc)

      // Receiver gets the data channel handed to it by the sender
      pc.ondatachannel = (event) => {
        const channel = event.channel
        dataChannelRef.current = channel

        channel.onopen = () => {
          console.log('[DataChannel] Open (receiver)')
          onDataChannelOpenRef.current?.(channel)
        }
        channel.onmessage = (e) => onDataChannelMessageRef.current?.(e)
        channel.onerror = (e) => console.error('[DataChannel] Error:', e)
      }

      await pc.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit))
      remoteDescriptionSet.current = true

      // Flush any ICE candidates that arrived before the offer
      for (const candidate of iceCandidateBuffer.current) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate))
      }
      iceCandidateBuffer.current = []

      // Create answer → set local description → send back to sender
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      sendSignal('answer', answer)
      console.log('[WebRTC] Answer sent')

    } else if (type === 'answer') {
      // ── SENDER receives the answer ───────────────────────────
      const pc = peerConnectionRef.current
      if (!pc) return
      await pc.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit))
      remoteDescriptionSet.current = true

      // Flush buffered ICE candidates
      for (const candidate of iceCandidateBuffer.current) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate))
      }
      iceCandidateBuffer.current = []

    } else if (type === 'ice-candidate') {
      // ── Both peers handle incoming ICE candidates ────────────
      const pc = peerConnectionRef.current
      if (!pc) return

      if (remoteDescriptionSet.current) {
        // Safe to add immediately
        await pc.addIceCandidate(new RTCIceCandidate(data as RTCIceCandidateInit))
      } else {
        // Remote description not set yet — buffer for later
        iceCandidateBuffer.current.push(data as RTCIceCandidateInit)
        console.log('[WebRTC] ICE candidate buffered')
      }
    }

  }, [setupPeerConnection, sendSignal])

  const cleanup = useCallback(() => {
    dataChannelRef.current?.close()
    peerConnectionRef.current?.close()
    dataChannelRef.current = null
    peerConnectionRef.current = null
    remoteDescriptionSet.current = false
    iceCandidateBuffer.current = []
  }, [])

  return {
    startAsInitiator,
    handleSignal,
    cleanup,
    getDataChannel: () => dataChannelRef.current,
  }
}