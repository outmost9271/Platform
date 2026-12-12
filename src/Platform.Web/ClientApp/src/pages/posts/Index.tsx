import { FC } from 'react'
import { useTranslation } from 'react-i18next'
import { PostFeed } from '@Components/PostFeed'
import { OnceSWRConfig } from '@Hooks/useConfig'
import { usePageTitle } from '@Hooks/usePageTitle'
import api from '@Api'

const Posts: FC = () => {
  const posts = api.info.useInfoGetPosts(OnceSWRConfig)
  const { t } = useTranslation()
  usePageTitle(t('post.title.index'))

  return <PostFeed query={posts} />
}

export default Posts
