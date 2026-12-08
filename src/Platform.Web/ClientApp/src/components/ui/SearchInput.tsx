import { Loader, TextInput, type TextInputProps } from '@mantine/core'
import { mdiMagnify } from '@mdi/js'
import { Icon } from '@mdi/react'
import classes from '@Styles/SelectionControls.module.css'

interface SearchInputProps extends Omit<TextInputProps, 'leftSection' | 'rightSection' | 'size' | 'classNames'> {
  appearance?: 'toolbar' | 'compact'
  loading?: boolean
}

/** Owns the field presentation; filtering, debouncing and requests stay with the caller. */
export function SearchInput({ appearance = 'toolbar', loading, ...props }: SearchInputProps) {
  const toolbar = appearance === 'toolbar'
  return (
    <TextInput
      {...props}
      aria-label={props['aria-label'] ?? (props.label ? undefined : props.placeholder)}
      size={toolbar ? 'sm' : 'xs'}
      classNames={toolbar ? { input: classes.input, section: classes.section } : undefined}
      leftSection={<Icon path={mdiMagnify} size={toolbar ? 0.8 : 0.75} aria-hidden="true" />}
      rightSection={loading ? <Loader size="xs" /> : undefined}
    />
  )
}
