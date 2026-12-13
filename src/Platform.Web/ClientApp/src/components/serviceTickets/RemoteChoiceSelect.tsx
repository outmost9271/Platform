import { Button, Stack, Text } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { mdiMagnify } from '@mdi/js'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { AppSelect, type AppSelectProps } from '@Components/ui/AppSelect'
import { loadModule } from '@Utils/ModuleApi'
import { TicketIcon } from './TicketVisuals'

export interface Choice {
  id: string
  name?: string
  displayName?: string
  fullName?: string
  phones?: string[]
  salutation?: string | null
}
export const choiceName = (item: Choice) => item.displayName ?? [item.name, item.salutation].filter(Boolean).join(' · ')

interface RemoteChoiceSelectProps extends Pick<AppSelectProps, 'onFocus' | 'onBlur' | 'appearance'> {
  'data-path'?: string
  url: string | null
  label: string
  value: string | null
  onChange: (value: string | null) => void
  onResolved?: (item: Choice) => void
  required?: boolean
  error?: React.ReactNode
  contacts?: boolean
  description?: string
}

export function RemoteChoiceSelect({ url, label, value, onChange, onResolved, required, error, contacts = false, description, ...inputProps }: RemoteChoiceSelectProps) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [query] = useDebouncedValue(search, 300)
  const separator = url?.includes('?') ? '&' : '?'
  const key = url ? `${url}${separator}${new URLSearchParams({ search: query.slice(0, 200) })}` : null
  const selectedKey = url && value ? `${url}${separator}${new URLSearchParams({ selectedId: value })}` : null
  const fetched = useSWR(key, loadModule<Choice[]>, { shouldRetryOnError: false })
  const selected = useSWR(selectedKey, loadModule<Choice[]>, { shouldRetryOnError: false })
  const found = selected.data?.find((item) => item.id === value)
  const items = fetched.data ?? []
  const options = found && !items.some((item) => item.id === found.id) ? [found, ...items] : items
  const failed = fetched.error || selected.error
  const retry = () => { void Promise.allSettled([fetched.mutate(), selected.mutate()]) }
  const resolved = found ?? items.find((item) => item.id === value)
  useEffect(() => { if (resolved) onResolved?.(resolved) }, [resolved, onResolved])
  const details = (item: Choice) => contacts
    ? item.phones && item.phones.length > 1 ? t('serviceTickets.phone_count', { count: item.phones.length }) : item.phones?.[0]
    : item.fullName !== choiceName(item) ? item.fullName : undefined
  return <div>
    <AppSelect
      {...inputProps}
      searchable
      openOnFocus={!error}
      leftSection={<TicketIcon path={mdiMagnify} size={.72} />}
      clearable={!required}
      allowDeselect={!required}
      required={required}
      aria-required={required}
      label={label}
      aria-label={label}
      inputWrapperOrder={['label', 'input', 'description', 'error']}
      description={description || (items.length === 30 ? t('serviceTickets.narrow_options') : undefined)}
      value={value}
      onChange={onChange}
      disabled={!url}
      autoComplete="off"
      onSearchInput={setSearch}
      onDropdownOpen={() => { setSearch(''); retry() }}
      data={options.map((item) => ({ value: item.id, label: choiceName(item) }))}
      renderOption={({ option }) => {
        const item = options.find((choice) => choice.id === option.value)!
        return <Stack gap={0}><Text size="sm">{choiceName(item)}</Text>{details(item) && <Text size="xs" c="dimmed">{details(item)}</Text>}</Stack>
      }}
      error={error || (failed ? t('serviceTickets.options_error') : value && selected.data && !found ? t('serviceTickets.error_reference_invalid') : undefined)}
      placeholder={t(!url ? 'serviceTickets.choose_customer_first' : 'serviceTickets.select')}
      nothingFoundMessage={t(fetched.isLoading ? 'serviceTickets.loading_options' : 'serviceTickets.no_options')}
      maxDropdownHeight={260}
    />
    {failed && <Button type="button" size="compact-xs" variant="subtle" onClick={retry}>{t('customers.retry')}</Button>}
  </div>
}
