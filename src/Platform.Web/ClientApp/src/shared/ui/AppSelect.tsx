import { CheckIcon, MultiSelect, Pill, Select, type MultiSelectProps, type SelectProps } from '@mantine/core'
import cx from 'clsx'
import { useTranslation } from 'react-i18next'
import classes from '@Shared/styles/SelectionControls.module.css'

export interface AppSelectProps extends SelectProps {
  appearance?: 'form' | 'toolbar'
  /** Only the caller knows which toolbar value represents an unrestricted query. */
  filterActive?: boolean
  onSearchInput?: (query: string) => void
}

function selectionProps(props: SelectProps | MultiSelectProps, clearLabel: string) {
  return {
    variant: props.variant ?? 'filled',
    withCheckIcon: true,
    withAlignedLabels: true,
    checkIconPosition: 'right',
    // Replace the default chevron, never a caller's loading or action section.
    clearSectionMode: props.clearSectionMode ?? (props.rightSection || props.loading ? 'both' : 'clear'),
    clearButtonProps: { 'aria-hidden': false, tabIndex: 0, 'aria-label': clearLabel, ...props.clearButtonProps },
    comboboxProps: { dropdownPadding: 6, offset: 6, ...props.comboboxProps },
  } as const
}

function dropdownClasses(custom?: { dropdown?: string; option?: string; groupLabel?: string }) {
  return {
    ...custom,
    dropdown: cx(classes.dropdown, custom?.dropdown),
    option: cx(classes.option, custom?.option),
    groupLabel: cx(classes.groupLabel, custom?.groupLabel),
  }
}

function checkedOption(render: SelectProps['renderOption']): SelectProps['renderOption'] {
  return render && ((item) => (
    <>
      <div>{render(item)}</div>
      {item.checked ? <CheckIcon /> : <span aria-hidden />}
    </>
  ))
}

/** Multiple selections stay in the field until explicitly removed or cleared. */
export function AppMultiSelect({ classNames, renderOption, ...props }: MultiSelectProps) {
  const { t } = useTranslation()
  return (
    <MultiSelect
      {...props}
      {...selectionProps(props, t('common.button.clear'))}
      classNames={(...args) => dropdownClasses(typeof classNames === 'function' ? classNames(...args) : classNames)}
      renderOption={checkedOption(renderOption)}
      renderPill={props.renderPill ?? (({ option, value, onRemove, disabled, reorderProps }) => {
        const label = option?.label ?? value
        return (
          <Pill {...reorderProps} radius="sm" title={label} disabled={disabled} onRemove={onRemove}
            withRemoveButton={!disabled && !props.readOnly && !option?.disabled}
            removeButtonProps={{ 'aria-hidden': false, 'aria-label': t('common.button.remove_selection', { label }) }}>
            {label}
          </Pill>
        )
      })}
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
      {...selectionProps(props, t('common.button.clear'))}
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
          ...dropdownClasses(custom),
          input: cx(toolbar && classes.input, toolbar && filterActive && classes.filtered, custom?.input),
          section: cx(toolbar && classes.section, custom?.section),
        }
      }}
      renderOption={checkedOption(renderOption)}
    />
  )
}
