import { useEffect, useRef } from 'react'
import QRCodeLib from 'qrcode'

interface QRCodeProps {
  value: string
  size?: number
}

export function QRCode({ value, size = 140 }: QRCodeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!canvasRef.current || !value) return
    QRCodeLib.toCanvas(canvasRef.current, value, {
      width: size,
      margin: 2,
      color: {
        dark: '#ffffff',  // white QR modules on dark background
        light: '#1f2937', // matches gray-800
      },
    })
  }, [value, size])

  return (
    <canvas
      ref={canvasRef}
      className="rounded-lg"
      width={size}
      height={size}
    />
  )
}