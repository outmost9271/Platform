// Viewport admission is independent of theme and container breakpoints.
export const desktopMinWidth = 1366

// Shared by Mantine and PostCSS.
export const commonBreakpoints = {
  xs: '36em',
  sm: '48em',
  md: '62em',
  lg: '75em',
  xl: '88em',
}

export const postcssBreakpoints: Record<string, string> = Object.fromEntries(
  Object.entries(commonBreakpoints).map(([name, value]) => [`mantine-breakpoint-${name}`, value])
)
