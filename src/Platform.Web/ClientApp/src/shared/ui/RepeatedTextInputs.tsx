import { Button, SimpleGrid, Stack, Text, TextInput, type TextInputProps } from '@mantine/core'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, type ReactNode } from 'react'
import { RowAction } from './RowAction'

interface RepeatedTextInputsProps {
  label: string
  addLabel: string
  removeLabel: string
  count: number
  maxItems: number
  canRemove: boolean
  error?: ReactNode
  inputProps: (index: number) => TextInputProps
  onAdd: () => void
  onRemove: (index: number) => void
}

/** The form owns values, minimum count and validation. Keep focus inside this list when adding an item. */
export function RepeatedTextInputs({
  label, addLabel, removeLabel, count, maxItems, canRemove, error, inputProps, onAdd, onRemove,
}: RepeatedTextInputsProps) {
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  return (
    <Stack gap="xs" role="group" aria-label={label}>
      <SimpleGrid cols={count > 1 ? 2 : 1} spacing="md" verticalSpacing="xs">
        {Array.from({ length: count }, (_, index) => (
          <TextInput
            key={index}
            {...inputProps(index)}
            ref={(node) => { inputs.current[index] = node }}
            rightSectionWidth={40}
            rightSection={
              <RowAction action="delete" label={removeLabel} disabled={!canRemove} onClick={() => onRemove(index)} />
            }
          />
        ))}
      </SimpleGrid>
      {error && <Text c="red" size="sm" role="alert">{error}</Text>}
      <Button
        type="button"
        variant="subtle"
        leftSection={<Icon path={mdiPlus} size={0.8} />}
        disabled={count >= maxItems}
        onClick={(event) => {
          const button = event.currentTarget
          onAdd()
          requestAnimationFrame(() => {
            inputs.current[count]?.focus({ preventScroll: true })
            button.scrollIntoView({ block: 'nearest' })
          })
        }}
        style={{ alignSelf: 'flex-start', scrollMarginBlockEnd: '5rem' }}
      >
        {addLabel}
      </Button>
    </Stack>
  )
}
