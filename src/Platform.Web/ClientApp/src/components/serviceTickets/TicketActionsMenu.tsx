import { Button, Menu, Text } from '@mantine/core'
import { useModals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import axios from 'axios'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { moduleMutationOptions } from '@Utils/ModuleApi'

type Action = { label: string } & (
  { open: () => void } | { suffix: string; message: string; remove?: boolean; danger?: boolean }
)

export function TicketActionsMenu({
  scope,
  url,
  requestToken,
  actions,
  onChanged,
  onRefresh,
}: {
  scope: string
  url: string
  requestToken: string
  actions: Action[]
  onChanged: (removed: boolean) => void
  onRefresh: () => void
}) {
  const { t } = useTranslation()
  const modals = useModals()
  const [pending, setPending] = useState(false)
  const confirm = (action: Extract<Action, { message: string }>) => {
    modals.openConfirmModal({
      title: t(action.label),
      children: <Text size="sm">{t(action.message)}</Text>,
      labels: { cancel: t('common.modal.cancel'), confirm: t('common.modal.confirm') },
      confirmProps: { color: action.danger ? 'red' : undefined },
      onConfirm: async () => {
        setPending(true)
        try {
          const options = moduleMutationOptions(requestToken)
          if (action.remove) await axios.delete(url, options)
          else await axios.post(`${url}/${action.suffix}`, null, options)
          onChanged(Boolean(action.remove))
        } catch (error) {
          const stale = axios.isAxiosError(error) && [404, 409].includes(error.response?.status ?? 0)
          notifications.show({
            message: t(stale ? 'serviceTickets.state_changed' : 'customers.save_error'),
            color: 'red',
          })
          if (stale) onRefresh()
        } finally {
          setPending(false)
        }
      },
    })
  }
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <Button variant="subtle" size="compact-sm" loading={pending}>
          {t(scope)}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {actions.map((action) => (
          <Menu.Item
            key={action.label}
            color={'danger' in action && action.danger ? 'red' : undefined}
            onClick={() => ('open' in action ? action.open() : confirm(action))}
          >
            {t(action.label)}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}
