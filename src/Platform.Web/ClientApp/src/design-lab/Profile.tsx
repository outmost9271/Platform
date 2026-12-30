import { useState } from 'react'
import Icon from '@mdi/react'
import {
  mdiAccountBoxOutline, mdiAccountMultipleOutline, mdiArrowTopRight, mdiArrowRight,
  mdiCheckCircleOutline, mdiChevronRight, mdiEmailOutline, mdiFolderOutline, mdiMapMarkerOutline,
  mdiOfficeBuildingOutline, mdiPhoneOutline, mdiPlus, mdiSourceBranch, mdiTicketOutline,
} from '@mdi/js'
import { account, contacts, money, projects, tickets, titles, type SketchProps } from './brief'
import s from './Profile.module.css'

function Campus() {
  return <svg className={s.campus} viewBox="0 0 360 170" fill="none" aria-hidden="true">
    <circle cx="241" cy="52" r="39" fill="#fff" />
    <path fill="#fff" d="M12 59h81c-4-7-12-9-20-8-7-19-32-18-37 0-12-1-20 3-24 8Zm260 18h71c-6-6-11-6-20-6-6-14-25-13-29 0-10-2-17 0-22 6Z" />
    <path stroke="#5275b8" strokeWidth="1.6" strokeLinecap="round" d="M83 27q6-1 10 5 3-7 10-8m6 16q4-1 7 3 2-5 7-6" />
    <path fill="#d4e4fc" d="M0 123V89h19v15h9V76h21v38h12V86h44v38h132V98h36V85h14v23h17V92h9V75h24v26h12V83h11v40Z" />
    <path fill="#a9ceff" d="m110 123 1-74 66-26 54 18v82Z" />
    <path fill="#5288ed" d="M177 23l54 18v82h-54Z" />
    <path stroke="#f8fcff" strokeWidth="3" d="m110 58 67-25 54 17m-121 18 67-23 54 16m-121 17 67-20 54 14m-121 16 67-18 54 13m-121 15 67-15 54 11m-121 14 67-13 54 10" />
    <path stroke="#f8fcff" strokeWidth="5" d="M110 122V49l67-26 54 18v80M177 23v98" />
    <path fill="#80b2fc" d="M50 124V89l64-14 41 10v39Z" /><path fill="#356bd5" d="M114 75v49h41V85Z" />
    <path stroke="white" strokeWidth="4" d="m48 90 66-15 43 10M48 99l66-12 43 9m-109 13 66-10 43 7m-109 13 66-8 43 6" />
    <path fill="#fafdff" d="M198 124V80l41-10 62 14v40Z" /><path fill="#b2d1ff" d="m198 80 41-10v54h-41Z" />
    <path stroke="#6898eb" strokeWidth="5" d="m204 86 35-8 56 12m-91 6 35-7 56 10m-91 7 35-5 56 8m-91 7 35-4 56 6" />
    <path fill="#336ed7" d="M145 124v-20l38-5 48 6v19Z" /><path stroke="white" strokeWidth="4" d="m141 104 42-5 52 6m-53-6v26m14-24v24m14-23v23" />
    {([[24, 32], [42, 45], [62, 27], [95, 20], [129, 32], [248, 26], [275, 21], [313, 48], [332, 35]] as const).map(([x, h], i) =>
      <g key={x} transform={`translate(${x} 124)`}><ellipse cy={-h / 2 - 4} rx={h / 4} ry={h / 2} fill={i % 2 ? '#29ada8' : '#7cdacc'} />
        <path stroke="#2885a3" strokeWidth="1.5" d={`M0 0v-${h * .78}m0 ${h / 3} 5-5`} /></g>)}
    <path fill="#c6e3ff" d="M0 124h360v15l-79 4 21 6-173 6-60-14-69-1Z" />
    <path stroke="#fff" strokeWidth="3" d="M0 124h360M82 132h76m104 5h98m-178 8h63M0 140h135" />
    <path stroke="#91baff" strokeWidth="2" d="M30 135h33m111-3h43m-156 17h43m34 11h60m58-13h54" />
  </svg>
}

function Portrait({ index }: { index: number }) {
  const hair = ['#262b57', '#473736', '#203652'][index]
  return <svg viewBox="0 0 56 56" className={s.face} aria-hidden="true">
    <circle cx="28" cy="28" r="28" fill={['#d9ddff', '#ffe6bd', '#baf2e9'][index]} />
    {index === 0 && <path fill={hair} d="M11 42c6-7-2-27 12-30C20 2 39 3 36 14c10 6 4 19 10 27-9 6-24 7-35 1Z" />}
    <path fill={['#6866dc', '#da763b', '#127e8a'][index]} d="M6 45q22-17 44 0a28 28 0 0 1-44 0" />
    <path fill="white" d="m18 38 10 15 10-15-10-3Z" />
    <path fill="#eda379" d="M23 31v9q5 6 10 0v-9Z" />
    <path fill="#ffcca2" d="M16 24q-6-2-3 4l4 2q2 8 11 8t11-8l4-2q3-6-3-4Q42 9 28 9T16 24Z" />
    <path fill={hair} d={[
      'M15 26Q10 11 28 11q15 0 13 15-6-2-9-10-4 6-17 10Z',
      'M16 25q-6-10 0-12 4-10 23-4l-2 2q8 2 3 14l-4-9q-10 4-17 1Z',
      'M16 26Q9 9 19 11l-1-4 6 2q16-7 18 9l-2 8-4-9-10 4 1-4-9 4Z',
    ][index]} />
    <g stroke={hair} strokeLinecap="round"><path strokeWidth="2.2" d="M23 25v1m10-1v1" />
      {index === 1 && <path strokeWidth="1.5" fill="none" d="M27 25h2m-2 0a5 4 0 1 1-10 0 5 4 0 1 1 10 0m12 0a5 4 0 1 1-10 0 5 4 0 1 1 10 0" />}</g>
    <path d="M25 31q3 3 6 0" fill="none" stroke="#ad5042" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
}

const icon = (path: string, size = 18) => <Icon path={path} size={`${size}px`} aria-hidden="true" />
const fields = [[mdiOfficeBuildingOutline, '行业', account.industry], [mdiMapMarkerOutline, '地址', account.address], [mdiSourceBranch, '渠道', account.channel]] as const

export default function Profile({ entries, open }: SketchProps) {
  const [view, setView] = useState({ person: -1, actions: false, count: entries.length })
  // 新录入后退出人物与下一步筛选，避免其他联系人的记录被隐藏。
  const current = view.count === entries.length ? view : { person: -1, actions: false, count: entries.length }
  const person = contacts[current.person]
  const related = (item: { contact: string }) => !person || item.contact === person.name
  const notes = entries.map((item, i) => ({ item, i })).filter(({ item }) => related(item) && (!current.actions || item.next.trim()))
    .sort((a, b) => b.item.id - a.item.id)
  const heading = (panel: 'profile' | 'projects' | 'tickets' | 'history') =>
    <h2><button onClick={() => open(panel)}>{titles[panel]}{icon(mdiArrowTopRight, 17)}</button></h2>

  return <div className={s.book}>
    <aside className={s.cover}>
      <div className={s.brand}>
        <svg width="38" height="38" viewBox="0 0 40 40" aria-hidden="true">
          <path fill="#2058e7" d="M3 21Q9 1 24 4l11 3Q22 9 19 18L9 34Z" />
          <path fill="#12b6ba" d="M9 34q11-4 14-12 5-11 15-11Q32 41 9 34Z" />
        </svg>
        <h1>{account.alias}</h1><span>{account.status}</span>
      </div>
      <div className={s.company}>{account.name}</div>
      <Campus />
      {heading('profile')}
      <dl>{fields.map(([path, label, value]) => <div key={label}><dt>{icon(path)}{label}</dt><dd>{value}</dd></div>)}</dl>
      <h3>客户备注</h3><p>{account.note}</p>
    </aside>
    <div className={s.pages}>
      <div className={s.bar}>
        <div className={s.people} role="group" aria-label="按联系人查看">
          {[undefined, ...contacts].map((contact, index) => <button key={contact?.name ?? 'all'}
            aria-pressed={current.person === index - 1} onClick={() => setView({ ...current, person: index - 1 })}>
            {contact ? <>
              <Portrait index={index - 1} />
              <span><span className={s.personName} title={contact.name}>{contact.name}</span><small>{contact.role}</small></span>
            </> : <><span className={s.all}>{icon(mdiAccountMultipleOutline, 25)}</span>全部</>}
          </button>)}
        </div>
        <button className={s.directory} onClick={() => open('contacts')}>{icon(mdiAccountBoxOutline, 20)}通讯录</button>
        <button className={s.compose} onClick={() => open('compose')}>{icon(mdiPlus, 20)}{titles.compose}</button>
      </div>
      {person && <div className={s.details}>
        <button onClick={() => open('contacts', current.person)}>{person.name}的名片{icon(mdiChevronRight)}</button>
        <span>{icon(mdiPhoneOutline)}{person.phone}</span><span>{icon(mdiEmailOutline)}{person.email}</span>
      </div>}
      <div className={s.columns}>
        <section>
          <div className={s.line}>{heading('history')}
            <button className={s.switch} aria-pressed={current.actions} onClick={() => setView({ ...current, actions: !current.actions })}>只看下一步</button>
          </div>
          {!notes.length && <p>{current.actions ? '暂无下一步安排' : '暂无跟进记录'}</p>}
          {notes.map(({ item, i }, n) => <article className={s.note} key={item.id}>
            <time dateTime={item.date}>{item.date.slice(5).replace('-', '.')}<small>{item.date.slice(0, 4)}</small></time>
            <button className={s.entry} onClick={() => open('history', i)}>
              <span className={s.byline}><strong>{item.contact}</strong>
                <span className={item.achieved ? s.success : undefined}>{item.achieved && icon(mdiCheckCircleOutline, 16)}{item.type}{item.achieved === false && ' · 未达成'}</span>
                <small>{item.author} 记录</small>{icon(mdiChevronRight, 16)}
              </span>
              {!current.actions && <span className={s.text}>{item.content}</span>}
              {item.next.trim() && <span className={n === 0 || current.actions ? s.plan : s.next}>
                {icon(mdiArrowRight, 19)}<span className={s.text}><b>下一步</b>{item.next}</span>
              </span>}
            </button>
          </article>)}
        </section>
        <div className={s.business}>
          {(['projects', 'tickets'] as const).map(panel => {
            const items = panel === 'projects' ? projects : tickets
            return <section key={panel}>
              <div className={s.line}>{icon(panel === 'projects' ? mdiFolderOutline : mdiTicketOutline, 23)}{heading(panel)}</div>
              {!items.some(related) && <p>暂无{titles[panel]}</p>}
              {items.map((item, i) => related(item) && <button key={item.name} className={s.work} onClick={() => open(panel, i)}>
                <span className={s.line}><strong>{item.name}</strong><span className={'stage' in item ? s.stage : item.status === '处理中' ? s.active : s.closed}>{'stage' in item ? item.stage : item.status}</span></span>
                {('status' in item || person) && <span className={s.summary}>{item.note}</span>}
                <span className={s.line}>
                  {'amount' in item && <b>¥ {money(item.amount)}</b>}
                  {!person && <span className={s.owner}><Portrait index={contacts.findIndex(c => c.name === item.contact)} />{item.contact}</span>}
                </span>
              </button>)}
            </section>
          })}
        </div>
      </div>
    </div>
  </div>
}
