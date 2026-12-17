import { CheckIcon, Select, type SelectProps } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import classes from '@Shared/styles/SelectionControls.module.css'

export interface AppSelectProps extends SelectProps {
  appearance?: 'form' | 'toolbar'
  onSearchInput?: (query: string) => void
}

/** Shared presentation only: requests, dependent values and labels belong to callers. */
export function AppSelect({
  appearance = 'form',
  onSearchInput,
  onInput,
  onDropdownClose,
  onClear,
  filter,
  renderOption,
  classNames,
  ...props
}: AppSelectProps) {
  const { t } = useTranslation()
  const toolbar = appearance === 'toolbar'
  return (
    <Select
      {...props}
      clearButtonProps={{ 'aria-label': t('common.button.clear'), ...props.clearButtonProps }}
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
      classNames={(theme, selectProps, context) => {
        const custom = typeof classNames === 'function' ? classNames(theme, selectProps, context) : classNames
        return {
          ...custom,
          input: [toolbar && classes.input, custom?.input].filter(Boolean).join(' '),
          section: [toolbar && classes.section, custom?.section].filter(Boolean).join(' '),
          dropdown: [classes.dropdown, custom?.dropdown].filter(Boolean).join(' '),
          option: [classes.option, custom?.option].filter(Boolean).join(' '),
        }
      }}
      renderOption={
        renderOption
          ? (item) => (
              <>
                <div style={{ minWidth: 0 }}>{renderOption(item)}</div>
                <span aria-hidden="true">{item.checked && <CheckIcon size={16} />}</span>
              </>
            )
          : undefined
      }
      variant="default"
      chevronColor={props.chevronColor ?? (toolbar ? 'var(--org-control-icon-color)' : undefined)}
      withCheckIcon
      withAlignedLabels
      checkIconPosition="right"
    />
  )
}
