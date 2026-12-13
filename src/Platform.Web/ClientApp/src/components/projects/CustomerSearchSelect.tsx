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
const customersUrl = `${projectsBaseUrl}/customers`
const readOptions = { keepPreviousData: false, refreshInterval: 0, shouldRetryOnError: false }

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
  const [opened, setOpened] = useState(false)
  const [search, setSearch] = useState('')
  const [originalId] = useState(value)
  const [picked, setPicked] = useState<Choice>()
  const term = search.trim().slice(0, 200)
  const [query] = useDebouncedValue(term, 250)
  // AppSelect clears the input on close. Reopening must fetch the empty query
  // immediately, even if the debounce still holds the previous dropdown's term.
  const pending = term !== '' && query !== term
  const searchUrl = term ? `${customersUrl}?${new URLSearchParams({ search: term })}` : customersUrl
  const key = opened && !disabled && !pending ? searchUrl : null
  const choices = useSWR(key, loadProjectsData<Choice[]>, { ...readOptions, dedupingInterval: 0 })

  const fallback = value === originalId ? fallbackName : undefined
  const selectedKey = value && !(disabled && fallback)
    ? `${customersUrl}?${new URLSearchParams({ selectedId: value })}`
    : null
  const selected = useSWR(selectedKey, loadProjectsData<Choice[]>, readOptions)
  const selectedName = selected.data?.find((item) => item.id === value)?.name
    ?? (picked && picked.id === value ? picked.name : fallback)
  // The appended label is for the input only. Never offer a selectedId response as a search result.
  const items = choices.error ? [] : (choices.data ?? [])
  const options = items.map((item) => ({ value: item.id, label: item.name }))
  if (value && selectedName && !items.some((item) => item.id === value)) {
    options.push({ value, label: selectedName })
  }
  const loadError = choices.error || selected.error
  const retry = () => {
    if (choices.error) void choices.mutate().catch(() => {})
    if (selected.error) void selected.mutate().catch(() => {})
  }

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
        onChange={(id) => {
          const item = items.find((choice) => choice.id === id)
          if (id && !item) return
          setPicked(item)
          onChange(id)
        }}
        onSearchInput={setSearch}
        onDropdownOpen={() => setOpened(true)}
        onDropdownClose={() => setOpened(false)}
        data={options}
        filter={({ options }) => options.slice(0, items.length)}
        error={error || (loadError ? t('projects.create.customer_error') : undefined)}
        placeholder={t('projects.create.customer_placeholder')}
        nothingFoundMessage={choices.error ? undefined : t(
          pending || choices.isLoading ? 'projects.create.customer_loading' : 'projects.create.customer_empty'
        )}
        maxDropdownHeight={260}
      />
      {loadError && !disabled && (
        <Button type="button" size="compact-xs" variant="subtle" onClick={retry}>
          {t('projects.common.retry')}
        </Button>
      )}
    </div>
  )
}
