import { OverlayProps } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { mdiClose } from '@mdi/js'
import { Icon } from '@mdi/react'
import { TaskStatus } from '@Api'

export const TaskStatusColorMap = new Map<TaskStatus | null, string>([
  [TaskStatus.Success, 'green'],
  [TaskStatus.Failed, 'red'],
  [TaskStatus.Pending, 'yellow'],
  [TaskStatus.Denied, 'alert'],
  [TaskStatus.Exit, 'gray'],
  [TaskStatus.NotFound, 'violet'],
  [TaskStatus.Duplicate, 'lime'],
  [TaskStatus.Degraded, 'orange'],
  [TaskStatus.Unhealthy, 'alert'],
  [null, 'gray'],
])

export const DEFAULT_LOADING_OVERLAY: OverlayProps = {
  backgroundOpacity: 0.5,
  blur: 8,
}

export const IMAGE_MIME_TYPES = ['image/png', 'image/gif', 'image/jpeg', 'image/webp', 'image/avif', 'image/heic']

/**
 * Client Error class to encapsulate client-side errors
 */
export class ClientError {
  constructor(
    public title: string,
    public message: string
  ) {}
}

const showErrorNotification = (title: string, message: string) => {
  showNotification({
    color: 'red',
    title,
    message,
    icon: <Icon path={mdiClose} size={1} />,
  })
}

export const tryGetErrorMsg = (err: any, t: (key: string) => string): string => {
  const tryGetErrorString = (err: any): string | null => {
    return typeof err === 'string' ? err : null
  }

  return (
    tryGetErrorString(err) ||
    tryGetErrorString(err.title) ||
    tryGetErrorString(err.response?.data?.title) ||
    tryGetErrorString(err.message) ||
    tryGetErrorString(err.cause) ||
    t('common.error.unknown')
  )
}

export const tryGetClientError = (err: any, t: (key: string) => string): ClientError => {
  return err instanceof ClientError ? err : new ClientError(t('common.error.encountered'), tryGetErrorMsg(err, t))
}

export const showErrorMsg = (err: any, t: (key: string) => string) => {
  if (err?.response?.status === 429) {
    showErrorNotification(t('common.error.try_later'), tryGetErrorMsg(err, t))
    return
  }

  console.warn(err)
  const clientError = tryGetClientError(err, t)
  showErrorNotification(clientError.title, clientError.message)
}
