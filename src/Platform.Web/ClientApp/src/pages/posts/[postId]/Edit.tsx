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
import { FC, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { useSWRConfig } from 'swr'
import { WithNavBar } from '@Components/WithNavbar'
import { WithRole } from '@Components/WithRole'
import { showErrorMsg } from '@Utils/Shared'
import { useIsMobile } from '@Utils/ThemeOverride'
import { Permission, usePermission } from '@Hooks/useUser'
import api, { type PostDetailModel } from '@Api'

type PostDraft = Pick<PostDetailModel, 'title' | 'content' | 'summary'> & { tags: string[] }

const PostEdit: FC = () => {
  const { postId } = useParams()
  return <PostEditor key={postId} postId={postId} />
}

function PostEditor({ postId }: { postId: string | undefined }) {
  const active = useRef(true)
  useLayoutEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const theme = useMantineTheme()
  const navigate = useNavigate()

  const { t } = useTranslation()
  const { allows } = usePermission()
  const isNew = postId === 'new'
  const canWrite = allows(isNew ? Permission.CreatePost : Permission.UpdatePost)
  const canDelete = !isNew && allows(Permission.DeletePost)

  useEffect(() => {
    if (postId?.length !== 8 && postId !== 'new') {
      navigate('/404', { replace: true })
      return
    }
  }, [postId, navigate])

  const {
    data: curPost,
    error,
    mutate: reloadPost,
  } = api.info.useInfoGetPost(
    postId ?? '',
    {
      refreshInterval: 0,
      revalidateOnFocus: false,
      shouldRetryOnError: false,
      keepPreviousData: false,
    },
    postId?.length === 8
  )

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

  const [status, setStatus] = useState<'idle' | 'saving' | 'deleting' | 'saveFailed'>('idle')
  const disabled = status === 'saving' || status === 'deleting'
  const saveButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (status === 'saveFailed') saveButton.current?.focus()
  }, [status])

  const { mutate } = useSWRConfig()
  const refreshLists = () => {
    void mutate('/api/posts/latest')
    void mutate('/api/posts')
  }
  const modals = useModals()

  const isMobile = useIsMobile()
  const { colorScheme } = useMantineColorScheme()

  const onUpdate = async (goToPost = false) => {
    if (disabled || !canWrite || (!isNew && postId?.length !== 8)) return
    setStatus('saving')
    try {
      let destination: string | undefined
      if (isNew) {
        const { data: id } = await api.edit.editAddPost(post)
        destination = allows(Permission.UpdatePost) ? `/posts/${id}/edit` : `/posts/${id}`
      } else {
        // Pinning is a separate operation; the draft contains only editable fields.
        const { data } = await api.edit.editUpdatePost(postId, draft)
        await reloadPost(data, { revalidate: false })
        if (goToPost) destination = `/posts/${postId}`
      }
      refreshLists()
      if (!active.current) return
      setDraft({})
      showNotification({
        color: 'teal',
        message: t(isNew ? 'post.notification.created' : 'post.notification.saved'),
        icon: <Icon path={mdiCheck} size={24} />,
      })
      setStatus('idle')
      if (destination) navigate(destination)
    } catch (e) {
      if (!active.current) return
      setStatus('saveFailed')
      showErrorMsg(e, t)
    }
  }

  const onDelete = async () => {
    if (disabled || !postId || !canDelete) return
    setStatus('deleting')

    try {
      await api.edit.editDeletePost(postId)
      refreshLists()
      if (active.current) navigate('/posts')
    } catch (e) {
      showErrorMsg(e, t)
    } finally {
      setStatus('idle')
    }
  }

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
          <Stack mt={isMobile ? 25 : 30}>
            {error ? (
              <Button variant="default" w="fit-content" onClick={() => void reloadPost()}>
                {t('common.button.retry')}
              </Button>
            ) : (
              <Skeleton animate={false} h={240} aria-busy="true" />
            )}
          </Stack>
        </WithRole>
      </WithNavBar>
    )
  }

  return (
    <WithNavBar withHeader stickyHeader>
      <WithRole requiredPermission={isNew ? Permission.CreatePost : [Permission.UpdatePost, Permission.DeletePost]}>
        <Stack mt={isMobile ? 25 : 30}>
          <Group justify={isMobile ? 'right' : 'space-between'}>
            {!isMobile && (
              <Title order={1} c={alpha(colorScheme === 'dark' ? theme.colors.light[6] : theme.colors.gray[7], 0.5)}>
                {`> ${postId === 'new' ? t('post.button.new') : t('post.button.edit')}`}
              </Title>
            )}
            <Group justify="right">
              {postId?.length === 8 && (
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
                                title: curPost?.title,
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
              {isMobile ? titlePart : <SimpleGrid cols={2}>{titlePart}</SimpleGrid>}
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
                minRows={isMobile ? 14 : 16}
                maxRows={isMobile ? 14 : 16}
              />
            </Stack>
          )}
        </Stack>
      </WithRole>
    </WithNavBar>
  )
}

const PostEditRoute: FC = () => {
  const { postId } = useParams()
  return <PostEdit key={postId} />
}

export default PostEditRoute
