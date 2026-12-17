export const normalizeTicketText = (value: string) => value.replace(/\r\n?/g, '\n').trim()
