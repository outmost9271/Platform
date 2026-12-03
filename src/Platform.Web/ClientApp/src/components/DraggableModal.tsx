import { Modal, ModalProps } from '@mantine/core'
import { useDrag } from '@use-gesture/react'
import { useRef, useState } from 'react'
import classes from '@Styles/DraggableModal.module.css'

export const useModalDrag = (props?: ModalProps): Partial<ModalProps> => {
  const { attributes, styles, onExitTransitionEnd } = props ?? {}
  const contentRef = useRef<HTMLElement>(null)
  const [offset, setOffset] = useState<[number, number]>([0, 0])
  const [dragging, setDragging] = useState(false)
  const draggable = !props || (!props.fullScreen && Boolean(props.title))
  const bind = useDrag(
    ({ offset: nextOffset, active }) => {
      setOffset(nextOffset)
      setDragging(active)
    },
    {
      enabled: draggable && (props?.opened ?? true),
      filterTaps: true,
      from: () => offset,
      bounds: () => {
        const rect = contentRef.current?.getBoundingClientRect()
        if (!rect) return {}
        const [x, y] = offset
        const left = x - rect.left
        const top = y - rect.top
        return {
          left,
          top,
          right: Math.max(left, x + window.innerWidth - rect.right),
          bottom: Math.max(top, y + window.innerHeight - rect.bottom),
        }
      },
    }
  )

  return {
    attributes: {
      ...attributes,
      title: { ...attributes?.title, ...(draggable ? { ...bind(), 'data-drag-handle': true } : {}) },
      content: { ...attributes?.content, ref: contentRef, 'data-dragging': dragging || undefined },
      overlay: { ...attributes?.overlay, 'data-dragging': dragging || undefined },
    },
    classNames: (theme, modalProps, context) => {
      const original =
        typeof props?.classNames === 'function' ? props.classNames(theme, modalProps, context) : props?.classNames
      return {
        ...original,
        content: [original?.content, classes.content].filter(Boolean).join(' '),
        overlay: [original?.overlay, classes.overlay].filter(Boolean).join(' '),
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
}

export const DraggableModal = ({ busy = false, ...props }: DraggableModalProps) => {
  const dragProps = useModalDrag({
    ...props,
    attributes: {
      ...props.attributes,
      content: { ...props.attributes?.content, 'aria-busy': busy || undefined },
      body: {
        ...props.attributes?.body,
        inert: busy || !props.opened || props.attributes?.body?.inert || undefined,
      },
    },
  })
  return <Modal {...props} {...dragProps} />
}
