import { Center, Stack } from '@mantine/core'
import { FC, PropsWithChildren } from 'react'
import { LogoHeader } from '@Components/LogoHeader'
import misc from '@Styles/Misc.module.css'

interface AccountViewProps extends PropsWithChildren {
  onSubmit?: (event: React.SubmitEvent<HTMLFormElement>) => Promise<void>
}

export const AccountView: FC<AccountViewProps> = ({ onSubmit, children }) => {
  return (
    <Center h="100vh">
      <Stack align="center" justify="center">
        <LogoHeader homeLink />
        <form className={misc.accountForm} onSubmit={onSubmit}>
          <Stack gap="xs" align="center" justify="center">
            {children}
          </Stack>
        </form>
      </Stack>
    </Center>
  )
}
