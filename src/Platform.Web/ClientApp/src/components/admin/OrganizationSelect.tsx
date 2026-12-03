import { Select, SelectProps } from '@mantine/core'
import classes from '@Styles/OrganizationControls.module.css'

interface OrganizationSelectProps extends SelectProps {
  formField?: boolean
  onSearchInput?: (query: string) => void
}

export const OrganizationSelect = ({
  formField = false,
  onSearchInput,
  onInput,
  onDropdownClose,
  onClear,
  filter,
  ...props
}: OrganizationSelectProps) => (
  <Select
    {...props}
    filter={filter ?? (onSearchInput ? ({ options }) => options : undefined)}
    onInput={(event) => {
      onInput?.(event)
      onSearchInput?.(event.currentTarget.value)
    }}
    onDropdownClose={() => {
      onSearchInput?.('')
      onDropdownClose?.()
    }}
    onClear={() => {
      onSearchInput?.('')
      onClear?.()
    }}
    classNames={{
      input: formField ? undefined : classes.input,
      section: formField ? undefined : classes.section,
      dropdown: classes.dropdown,
      option: classes.option,
    }}
    variant="default"
    chevronColor={formField ? undefined : 'var(--org-control-icon-color)'}
    withCheckIcon
    withAlignedLabels
    checkIconPosition="right"
  />
)
