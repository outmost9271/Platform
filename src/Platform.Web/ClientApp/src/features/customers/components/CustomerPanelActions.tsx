import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Keep actions beside the tabs while each mounted panel owns its editor and permission checks.
export const CustomerActionSlot = createContext<HTMLDivElement | null>(null)

export function CustomerPanelActions({ children }: { children: ReactNode }) {
  const slot = useContext(CustomerActionSlot)
  return slot && createPortal(children, slot)
}
