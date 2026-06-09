import { useState, useCallback } from 'react'

interface DropZoneProps {
  onFileDrop: (file: File) => void
}

export default function DropZone({ onFileDrop }: DropZoneProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [fileName, setFileName] = useState<string | null>(null)

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) {
      setFileName(file.name)
      onFileDrop(file)
    }
  }, [onFileDrop])

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = () => setIsDragging(false)

  const handleClick = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0]
      if (file) {
        setFileName(file.name)
        onFileDrop(file)
      }
    }
    input.click()
  }

  return (
    <div
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onClick={handleClick}
      className={`
        border-2 border-dashed rounded-2xl p-12 text-center cursor-pointer
        transition-all duration-200 select-none
        ${isDragging
          ? 'border-indigo-400 bg-indigo-950/40 scale-[1.02]'
          : 'border-gray-700 hover:border-gray-500 bg-gray-900/50'
        }
      `}
    >
      <div className="space-y-3">
        <div className="text-4xl">📂</div>
        <p className="text-gray-300 font-medium">
          {fileName ? `Selected: ${fileName}` : 'Drop a file here'}
        </p>
        <p className="text-gray-600 text-sm">or click to browse</p>
      </div>
    </div>
  )
}