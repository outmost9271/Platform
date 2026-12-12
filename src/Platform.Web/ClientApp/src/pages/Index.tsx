import { FC } from 'react'
import { PostFeed } from '@Components/PostFeed'
import { usePageTitle } from '@Hooks/usePageTitle'
import api from '@Api'

const Home: FC = () => {
  const posts = api.info.useInfoGetLatestPosts({ refreshInterval: 5 * 60 * 1000 })
  usePageTitle()

  return <PostFeed latest query={posts} />
}

export default Home
