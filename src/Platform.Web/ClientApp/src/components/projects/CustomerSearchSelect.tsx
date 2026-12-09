import { Button } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { mdiMagnify } from '@mdi/js'
import { Icon } from '@mdi/react'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { AppSelect, type AppSelectProps } from '@Components/ui/AppSelect'
import { type Choice, loadProjectsData, projectsBaseUrl } from './projectApi'

const fieldOrder: AppSelectProps['inputWrapperOrder'] = ['label', 'input', 'description', 'error']

export function CustomerSearchSelect({
  label,
  value,
  onChange,
  required,
  disabled,
  error,
  description,
  fallbackName,
}: {
  label: string
  value: string | null
  onChange: (value: string | null) => void
  required?: boolean
  disabled?: boolean
  error?: ReactNode
  description?: ReactNode
  fallbackName?: string
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [query] = useDebouncedValue(search, 250)

  const params = new URLSearchParams()
  if (query.trim()) params.set('search', query.trim().slice(0, 200))
  if (value) params.set('selectedId', value)
  const qs = params.toString()
  const key = disabled && value && fallbackName ? null : `${projectsBaseUrl}/customers${qs ? `?${qs}` : ''}`

  const { data, error: loadError, isLoading, mutate } = useSWR(key, loadProjectsData<Choice[]>, {
    keepPreviousData: true,
    refreshInterval: 0,
  })

  const options = (() => {
    const items = (data ?? []).map((item) => ({ value: item.id, label: item.name }))
    if (value && fallbackName && !items.some((item) => item.value === value)) {
      items.push({ value, label: fallbackName })
    }
    return items
  })()

  return (
    <div>
      <AppSelect
        searchable
        leftSection={<Icon path={mdiMagnify} size={0.75} aria-hidden="true" />}
        clearable={!required && !disabled}
        allowDeselect={!required}
        required={required}
        disabled={disabled}
        autoComplete="off"
        inputWrapperOrder={fieldOrder}
        label={label}
        aria-label={label}
        description={description}
        value={value}
        onChange={onChange}
        onSearchInput={setSearch}
        onDropdownOpen={() => {
          setSearch('')
          if (key) void mutate().catch(() => {})
        }}
        data={options}
        error={error || (loadError ? t('projects.create.customer_error') : undefined)}
        placeholder={t('projects.create.customer_placeholder')}
        nothingFoundMessage={t(isLoading ? 'projects.create.customer_loading' : 'projects.create.customer_empty')}
        maxDropdownHeight={260}
      />
      {loadError && !disabled && (
        <Button type="button" size="compact-xs" variant="subtle" onClick={() => void mutate().catch(() => {})}>
          {t('projects.common.retry')}
        </Button>
      )}
    </div>
  )
}
