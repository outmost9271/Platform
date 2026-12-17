import { postcssBreakpoints } from './src/shared/theme/breakpoints.ts'

export default {
  plugins: {
    'postcss-preset-mantine': {
      autoRem: true,
    },
    'postcss-simple-vars': {
      variables: postcssBreakpoints,
    },
  },
}
