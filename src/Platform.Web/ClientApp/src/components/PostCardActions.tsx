import { ActionIcon, Group, Tooltip } from '@mantine/core'
import { mdiPencilOutline, mdiPinOffOutline, mdiPinOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { PostInfoModel } from '@Api'

export interface PostCardProps {
  post: PostInfoModel
  onTogglePinned?: (post: PostInfoModel, setDisabled: (value: boolean) => void) => void
}

/** Shared by the two card layouts; callers still own permissions and card placement. */
export function PostCardActions({ post, onTogglePinned }: PostCardProps) {
  const [disabled, setDisabled] = useState(false)
  const { t } = useTranslation()
  const pinLabel = t(post.isPinned ? 'post.button.unpin' : 'post.button.pin')
  const editLabel = t('post.button.edit')
  return (
    <Group wrap="nowrap" style={{ flexShrink: 0 }}>
      {onTogglePinned && (
        <Tooltip label={pinLabel}>
          <ActionIcon type="button" aria-label={pinLabel} disabled={disabled} onClick={() => onTogglePinned(post, setDisabled)}>
            <Icon path={post.isPinned ? mdiPinOffOutline : mdiPinOutline} size={1} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
      )}
      <Tooltip label={editLabel}>
        <ActionIcon component={Link} to={`/posts/${post.id}/edit`} aria-label={editLabel}>
          <Icon path={mdiPencilOutline} size={1} aria-hidden="true" />
        </ActionIcon>
      </Tooltip>
    </Group>
  )
}
