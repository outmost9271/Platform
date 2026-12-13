import {
  Avatar,
  Button,
  Container,
  Divider,
  Group,
  Skeleton,
  Stack,
  Text,
  Title,
  useMantineColorScheme,
  useMantineTheme,
} from '@mantine/core'
import { mdiPencilOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import dayjs from 'dayjs'
import type { FC } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useParams } from 'react-router'
import { Markdown } from '@Components/MarkdownRenderer'
import { usePostDetail } from '@Components/PostResource'
import { WithNavBar } from '@Components/WithNavbar'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { useLanguage } from '@Utils/I18n'
import { usePageTitle } from '@Hooks/usePageTitle'
import { Permission, usePermission } from '@Hooks/useUser'
import classes from '@Styles/Banner.module.css'
import misc from '@Styles/Misc.module.css'

const Post: FC = () => {
  const { postId } = useParams()
  const { post, missing, notice } = usePostDetail(postId)
  const theme = useMantineTheme()
  const { t } = useTranslation()

  const { allows } = usePermission()
  const { colorScheme } = useMantineColorScheme()
  const { locale } = useLanguage()

  usePageTitle(post?.title ?? 'Post')
  if (missing) return <Navigate to="/404" replace />

  if (!post) {
    return (
      <WithNavBar width="100%" withFooter>
        <div className={classes.root}>
          <div className={classes.container}>
            {notice ?? (
              <PendingRegion key={postId} minHeight="12rem">
                <Stack gap={6} align="center">
                  <Skeleton animate={false} h={40} w="12ch" mb="1.5rem" />
                  <Skeleton animate={false} circle height={56} />
                  <Skeleton animate={false} h={20} w="8ch" />
                  <Skeleton animate={false} h={20} w="16ch" />
                </Stack>
              </PendingRegion>
            )}
          </div>
        </div>
        {!notice && (
          <Container className={classes.content}>
            <PendingRegion key={postId} minHeight={144}>
              <Skeleton animate={false} h={144} />
            </PendingRegion>
          </Container>
        )}
      </WithNavBar>
    )
  }

  return (
    <WithNavBar width="100%" withFooter>
      <div className={classes.root}>
        <Stack gap={6} align="center" w="100%" p={`0 ${theme.spacing.xs}`} className={classes.container}>
          <Title order={2} pb="1.5rem" fz={36} className={classes.title}>
            {post.title}
          </Title>
          <Avatar alt="avatar" src={post.authorAvatar} color={theme.primaryColor} radius="xl" size="lg">
            {post.authorName?.slice(0, 1) ?? 'A'}
          </Avatar>
          <Text fw="bold">{post.authorName ?? 'Anonym'}</Text>
          <Stack gap={2}>
            <Divider color={colorScheme === 'dark' ? 'white' : 'gray'} />
            <Text fw={500}>{post.time ? dayjs(post.time).locale(locale).format('lll') : '\u00a0'}</Text>
          </Stack>
        </Stack>
      </div>
      <Container className={classes.content}>
        <Markdown source={post.content ?? ''} />
        {post.tags && post.tags.length > 0 && (
          <Group justify="right">
            {post.tags.map((tag, idx) => (
              <Text key={idx} fw="bold" span c={theme.primaryColor}>
                {`#${tag}`}
              </Text>
            ))}
          </Group>
        )}
        {notice}
      </Container>
      {(allows(Permission.UpdatePost) || allows(Permission.DeletePost)) && (
        <Button
          component={Link}
          className={misc.fixedButton}
          variant="filled"
          radius="xl"
          size="md"
          leftSection={<Icon path={mdiPencilOutline} size={1} />}
          to={`/posts/${postId}/edit`}
        >
          {t(allows(Permission.UpdatePost) ? 'post.button.edit' : 'post.button.delete')}
        </Button>
      )}
    </WithNavBar>
  )
}

export default Post
