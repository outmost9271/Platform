import {
  alpha,
  Button,
  Group,
  SimpleGrid,
  Skeleton,
  Stack,
  TagsInput,
  Text,
  Textarea,
  TextInput,
  Title,
  useMantineColorScheme,
  useMantineTheme,
} from '@mantine/core'
import { useModals } from '@mantine/modals'
import { showNotification } from '@mantine/notifications'
import { mdiCheck, mdiContentSaveOutline, mdiDeleteOutline, mdiFileCheckOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate, useParams } from 'react-router'
import { usePostDetail, usePostWrites } from '@Components/PostResource'
import { WithNavBar } from '@Components/WithNavbar'
import { WithRole } from '@Components/WithRole'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { showErrorMsg } from '@Utils/Shared'
import { Permission, usePermission } from '@Hooks/useUser'
import type { PostDetailModel } from '@Api'

type PostDraft = Pick<PostDetailModel, 'title' | 'content' | 'summary'> & { tags: string[] }
type EditorStatus = 'idle' | 'saving' | 'deleting' | 'deleted'
  | { saved: true; destination?: string }
  | { error: unknown; focusSave: boolean }

const PostEdit: FC = () => {
  const { postId } = useParams()
  return <PostEditor key={postId} postId={postId} />
}

function PostEditor({ postId }: { postId: string | undefined }) {
  const theme = useMantineTheme()
  const navigate = useNavigate()

  const { t } = useTranslation()
  const { allows } = usePermission()
  const isNew = postId === 'new'
  const canWrite = allows(isNew ? Permission.CreatePost : Permission.UpdatePost)
  const canDelete = !isNew && allows(Permission.DeletePost)

  const { post: curPost, missing, notice } = usePostDetail(postId)
  const { createPost, updatePost, deletePost } = usePostWrites()

  // Unedited fields follow revalidation. Do not write a stale body when only the tags changed.
  const [draft, setDraft] = useState<Partial<PostDraft>>({})
  const tags = curPost?.tags ?? []
  const saved = { title: curPost?.title ?? '', content: curPost?.content ?? '', summary: curPost?.summary ?? '', tags }
  const post = { ...saved, ...draft }
  const change = <K extends keyof PostDraft>(field: K, value: PostDraft[K]) => {
    setDraft((current) => {
      const next = { ...current, [field]: value }
      if (Array.isArray(value) ? value.length === tags.length && value.every((tag, i) => tag === tags[i]) : saved[field] === value)
        delete next[field]
      return next
    })
  }
  const hasChanged = Object.keys(draft).length > 0

  const [status, setStatus] = useState<EditorStatus>('idle')
  const disabled = status === 'saving' || status === 'deleting' || (typeof status === 'object' && 'saved' in status && !!status.destination)
  const announced = useRef<EditorStatus>('idle')
  const saveButton = useRef<HTMLButtonElement>(null)

  // Activity pauses effects, not the write. Settle the keyed editor even while hidden;
  // only a still-mounted editor may announce the result, focus a control or navigate.
  useEffect(() => {
    if (typeof status !== 'object' || status === announced.current) return
    announced.current = status
    if ('error' in status) {
      showErrorMsg(status.error, t)
      if (status.focusSave) saveButton.current?.focus()
      return
    }
    showNotification({
      color: 'teal',
      message: t(isNew ? 'post.notification.created' : 'post.notification.saved'),
      icon: <Icon path={mdiCheck} size={1} />,
    })
    if (status.destination) navigate(status.destination)
  }, [status, isNew, navigate, t])
  const modals = useModals()

  const { colorScheme } = useMantineColorScheme()

  const onUpdate = async (goToPost = false) => {
    if (disabled || !canWrite || !postId || (!isNew && !curPost)) return
    setStatus('saving')
    try {
      let destination: string | undefined
      if (isNew) {
        const id = await createPost(post)
        destination = allows(Permission.UpdatePost) ? `/posts/${id}/edit` : `/posts/${id}`
      } else {
        // Pinning is a separate operation; the draft contains only editable fields.
        await updatePost(postId, draft)
        if (goToPost) destination = `/posts/${postId}`
      }
      if (!destination) setDraft({})
      setStatus({ saved: true, destination })
    } catch (error) {
      setStatus({ error, focusSave: true })
    }
  }

  const onDelete = async () => {
    if (disabled || !postId || !canDelete || !curPost) return
    setStatus('deleting')
    try {
      await deletePost(postId)
      setStatus('deleted')
    } catch (error) {
      setStatus({ error, focusSave: false })
    }
  }

  if (status === 'deleted') return <Navigate to="/posts" />

  const heading = (
    <Title order={1} c={alpha(colorScheme === 'dark' ? theme.colors.light[6] : theme.colors.gray[7], 0.5)}>
      {`> ${isNew ? t('post.button.new') : t('post.button.edit')}`}
    </Title>
  )
  const titlePart = (
    <>
      <TextInput
        label={t('post.label.title')}
        value={post.title}
        onChange={(e) => change('title', e.currentTarget.value)}
      />
      <TagsInput
        label={t('post.label.tag')}
        data={tags}
        placeholder={t('post.label.add_tag')}
        value={post.tags}
        onChange={(values) => change('tags', values)}
        clearable
      />
    </>
  )

  if (!isNew && !curPost) {
    return (
      <WithNavBar withHeader stickyHeader>
        <WithRole requiredPermission={[Permission.UpdatePost, Permission.DeletePost]}>
          {missing && status !== 'deleting' ? <Navigate to="/404" replace /> : (
            <Stack mt={30}>
              {heading}
              {notice ?? (
                <PendingRegion minHeight={canWrite ? '39rem' : 36}>
                  {canWrite ? (
                    <Stack>
                      <Skeleton animate={false} h="4rem" />
                      <Skeleton animate={false} h="9rem" />
                      <Skeleton animate={false} h="24rem" />
                    </Stack>
                  ) : <Skeleton animate={false} h={36} />}
                </PendingRegion>
              )}
            </Stack>
          )}
        </WithRole>
      </WithNavBar>
    )
  }

  return (
    <WithNavBar withHeader stickyHeader>
      <WithRole requiredPermission={isNew ? Permission.CreatePost : [Permission.UpdatePost, Permission.DeletePost]}>
        <Stack mt={30}>
          <Group justify="space-between">
            {heading}
            <Group justify="right">
              {curPost && (
                <>
                  {canDelete && (
                    <Button
                      disabled={disabled}
                      color="red"
                      leftSection={<Icon path={mdiDeleteOutline} size={1} />}
                      variant="outline"
                      onClick={() =>
                        modals.openConfirmModal({
                          title: t('post.button.delete'),
                          children: (
                            <Text size="sm">
                              {t('post.content.delete', {
                                title: curPost.title,
                              })}
                            </Text>
                          ),
                          onConfirm: onDelete,
                          confirmProps: { color: 'red' },
                        })
                      }
                    >
                      {t('post.button.delete')}
                    </Button>
                  )}
                  <Button
                    variant="default"
                    disabled={disabled}
                    leftSection={<Icon path={mdiFileCheckOutline} size={1} />}
                    onClick={() => {
                      if (canWrite && hasChanged) {
                        modals.openConfirmModal({
                          title: t('post.content.updated.title'),
                          children: <Text size="sm">{t('post.content.updated.content')}</Text>,
                          onConfirm: () => void onUpdate(true),
                        })
                      } else {
                        navigate(`/posts/${postId}`)
                      }
                    }}
                  >
                    {t('post.button.goto')}
                  </Button>
                </>
              )}
              {canWrite && (
                <Button
                  ref={saveButton}
                  disabled={disabled || (!isNew && !hasChanged)}
                  loading={status === 'saving'}
                  leftSection={<Icon path={mdiContentSaveOutline} size={1} />}
                  onClick={() => void onUpdate()}
                >
                  {postId === 'new' ? t('post.button.new') : t('post.button.save')}
                </Button>
              )}
            </Group>
          </Group>
          {canWrite && (
            <Stack inert={disabled} aria-busy={disabled}>
              <SimpleGrid cols={2}>{titlePart}</SimpleGrid>
              <Textarea
                label={
                  <Group gap="sm">
                    <Text size="sm">{t('post.label.summary')}</Text>
                    <Text size="xs" c="dimmed">
                      {t('admin.content.markdown_support')}
                    </Text>
                  </Group>
                }
                autosize
                value={post.summary}
                onChange={(e) => change('summary', e.currentTarget.value)}
                minRows={5}
                maxRows={5}
              />
              <Textarea
                label={
                  <Group gap="sm">
                    <Text size="sm">{t('post.label.content')}</Text>
                    <Text size="xs" c="dimmed">
                      {t('admin.content.markdown_support')}
                    </Text>
                  </Group>
                }
                autosize
                value={post.content}
                onChange={(e) => change('content', e.currentTarget.value)}
                minRows={16}
                maxRows={16}
              />
            </Stack>
          )}
          {notice}
        </Stack>
      </WithRole>
    </WithNavBar>
  )
}

export default PostEdit
