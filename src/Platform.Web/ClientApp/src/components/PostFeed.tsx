import { Button, Group, Skeleton, Stack } from '@mantine/core'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { SWRResponse } from 'swr'
import { Empty } from '@Components/Empty'
import { PostCard } from '@Components/PostCard'
import { usePostWrites } from '@Components/PostResource'
import { WithNavBar } from '@Components/WithNavbar'
import { PageNumbers } from '@Components/ui/ListFooter'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RecordList } from '@Components/ui/RecordList'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { showErrorMsg } from '@Utils/Shared'
import { readPhase } from '@Utils/readPhase'
import { Permission, usePermission } from '@Hooks/useUser'
import type { PostInfoModel } from '@Api'
import classes from '@Styles/Index.module.css'
import misc from '@Styles/Misc.module.css'

const ITEMS_PER_PAGE = 10

interface PostFeedProps {
  latest?: boolean
  query: SWRResponse<PostInfoModel[]>
}

export function PostFeed({ latest = false, query }: PostFeedProps) {
  const { data: posts, error, isValidating, mutate } = query
  const { updatePost } = usePostWrites()
  const { allows } = usePermission()
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const phase = readPhase({ hasData: !!posts, empty: posts?.length === 0, error, validating: isValidating })
  const totalPages = latest || !posts ? 1 : Math.max(1, Math.ceil(posts.length / ITEMS_PER_PAGE))
  const activePage = Math.min(page, totalPages)
  useEffect(() => {
    if (posts && activePage !== page) setPage(activePage)
  }, [posts, page, activePage])
  const visible = latest ? posts : posts?.slice((activePage - 1) * ITEMS_PER_PAGE, activePage * ITEMS_PER_PAGE)

  const onTogglePinned = async (post: PostInfoModel, setDisabled: (value: boolean) => void) => {
    setDisabled(true)
    try {
      await updatePost(post.id, { isPinned: !post.isPinned })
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
          {phase === 'pending' && (
            <PendingRegion minHeight="calc(20rem + var(--mantine-spacing-md))">
              <Stack gap="md">
                <Skeleton animate={false} h="10rem" />
                <Skeleton animate={false} h="10rem" />
              </Stack>
            </PendingRegion>
          )}
          {posts?.length === 0 && <Empty appearance="panel" description={t('post.content.empty')} />}
          {visible && visible.length > 0 && (
            <Stack component={RecordList} className={classes.posts}>
              {visible.map((post) => (
                <li key={post.id}>
                  <PostCard post={post} onTogglePinned={onTogglePinned} />
                </li>
              ))}
            </Stack>
          )}
          {(phase === 'failed' || phase === 'stale') && (
            <RetryNotice loading={isValidating} retryLabel={t('common.button.retry')} onRetry={() => void mutate()}>
              {t('post.content.load_failed')}
            </RetryNotice>
          )}
        </Stack>
        {totalPages > 1 && (
          <Group justify="flex-end" mb="xl">
            <PageNumbers
              withEdges
              gap={5}
              total={totalPages}
              siblings={3}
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
