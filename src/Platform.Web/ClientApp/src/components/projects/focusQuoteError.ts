/** Wait for inline errors to be associated with the quote or approval fields before moving focus. */
export function focusQuoteError(section: HTMLElement | null) {
  requestAnimationFrame(() => {
    if (!section?.isConnected) return
    const fields = section.querySelectorAll<HTMLElement>(':enabled[aria-invalid="true"]')
    const target =
      Array.from(fields).find((field) => !field.closest('[inert]') && field.getClientRects().length > 0) ??
      section.querySelector<HTMLElement>('[data-quote-validation]')
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'center', inline: 'center' })
  })
}
