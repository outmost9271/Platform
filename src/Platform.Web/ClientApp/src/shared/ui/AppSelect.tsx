import { CheckIcon, MultiSelect, Pill, Select, type MultiSelectProps, type SelectProps } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import classes from '@Shared/styles/SelectionControls.module.css'

export interface AppSelectProps extends SelectProps {
  appearance?: 'form' | 'toolbar'
  /** Only the caller knows which toolbar value represents an unrestricted query. */
  filterActive?: boolean
  onSearchInput?: (query: string) => void
}

function dropdownClasses(custom?: { dropdown?: string; option?: string }) {
  return {
    dropdown: [classes.dropdown, custom?.dropdown].filter(Boolean).join(' '),
    option: [classes.option, custom?.option].filter(Boolean).join(' '),
  }
}

function checkedOption(render: SelectProps['renderOption']): SelectProps['renderOption'] {
  return render && ((item) => (
    <>
      <div style={{ minWidth: 0 }}>{render(item)}</div>
      <span aria-hidden="true">{item.checked && <CheckIcon size={16} />}</span>
    </>
  ))
}

/** Multiple selections stay in the field until explicitly removed or cleared. */
export function AppMultiSelect({ classNames, renderOption, ...props }: MultiSelectProps) {
  const { t } = useTranslation()
  return (
    <MultiSelect
      {...props}
      clearButtonProps={{ 'aria-hidden': false, tabIndex: 0, 'aria-label': t('common.button.clear'), ...props.clearButtonProps }}
      classNames={(theme, field, context) => {
        const custom = typeof classNames === 'function' ? classNames(theme, field, context) : classNames
        return { ...custom, ...dropdownClasses(custom) }
      }}
      renderOption={checkedOption(renderOption ?? (({ option }) => (
        <span style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{option.label}</span>
      )))}
      renderPill={props.renderPill ?? (({ option, value, onRemove, disabled, reorderProps }) => {
        const label = option?.label ?? value
        return (
          <Pill {...reorderProps} maw="100%" title={label} disabled={disabled} onRemove={onRemove}
            withRemoveButton={!disabled && !props.readOnly && !option?.disabled}
            removeButtonProps={{ 'aria-hidden': false, 'aria-label': t('common.button.remove_selection', { label }) }}>
            {label}
          </Pill>
        )
      })}
      variant="default"
      withCheckIcon
      withAlignedLabels
      checkIconPosition="right"
    />
  )
}

/** Shared presentation only: requests, dependent values and labels belong to callers. */
export function AppSelect({
  appearance = 'form',
  filterActive = false,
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
          input: [toolbar && classes.input, toolbar && filterActive && classes.filtered, custom?.input]
            .filter(Boolean).join(' '),
          section: [toolbar && classes.section, custom?.section].filter(Boolean).join(' '),
          ...dropdownClasses(custom),
        }
      }}
      renderOption={checkedOption(renderOption)}
      variant="default"
      chevronColor={props.chevronColor ?? (toolbar ? 'var(--org-control-icon-color)' : undefined)}
      withCheckIcon
      withAlignedLabels
      checkIconPosition="right"
    />
  )
}
