// SPDX-License-Identifier: LicenseRef-GZCTF-Restricted
// Copyright (C) 2022-2025 GZTimeWalker
// Restricted Component - NOT under AGPLv3.
// See licenses/LicenseRef-GZCTF-Restricted.txt
import dayjs from 'dayjs'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { SWRConfiguration } from 'swr'
import api, { CaptchaProvider, type ClientConfig } from '@Api'

export const OnceSWRConfig: SWRConfiguration = {
  refreshInterval: 0,
  revalidateOnFocus: false,
}

const RepoMeta = {
  sha: import.meta.env.VITE_APP_GIT_SHA ?? 'unknown',
  rawTag: import.meta.env.VITE_APP_GIT_NAME ?? 'unknown',
  timestamp: import.meta.env.VITE_APP_BUILD_TIMESTAMP ?? '',
  buildTime: import.meta.env.DEV ? dayjs() : dayjs(import.meta.env.VITE_APP_BUILD_TIMESTAMP),
  repo: 'https://github.com/outmost9271/Platform',
}

const publicConfigOptions = {
  ...OnceSWRConfig,
  revalidateOnReconnect: false,
  keepPreviousData: false,
  shouldRetryOnError: false,
}

const configKey = 'client-config'
let snapshot: ClientConfig | undefined

function readSnapshot(): ClientConfig {
  if (snapshot) return snapshot
  try {
    const saved: ClientConfig | null = JSON.parse(localStorage.getItem(configKey) ?? 'null')
    if (saved && typeof saved.title === 'string' && Object.values(saved).every((v) => v == null || typeof v === 'string')) {
      snapshot = saved
      return saved
    }
  } catch { /* Storage may be unavailable or corrupt. */ }
  return snapshot = { title: 'YIIXCRM', footerInfo: null, customTheme: null }
}

function rememberConfig(config: ClientConfig) {
  snapshot = config
  try {
    const next = JSON.stringify(config)
    if (localStorage.getItem(configKey) !== next) localStorage.setItem(configKey, next)
  } catch { /* Keep the confirmed snapshot in memory. */ }
}

export const useConfig = () => {
  const { data, error, mutate, isValidating } = api.info.useInfoGetClientConfig({
    ...publicConfigOptions,
    // SWR calls this once per accepted request, not once per subscriber.
    onSuccess: rememberConfig,
  })

  // A local brand is suitable for immediate display, not confirmation of the server's policy.
  return { config: data ?? readSnapshot(), ready: Boolean(data && !error), error, mutate, isValidating }
}

export const usePlatformSlogan = () => {
  const { config } = useConfig()
  const { t } = useTranslation()
  return config.slogan?.trim() || t('common.content.about.slogan')
}

export const useCaptchaConfig = () => {
  const { data, error, mutate, isValidating } = api.info.useInfoGetClientCaptchaInfo({
    ...publicConfigOptions,
    fetcher: async () => {
      const { data } = await api.info.infoGetClientCaptchaInfo()
      if (data?.type === CaptchaProvider.None || data?.type === CaptchaProvider.HashPow ||
          (data?.type === CaptchaProvider.CloudflareTurnstile && data.siteKey)) return data
      throw new Error('Invalid captcha configuration')
    },
  })

  return { info: data, ready: Boolean(data && !error), error, mutate, isValidating }
}

export const ValidatedRepoMeta = () => {
  const { sha, rawTag, timestamp, buildTime: buildtime } = RepoMeta

  const tag = rawTag.replace(/-.*$/, '')

  const valid =
    timestamp.length === 20 &&
    buildtime.isValid() &&
    /^[0-9a-f]{40}$/i.test(sha) &&
    (/^v\d+\.\d+\.\d+$/i.test(tag) || tag === 'develop')

  return { valid, tag, ...RepoMeta }
}

const showBanner = () => {
  const { sha, rawTag: tag, buildTime, repo, valid } = ValidatedRepoMeta()
  const padding = ' '.repeat(45)

  const bannerClr = ['color: #4ccaaa', 'color: unset']
  const textClr = ['font-weight: bold', 'font-weight: bold; color: #4ccaaa']
  const badClr = ['font-weight: bold', 'font-weight: bold; color: #fe3030']

  // YIIXCRM Banner Block
  // Core licensed under AGPLv3; certain components under LicenseRef-GZCTF-Restricted.
  // See NOTICE and LICENSE_ADDENDUM.txt for attribution & trademark guidance.
  const current = new Date().getFullYear()

  const banner = `
  YIIXCRM
  ${padding}%c@ %c${valid ? tag : 'Unknown'}

%cCopyright (C) 2022-${current}, GZTimeWalker, All rights reserved.

%cLicense  : %cGNU Affero General Public License v3.0 (Core)
%cLicense  : %cLicenseRef-GZCTF-Restricted (Restricted components)
%cCommit   : %c${valid ? sha : 'Unofficial build version'}
%cBuilt at : %c${buildTime.format('YYYY-MM-DDTHH:mm:ssZ')}
%cIssues   : %c${repo}/issues
 `

  // rewrite the show banner function with %c and css
  console.log(
    banner,
    ...bannerClr.concat(bannerClr, bannerClr, bannerClr),
    ...(valid ? textClr : badClr),
    'font-weight: bold',
    ...textClr.concat(textClr, valid ? textClr : badClr, textClr, textClr)
  )
}

export const useBanner = () => {
  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) {
      showBanner()
      mounted.current = true
    }
  }, [])
}
