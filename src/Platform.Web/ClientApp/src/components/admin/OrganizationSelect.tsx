import { AppSelect, type AppSelectProps } from '@Components/ui/AppSelect'

interface OrganizationSelectProps extends Omit<AppSelectProps, 'appearance'> {
  formField?: boolean
}

/** Compatibility entry for existing organization screens. */
export const OrganizationSelect = ({ formField = false, ...props }: OrganizationSelectProps) => (
  <AppSelect {...props} appearance={formField ? 'form' : 'toolbar'} />
)
