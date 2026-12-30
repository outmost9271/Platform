import { useState } from 'react'
import Icon from '@mdi/react'
import {
  mdiArrowTopRight, mdiCheckCircleOutline, mdiChevronDown, mdiChevronRight, mdiDomain, mdiFolderOutline,
  mdiLinkVariant, mdiMapMarkerOutline, mdiProgressClock, mdiSubdirectoryArrowRight,
} from '@mdi/js'
import { account, contacts, money, projects, tickets, titles, today, type SketchProps } from './brief'
import s from './Notebook.module.css'

function Coast() {
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <rect width="64" height="64" rx="20" fill="#fff" />
      <circle cx="38" cy="20" r="9" fill="#ffb442" />
      <path d="M7 36Q19 34 28 24Q33 31 43 32Q26 41 7 36" fill="#3ec8b6" />
      <path d="M7 39C33 46 42 23 57 29C44 30 41 49 14 46Z" fill="#2774f6" />
      <path d="M18 49C38 51 46 34 57 33C48 39 43 60 18 49" fill="#1a389a" />
    </svg>
  )
}

function Portrait({ index }: { index: number }) {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" className={s.face}>
      <rect width="40" height="40" fill={['#ffdfc0', '#cbe6ff', '#c3f0e6'][index]} />
      <path fill="#283250" d={[
        'M7 31C11 26 5 7 19 7S28 21 34 30Q20 36 7 31',
        'M11 20Q8 14 12 11Q12 6 24 7L30 6L28 11Q33 12 29 21Z',
        'M10 20Q6 15 11 12Q8 8 16 8Q21 3 24 8Q33 6 30 19Z',
      ][index]} />
      <path d="M5 41Q7 29 20 29T35 41" fill={['#db573c', '#365cca', '#168373'][index]} />
      <path d="M17 25H23V30Q20 35 17 30Z" fill="#efa171" />
      <path d="M12 18Q17 17 19 12Q21 16 28 16V21Q27 28 20 28T12 20" fill="#ffcca1" />
      <path d="M17 19v1m7-1v1m-5 4q1 1 3 0" fill="none" stroke="#332537" strokeWidth="1.3" strokeLinecap="round" />
      {index === 2 && <path d="M13 18h6v4h-6zM19 19h2m0-1h6v4h-6z" fill="none" stroke="#283250" />}
    </svg>
  )
}

function Directory({ open }: Pick<SketchProps, 'open'>) {
  const heading = (panel: 'contacts' | 'projects' | 'tickets') => (
    <h2><button type="button" onClick={() => open(panel)}>{titles[panel]}<Icon path={mdiChevronRight} size="19px" /></button></h2>
  )
  return (
    <aside className={s.directory}>
      <section>
        {heading('contacts')}
        {contacts.map((person, i) => (
          <button type="button" key={person.phone} className={s.row} onClick={() => open('contacts', i)}>
            <Portrait index={i} />
            <span><strong>{person.name}</strong><small>{person.role}</small><span className={s.phone}>{person.phone}</span></span>
          </button>
        ))}
      </section>
      <section>
        {heading('projects')}
        {projects.map((project, i) => (
          <button type="button" key={project.name} className={s.row} onClick={() => open('projects', i)}>
            <Icon path={mdiFolderOutline} size="20px" color="var(--ink-accent)" />
            <span><strong>{project.name}</strong><span className={s.price}>¥ {money(project.amount)}</span></span>
            <span className={s.stage}>{project.stage}</span>
          </button>
        ))}
      </section>
      <section>
        {heading('tickets')}
        {tickets.map((ticket, i) => (
          <button type="button" key={ticket.name} className={s.row} onClick={() => open('tickets', i)}>
            <Icon path={ticket.status === '已完成' ? mdiCheckCircleOutline : mdiProgressClock} size="19px" color={ticket.status === '已完成' ? '#13856b' : '#c96714'} />
            {ticket.name}<span className={s.stage}>{ticket.status}</span>
          </button>
        ))}
      </section>
    </aside>
  )
}

function Journal({ entries, open }: Pick<SketchProps, 'entries' | 'open'>) {
  const [person, setPerson] = useState('')
  const visible = entries
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => !person || entry.contact === person)
    .sort((a, b) => b.entry.date.localeCompare(a.entry.date) || b.entry.id - a.entry.id)
  return (
    <section className={s.journal}>
      <div className={s.toolbar}>
        <h2>沟通手记</h2>
        <label className={s.filter}>
          <span>{person || '全部联系人'}</span><Icon path={mdiChevronDown} size="16px" />
          <select aria-label="按联系人筛选跟进记录" value={person} onChange={event => setPerson(event.target.value)}>
            <option value="">全部联系人</option>
            {contacts.map(c => <option key={c.phone} value={c.name}>{c.name}</option>)}
          </select>
        </label>
        <button type="button" className={s.link} onClick={() => open('history')}>全部记录<Icon path={mdiArrowTopRight} size="16px" /></button>
      </div>
      <div className={s.feed} key={person}>
        {visible.length === 0 && <p>暂无跟进记录</p>}
        {visible.map(({ entry, index }) => (
          <button key={entry.id} type="button" className={s.entry} onClick={() => open('history', index)}>
            <time dateTime={entry.date} title={entry.date}>{entry.date.slice(8)}<small>{Number(entry.date.slice(5, 7))}月</small></time>
            <span>
              <span className={s.byline}>
                <strong>{entry.contact}</strong>{entry.type}
                {entry.achieved !== undefined && <span className={entry.achieved ? s.success : s.pending}>{entry.achieved ? '已达成' : '未达成'}</span>}
                <span className={s.author}>{entry.author} 记</span>
              </span>
              <span className={s.body}>{entry.content}</span>
              {entry.next && <span className={s.next}><Icon path={mdiSubdirectoryArrowRight} size="17px" />下一步：{entry.next}</span>}
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

export default function Notebook({ entries, open, composer }: SketchProps) {
  return (
    <main className={s.desk}>
      <header className={s.header}>
        <Coast />
        <div>
          <div className={s.identity}>
            <h1>{account.name}</h1><span>{account.status}</span>
            <button type="button" className={s.link} onClick={() => open('profile')}>{titles.profile}<Icon path={mdiArrowTopRight} size="16px" /></button>
          </div>
          <div className={s.facts}>
            <span><Icon path={mdiDomain} size="16px" />{account.industry}</span>
            <span><Icon path={mdiMapMarkerOutline} size="16px" />{account.address}</span>
            <span><Icon path={mdiLinkVariant} size="16px" />渠道：{account.channel}</span>
          </div>
        </div>
        <div className={s.memo}>{account.note}</div>
      </header>
      <div className={s.spread}>
        <Directory open={open} />
        <div className={s.book}>
          <Journal key={entries.length} entries={entries} open={open} />
          <section className={s.paper}>
            <div className={s.rings} aria-hidden="true"><i /><i /><i /><i /><i /></div>
            <div className={s.toolbar}>
              <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
                <path d="M2 27Q9 23 15 26T30 24" fill="none" stroke="#7ebdff" strokeWidth="2" strokeLinecap="round" />
                <path d="M6 23L9 15L22 2Q24 0 28 5L15 20Z" fill="#245ce0" />
                <path d="M7 22L10 16L14 20Z" fill="#ffbe57" /><path d="M19 5L25 11" stroke="white" strokeWidth="2" />
              </svg>
              <h2>{titles.compose}</h2>
              <time dateTime={today}>{new Date(`${today}T00:00:00`).toLocaleDateString('zh-CN', { dateStyle: 'full' })}</time>
            </div>
            <div className={s.form}>{composer}</div>
          </section>
        </div>
      </div>
    </main>
  )
}
