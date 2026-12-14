import '@Api'

// The restricted useConfig hook also accepts pre-upgrade local brand snapshots.
// These fields are not part of the current server contract.
declare module '@Api' {
  interface ClientConfig {
    slogan?: string
    footerInfo?: string | null
  }
}
