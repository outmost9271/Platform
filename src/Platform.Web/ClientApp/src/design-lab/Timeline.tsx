import { mdiArrowRight, mdiArrowTopRight, mdiCheck, mdiFeather, mdiMapMarkerOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { account, contacts, money, projects, tickets, titles, today, type SketchProps } from './brief'
import s from './Timeline.module.css'

function TideMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 60 60" className={s.mark}>
      <circle cx="30" cy="30" r="30" fill="#e4f4ff" />
      <circle cx="35" cy="19" r="9" fill="#ffaf61" />
      <path d="M0 30C19 10 31 49 59 23A30 30 0 0 1 0 30" fill="#54d6c4" />
      <path d="M2 40C23 49 35 15 60 30A30 30 0 0 1 2 40" fill="#536bea" />
      <path d="M3 43Q21 51 39 37Q30 52 10 52Z" fill="#b2edff" />
    </svg>
  )
}

function Horizon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 500 148" preserveAspectRatio="none" className={s.horizon}>
      <circle cx="359" cy="77" r="39" fill="#ffce93" />
      <path d="M0 89Q63 50 120 75T228 89Q293 70 353 85T500 66V148H0" fill="#d6eeff" />
      <path d="M0 68C125 60 173 136 300 100S423 37 500 47V148H0" fill="#a9e5e3" />
      <path d="M0 91Q72 71 207 104T500 76V148H0" fill="#80d5ce" />
      <path d="M0 100Q91 89 220 118T500 92V148H0" fill="#caf4f6" />
      <path d="M0 112C142 108 218 157 350 122Q449 95 500 109V148H0" fill="#afccfa" />
      <path d="M155 148C295 146 401 95 500 123V148" fill="#899eea" />
      <path d="M184 40q8 -1 13 5q3 -8 12 -10m-58 23q7 -1 11 4q2 -6 9 -8" fill="none" stroke="#557398" strokeLinecap="round" strokeWidth="2" />
    </svg>
  )
}

function when(date: string) {
  const day = new Date(date)
  const ago = (Date.parse(today) - day.getTime()) / 86400000
  const weekday = `周${'日一二三四五六'[day.getUTCDay()]}`
  if (ago === 0 || ago === 1) return `${ago ? '昨天' : '今天'} · ${weekday}`
  return today.slice(0, 4) === date.slice(0, 4) ? weekday : `${date.slice(0, 4)} 年`
}

export default function Timeline({ entries, open }: SketchProps) {
  const recent = entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.date.localeCompare(a.entry.date) || b.entry.id - a.entry.id).slice(0, 3)
  const heading = (panel: 'contacts' | 'projects' | 'tickets') => (
    <h2><button type="button" className={s.heading} onClick={() => open(panel)}>
      {titles[panel]}<Icon path={mdiArrowTopRight} size="18px" />
    </button></h2>
  )
  return (
    <div className={s.root}>
      <main className={s.paper}>
        <header className={s.header}>
          <TideMark />
          <div>
            <h1>{account.name}</h1>
            <div className={s.meta}>
              {account.industry}
              <span><Icon path={mdiMapMarkerOutline} size="16px" />{account.address}</span>
              <button type="button" onClick={() => open('profile')}>{titles.profile}<Icon path={mdiArrowTopRight} size="15px" /></button>
            </div>
          </div>
          <button type="button" className={s.compose} onClick={() => open('compose')}>
            <Icon path={mdiFeather} size="20px" />{titles.compose}
          </button>
        </header>
        <div className={s.section}>
          <h2>近期跟进</h2>
          <button type="button" onClick={() => open('history')}>全部记录<Icon path={mdiArrowRight} size="17px" /></button>
        </div>
        {recent.length === 0 && <p>暂无跟进记录</p>}
        {recent.map(({ entry, index }, position) => (
          <article className={s.event} key={entry.id}>
            <time dateTime={entry.date} title={entry.date}>
              <span>{entry.date.slice(5).replace('-', '.')}</span>{when(entry.date)}
            </time>
            <button type="button" className={s.story} onClick={() => open('history', index)}>
              <span className={s.byline}>
                <strong>{entry.contact}</strong>
                <span className={s.kind}>{entry.type}</span>
                {entry.achieved !== undefined && (entry.achieved
                  ? <span className={s.success}><Icon path={mdiCheck} size="15px" />已达成</span>
                  : <span>未达成</span>)}
                <span className={s.author}>{entry.author} 记录</span>
                <Icon path={mdiArrowTopRight} size="16px" />
              </span>
              <span className={s.content}>{entry.content}</span>
              {entry.next && (position === 0 ? (
                <span className={s.plan}>
                  <span>下一步</span><strong>{entry.next}</strong>
                  <svg aria-hidden="true" viewBox="0 0 140 72" fill="none">
                    <path d="M1 66C89 63 63 17 42 39S77 74 105 30" stroke="#8396e9" strokeDasharray="4 4" />
                    <path d="M79 18L134 6L109 43L102 27Z" fill="#94afff" />
                    <path d="M102 27L134 6L98 22L79 18L134 6L97 39Z" fill="#526ae6" />
                  </svg>
                </span>
              ) : <span className={s.previous}>当时计划　{entry.next}</span>)}
            </button>
          </article>
        ))}
      </main>
      <aside className={s.directory}>
        <section>
          {heading('contacts')}
          {contacts.map((person, index) => (
            <button type="button" className={s.row} key={person.phone} onClick={() => open('contacts', index)}>
              <span className={s.avatar}>{person.name.slice(0, 1)}</span>
              <span className={s.detail}><strong>{person.name}</strong>{person.role}</span>
              <span className={s.phone}>{person.phone}</span>
            </button>
          ))}
        </section>
        <section>
          {heading('projects')}
          {projects.map((project, index) => (
            <button type="button" className={s.row} key={project.name} onClick={() => open('projects', index)}>
              <span className={s.detail}><strong>{project.name}</strong>¥ {money(project.amount)}</span>
              <span className={s.stage}>{project.stage}</span>
            </button>
          ))}
        </section>
        <section>
          {heading('tickets')}
          {tickets.map((ticket, index) => (
            <button type="button" className={s.row} key={ticket.name} onClick={() => open('tickets', index)}>
              <span>{ticket.name}</span>
              <span className={ticket.status === '处理中' ? s.active : s.closed}>{ticket.status}</span>
            </button>
          ))}
        </section>
        <Horizon />
      </aside>
    </div>
  )
}
