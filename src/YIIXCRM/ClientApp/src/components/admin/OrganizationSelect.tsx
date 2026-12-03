import { Select, SelectProps } from '@mantine/core'
import classes from '@Styles/OrganizationControls.module.css'

export const OrganizationSelect = (props: SelectProps) => (
  <Select
    {...props}
    classNames={{ input: classes.input, section: classes.section, dropdown: classes.dropdown, option: classes.option }}
    variant="default"
    chevronColor="var(--org-control-icon-color)"
    withCheckIcon
    withAlignedLabels
    checkIconPosition="right"
  />
)
