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
import { FC, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { Markdown } from '@Components/MarkdownRenderer'
import { WithNavBar } from '@Components/WithNavbar'
import { useLanguage } from '@Utils/I18n'
import { usePageTitle } from '@Hooks/usePageTitle'
import { Permission, usePermission } from '@Hooks/useUser'
import api from '@Api'
import classes from '@Styles/Banner.module.css'
import misc from '@Styles/Misc.module.css'

const Post: FC = () => {
  const { postId } = useParams()
  const navigate = useNavigate()

  const theme = useMantineTheme()
  const { t } = useTranslation()

  useEffect(() => {
    if (postId?.length !== 8) {
      navigate('/404', { replace: true })
      return
    }
  }, [postId, navigate])

  const {
    data: post,
    error,
    mutate,
  } = api.info.useInfoGetPost(
    postId ?? '',
    {
      refreshInterval: 0,
      revalidateOnFocus: false,
      keepPreviousData: false,
      shouldRetryOnError: false,
    },
    postId?.length === 8
  )

  useEffect(() => {
    if (error?.status === 404) navigate('/404', { replace: true })
  }, [error, navigate])

  const { allows } = usePermission()
  const { colorScheme } = useMantineColorScheme()
  const { locale } = useLanguage()

  usePageTitle(post?.title ?? 'Post')

  return (
    <WithNavBar width="100%" withFooter>
      <div className={classes.root}>
        <Stack gap={6} align="center" w="100%" p={`0 ${theme.spacing.xs}`} className={classes.container}>
          <Title order={2} pb="1.5rem" fz={36} className={classes.title}>
            {post?.title ?? <Skeleton animate={false} h={40} w="12ch" aria-busy={error ? undefined : true} />}
          </Title>
          <Avatar alt="avatar" src={post?.authorAvatar} color={theme.primaryColor} radius="xl" size="lg">
            {post?.authorName?.slice(0, 1) ?? 'A'}
          </Avatar>
          <Text fw="bold">{post?.authorName ?? 'Anonym'}</Text>
          <Stack gap={2}>
            <Divider color={colorScheme === 'dark' ? 'white' : 'gray'} />
            <Text fw={500}>{post?.time ? dayjs(post.time).locale(locale).format('lll') : '\u00a0'}</Text>
          </Stack>
        </Stack>
      </div>
      <Container className={classes.content}>
        {post ? (
          <Markdown source={post.content ?? ''} />
        ) : error ? (
          <Button variant="default" onClick={() => void mutate()}>
            {t('common.button.retry')}
          </Button>
        ) : (
          <Skeleton animate={false} h={144} aria-busy="true" />
        )}
        {post?.tags && post.tags.length > 0 && (
          <Group justify="right">
            {post.tags.map((tag, idx) => (
              <Text key={idx} fw="bold" span c={theme.primaryColor}>
                {`#${tag}`}
              </Text>
            ))}
          </Group>
        )}
        {post && (
          <Group gap={5} my="lg" justify="right">
            <Avatar alt="avatar" src={post?.authorAvatar} size="sm">
              {post?.authorName?.slice(0, 1) ?? 'A'}
            </Avatar>
            <Text fw="bold">
              {t('post.content.metadata', {
                author: post?.authorName ?? 'Anonym',
                date: dayjs(post?.time).locale(locale).format('LLL'),
              })}
            </Text>
          </Group>
        )}
      </Container>
      {post && (allows(Permission.UpdatePost) || allows(Permission.DeletePost)) && (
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
