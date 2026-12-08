import { Modal, ModalProps } from '@mantine/core'
import { useDrag } from '@use-gesture/react'
import { type PointerEvent, useEffect, useRef, useState } from 'react'
import classes from '@Styles/DraggableModal.module.css'

export const useModalDrag = (props?: ModalProps): Partial<ModalProps> => {
  const { attributes, styles, onExitTransitionEnd } = props ?? {}
  const contentRef = useRef<HTMLElement>(null)
  const [offset, setOffset] = useState<[number, number]>([0, 0])
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    // A desktop drag offset must not leave the dialog off-screen after resizing or rotating.
    const resetPosition = () => setOffset([0, 0])
    window.addEventListener('resize', resetPosition)
    return () => window.removeEventListener('resize', resetPosition)
  }, [])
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
    attributes: {
      ...attributes,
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
      content: { ...attributes?.content, ref: contentRef, 'data-dragging': dragging || undefined },
      overlay: { ...attributes?.overlay, 'data-dragging': dragging || undefined },
      inner: { ...attributes?.inner, 'data-modal-drag-workspace': draggable || undefined },
    },
    classNames: (theme, modalProps, context) => {
      const original =
        typeof props?.classNames === 'function' ? props.classNames(theme, modalProps, context) : props?.classNames
      return {
        ...original,
        content: [original?.content, classes.content].filter(Boolean).join(' '),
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
  appearance?: 'default' | 'form'
}

export const DraggableModal = ({ busy = false, appearance = 'default', ...props }: DraggableModalProps) => {
  const formAppearance = appearance === 'form'
  const dragProps = useModalDrag({
    ...props,
    classNames: formAppearance ? (theme, modalProps, context) => {
      const original = typeof props.classNames === 'function' ? props.classNames(theme, modalProps, context) : props.classNames
      return {
        ...original,
        header: [original?.header, classes.formHeader].filter(Boolean).join(' '),
        body: [original?.body, classes.formBody].filter(Boolean).join(' '),
      }
    } : props.classNames,
    attributes: {
      ...props.attributes,
      content: { ...props.attributes?.content, 'aria-busy': busy || undefined },
      body: {
        ...props.attributes?.body,
        inert: busy || !props.opened || props.attributes?.body?.inert || undefined,
      },
    },
  })
  return <Modal {...(formAppearance ? { padding: 'lg', radius: 'lg' } : {})} {...props} {...dragProps} />
}
