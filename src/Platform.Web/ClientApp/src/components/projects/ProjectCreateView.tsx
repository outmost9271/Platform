import {
  Alert,
  Anchor,
  Badge,
  Breadcrumbs,
  Checkbox,
  Divider,
  Group,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiInformationOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { AppSelect, type AppSelectProps } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import classes from '@Styles/Projects.module.css'
import { CustomerSearchSelect } from './CustomerSearchSelect'
import { useProjectLeaveGuard } from './ProjectDraftGuard'
import rows from './ProjectRows.module.css'
import {
  type BasicInput,
  blankBasicInput,
  getApiErrorMessage,
  type ProjectMetadata,
  writeProjects,
} from './projectApi'

const fieldOrder: AppSelectProps['inputWrapperOrder'] = ['label', 'input', 'description', 'error']

export function ProjectCreateView({ metadata }: { metadata: ProjectMetadata }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const requiredMsg = t('projects.common.required')
  const form = useForm<BasicInput>({
    initialValues: blankBasicInput(metadata.userId),
    validate: {
      name: (val) =>
        !val.trim()
          ? requiredMsg
          : val.trim().length > 200
            ? t('projects.common.max_length', { max: 200 })
            : null,
      customerId: (val) => (val ? null : requiredMsg),
      ownerId: (val) => (val ? null : requiredMsg),
      requirement: (val) =>
        !val.trim()
          ? requiredMsg
          : val.trim().length > 4000
            ? t('projects.common.max_length', { max: 4000 })
            : null,
      expectedDate: (val) => (val ? null : requiredMsg),
      budget: (val) =>
        !val.trim()
          ? requiredMsg
          : val.trim().length > 2000
            ? t('projects.common.max_length', { max: 2000 })
            : null,
    },
  })

  const { dialog, bypass } = useProjectLeaveGuard({ dirty: form.isDirty(), busy: saving })
  const ownerOptions = metadata.users.map((user) => ({ value: user.id, label: user.name }))
  const stage1Tasks = metadata.stages.find((stage) => stage.number === 1)?.tasks ?? []

  const handleSubmit = form.onSubmit(async (values) => {
    if (saving) return
    setSaving(true)
    setSaveError('')
    try {
      const payload: BasicInput = {
        name: values.name.trim(),
        customerId: values.customerId,
        ownerId: metadata.isAdmin ? values.ownerId : metadata.userId,
        requirement: values.requirement.trim(),
        budget: values.budget.trim(),
        expectedDate: values.expectedDate,
      }
      const created = await writeProjects<{ id: string }>('', payload, metadata.requestToken, 'post')
      notifications.show({ message: t('projects.create.created_success'), color: 'teal' })
      bypass(() => void navigate(`/projects/${created.id}`))
    } catch (error) {
      setSaveError(getApiErrorMessage(error, t('projects.common.load_error')))
    } finally {
      setSaving(false)
    }
  })

  return (
    <Stack gap="md">
      <Breadcrumbs>
        <Anchor component={Link} to="/projects" size="sm">
          {t('projects.title')}
        </Anchor>
        <Text size="sm" c="dimmed">
          {t('projects.create.title')}
        </Text>
      </Breadcrumbs>

      <Stack gap={2}>
        <Group justify="space-between" gap="sm">
          <Title order={2}>{t('projects.create.title')}</Title>
          <Badge variant="outline" color="gray">
            {t('projects.create.source_badge')}
          </Badge>
        </Group>
        <Text size="sm" c="dimmed">
          {t('projects.create.subtitle')}
        </Text>
      </Stack>

      <Divider />

      <form onSubmit={handleSubmit} aria-busy={saving}>
        <Stack gap="md" inert={saving || undefined}>
          {saveError && (
            <Alert color="red" role="alert">
              {saveError}
            </Alert>
          )}

          <div className={classes.twoCol}>
            <Stack gap="md" className={classes.panel}>
              <Title order={4}>{t('projects.create.basic_section')}</Title>

              <TextInput
                label={t('projects.create.name')}
                placeholder={t('projects.create.name_placeholder')}
                required
                maxLength={200}
                {...form.getInputProps('name')}
              />

              <div className={classes.formRow2}>
                <CustomerSearchSelect
                  label={t('projects.create.customer')}
                  required
                  value={form.values.customerId || null}
                  error={form.errors.customerId}
                  onChange={(val) => form.setFieldValue('customerId', val ?? '')}
                />

                <AppSelect
                  label={t('projects.create.owner')}
                  placeholder={t('projects.create.owner_placeholder')}
                  required
                  searchable
                  allowDeselect={false}
                  disabled={!metadata.isAdmin}
                  inputWrapperOrder={fieldOrder}
                  description={!metadata.isAdmin ? t('projects.create.owner_non_admin_hint') : undefined}
                  data={ownerOptions}
                  value={form.values.ownerId || null}
                  error={form.errors.ownerId}
                  onChange={(val) => form.setFieldValue('ownerId', val ?? metadata.userId)}
                />
              </div>

              <Divider my={4} />
              <Title order={4}>{t('projects.create.requirement_section')}</Title>

              <Textarea
                label={t('projects.create.requirement')}
                placeholder={t('projects.create.requirement_placeholder')}
                required
                maxLength={4000}
                autosize
                minRows={3}
                {...form.getInputProps('requirement')}
              />

              <WorkDatePickerInput
                label={t('projects.create.expected_date')}
                required
                value={form.values.expectedDate || null}
                error={form.errors.expectedDate}
                onChange={(val) => form.setFieldValue('expectedDate', val ?? '')}
              />

              <Textarea
                label={t('projects.create.budget')}
                placeholder={t('projects.create.budget_placeholder')}
                required
                maxLength={2000}
                autosize
                minRows={2}
                {...form.getInputProps('budget')}
              />

              <Text size="xs" c="dimmed" className={rows.hint}>
                <Icon path={mdiInformationOutline} size="1lh" aria-hidden="true" />
                {t('projects.create.stage1_hint')}
              </Text>
            </Stack>

            <Stack gap="md" className={classes.panel}>
              <Title order={4}>{t('projects.create.checklist_title')}</Title>
              <Stack gap="xs">
                {stage1Tasks.map((task) => (
                  <Checkbox key={task} label={task} checked={false} readOnly disabled />
                ))}
              </Stack>
              <Alert color="gray" variant="light" icon={<Icon path={mdiInformationOutline} size={0.85} aria-hidden="true" />}>
                <Text size="sm">{t('projects.create.checklist_note')}</Text>
              </Alert>
            </Stack>
          </div>

          <Group justify="space-between" align="center" wrap="wrap" className={classes.actionBar}>
            <Text size="sm" c="dimmed">
              {t('projects.common.unsaved_hint')}
            </Text>
            <FormActions
              onCancel={() => void navigate('/projects')}
              cancelLabel={t('projects.common.cancel')}
              cancelDisabled={saving}
              submitLabel={t('projects.create.submit')}
              saving={saving}
            />
          </Group>
        </Stack>
      </form>
      {dialog}
    </Stack>
  )
}
