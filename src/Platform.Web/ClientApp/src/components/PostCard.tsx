import {
  Anchor,
  Avatar,
  Card,
  Group,
  Stack,
  Text,
  Title,
  useMantineColorScheme,
  useMantineTheme,
} from '@mantine/core'
import { mdiChevronRight, mdiFormatQuoteOpen } from '@mdi/js'
import { Icon } from '@mdi/react'
import dayjs from 'dayjs'
import type { FC } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Markdown } from '@Components/MarkdownRenderer'
import { useLanguage } from '@Utils/I18n'
import { Permission, usePermission } from '@Hooks/useUser'
import { PostCardActions, type PostCardProps } from './PostCardActions'

export const PostCard: FC<PostCardProps> = ({ post, onTogglePinned }) => {
  const theme = useMantineTheme()
  const { allows } = usePermission()
  const { t } = useTranslation()
  const { colorScheme } = useMantineColorScheme()

  const { locale } = useLanguage()
  const path = `/posts/${post.id}`
  const title = (
    <Title order={3} miw={0}>
      {post.isPinned && (
        <Text fw="bold" fz="h3" span c={theme.primaryColor}>
          {t('post.content.pinned')}{' '}
        </Text>
      )}
      <Anchor component={Link} to={path} inherit c="inherit">
        {post.title}
      </Anchor>
    </Title>
  )

  return (
    <Card component="article" shadow="sm" p="md">
      <Group px="sm" py="xs" wrap="nowrap" justify="space-between" align="flex-start">
        <Icon
          path={mdiFormatQuoteOpen}
          size={1.5}
          color={theme.colors[theme.primaryColor][colorScheme === 'dark' ? 7 : 5]}
        />
        <Stack gap="xs" w="calc(100% - 3rem)">
          {allows(Permission.UpdatePost) ? (
            <Group justify="space-between" wrap="nowrap">
              {title}
              <PostCardActions post={post} onTogglePinned={onTogglePinned} />
            </Group>
          ) : (
            title
          )}
          <Markdown source={post.summary} />
          {post.tags && (
            <Group>
              {post.tags.map((tag, idx) => (
                <Text key={idx} size="sm" fw="bold" span c={theme.primaryColor}>
                  {`#${tag}`}
                </Text>
              ))}
            </Group>
          )}
          <Group pt="xs" w="100%" justify="space-between" m="auto" fs="normal">
            <Group gap={5} justify="right">
              <Avatar alt="avatar" src={post.authorAvatar} size="sm">
                {post.authorName?.slice(0, 1) ?? 'A'}
              </Avatar>
              <Text size="sm" fw="bold" c="dimmed">
                {t('post.content.metadata', {
                  author: post.authorName ?? 'Anonym',
                  date: dayjs(post.time).locale(locale).format('LLL'),
                })}
              </Text>
            </Group>
            <Anchor component={Link} to={path} fw="bold" size="sm" display="inline-flex" style={{ alignItems: 'center' }}>
              {t('post.content.details')}
              <Icon path={mdiChevronRight} size={0.8} aria-hidden="true" />
            </Anchor>
          </Group>
        </Stack>
      </Group>
    </Card>
  )
}
