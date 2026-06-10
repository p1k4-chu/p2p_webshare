import { useRef, useCallback } from 'react'
import { computeSHA256 } from '../utils/crypto'
import { getChunk, getTotalChunks } from '../utils/fileChunker'

const ICE_SERVERS = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
}

// ── Message types sent over the data channel ─────────────────────────────────
export interface MetadataMessage {
  type: 'metadata'
  fileName: string
  fileSize: number
  totalChunks: number
  sha256: string
}

export interface DoneMessage {
  type: 'done'
}

export interface VerifiedMessage {
  type: 'verified'
  success: boolean
}

// ── Transfer progress info surfaced to the UI ─────────────────────────────────
export interface TransferProgress {
  fileName: string
  fileSize: number
  totalChunks: number
  chunksReceived: number   // receiver-side
  chunksSent: number       // sender-side
  percentComplete: number
  speedMBps: number
  verified: boolean | null // null = not checked yet
}

interface UseWebRTCOptions {
  onConnectionStateChange?: (state: string) => void
  onDataChannelOpen?: (channel: RTCDataChannel) => void
  onTransferProgress?: (progress: TransferProgress) => void
  onTransferComplete?: (success: boolean, fileName: string) => void
}

// How much the data channel send-buffer is allowed to fill before we pause
const MAX_BUFFER = 256 * 1024 // 256KB

export function useWebRTC(
  sendSignal: (type: string, data: unknown) => void,
  options: UseWebRTCOptions
) {
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null)
  const dataChannelRef = useRef<RTCDataChannel | null>(null)

  const iceCandidateBuffer = useRef<RTCIceCandidateInit[]>([])
  const remoteDescriptionSet = useRef(false)

  // ── Callback refs (avoids stale closures) ────────────────────────────────
  const onConnectionStateChangeRef = useRef(options.onConnectionStateChange)
  const onDataChannelOpenRef = useRef(options.onDataChannelOpen)
  const onTransferProgressRef = useRef(options.onTransferProgress)
  const onTransferCompleteRef = useRef(options.onTransferComplete)

  const updateRefs = useCallback(() => {
    onConnectionStateChangeRef.current = options.onConnectionStateChange
    onDataChannelOpenRef.current = options.onDataChannelOpen
    onTransferProgressRef.current = options.onTransferProgress
    onTransferCompleteRef.current = options.onTransferComplete
  }, [
    options.onConnectionStateChange,
    options.onDataChannelOpen,
    options.onTransferProgress,
    options.onTransferComplete,
  ])
  updateRefs()

  // ── Receiver-side state ───────────────────────────────────────────────────
  const receiverStateRef = useRef<{
    fileName: string
    fileSize: number
    totalChunks: number
    expectedHash: string
    chunkBuffer: ArrayBuffer[]
    chunksReceived: number
    bytesReceivedLastSecond: number
    speedIntervalId: ReturnType<typeof setInterval> | null
    transferStartTime: number
  } | null>(null)

  // ── Sender-side state ─────────────────────────────────────────────────────
  const senderStateRef = useRef<{
    file: File
    totalChunks: number
    chunksSent: number
    speedIntervalId: ReturnType<typeof setInterval> | null
    bytesSentLastSecond: number
  } | null>(null)

  // Stores the last sent file's name so the verified callback can reference it
  const lastSentFileNameRef = useRef<string>('')

  // ─────────────────────────────────────────────────────────────────────────
  // RECEIVER: handle incoming data channel messages
  // ─────────────────────────────────────────────────────────────────────────
  const handleIncomingMessage = useCallback(async (event: MessageEvent) => {

    // ── Binary message → it's a file chunk ──────────────────────────────
    if (event.data instanceof ArrayBuffer) {
      const state = receiverStateRef.current
      if (!state) return

      state.chunkBuffer.push(event.data)
      state.chunksReceived++
      state.bytesReceivedLastSecond += event.data.byteLength

      const percentComplete = Math.round(
        (state.chunksReceived / state.totalChunks) * 100
      )

      onTransferProgressRef.current?.({
        fileName: state.fileName,
        fileSize: state.fileSize,
        totalChunks: state.totalChunks,
        chunksReceived: state.chunksReceived,
        chunksSent: 0,
        percentComplete,
        speedMBps: 0, // updated by interval
        verified: null,
      })
      return
    }

    // ── JSON message → metadata or done ─────────────────────────────────
    let message: MetadataMessage | DoneMessage | VerifiedMessage
    try {
      message = JSON.parse(event.data as string)
    } catch {
      console.error('[DataChannel] Could not parse message:', event.data)
      return
    }

    if (message.type === 'metadata') {
      console.log('[Transfer] Metadata received:', message)

      // Start speed tracking interval
      const intervalId = setInterval(() => {
        const state = receiverStateRef.current
        if (!state) return
        const speed = state.bytesReceivedLastSecond / 1_000_000
        state.bytesReceivedLastSecond = 0
        onTransferProgressRef.current?.({
          fileName: state.fileName,
          fileSize: state.fileSize,
          totalChunks: state.totalChunks,
          chunksReceived: state.chunksReceived,
          chunksSent: 0,
          percentComplete: Math.round(
            (state.chunksReceived / state.totalChunks) * 100
          ),
          speedMBps: parseFloat(speed.toFixed(2)),
          verified: null,
        })
      }, 1000)

      receiverStateRef.current = {
        fileName: message.fileName,
        fileSize: message.fileSize,
        totalChunks: message.totalChunks,
        expectedHash: message.sha256,
        chunkBuffer: [],
        chunksReceived: 0,
        bytesReceivedLastSecond: 0,
        speedIntervalId: intervalId,
        transferStartTime: Date.now(),
      }
    }

    if (message.type === 'done') {
      const state = receiverStateRef.current
      if (!state) return

      // Stop speed interval
      if (state.speedIntervalId) clearInterval(state.speedIntervalId)

      console.log('[Transfer] All chunks received. Reassembling...')

      // ── Reassemble all chunks into one Blob ──────────────────────────
      const blob = new Blob(state.chunkBuffer)

      // ── Verify SHA-256 ────────────────────────────────────────────────
      console.log('[Transfer] Verifying SHA-256...')
      const assembledFile = new File([blob], state.fileName)
      const computedHash = await computeSHA256(assembledFile)
      const verified = computedHash === state.expectedHash

      console.log('[Transfer] Expected hash:', state.expectedHash)
      console.log('[Transfer] Computed hash:', computedHash)
      console.log('[Transfer] Verified:', verified)

      onTransferProgressRef.current?.({
        fileName: state.fileName,
        fileSize: state.fileSize,
        totalChunks: state.totalChunks,
        chunksReceived: state.chunksReceived,
        chunksSent: 0,
        percentComplete: 100,
        speedMBps: 0,
        verified,
      })

      onTransferCompleteRef.current?.(verified, state.fileName)

      // Notify the sender of verification result
      const verifiedMsg: VerifiedMessage = { type: 'verified', success: verified }
      dataChannelRef.current?.send(JSON.stringify(verifiedMsg))

      // ── Trigger auto-download if verified ────────────────────────────
      if (verified) {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = state.fileName
        a.click()
        URL.revokeObjectURL(url)
        console.log('[Transfer] Download triggered.')
      }

      receiverStateRef.current = null
    }
    if (message.type === 'verified') {
      const msg = message as VerifiedMessage
      onTransferCompleteRef.current?.(msg.success, lastSentFileNameRef.current)
    }
  }, [])

  // ─────────────────────────────────────────────────────────────────────────
  // SENDER: send the file over the open data channel
  // ─────────────────────────────────────────────────────────────────────────
  const sendFile = useCallback(async (file: File) => {
    const channel = dataChannelRef.current
    if (!channel || channel.readyState !== 'open') {
      console.error('[Transfer] Data channel is not open.')
      return
    }

    const totalChunks = getTotalChunks(file.size)
    console.log(`[Transfer] Starting. File: ${file.name}, Chunks: ${totalChunks}`)

    // ── Compute hash before sending anything ─────────────────────────────
    console.log('[Transfer] Computing SHA-256...')
    const sha256 = await computeSHA256(file)
    console.log('[Transfer] SHA-256:', sha256)

    // ── Set up sender speed tracking ──────────────────────────────────────
    senderStateRef.current = {
      file,
      totalChunks,
      chunksSent: 0,
      speedIntervalId: null,
      bytesSentLastSecond: 0,
    }

    const speedInterval = setInterval(() => {
      const state = senderStateRef.current
      if (!state) return
      const speed = state.bytesSentLastSecond / 1_000_000
      state.bytesSentLastSecond = 0
      onTransferProgressRef.current?.({
        fileName: file.name,
        fileSize: file.size,
        totalChunks,
        chunksReceived: 0,
        chunksSent: state.chunksSent,
        percentComplete: Math.round((state.chunksSent / totalChunks) * 100),
        speedMBps: parseFloat(speed.toFixed(2)),
        verified: null,
      })
    }, 1000)

    senderStateRef.current.speedIntervalId = speedInterval

    // ── Send metadata first ───────────────────────────────────────────────
    const metadata: MetadataMessage = {
      type: 'metadata',
      fileName: file.name,
      fileSize: file.size,
      totalChunks,
      sha256,
    }
    channel.send(JSON.stringify(metadata))
    console.log('[Transfer] Metadata sent.')

    // ── Send chunks with buffer overflow protection ───────────────────────
    for (let i = 0; i < totalChunks; i++) {
      // If the buffer is too full, wait for it to drain before continuing
      if (channel.bufferedAmount > MAX_BUFFER) {
        await new Promise<void>((resolve) => {
          channel.bufferedAmountLowThreshold = MAX_BUFFER / 2
          channel.onbufferedamountlow = () => {
            channel.onbufferedamountlow = null
            resolve()
          }
        })
      }

      const chunk = await getChunk(file, i)
      channel.send(chunk)

      const state = senderStateRef.current
      if (state) {
        state.chunksSent++
        state.bytesSentLastSecond += chunk.byteLength
      }
    }

    // ── Signal end of transfer ────────────────────────────────────────────
    const doneMessage: DoneMessage = { type: 'done' }
    channel.send(JSON.stringify(doneMessage))
    console.log('[Transfer] Done message sent.')

    // Clean up sender state
    if (senderStateRef.current?.speedIntervalId) {
      clearInterval(senderStateRef.current.speedIntervalId)
    }

    onTransferProgressRef.current?.({
      fileName: file.name,
      fileSize: file.size,
      totalChunks,
      chunksReceived: 0,
      chunksSent: totalChunks,
      percentComplete: 100,
      speedMBps: 0,
      verified: null,
    })
    lastSentFileNameRef.current = file.name  // save before clearing
    senderStateRef.current = null
  }, [])

  // ─────────────────────────────────────────────────────────────────────────
  // Shared peer connection setup (unchanged from Phase 2)
  // ─────────────────────────────────────────────────────────────────────────
  const setupPeerConnection = useCallback((pc: RTCPeerConnection) => {
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal('ice-candidate', event.candidate.toJSON())
      }
    }
    pc.onconnectionstatechange = () => {
      console.log('[WebRTC] Connection state:', pc.connectionState)
      onConnectionStateChangeRef.current?.(pc.connectionState)
    }
    pc.oniceconnectionstatechange = () => {
      console.log('[WebRTC] ICE state:', pc.iceConnectionState)
    }
  }, [sendSignal])

  // ─────────────────────────────────────────────────────────────────────────
  // SENDER: initiate the WebRTC handshake
  // ─────────────────────────────────────────────────────────────────────────
  const startAsInitiator = useCallback(async () => {
    const pc = new RTCPeerConnection(ICE_SERVERS)
    peerConnectionRef.current = pc
    setupPeerConnection(pc)

    const channel = pc.createDataChannel('fileTransfer')
    dataChannelRef.current = channel

    channel.binaryType = 'arraybuffer' // ensure chunks arrive as ArrayBuffer

    channel.onopen = () => {
      console.log('[DataChannel] Open (sender)')
      onDataChannelOpenRef.current?.(channel)
    }
    channel.onmessage = (e) => handleIncomingMessage(e)
    channel.onerror = (e) => console.error('[DataChannel] Error:', e)

    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    sendSignal('offer', offer)
    console.log('[WebRTC] Offer sent')
  }, [setupPeerConnection, sendSignal, handleIncomingMessage])

  // ─────────────────────────────────────────────────────────────────────────
  // Handles all incoming signaling messages
  // ─────────────────────────────────────────────────────────────────────────
  const handleSignal = useCallback(async (type: string, data: unknown) => {
    console.log('[Signal received]', type)

    if (type === 'offer') {
      const pc = new RTCPeerConnection(ICE_SERVERS)
      peerConnectionRef.current = pc
      setupPeerConnection(pc)

      pc.ondatachannel = (event) => {
        const channel = event.channel
        dataChannelRef.current = channel

        channel.binaryType = 'arraybuffer' // critical: receive chunks as ArrayBuffer

        channel.onopen = () => {
          console.log('[DataChannel] Open (receiver)')
          onDataChannelOpenRef.current?.(channel)
        }
        channel.onmessage = (e) => handleIncomingMessage(e)
        channel.onerror = (e) => console.error('[DataChannel] Error:', e)
      }

      await pc.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit))
      remoteDescriptionSet.current = true

      for (const candidate of iceCandidateBuffer.current) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate))
      }
      iceCandidateBuffer.current = []

      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      sendSignal('answer', answer)
      console.log('[WebRTC] Answer sent')

    } else if (type === 'answer') {
      const pc = peerConnectionRef.current
      if (!pc) return
      await pc.setRemoteDescription(new RTCSessionDescription(data as RTCSessionDescriptionInit))
      remoteDescriptionSet.current = true

      for (const candidate of iceCandidateBuffer.current) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate))
      }
      iceCandidateBuffer.current = []

    } else if (type === 'ice-candidate') {
      const pc = peerConnectionRef.current
      if (!pc) return

      if (remoteDescriptionSet.current) {
        await pc.addIceCandidate(new RTCIceCandidate(data as RTCIceCandidateInit))
      } else {
        iceCandidateBuffer.current.push(data as RTCIceCandidateInit)
        console.log('[WebRTC] ICE candidate buffered')
      }
    }
  }, [setupPeerConnection, sendSignal, handleIncomingMessage])

  const cleanup = useCallback(() => {
    if (senderStateRef.current?.speedIntervalId) {
      clearInterval(senderStateRef.current.speedIntervalId)
    }
    if (receiverStateRef.current?.speedIntervalId) {
      clearInterval(receiverStateRef.current.speedIntervalId)
    }
    dataChannelRef.current?.close()
    peerConnectionRef.current?.close()
    dataChannelRef.current = null
    peerConnectionRef.current = null
    remoteDescriptionSet.current = false
    iceCandidateBuffer.current = []
    senderStateRef.current = null
    receiverStateRef.current = null
  }, [])

  return {
    startAsInitiator,
    handleSignal,
    sendFile,
    cleanup,
    getDataChannel: () => dataChannelRef.current,
  }
}