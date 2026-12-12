import { Center, Stack } from '@mantine/core'
import { FC, PropsWithChildren } from 'react'
import { LogoHeader } from '@Components/LogoHeader'

interface AccountViewProps extends PropsWithChildren {
  width?: number
  onSubmit?: (event: React.SubmitEvent<HTMLFormElement>) => Promise<void>
}

export const AccountView: FC<AccountViewProps> = ({ onSubmit, width = 300, children }) => {
  const content = (
    <Stack gap="xs" align="center">
      {children}
    </Stack>
  )
  return (
    <Center mih="100dvh" py="lg" px="xs">
      <Stack w={width} maw="100%" style={{ overflowWrap: 'anywhere' }}>
        <LogoHeader homeLink justify="center" />
        {onSubmit ? <form onSubmit={onSubmit}>{content}</form> : content}
      </Stack>
    </Center>
  )
}
