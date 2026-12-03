import { StyleProp, rem } from '@mantine/core'
import { FC, SVGProps } from 'react'

export interface MainIconProps {
  ignoreTheme?: boolean
  size?: StyleProp<React.CSSProperties['width']>
}

export const MainIcon: FC<MainIconProps & SVGProps<SVGSVGElement>> = ({ ignoreTheme, size, ...svgProps }) => {
  return (
    <svg
      width="480"
      height="480"
      viewBox="0 0 512 512"
      aria-label="YIIXCRM"
      style={{
        marginLeft: `calc(${rem(size)} / 10)`,
        width: rem(size) || 'auto',
        height: 'auto',
        aspectRatio: '1 / 1',
      }}
      {...svgProps}
    >
      <title>YIIXCRM</title>
      {ignoreTheme ? (
        <g fill="none" stroke="#fff" strokeWidth={24} strokeLinecap="round" strokeLinejoin="round">
          <rect x="40" y="40" width="432" height="432" rx="96" />
          <path d="M156 156 256 256 356 156M256 256v108" />
          <circle cx="144" cy="144" r="44" fill="#fff" stroke="none" />
          <circle cx="368" cy="144" r="44" fill="#fff" stroke="none" />
          <circle cx="256" cy="372" r="44" fill="#fff" stroke="none" />
          <circle cx="256" cy="256" r="22" fill="#fff" stroke="none" />
        </g>
      ) : (
        <>
          <defs>
            <linearGradient id="platform-brand-gradient" x1="64" y1="48" x2="448" y2="464" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#1DE9B6" />
              <stop offset="0.48" stopColor="#00BFA5" />
              <stop offset="1" stopColor="#007F6E" />
            </linearGradient>
          </defs>
          <rect x="32" y="32" width="448" height="448" rx="104" fill="url(#platform-brand-gradient)" />
          <path
            d="M32 352c104 72 272 80 448-16v40c0 57.4-46.6 104-104 104H136c-57.4 0-104-46.6-104-104v-24z"
            fill="#004D42"
            opacity="0.18"
          />
          <path
            d="M156 156 256 256 356 156M256 256v108"
            fill="none"
            stroke="#fff"
            strokeWidth={34}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="144" cy="144" r="44" fill="#fff" />
          <circle cx="368" cy="144" r="44" fill="#fff" />
          <circle cx="256" cy="372" r="44" fill="#fff" />
          <circle cx="256" cy="256" r="22" fill="#C5FFF2" />
        </>
      )}
    </svg>
  )
}
