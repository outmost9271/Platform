import { Anchor, Button, Group, Stack, Text, Title } from '@mantine/core'
import { mdiArrowLeft, mdiDomain, mdiPencilOutline, mdiTagOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import { WithNavBar } from '@App/layout/WithNavbar'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { CustomerContacts, PendingContacts } from './CustomerContacts'
import { CustomerFields, useCustomerForm } from './CustomerFields'
import { CustomerStatus } from './CustomerStatus'
import styles from '../CustomerWorkspace.module.css'
import { loadDetails, type CustomerDetailsData } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'
import { useCustomerResource } from '../hooks/useCustomerResource'

export function CustomerDetails({ customerId }: { customerId: string }) {
  const { t } = useTranslation()
  const { state } = useLocation()
  const { data, notice, phase, isValidating } = useCustomerResource(customerUrl(customerId), loadDetails, {
    customerId,
  })
  usePageTitle(data?.customer.fullName || t('customerModules.details'))

  return (
    <WithNavBar>
      <Stack className={styles.workspace} gap="lg">
        <Anchor component={Link} to="/customers" state={state} className={styles.back} size="sm" fw={500}>
          <Icon path={mdiArrowLeft} size={0.8} aria-hidden />
          {t('customerModules.back')}
        </Anchor>
        {notice}
        {phase === 'pending' && (
          <>
            <PendingRegion minHeight="var(--app-toolbar-field-size)">
              <Text c="dimmed" role="status">
                {t('customers.loading')}
              </Text>
            </PendingRegion>
            <div className={styles.extensions}>
              <div />
              <PendingContacts />
            </div>
          </>
        )}
        {data && <CustomerProfile key={data.customer.id} {...data} validating={isValidating} />}
      </Stack>
    </WithNavBar>
  )
}

function CustomerProfile({ customer, requestToken, validating }: CustomerDetailsData & { validating: boolean }) {
  const { t } = useTranslation()
  const editor = useCustomerForm()
  return (
    <>
      <section aria-label={t('customerModules.base')} className={styles.identity} aria-busy={validating}>
        <div className={styles.companyMark}>
          <Icon path={mdiDomain} size={1.1} aria-hidden />
        </div>
        <Title order={1} size="h2">{customer.fullName}</Title>
        <div className={styles.status} role="group" aria-label={t('customers.registration_status')}>
          <CustomerStatus status={customer.registrationStatus} size="lg" showNormal />
        </div>
        <Button
          variant="default"
          h="var(--app-toolbar-field-size)"
          leftSection={<Icon path={mdiPencilOutline} size={0.85} aria-hidden />}
          disabled={!requestToken}
          onClick={() => editor.open({ mode: 'base', customer })}
        >
          {t('customerModules.edit_base')}
        </Button>
      </section>
      <section className={styles.extensions} aria-label={t('customerModules.extensions')}>
        <Stack component="section" aria-label={t('customers.short_name')} gap="sm" className={styles.alias}>
          <Group gap="xs" mih="var(--app-toolbar-field-size)">
            <Icon path={mdiTagOutline} size={0.9} aria-hidden />
            <Title order={2}>{t('customers.short_name')}</Title>
          </Group>
          {customer.shortName ? (
            <Text fw={500}>{customer.shortName}</Text>
          ) : (
            <Text size="sm" c="dimmed">
              {t('customerModules.no_alias')}
            </Text>
          )}
          <Button
            variant="subtle"
            size="compact-sm"
            leftSection={<Icon path={mdiPencilOutline} size={0.7} aria-hidden />}
            disabled={!requestToken}
            onClick={() => editor.open({ mode: 'alias', customer })}
          >
            {t('customerModules.edit_alias')}
          </Button>
        </Stack>
        <CustomerContacts customerId={customer.id} requestToken={requestToken} />
      </section>
      <CustomerFields editor={editor} current={customer} requestToken={requestToken} />
    </>
  )
}
