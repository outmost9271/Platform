import axios from 'axios'

export const isHttpStatus = (error: unknown, status: number) =>
  axios.isAxiosError(error) && error.response?.status === status

export const isConflictError = (error: unknown) => isHttpStatus(error, 409)
export const isUnauthorizedError = (error: unknown) => isHttpStatus(error, 401)
export const isForbiddenError = (error: unknown) => isHttpStatus(error, 403)
export const isNotFoundError = (error: unknown) => isHttpStatus(error, 404)
export const isResourceUnavailable = (error: unknown) =>
  isUnauthorizedError(error) || isForbiddenError(error) || isNotFoundError(error)

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: unknown; title?: unknown } | undefined
    if (typeof data?.message === 'string' && data.message.trim()) return data.message
    if (typeof data?.title === 'string' && data.title.trim()) return data.title
  }
  return fallback
}
