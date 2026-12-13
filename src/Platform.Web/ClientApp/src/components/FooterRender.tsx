import { Typography } from '@mantine/core'
import { marked } from 'marked'
import { forwardRef } from 'react'
import { MarkdownProps } from '@Components/MarkdownRenderer'
import classes from '@Styles/FooterRender.module.css'

export const FooterRender = forwardRef<HTMLDivElement, MarkdownProps>((props, ref) => {
  const { source, ...others } = props

  const mdSource = source.replaceAll('<mbr/>', '')

  return (
    <Typography ref={ref} c="dimmed" {...others} className={classes.root}>
      <div
        dangerouslySetInnerHTML={{
          __html: marked(mdSource, {
            silent: true,
          }),
        }}
      />
    </Typography>
  )
})
