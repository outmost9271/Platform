import { expect, it } from 'vitest'
import { dailyReportExamples, dailyReportExamplesThrough } from './dailyReportExamples'

it('provides 60 reports by 15 people with one report per person per day', () => {
  const authors = new Set(dailyReportExamples.map(({ author }) => author.name))
  const dates = new Set(dailyReportExamples.map(({ date }) => date))
  const authorDates = new Set(dailyReportExamples.map(({ author, date }) => `${author.name}:${date}`))

  expect(dailyReportExamples).toHaveLength(60)
  expect(authors.size).toBe(15)
  expect(dates.size).toBe(5)
  expect(dailyReportExamples.map(({ date }) => date)).toEqual(
    dailyReportExamples
      .map(({ date }) => date)
      .sort()
      .reverse()
  )
  expect(authorDates.size).toBe(60)
})

it('includes reports dated today and excludes later ones', () => {
  expect(dailyReportExamplesThrough('2026-12-03')).toHaveLength(60)
  const throughYesterday = dailyReportExamplesThrough('2026-12-02')
  expect(throughYesterday).toHaveLength(57)
  expect(throughYesterday[0].date).toBe('2026-12-02')
})

it('places a long and a medium report from the same author third and fourth on separate days', () => {
  const [, , longer, medium] = dailyReportExamples

  expect(longer.author).toEqual(medium.author)
  expect(longer.date > medium.date).toBe(true)
  expect(longer.followUps.length).toBeGreaterThan(2)
  expect(medium.followUps).toHaveLength(2)
  expect(longer.todayGoal.length).toBeGreaterThan(medium.todayGoal.length)
  expect(longer.tomorrowGoal.length).toBeGreaterThan(medium.tomorrowGoal.length)
})

it('covers short, medium, long, and mixed-length report content', () => {
  const lengths = dailyReportExamples.map(({ todayGoal, followUps, tomorrowGoal }) => ({
    today: todayGoal.length,
    follow: followUps.reduce((length, item) => length + item.content.length, 0),
    tomorrow: tomorrowGoal.length,
  }))

  expect(lengths.some(({ today, follow, tomorrow }) => today < 25 && follow < 40 && tomorrow < 25)).toBe(true)
  expect(
    lengths.some(
      ({ today, follow, tomorrow }) =>
        today >= 40 && today < 110 && follow >= 100 && follow < 240 && tomorrow >= 25 && tomorrow < 70
    )
  ).toBe(true)
  expect(lengths.some(({ today, follow, tomorrow }) => today > 120 && follow > 300 && tomorrow > 95)).toBe(true)
  expect(lengths.some(({ today, follow, tomorrow }) => today > 120 && follow > 300 && tomorrow < 25)).toBe(true)
  expect(lengths.some(({ today, follow, tomorrow }) => today < 25 && follow > 300 && tomorrow > 95)).toBe(true)
})
