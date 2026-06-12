import { useRef, useCallback } from 'react'
import { computeSHA256 } from '../utils/crypto'
import { encryptChunk, decryptChunk } from '../utils/crypto'
import { getChunk, getTotalChunks } from '../utils/fileChunker'

const ICE_SERVERS = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
}

export interface MetadataMessage {
  type: 'metadata'
  fileName: string
  fileSize: number
  totalChunks: number
  sha256: string
  encrypted: boolean   // NEW — receiver needs to know whether to decrypt
}

export interface DoneMessage {
  type: 'done'
}

export interface VerifiedMessage {
  type: 'verified'
  success: boolean
}

export interface TransferProgress {
  fileName: string
  fileSize: number
  totalChunks: number
  chunksReceived: number
  chunksSent: number
  percentComplete: number
  speedMBps: number
  verified: boolean | null
}

interface UseWebRTCOptions {
  onConnectionStateChange?: (state: string) => void
  onDataChannelOpen?: (channel: RTCDataChannel) => void
  onTransferProgress?: (progress: TransferProgress) => void
  onTransferComplete?: (success: boolean, fileName: string) => void
  onMetadataTimeout?: () => void
  // NEW: called when transfer is complete and blob is ready.
  // Instead of auto-downloading, we hand the blob + filename to the UI.
  onBlobReady?: (blob: Blob, fileName: string) => void
  // Ref holding the AES-GCM key (set by Home for sender, by Room for receiver)
  encryptionKeyRef?: React.MutableRefObject<CryptoKey | null>
}

const MAX_BUFFER = 256 * 1024
const METADATA_TIMEOUT_MS = 12_000

export function useWebRTC(
  sendSignal: (type: string, data: unknown) => void,
  options: UseWebRTCOptions
) {
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null)
  const dataChannelRef = useRef<RTCDataChannel | null>(null)

  const iceCandidateBuffer = useRef<RTCIceCandidateInit[]>([])
  const remoteDescriptionSet = useRef(false)
  const metadataTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Callback refs — keeps closures fresh without re-creating functions
  const onConnectionStateChangeRef = useRef(options.onConnectionStateChange)
  const onDataChannelOpenRef = useRef(options.onDataChannelOpen)
  const onTransferProgressRef = useRef(options.onTransferProgress)
  const onTransferCompleteRef = useRef(options.onTransferComplete)
  const onMetadataTimeoutRef = useRef(options.onMetadataTimeout)
  const onBlobReadyRef = useRef(options.onBlobReady)
  const encryptionKeyRef = options.encryptionKeyRef

  const updateRefs = useCallback(() => {
    onConnectionStateChangeRef.current = options.onConnectionStateChange
    onDataChannelOpenRef.current = options.onDataChannelOpen
    onTransferProgressRef.current = options.onTransferProgress
    onTransferCompleteRef.current = options.onTransferComplete
    onMetadataTimeoutRef.current = options.onMetadataTimeout
    onBlobReadyRef.current = options.onBlobReady
  }, [
    options.onConnectionStateChange,
    options.onDataChannelOpen,
    options.onTransferProgress,
    options.onTransferComplete,
    options.onMetadataTimeout,
    options.onBlobReady,
  ])
  updateRefs()

  // Receiver-side state
  const receiverStateRef = useRef<{
    fileName: string
    fileSize: number
    totalChunks: number
    expectedHash: string
    encrypted: boolean
    chunkBuffer: ArrayBuffer[]
    chunksReceived: number
    bytesReceivedLastSecond: number
    speedIntervalId: ReturnType<typeof setInterval> | null
    transferStartTime: number
  } | null>(null)

  // Sender-side state
  const senderStateRef = useRef<{
    file: File
    totalChunks: number
    chunksSent: number
    speedIntervalId: ReturnType<typeof setInterval> | null
    bytesSentLastSecond: number
  } | null>(null)

  const lastSentFileNameRef = useRef<string>('')

  // ─────────────────────────────────────────────────────────────────────────
  // RECEIVER: handle incoming data channel messages
  // ─────────────────────────────────────────────────────────────────────────
  const handleIncomingMessage = useCallback(async (event: MessageEvent) => {

    // ── Binary chunk ────────────────────────────────────────────────────────
    if (event.data instanceof ArrayBuffer) {
      const state = receiverStateRef.current
      if (!state) return

      let chunkData: ArrayBuffer = event.data

      // Decrypt if the transfer was flagged as encrypted
      if (state.encrypted) {
        const key = encryptionKeyRef?.current
        if (!key) {
          console.error('[Crypto] Chunk arrived but no decryption key available.')
          return
        }
        try {
          chunkData = await decryptChunk(key, event.data)
        } catch (err) {
          console.error('[Crypto] Decryption failed for chunk:', err)
          return
        }
      }

      state.chunkBuffer.push(chunkData)
      state.chunksReceived++
      state.bytesReceivedLastSecond += chunkData.byteLength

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
        speedMBps: 0,
        verified: null,
      })
      return
    }

    // ── JSON message ─────────────────────────────────────────────────────────
    let message: MetadataMessage | DoneMessage | VerifiedMessage
    try {
      message = JSON.parse(event.data as string)
    } catch {
      console.error('[DataChannel] Could not parse message:', event.data)
      return
    }

    // ── Metadata ─────────────────────────────────────────────────────────────
    if (message.type === 'metadata') {
      if (metadataTimeoutRef.current) {
        clearTimeout(metadataTimeoutRef.current)
        metadataTimeoutRef.current = null
      }

      console.log('[Transfer] Metadata received:', message)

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
        encrypted: message.encrypted ?? false,  // backward compat: old senders = false
        chunkBuffer: [],
        chunksReceived: 0,
        bytesReceivedLastSecond: 0,
        speedIntervalId: intervalId,
        transferStartTime: Date.now(),
      }
    }

    // ── Done ─────────────────────────────────────────────────────────────────
    if (message.type === 'done') {
      const state = receiverStateRef.current
      if (!state) return

      if (state.speedIntervalId) clearInterval(state.speedIntervalId)

      console.log('[Transfer] All chunks received. Reassembling...')
      const blob = new Blob(state.chunkBuffer)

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

      const verifiedMsg: VerifiedMessage = { type: 'verified', success: verified }
      dataChannelRef.current?.send(JSON.stringify(verifiedMsg))

      if (verified) {
        // Hand the blob to the UI instead of auto-downloading.
        // Room.tsx will show a download button.
        onBlobReadyRef.current?.(blob, state.fileName)
      }

      receiverStateRef.current = null
    }

    // ── Verified (sender receives this from receiver) ─────────────────────────
    if (message.type === 'verified') {
      const msg = message as VerifiedMessage
      onTransferCompleteRef.current?.(msg.success, lastSentFileNameRef.current)
    }
  }, [encryptionKeyRef])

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

    console.log('[Transfer] Computing SHA-256...')
    const sha256 = await computeSHA256(file)
    console.log('[Transfer] SHA-256:', sha256)

    // Check if we have an encryption key
    const encKey = encryptionKeyRef?.current ?? null
    const isEncrypted = encKey !== null
    console.log('[Transfer] Encryption:', isEncrypted ? 'AES-GCM enabled' : 'disabled')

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

    const metadata: MetadataMessage = {
      type: 'metadata',
      fileName: file.name,
      fileSize: file.size,
      totalChunks,
      sha256,
      encrypted: isEncrypted,   // NEW field
    }
    channel.send(JSON.stringify(metadata))
    console.log('[Transfer] Metadata sent.')

    for (let i = 0; i < totalChunks; i++) {
      if (channel.bufferedAmount > MAX_BUFFER) {
        await new Promise<void>((resolve) => {
          channel.bufferedAmountLowThreshold = MAX_BUFFER / 2
          channel.onbufferedamountlow = () => {
            channel.onbufferedamountlow = null
            resolve()
          }
        })
      }

      let chunk = await getChunk(file, i)

      // Encrypt chunk if key is available
      if (encKey) {
        chunk = await encryptChunk(encKey, chunk)
      }

      channel.send(chunk)

      const state = senderStateRef.current
      if (state) {
        state.chunksSent++
        state.bytesSentLastSecond += chunk.byteLength
      }
    }

    const doneMessage: DoneMessage = { type: 'done' }
    channel.send(JSON.stringify(doneMessage))
    console.log('[Transfer] Done message sent.')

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
    lastSentFileNameRef.current = file.name
    senderStateRef.current = null
  }, [encryptionKeyRef])

  // ─────────────────────────────────────────────────────────────────────────
  // Shared peer connection setup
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
    channel.binaryType = 'arraybuffer'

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
  // Handle all incoming signaling messages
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
        channel.binaryType = 'arraybuffer'

        channel.onopen = () => {
          console.log('[DataChannel] Open (receiver)')
          onDataChannelOpenRef.current?.(channel)

          metadataTimeoutRef.current = setTimeout(() => {
            console.warn('[Transfer] Metadata timeout — sender may have crashed.')
            onMetadataTimeoutRef.current?.()
          }, METADATA_TIMEOUT_MS)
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

  // ─────────────────────────────────────────────────────────────────────────
  // Cleanup
  // ─────────────────────────────────────────────────────────────────────────
  const cleanup = useCallback(() => {
    if (metadataTimeoutRef.current) {
      clearTimeout(metadataTimeoutRef.current)
      metadataTimeoutRef.current = null
    }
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