import { Text, ColorInput, Group, ModalProps, Radio, Stack, InputBase, useMantineTheme } from '@mantine/core'
import { useDebouncedCallback } from '@mantine/hooks'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ColorPreview } from '@Components/ColorPreview'
import { DraggableModal } from '@Components/DraggableModal'
import { ColorProvider, CustomColor, useCustomColor } from '@Utils/ThemeOverride'
import misc from '@Styles/Misc.module.css'

const colorRegex = /^#[0-9A-F]{6}$/i

export const CustomColorModal: FC<ModalProps> = (props) => {
  const { customColor, setCustomColor } = useCustomColor()
  const [draft, setDraft] = useState<CustomColor | null>(null)
  const color = draft ?? customColor
  // Storage updates are inputs, not edits. Only debounce an explicit local change.
  const applyColor = useDebouncedCallback((next: CustomColor) => {
    if (next.provider === ColorProvider.Custom && !colorRegex.test(next.color)) return
    setCustomColor(next)
    setDraft(null)
  }, 200)
  const setColor = (next: CustomColor) => {
    setDraft(next)
    applyColor(next)
  }
  const theme = useMantineTheme()

  const { t } = useTranslation()

  const valid = colorRegex.test(color.color)

  // Reflect the applied theme, including the managed palette and invalid-input fallback.
  const colors = theme.colors[theme.primaryColor]

  return (
    <DraggableModal title={t('common.content.color.title')} {...props}>
      <Stack>
        <Radio.Group
          label={t('common.content.color.provider.label')}
          description={t('common.content.color.provider.description')}
          value={color.provider}
          onChange={(e) => {
            setColor({ ...color, provider: e as ColorProvider })
          }}
        >
          <Group justify="space-around" mt="xs">
            {Object.keys(ColorProvider).map((p) => (
              <Radio
                key={p}
                value={p}
                label={
                  <Text size="sm" fw="bold">
                    {t(`common.content.color.provider.${p.toLowerCase()}`)}
                  </Text>
                }
              />
            ))}
          </Group>
        </Radio.Group>
        <InputBase
          label={t('common.content.color.palette.label')}
          description={t('common.content.color.palette.description')}
          variant="unstyled"
          component={ColorPreview}
          h="100%"
          colors={colors}
          displayColorsInfo={false}
          classNames={{ input: misc.flex }}
        />
        <ColorInput
          size="sm"
          label={t('common.content.color.custom.label')}
          description={t('common.content.color.custom.description')}
          placeholder={t('common.content.color.custom.placeholder')}
          disabled={color.provider !== ColorProvider.Custom}
          error={color.provider === ColorProvider.Custom && !valid}
          value={color.provider === ColorProvider.Custom ? color.color : ''}
          onChange={(value) => setColor({ ...color, color: value })}
        />
      </Stack>
    </DraggableModal>
  )
}
