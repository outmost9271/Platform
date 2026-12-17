import type { FormErrors } from '@mantine/form'
import { useCallback, useEffect, useRef } from 'react'
import type { TicketError } from '../api/serviceTicketsApi'

export function useTicketFormFocus(fieldErrors?: TicketError['fieldErrors']) {
  const formRef = useRef<HTMLFormElement>(null)
  const focusInvalid = useCallback((errors?: FormErrors) => {
    // Wait for Mantine to associate each input with its rendered error before focusing it.
    requestAnimationFrame(() => {
      const form = formRef.current
      if (!form) return
      // Choice groups put the field path on their wrapper rather than on each input.
      for (const control of form.querySelectorAll<HTMLElement>(':enabled[aria-invalid="true"]')) {
        const path = control.closest<HTMLElement>('[data-path]')?.dataset.path
        if (errors && (!path || !errors[path])) continue
        if (control.closest('[inert]') || !control.getClientRects().length) continue
        control.focus()
        return
      }
    })
  }, [])
  useEffect(() => {
    if (fieldErrors) focusInvalid(fieldErrors)
  }, [fieldErrors, focusInvalid])
  return { formRef, focusInvalid }
}
