import { Modal, ModalProps } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { useDrag } from '@use-gesture/react'
import { type FocusEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classes from './DraggableModal.module.css'

type ModalAppearance = 'form' | 'compact'

// Compare actual stacking levels, then DOM order for siblings at the same level.
// Provider confirmations participate too, but keep their own Mantine close handler.
function topDialog() {
  let top: HTMLElement | undefined
  let level = -Infinity
  for (const dialog of document.querySelectorAll<HTMLElement>('[data-dialog-layer]')) {
    if (!dialog.parentElement || dialog.classList.contains(classes.exiting) || !dialog.getClientRects().length) continue
    const zIndex = Number(getComputedStyle(dialog.parentElement).zIndex) || 0
    if (zIndex >= level) {
      top = dialog
      level = zIndex
    }
  }
  return top
}

function revealFocusedField(content: HTMLElement | null) {
  const field = document.activeElement
  if (!content || !(field instanceof HTMLElement) || field.closest('[role="dialog"]') !== content) return
  if (field === content || field.closest('[data-form-actions], [data-drag-handle]')) return
  const actions = content.querySelector('[data-form-actions]')
  if (!actions || content.scrollHeight <= content.clientHeight) return

  const bounds = content.getBoundingClientRect()
  const header = content.querySelector(`.${classes.modalHeader}`)
  const top = Math.max(bounds.top, header?.getBoundingClientRect().bottom ?? bounds.top)
  const bottom = Math.min(bounds.bottom, actions.getBoundingClientRect().top)
  const rect = field.getBoundingClientRect()
  if (bottom <= top || (rect.top >= top && rect.bottom <= bottom)) return
  if (rect.height > bottom - top) content.scrollTop += (rect.top + rect.bottom - top - bottom) / 2
  else content.scrollTop += rect.top < top ? rect.top - top : rect.bottom - bottom
}

export const useModalDrag = (props?: ModalProps, appearance: ModalAppearance = 'compact'): Partial<ModalProps> => {
  const { attributes, styles, onExitTransitionEnd, opened, onClose, closeOnEscape } = props ?? {}
  const { t } = useTranslation()
  const reducedMotion = useReducedMotion()
  const contentRef = useRef<HTMLElement>(null)
  const [offset, setOffset] = useState<[number, number]>([0, 0])
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    // A desktop drag offset must not leave the dialog off-screen after resizing or rotating.
    const resetPosition = () => {
      setOffset([0, 0])
      if (appearance === 'form') requestAnimationFrame(() => revealFocusedField(contentRef.current))
    }
    window.addEventListener('resize', resetPosition)
    return () => window.removeEventListener('resize', resetPosition)
  }, [appearance])
  useEffect(() => {
    if (!opened || !onClose || closeOnEscape === false) return
    // Capture the dropdown opt-out before a combobox clears it. Consume the event
    // before onClose can synchronously open another dialog under the same keydown.
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.repeat) return
      if (event.target instanceof Element && event.target.closest('[data-mantine-stop-propagation="true"]')) return
      if (topDialog() !== contentRef.current) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', handleEscape, true)
    return () => window.removeEventListener('keydown', handleEscape, true)
  }, [opened, onClose, closeOnEscape])
  const draggable = !props || (!props.fullScreen && Boolean(props.title))
  const bind = useDrag(
    ({ offset: nextOffset, active }) => {
      setOffset(nextOffset)
      setDragging(active)
    },
    {
      enabled: draggable && (props?.opened ?? true),
      // The header contains the close button. A threshold avoids taps without capturing its clicks.
      threshold: 3,
      pointer: { keys: false },
      from: () => offset,
      bounds: () => {
        const content = contentRef.current
        const workspace = content?.closest('[data-modal-drag-workspace]')?.getBoundingClientRect()
        const rect = content?.getBoundingClientRect()
        const header = content?.querySelector('[data-drag-handle]')?.getBoundingClientRect()
        if (!workspace || !rect || !header) return {}
        const [x, y] = offset
        const visibleWidth = Math.min(72, rect.width, workspace.width)
        const visibleHeaderHeight = Math.min(28, header.height, workspace.height)
        return {
          left: x + workspace.left + visibleWidth - rect.right,
          right: x + workspace.right - visibleWidth - rect.left,
          top: y + workspace.top + visibleHeaderHeight - header.bottom,
          bottom: y + workspace.bottom - visibleHeaderHeight - header.top,
        }
      },
    }
  )

  const handle = bind()
  return {
    transitionProps: { transition: 'fade', duration: reducedMotion ? 0 : 160, ...props?.transitionProps },
    closeButtonProps: { 'aria-label': t('common.modal.close', { defaultValue: '关闭窗口' }), ...props?.closeButtonProps },
    attributes: {
      ...attributes,
      body: {
        ...attributes?.body,
        onFocusCapture: (event: FocusEvent<HTMLElement>) => {
          attributes?.body?.onFocusCapture?.(event)
          // Native focus scrolling does not account for sticky header and action rows.
          if (appearance === 'form') requestAnimationFrame(() => revealFocusedField(contentRef.current))
        },
      },
      header: draggable
        ? {
            ...attributes?.header,
            ...handle,
            'data-drag-handle': true,
            onPointerDown: (event: PointerEvent<HTMLElement>) => {
              attributes?.header?.onPointerDown?.(event)
              const target = event.target
              if (
                event.defaultPrevented ||
                !(target instanceof Element) ||
                target.closest('button, a, input, select, textarea, [role="button"], [contenteditable="true"]')
              )
                return
              handle.onPointerDown?.(event)
            },
          }
        : attributes?.header,
      content: {
        ...attributes?.content,
        ref: contentRef,
        'data-dialog-layer': !props || opened || undefined,
        'data-dragging': dragging || undefined,
      },
      overlay: { ...attributes?.overlay, 'data-dragging': dragging || undefined },
      inner: { ...attributes?.inner, 'data-modal-drag-workspace': draggable || undefined },
    },
    classNames: (theme, modalProps, context) => {
      const original =
        typeof props?.classNames === 'function' ? props.classNames(theme, modalProps, context) : props?.classNames
      return {
        ...original,
        header: [original?.header, classes.modalHeader].filter(Boolean).join(' '),
        body: [original?.body, appearance === 'form' && classes.formBody].filter(Boolean).join(' '),
        // Provider confirmations expose the live open state here, not to useModalDrag().
        content: [original?.content, classes.content, appearance === 'form' && classes.formContent,
          modalProps.opened === false && classes.exiting].filter(Boolean).join(' '),
        inner: [original?.inner, draggable && !modalProps.fullScreen && classes.inner].filter(Boolean).join(' '),
        overlay: [original?.overlay, classes.overlay, draggable && !modalProps.fullScreen && classes.workspaceOverlay]
          .filter(Boolean)
          .join(' '),
      }
    },
    styles: (theme, modalProps, context) => {
      const original = typeof styles === 'function' ? styles(theme, modalProps, context) : styles
      return {
        ...original,
        content: {
          ...original?.content,
          ...(draggable && (offset[0] !== 0 || offset[1] !== 0) ? { translate: `${offset[0]}px ${offset[1]}px` } : {}),
        },
      }
    },
    onExitTransitionEnd: () => {
      setOffset([0, 0])
      setDragging(false)
      onExitTransitionEnd?.()
    },
  }
}

interface DraggableModalProps extends ModalProps {
  busy?: boolean
  appearance?: ModalAppearance
}

export const DraggableModal = ({ busy = false, appearance = 'form', ...props }: DraggableModalProps) => {
  const dragProps = useModalDrag({
    ...props,
    attributes: {
      ...props.attributes,
      content: { ...props.attributes?.content, 'aria-busy': busy || undefined },
      body: {
        ...props.attributes?.body,
        ...(appearance === 'form' ? { 'data-field-surface': 'dialog' } : {}),
        inert: busy || !props.opened || props.attributes?.body?.inert || undefined,
      },
    },
  }, appearance)
  return <Modal padding={appearance === 'form' ? 'lg' : 'md'} {...props} {...dragProps} closeOnEscape={false} />
}
