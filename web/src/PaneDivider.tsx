import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'

const PANES = ['map', 'source', 'chat'] as const
type Pane = typeof PANES[number]
export type PaneSizes = Partial<Record<Pane, number>>
type Measurement = { container: HTMLElement; sizes: PaneSizes; minimum: number; maximum: number; leftWidth: number; pairWidth: number }
type Drag = { pointer: number; start: number; measurement: Measurement; sizes: PaneSizes }

type Props = {
  left: Pane; right: Pane; label: string;
  onResize: (sizes: PaneSizes) => void; onResizing: (resizing: boolean) => void;
}

function measure(divider: HTMLElement, left: Pane, right: Pane): Measurement | null {
  const container = divider.parentElement
  if (!container || !divider.offsetWidth) return null
  const sizes: PaneSizes = {}
  for (const pane of PANES) {
    const width = container.querySelector(`#workspace-${pane}`)?.getBoundingClientRect().width
    if (width) sizes[pane] = width
  }
  const leftWidth = sizes[left]
  const rightWidth = sizes[right]
  if (!leftWidth || !rightWidth) return null
  const styles = getComputedStyle(container)
  const pairWidth = leftWidth + rightWidth
  const minimum = parseFloat(styles.getPropertyValue(`--min-${left}`))
  const maximum = Math.max(minimum, pairWidth - parseFloat(styles.getPropertyValue(`--min-${right}`)))
  return { container, sizes, minimum, maximum, leftWidth, pairWidth }
}

function resize(measurement: Measurement, left: Pane, right: Pane, requested: number) {
  const width = Math.min(measurement.maximum, Math.max(measurement.minimum, requested))
  return { ...measurement.sizes, [left]: width, [right]: measurement.pairWidth - width }
}

export function PaneDivider({ left, right, label, onResize, onResizing }: Props) {
  const divider = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [percentage, setPercentage] = useState(50)

  useEffect(() => {
    const element = divider.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      const result = measure(element, left, right)
      if (!result) return
      const available = result.maximum - result.minimum
      const position = (result.leftWidth - result.minimum) / available
      setPercentage(available > 0 ? Math.round(100 * Math.min(1, Math.max(0, position))) : 0)
    })
    const parent = element.parentElement
    for (const pane of [left, right]) {
      const target = parent?.querySelector(`#workspace-${pane}`)
      if (target) observer.observe(target)
    }
    return () => {
      observer.disconnect()
      if (drag.current) onResizing(false)
    }
  }, [left, right, onResizing])

  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || drag.current) return
    const measurement = measure(event.currentTarget, left, right)
    if (!measurement) return
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointer: event.pointerId, start: event.clientX, measurement, sizes: measurement.sizes }
    onResizing(true)
  }

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current || current.pointer !== event.pointerId) return
    current.sizes = resize(current.measurement, left, right, current.measurement.leftWidth + event.clientX - current.start)
    // Apply the current widths directly while dragging. Commit them when the pointer is released.
    for (const [pane, width] of Object.entries(current.sizes)) {
      current.measurement.container.style.setProperty(`--pane-${pane}`, `${width}fr`)
    }
  }

  const finish = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current || current.pointer !== event.pointerId) return
    drag.current = null
    onResize(current.sizes)
    onResizing(false)
  }

  const keyResize = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const measurement = measure(event.currentTarget, left, right)
    if (!measurement) return
    event.preventDefault()
    const step = event.shiftKey ? 64 : 24
    const requested = event.key === 'Home' ? measurement.minimum : event.key === 'End' ? measurement.maximum
      : measurement.leftWidth + (event.key === 'ArrowRight' ? step : -step)
    onResize(resize(measurement, left, right, requested))
  }

  return <div ref={divider} className="pane-divider" role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label={label} aria-controls={`workspace-${left}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage}
    onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}
    onLostPointerCapture={finish} onKeyDown={keyResize} />
}
