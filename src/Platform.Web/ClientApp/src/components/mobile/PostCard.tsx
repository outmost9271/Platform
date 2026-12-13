import { Avatar, Box, Card, Group, Stack, Text, Title, useMantineTheme } from '@mantine/core'
import { mdiChevronRight } from '@mdi/js'
import { Icon } from '@mdi/react'
import dayjs from 'dayjs'
import type { FC } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Markdown } from '@Components/MarkdownRenderer'
import { PostCardActions, type PostCardProps } from '@Components/PostCardActions'
import { useLanguage } from '@Utils/I18n'
import { Permission, usePermission } from '@Hooks/useUser'
import classes from '@Styles/MobilePostCard.module.css'

export const MobilePostCard: FC<PostCardProps> = ({ post, onTogglePinned }) => {
  const { allows } = usePermission()
  const canEdit = allows(Permission.UpdatePost)
  const tags = post.tags ?? []

  const { t } = useTranslation()
  const { locale } = useLanguage()
  const theme = useMantineTheme()

  return (
    <Card component="article" shadow="sm" p="sm">
      <Stack gap="xs">
        <Box className={classes.readingArea}>
          <Title order={3} pb={4}>
            {post.isPinned && (
              <Text fw="bold" fz="h3" span c={theme.primaryColor}>
                {t('post.content.pinned')}{' '}
              </Text>
            )}
            <Link to={`/posts/${post.id}`} className={classes.read}>
              {post.title}
              <Icon path={mdiChevronRight} size={0.9} aria-hidden="true" style={{ verticalAlign: 'middle' }} />
            </Link>
          </Title>
          <Markdown source={post.summary} />
        </Box>
        {(tags.length > 0 || canEdit) && (
          <Group wrap="nowrap" justify="flex-end">
            {tags.length > 0 && (
              <Group flex={1} miw={0}>
                {tags.map((tag, idx) => (
                  <Text key={idx} size="sm" fw="bold" span c={theme.primaryColor}>
                    {`#${tag}`}
                  </Text>
                ))}
              </Group>
            )}
            {canEdit && <PostCardActions post={post} onTogglePinned={onTogglePinned} />}
          </Group>
        )}
        <Group gap={5} justify="left">
          <Avatar alt="avatar" src={post.authorAvatar} size="sm">
            {post.authorName?.slice(0, 1) ?? 'A'}
          </Avatar>
          <Text fw={500} size="sm">
            {t('post.content.metadata', {
              author: post.authorName ?? 'Anonym',
              date: dayjs(post.time).locale(locale).format('lll'),
            })}
          </Text>
        </Group>
      </Stack>
    </Card>
  )
}
