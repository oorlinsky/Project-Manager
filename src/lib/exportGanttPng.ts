import html2canvas from 'html2canvas'
import { downloadBlob } from './persistence'

function sanitizeFilename(name: string): string {
  return (name || 'project').replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project'
}

/**
 * Rasterize a DOM subtree (e.g. the Gantt chart + outline) to PNG for email / attachments.
 */
export async function downloadGanttAsPng(rootEl: HTMLElement, projectName: string): Promise<void> {
  const canvas = await html2canvas(rootEl, {
    scale: Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1.5),
    useCORS: true,
    logging: false,
    backgroundColor: '#ffffff',
  })
  await new Promise<void>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not create image'))
          return
        }
        const stamp = new Date().toISOString().slice(0, 10)
        downloadBlob(`${sanitizeFilename(projectName)}-gantt-${stamp}.png`, blob)
        resolve()
      },
      'image/png',
      0.92,
    )
  })
}
