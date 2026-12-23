import { Button, Stack, Text } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { mdiMagnify } from '@mdi/js'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { AppSelect, type AppSelectProps } from '@Shared/ui/AppSelect'
import { loadModule } from '@Shared/api/moduleApi'
import { TicketIcon } from './TicketVisuals'
import { ticketChoiceKeys } from '../model/ticketReads'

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
  placeholder?: string
  value: string | null
  onChange: (value: string | null) => void
  onResolved?: (item: Choice) => void
  required?: boolean
  error?: React.ReactNode
  contacts?: boolean
  description?: string
}

export function RemoteChoiceSelect({ url, label, placeholder, value, onChange, onResolved, required, error, contacts = false, description, ...inputProps }: RemoteChoiceSelectProps) {
  const { t } = useTranslation()
  const toolbar = inputProps.appearance === 'toolbar'
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<{ url: string; item: Choice }>()
  const term = search.trim().slice(0, 200)
  const [query] = useDebouncedValue(term, 300)
  const { key, selectedKey, waiting } = ticketChoiceKeys(url, value, term, query)
  const config = { keepPreviousData: false, shouldRetryOnError: false }
  const fetched = useSWR(key, loadModule<Choice[]>, config)
  const selected = useSWR(selectedKey, loadModule<Choice[]>, config)
  const failed = fetched.error || selected.error
  // Subscribe to both validating flags during render, including background reads with cached results.
  const canFetch = key && !fetched.isValidating
  const canCheck = selectedKey && !selected.isValidating
  const retry = () => {
    if (canFetch && fetched.error) void fetched.mutate().catch(() => {})
    if (canCheck && selected.error) void selected.mutate().catch(() => {})
  }
  const open = () => {
    // Typing can open a closed dropdown. Don't overwrite the first input queued by AppSelect.
    if (term) setSearch('')
    // A changed key schedules its own read. Only explicitly refresh an already active, idle key.
    if (canFetch && !term) void fetched.mutate().catch(() => {})
    if (canCheck) void selected.mutate().catch(() => {})
  }
  const pending = waiting || (!!key && fetched.data === undefined && !fetched.error)
  const items = fetched.data ?? []
  const found = selected.data?.find((item) => item.id === value)
  const invalid = canCheck && selected.data && !selected.error && !found
  const inResults = items.find((item) => item.id === value)
  const provisional = picked && picked.url === url && picked.item.id === value ? picked.item : undefined
  const resolved = found ?? inResults ?? (!invalid ? provisional : undefined)
  const option = (item: Choice) => ({ value: item.id, label: choiceName(item) })
  const candidates = items.map(option)
  // Mantine needs the selected label in data, but a selectedId lookup never extends the search results.
  const options = resolved && !inResults ? [option(resolved), ...candidates] : candidates
  useEffect(() => { if (resolved) onResolved?.(resolved) }, [resolved, onResolved])
  const details = (item: Choice) => contacts
    ? item.phones && item.phones.length > 1 ? t('serviceTickets.phone_count', { count: item.phones.length }) : item.phones?.[0]
    : item.fullName !== choiceName(item) ? item.fullName : undefined
  return <div>
    <AppSelect
      {...inputProps}
      filterActive={toolbar && Boolean(resolved) && !term}
      searchable
      openOnFocus={!error}
      leftSection={toolbar ? undefined : <TicketIcon path={mdiMagnify} size={.72} />}
      clearable={!required}
      allowDeselect={!required}
      required={required}
      aria-required={required}
      label={toolbar ? undefined : label}
      aria-label={label}
      inputWrapperOrder={['label', 'input', 'description', 'error']}
      description={description || (items.length === 30 ? t('serviceTickets.narrow_options') : undefined)}
      value={value}
      onChange={(next) => {
        const item = items.find((item) => item.id === next)
        if (next && !item) return
        setPicked(url && item ? { url, item } : undefined)
        onChange(next)
      }}
      disabled={!url}
      autoComplete="off"
      onSearchInput={setSearch}
      onDropdownOpen={open}
      data={options}
      filter={() => candidates}
      renderOption={({ option }) => {
        const item = items.find((choice) => choice.id === option.value)
        if (!item) return null
        return <Stack gap={0}><Text size="sm">{choiceName(item)}</Text>{details(item) && <Text size="xs" c="dimmed">{details(item)}</Text>}</Stack>
      }}
      error={error || (failed ? t('serviceTickets.options_error') : invalid ? t('serviceTickets.error_reference_invalid') : undefined)}
      placeholder={placeholder ?? t(!url ? 'serviceTickets.choose_customer_first' : 'serviceTickets.select')}
      nothingFoundMessage={t(pending ? 'serviceTickets.loading_options'
        : fetched.error ? 'serviceTickets.options_error' : 'serviceTickets.no_options')}
      maxDropdownHeight={260}
    />
    {failed && <Button type="button" size="compact-xs" variant="subtle" onClick={retry}>{t('customers.retry')}</Button>}
  </div>
}
