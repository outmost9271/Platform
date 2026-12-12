import { Button, Group, Skeleton, Stack } from '@mantine/core'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useSWRConfig, type SWRResponse } from 'swr'
import { Empty } from '@Components/Empty'
import { PostCard } from '@Components/PostCard'
import { WithNavBar } from '@Components/WithNavbar'
import { MobilePostCard } from '@Components/mobile/PostCard'
import { PageNumbers } from '@Components/ui/ListFooter'
import { RecordList } from '@Components/ui/RecordList'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { showErrorMsg } from '@Utils/Shared'
import { useIsMobile } from '@Utils/ThemeOverride'
import { Permission, usePermission } from '@Hooks/useUser'
import api, { type PostInfoModel } from '@Api'
import classes from '@Styles/Index.module.css'
import misc from '@Styles/Misc.module.css'

const ITEMS_PER_PAGE = 10

interface PostFeedProps {
  latest?: boolean
  query: SWRResponse<PostInfoModel[]>
}

export function PostFeed({ latest = false, query }: PostFeedProps) {
  const { data: posts, error, isValidating, mutate } = query
  const { mutate: refresh } = useSWRConfig()
  const { allows } = usePermission()
  const { t } = useTranslation()
  const mobile = useIsMobile(900)
  const Card = mobile ? MobilePostCard : PostCard
  const [page, setPage] = useState(1)
  const totalPages = latest ? 1 : Math.ceil((posts?.length ?? 0) / ITEMS_PER_PAGE)
  const activePage = Math.min(page, Math.max(1, totalPages))
  const visible = latest ? posts : posts?.slice((activePage - 1) * ITEMS_PER_PAGE, activePage * ITEMS_PER_PAGE)

  const onTogglePinned = async (post: PostInfoModel, setDisabled: (value: boolean) => void) => {
    setDisabled(true)
    try {
      const { data } = await api.edit.editUpdatePost(post.id, { isPinned: !post.isPinned })
      await mutate((current) => {
        const others = current?.filter((item) => item.id !== post.id) ?? []
        return data.isPinned
          ? [data, ...others]
          : [...others.filter((item) => item.isPinned), data, ...others.filter((item) => !item.isPinned)]
      })
      void refresh(latest ? '/api/posts' : '/api/posts/latest')
    } catch (e) {
      showErrorMsg(e, t)
    } finally {
      setDisabled(false)
    }
  }

  return (
    <WithNavBar width="min(96%, 56rem)" withFooter={latest} withHeader stickyHeader>
      <Stack justify="space-between" mih={latest ? undefined : 'calc(100vh - 78px)'}>
        <Stack>
          {error && (
            <RetryNotice loading={isValidating} retryLabel={t('common.button.retry')} onRetry={() => void mutate()}>
              {t('post.content.load_failed')}
            </RetryNotice>
          )}
          {!error && !posts && <Skeleton animate={false} h={150} aria-busy="true" />}
          {!error && posts?.length === 0 && <Empty appearance="panel" description={t('post.content.empty')} />}
          {visible && visible.length > 0 && (
            <Stack component={RecordList} className={classes.posts}>
              {visible.map((post) => (
                <li key={post.id}>
                  <Card post={post} onTogglePinned={onTogglePinned} />
                </li>
              ))}
            </Stack>
          )}
        </Stack>
        {totalPages > 1 && (
          <Group justify="flex-end" mb="xl">
            <PageNumbers
              withEdges
              gap={5}
              size={mobile ? 'sm' : undefined}
              total={totalPages}
              siblings={mobile ? 0 : 3}
              value={activePage}
              onChange={setPage}
            />
          </Group>
        )}
      </Stack>
      {!latest && allows(Permission.CreatePost) && (
        <Button
          component={Link}
          className={misc.fixedButton}
          __vars={{
            '--fixed-right': 'calc(0.1 * (100vw - 70px - 2rem) + 1rem)',
            '--fixed-bottom': '6rem',
          }}
          variant="filled"
          size="md"
          leftSection={<Icon path={mdiPlus} size={1} />}
          to="/posts/new/edit"
        >
          {t('post.button.new')}
        </Button>
      )}
    </WithNavBar>
  )
}
