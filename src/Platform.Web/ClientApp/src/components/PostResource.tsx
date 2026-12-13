import { isAxiosError } from 'axios'
import { useTranslation } from 'react-i18next'
import useSWR, { useSWRConfig } from 'swr'
import { RetryNotice } from '@Components/ui/RetryNotice'
import api, { type PostDetailModel, type PostEditModel, type PostInfoModel } from '@Api'

const listKeys = ['/api/posts', '/api/posts/latest']
const detailKey = (id: string) => `/api/posts/${id}`

export function usePostDetail(id = '') {
  const { t } = useTranslation()
  const valid = /^[\w-]{8}$/.test(id)
  const { data, error, isValidating, mutate } = useSWR<PostDetailModel | null>(
    valid ? detailKey(id) : null,
    async () => {
      try {
        return (await api.info.infoGetPost(id)).data
      } catch (error) {
        // A confirmed absence supersedes cached content, even if the next read fails.
        if (isAxiosError(error) && error.response?.status === 404) return null
        throw error
      }
    },
    { refreshInterval: 0, revalidateOnFocus: false, keepPreviousData: false, shouldRetryOnError: false }
  )
  const notice = error ? (
    <RetryNotice loading={isValidating} retryLabel={t('common.button.retry')} onRetry={() => void mutate()}>
      {t('post.content.load_failed')}
    </RetryNotice>
  ) : null
  return { post: data, missing: !valid || data === null, notice }
}

export function usePostWrites() {
  const { cache, mutate } = useSWRConfig()

  // A bare revalidation misses unmounted feeds. Write both snapshots before the next visit;
  // SWR discards earlier reads and revalidates mounted feeds for server order and membership.
  const updateLists = (update: (posts: PostInfoModel[]) => PostInfoModel[] | undefined) => {
    for (const key of listKeys) void mutate<PostInfoModel[]>(key, (current) => current && update(current))
  }

  const createPost = async (post: PostEditModel) => {
    const { data: id } = await api.edit.editAddPost(post)
    // Creation returns only an ID, not enough to reconstruct either list.
    updateLists(() => undefined)
    return id
  }

  const updatePost = async (id: string, changes: PostEditModel) => {
    const key = detailKey(id)
    const saved = await mutate<PostDetailModel>(key, async () => (await api.edit.editUpdatePost(id, changes)).data, {
      revalidate: false,
    })
    // A later save or deletion can supersede this request while the editor is away.
    if (!saved || cache.get(key)?.data !== saved) return
    const { content: _content, ...info } = saved
    updateLists((posts) => {
      if (!posts.some((item) => item.id === id)) return undefined
      return posts.map((item) => item.id === id ? info : item)
    })
  }

  const deletePost = async (id: string) => {
    await api.edit.editDeletePost(id)
    void mutate(detailKey(id), null, { revalidate: false })
    updateLists((posts) => posts.filter((item) => item.id !== id))
  }

  return { createPost, updatePost, deletePost }
}
