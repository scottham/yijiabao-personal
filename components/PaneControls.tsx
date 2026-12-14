import { useEffect, useRef } from 'react'
import { swapPanes, useText, workspace, useDesk, workspaceDefaults } from '@/lib/store'

export function Grip({ index, enabled }: { index: number; enabled: boolean }) {
  const { t } = useText()
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const target = useRef<HTMLElement | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  function clear() {
    clearTimeout(pending.current)
    pending.current = undefined
    target.current?.classList.remove('drop-target')
    target.current = null
    btn.current?.closest('.chart-pane')?.classList.remove('moving')
  }
  useEffect(() => clear, [])
  return (
    <button
      type="button"
      ref={btn}
      className="pane-idx"
      disabled={!enabled}
      title={t('movePane')}
      aria-label={t('movePane')}
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
        e.preventDefault()
        swapPanes(index, index + (e.key === 'ArrowLeft' ? -1 : 1))
      }}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        clear()
        e.currentTarget.setPointerCapture(e.pointerId)
        pending.current = setTimeout(() => {
          pending.current = undefined
          btn.current?.closest('.chart-pane')?.classList.add('moving')
        }, 300)
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId) || pending.current) return
        const next =
          document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-pane]') ??
          null
        target.current?.classList.remove('drop-target')
        target.current = next
        if (next && Number(next.dataset.pane) !== index) next.classList.add('drop-target')
      }}
      onPointerUp={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const to = target.current?.dataset.pane
        clear()
        if (to !== undefined) swapPanes(index, Number(to))
      }}
      onLostPointerCapture={clear}
      onPointerCancel={clear}
      onContextMenu={(e) => e.preventDefault()}
    >
      #{index + 1}
    </button>
  )
}

type SplitKey = 'splitX' | 'splitY' | 'splitA' | 'splitB' | 'marketShare'
export function Divider({
  vertical,
  field,
  min,
  max,
  value,
}: {
  vertical: boolean
  field: SplitKey
  min: number
  max: number
  value: number
}) {
  const { t } = useText()
  const rail = field === 'marketShare'
  const draft = useRef<number | null>(null)
  const clamp = (n: number) => Math.min(max, Math.max(min, n))
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={t(rail ? 'marketWatch' : 'resizePane')}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(value)}
      className={
        rail ? 'h-splitter rail-divider' : 'chart-divider ' + (vertical ? 'vertical' : 'horizontal')
      }
      data-split={field}
      title={t(rail ? 'resizeDock' : 'resizePane')}
      onDoubleClick={() =>
        workspace(
          field === 'splitA' || field === 'splitB'
            ? { splitA: 100 / 3, splitB: 200 / 3 }
            : { [field]: workspaceDefaults[field] },
        )
      }
      onKeyDown={(e) => {
        const step = vertical ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
        if (!step.includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        workspace({ [field]: clamp(value + (e.key === step[0] ? -3 : 3)) })
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const grid = e.currentTarget.parentElement!
        const r = grid.getBoundingClientRect()
        draft.current = clamp(
          100 * (vertical ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height),
        )
        grid.style.setProperty('--' + field, draft.current + '%')
      }}
      onLostPointerCapture={() => {
        if (draft.current !== null) workspace({ [field]: draft.current })
        draft.current = null
      }}
    />
  )
}
