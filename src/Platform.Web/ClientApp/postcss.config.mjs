import { postcssBreakpoints } from './src/utils/breakpoints.ts'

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
