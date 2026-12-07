import { useDebouncedValue } from '@mantine/hooks'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { OrganizationSelect } from '@Components/admin/OrganizationSelect'
import { loadModule } from '@Utils/ModuleApi'

interface Choice {
  id: string
  name: string
  phones?: string[]
  salutation?: string | null
}
export function RemoteChoiceSelect({
  url,
  label,
  value,
  onChange,
  required,
  error,
  contacts = false,
}: {
  url: string | null
  label: string
  value: string | null
  onChange: (value: string | null) => void
  required?: boolean
  error?: React.ReactNode
  contacts?: boolean
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [query] = useDebouncedValue(search, 250)
  const params = new URLSearchParams({ search: query.slice(0, 200) })
  if (value) params.set('selectedId', value)
  const key = url ? `${url}${url.includes('?') ? '&' : '?'}${params}` : null
  const { data, error: loadError, isLoading, mutate } = useSWR(key, loadModule<Choice[]>, { keepPreviousData: false })
  return (
    <OrganizationSelect
      formField
      searchable
      clearable={!required}
      required={required}
      label={label}
      aria-label={label}
      value={value}
      onChange={onChange}
      disabled={!url}
      onSearchInput={setSearch}
      onDropdownOpen={() => {
        setSearch('')
        void mutate().catch(() => {})
      }}
      data={(data ?? []).map((item) => ({
        value: item.id,
        label: contacts ? [item.name, item.salutation, ...(item.phones ?? [])].filter(Boolean).join(' · ') : item.name,
      }))}
      error={error || (loadError ? t('serviceTickets.options_error') : undefined)}
      placeholder={t(!url ? 'serviceTickets.choose_customer_first' : 'serviceTickets.select')}
      nothingFoundMessage={t(isLoading ? 'serviceTickets.loading_options' : 'serviceTickets.no_options')}
      maxDropdownHeight={260}
    />
  )
}
