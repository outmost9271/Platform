import { Loader, TextInput, type TextInputProps } from '@mantine/core'
import { mdiMagnify } from '@mdi/js'
import { Icon } from '@mdi/react'
import geometry from '@Shared/styles/FieldGeometry.module.css'
import classes from '@Shared/styles/SelectionControls.module.css'
import { useDelayedFlag } from './PendingRegion'

interface SearchInputProps extends Omit<TextInputProps, 'leftSection' | 'rightSection' | 'size' | 'classNames'> {
  appearance?: 'toolbar' | 'form' | 'compact'
  loading?: boolean
}

/** Owns the field presentation; filtering, debouncing and requests stay with the caller. */
export function SearchInput({ appearance = 'toolbar', loading, ...props }: SearchInputProps) {
  const toolbar = appearance === 'toolbar'
  const showLoader = useDelayedFlag(Boolean(loading))
  return (
    <TextInput
      {...props}
      aria-label={props['aria-label'] ?? (props.label ? undefined : props.placeholder)}
      size={appearance === 'compact' ? 'xs' : 'sm'}
      classNames={toolbar ? { input: classes.input, section: classes.section } : { input: geometry[appearance] }}
      leftSection={<Icon path={mdiMagnify} size={appearance === 'compact' ? 0.75 : 0.8} aria-hidden="true" />}
      aria-busy={loading || props['aria-busy']}
      rightSection={showLoader ? <Loader size="xs" /> : undefined}
    />
  )
}
