import { Avatar, Box, Card, Group, Stack, Text, Title, useMantineTheme } from '@mantine/core'
import dayjs from 'dayjs'
import type { FC } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Markdown } from '@Components/MarkdownRenderer'
import { PostCardActions, type PostCardProps } from '@Components/PostCardActions'
import { Permission, usePermission } from '@Hooks/useUser'
import classes from '@Styles/MobilePostCard.module.css'

export const MobilePostCard: FC<PostCardProps> = ({ post, onTogglePinned }) => {
  const { allows } = usePermission()

  const { t } = useTranslation()
  const theme = useMantineTheme()

  return (
    <Card shadow="sm" p="sm">
      <Stack gap="xs">
        <Box className={classes.readingArea}>
          <Title order={3} pb={4}>
            <Link to={`/posts/${post.id}`} className={classes.read}>
              <Text fw="bold" fz="h3" span c={theme.primaryColor} aria-hidden={!post.isPinned}>
                {post.isPinned ? `${t('post.content.pinned')} ` : '>>> '}
              </Text>
              {post.title}
            </Link>
          </Title>
          <Markdown source={post.summary} />
        </Box>
        <Group justify="space-between">
          {post.tags && (
            <Group justify="left">
              {post.tags.map((tag, idx) => (
                <Text key={idx} size="sm" fw="bold" span c={theme.primaryColor}>
                  {`#${tag}`}
                </Text>
              ))}
            </Group>
          )}
          {allows(Permission.UpdatePost) && <PostCardActions post={post} onTogglePinned={onTogglePinned} />}
        </Group>
        <Group gap={5} justify="left">
          <Avatar alt="avatar" src={post.authorAvatar} size="sm">
            {post.authorName?.slice(0, 1) ?? 'A'}
          </Avatar>
          <Text fw={500} size="sm">
            {t('post.content.metadata', {
              author: post.authorName ?? 'Anonym',
              date: dayjs(post.time).format('lll'),
            })}
          </Text>
        </Group>
      </Stack>
    </Card>
  )
}
