const FILE_NAME = 'project.json'

type WindowFs = Window & {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>
}

export async function pickProjectDirectory(): Promise<FileSystemDirectoryHandle | null> {
  const w = window as WindowFs
  if (typeof w.showDirectoryPicker !== 'function') return null
  try {
    return await w.showDirectoryPicker({ mode: 'readwrite' })
  } catch {
    return null
  }
}

export async function writeProjectJson(
  dir: FileSystemDirectoryHandle,
  jsonText: string,
): Promise<void> {
  const fileHandle = await dir.getFileHandle(FILE_NAME, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(jsonText)
  await writable.close()
}

export async function readProjectJson(dir: FileSystemDirectoryHandle): Promise<string> {
  const fileHandle = await dir.getFileHandle(FILE_NAME)
  const file = await fileHandle.getFile()
  return file.text()
}

export function downloadJson(filename: string, jsonText: string) {
  const blob = new Blob([jsonText], { type: 'application/json' })
  downloadBlob(filename, blob)
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function readJsonFromFileInput(file: File): Promise<string> {
  return file.text()
}
