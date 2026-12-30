import { useId, useState } from 'react'
import { mdiAccountMultipleOutline, mdiAccountOutline, mdiArrowTopRight, mdiBookmarkOutline, mdiCardAccountDetailsOutline, mdiChevronRight, mdiHeadset, mdiPencilOutline, mdiSubdirectoryArrowRight } from '@mdi/js'
import { account, contacts, money, projects, tickets, titles, type Entry, type SketchProps } from './brief'
import s from './Opportunities.module.css'

function Icon({ path, size = 18 }: { path: string; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><path d={path} /></svg>
}

function Tower({ height, x }: { height: number; x: number }) {
  return <g transform={`translate(${x} ${130 - height})`}>
    <path fill="#2344d6" d={`M-40 0 0 20 40 0v${height}l-40 20-40-20Z`} />
    <path fill="#98d6ff" d={`M-40 0 0 20v${height}l-40-20Z`} />
    {Array.from({ length: height / 10 }, (_, i) => <g key={i} transform={`translate(0 ${i * 10})`}>
      <path d="M-37 3 0 21v6l-37-18Z" fill="#467df3" />
      <path d="M0 21 37 3v6L0 27Z" fill="#142ca8" />
      <path d="M-34 8-3 23M3 23 34 8" stroke="#a3eeff" strokeWidth="4" strokeDasharray="4 3" opacity={i % 3 ? '.65' : '.95'} />
      <path d="M-40 0 0 20 40 0" fill="none" stroke="white" opacity=".65" />
    </g>)}
    <path fill="white" d="M-42 0 0-21 42 0 0 21Z" />
    <path fill="#bfdeff" d="M-35 0 0-17 35 0 0 17Z" />
    <path fill="#80adff" d="M-21-2 1-13 21-3v6L-1 14-21 4Z" />
    <path fill="white" d="M-21-2 1-13 21-3-1 8Z" />
    <path stroke="#abc8f8" strokeWidth="3" d="M-9-2 1-7M-3 1 7-4M3 4 13-1" />
  </g>
}

function Scene({ wireless }: { wireless: boolean }) {
  const id = useId()
  const color = wireless ? '#008e83' : '#3459f3'
  return <svg aria-hidden="true" className={s.scene} viewBox="0 0 340 228" fill="none" strokeLinejoin="round">
    <defs>
      <linearGradient id={id} x2=".3" y2="1"><stop stopColor="white" /><stop offset="1" stopColor={color} stopOpacity=".28" /></linearGradient>
      <radialGradient id={`${id}fade`}><stop offset=".56" stopColor="white" /><stop offset="1" stopColor="white" stopOpacity="0" /></radialGradient>
      <mask id={`${id}soft`}><rect width="340" height="228" fill={`url(#${id}fade)`} /></mask>
      <pattern id={`${id}g`} width="48" height="24" patternUnits="userSpaceOnUse"><path d="M0 0 48 24M0 24 48 0" stroke="white" opacity=".65" /></pattern>
    </defs>
    <rect width="340" height="228" fill={`url(#${id}g)`} mask={`url(#${id}soft)`} />
    {wireless ? <>
      {[150, 116, 82].map(r => <ellipse key={r} cx="170" cy="119" rx={r} ry={r / 2} fill={`url(#${id})`} stroke="white" strokeWidth="2" />)}
      <path d="M58 157 170 101 277 155M170 101 80 56M170 101 270 51" stroke={color} strokeWidth="2" strokeDasharray="4 5" />
      {[[80,56],[270,51],[216,170],[37,99]].map(([x,y]) => <circle key={x} cx={x} cy={y} r="5" fill="#00bbae" stroke="white" strokeWidth="2" />)}
      <rect x="-43" y="-43" width="86" height="86" rx="19" transform="matrix(1 .5 -1 .5 170 114)" fill={color} />
      <rect x="-43" y="-43" width="86" height="86" rx="19" transform="matrix(1 .5 -1 .5 170 104)" fill="white" />
      <ellipse cx="170" cy="104" rx="22" ry="11" fill="#d1f5f0" stroke="#70d5cb" />
      <path d="M183 143l10-5" stroke="#a2ffbd" strokeWidth="3" />
      <path d="M136 63Q170 33 204 63M147 75Q170 55 193 75M159 86Q170 77 181 86" stroke={color} strokeWidth="8" strokeLinecap="round" />
      <circle cx="170" cy="98" r="5" fill={color} />
      {[1,-1].map(k => <g key={k} transform={`translate(${170 - 103 * k} 158) scale(${k} 1)`}>
        <path d="M-37 0-3-17 36 2v4L2 23-37 4Z" fill="#0d797e" />
        <path d="M-37 0-3-17 36 2 2 19Z" fill="white" />
        <path d="M-28-1-4-13 18-2-6 10Z" fill="#a2dcd5" />
        <path d="M-37 0-40-32-6-49-3-17Z" fill="#115976" stroke="white" strokeWidth="2" />
        <path d="M-35-6-37-30-9-44-7-20Z" fill={`url(#${id})`} />
      </g>)}
    </> : <>
      <path d="M8 131 170 50 332 131 170 212Z" fill={`url(#${id})`} stroke="white" strokeWidth="2" />
      <path d="M12 139 170 218 328 139" stroke="#86b4ff" />
      <Tower x={93} height={90} /><Tower x={247} height={60} />
      {[0,14].map(y => <g key={y} transform={`translate(0 ${y})`}>
        <path d="M113 120 170 149 227 120" stroke={color} strokeWidth="8" />
        <path d="M113 120 170 149 227 120" stroke="#7bfffc" strokeWidth="3" />
        {[113,227].map(x => <circle key={x} cx={x} cy="120" r="5" stroke={color} strokeWidth="3" fill="white" />)}
      </g>)}
      <path d="M93 28V8M247 57V38M170 167V193" stroke={color} strokeDasharray="3 3" />
      <path d="M93 8h.1M247 38h.1M170 193h.1" stroke={color} strokeWidth="7" strokeLinecap="round" />
    </>}
  </svg>
}

type Activity = { entry: Entry; index: number }

function FollowUps({ activity, open }: { activity: Activity[]; open: SketchProps['open'] }) {
  const [person, select] = useState('')
  return <section>
    <div className={s.heading}><h2>{titles.history}</h2><button onClick={() => open('history')}>全部记录<Icon path={mdiChevronRight} /></button></div>
    <div className={s.filters} role="group" aria-label="按联系人查看跟进">
      {['', ...contacts.map(c => c.name)].map(name => <button key={name} aria-pressed={person === name} onClick={() => select(name)}>{name || '全部'}</button>)}
    </div>
    <div aria-live="polite">
      {activity.map(({ entry: e, index }) => (!person || person === e.contact) && <button key={e.id} className={s.entry} onClick={() => open('history', index)}>
        <span className={s.meta}><strong>{e.contact}</strong>{e.type}{e.achieved != null && (e.achieved ? ' · 已达成' : ' · 未达成')}<time>{e.date}</time></span>
        <span className={s.clamp}>{e.content}</span>
        {person && e.next && <span className={s.clamp}>下一步：{e.next}</span>}
        <span className={s.author}>{e.author} 记录</span>
      </button>)}
      {!activity.some(({ entry }) => !person || person === entry.contact) && <p>暂无跟进记录</p>}
    </div>
  </section>
}

export default function Opportunities({ entries, open }: SketchProps) {
  const activity = entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.date.localeCompare(a.entry.date) || b.entry.id - a.entry.id)
  return <div className={s.page}>
    <header className={s.header}>
      <svg width="54" height="54" viewBox="0 0 54 54" aria-hidden="true">
        <path d="M1 33 14 10Q19 2 24 10L32 23C18 17 16 37 1 33Z" fill="#3958ef" />
        <path d="M5 38C22 40 24 8 43 25L53 42C35 28 25 59 5 38Z" fill="#00aba5" />
        <path d="M16 46C27 48 38 29 53 44L29 50Q21 51 16 46Z" fill="#1842bd" />
      </svg>
      <div className={s.identity}>
        <div><h1>{account.name}</h1><span>{account.status}</span></div>
        <div>{account.industry}<i />{account.address}<i />渠道：{account.channel}</div>
      </div>
      <button onClick={() => open('profile')}><Icon path={mdiCardAccountDetailsOutline} />{titles.profile}</button>
      <button onClick={() => open('contacts')}><Icon path={mdiAccountMultipleOutline} />{titles.contacts} {contacts.length}</button>
      <button className={s.primary} onClick={() => open('compose')}><Icon path={mdiPencilOutline} />{titles.compose}</button>
    </header>
    <div className={s.columns}>
      <section>
        <div className={s.heading}><h2>项目推进</h2><span>商机合计 <b>¥{money(projects.reduce((sum, p) => sum + p.amount, 0))}</b></span>
          <button onClick={() => open('projects')}>全部项目<Icon path={mdiChevronRight} /></button>
        </div>
        <div className={s.atlas}>
          {projects.map((p, i) => {
            const contact = contacts.findIndex(c => c.name === p.contact)
            const latest = activity.find(({ entry }) => entry.contact === p.contact)
            const [whole, cents] = money(p.amount).split('.')
            return <article key={p.name} className={s.project}>
              <Scene wireless={i === 1} />
              <div className={s.title}><button onClick={() => open('projects', i)}>{p.name}<Icon path={mdiArrowTopRight} /></button><span>{p.stage}</span></div>
              <div className={s.row}>
                <div className={s.price}><small>¥</small>{whole}<small>.{cents}</small></div><i />
                <button onClick={() => open('contacts', contact)}><Icon path={mdiAccountOutline} />{p.contact}<span>{contacts[contact]?.role}</span></button>
              </div>
              <p>{p.note}</p>
              {latest?.entry.next && <button className={s.next} title={`查看${p.contact}的跟进：${latest.entry.next}`} onClick={() => open('history', latest.index)}>
                <Icon path={mdiSubdirectoryArrowRight} />{p.contact} · 跟进计划<span className={s.clamp}>{latest.entry.next}</span>
              </button>}
            </article>
          })}
        </div>
        <div className={s.note}><Icon path={mdiBookmarkOutline} />客户备注<span>{account.note}</span></div>
      </section>
      <aside>
        <div className={s.heading}><h2>{titles.tickets}</h2><button onClick={() => open('tickets')}>全部工单<Icon path={mdiChevronRight} /></button></div>
        {tickets.map((t, i) => t.status !== '已完成' && <button key={t.name} className={s.ticket} onClick={() => open('tickets', i)}>
          <span><Icon path={mdiHeadset} size={21} /></span><span><strong>{t.name}</strong><em>{t.status}</em><span>{t.contact} · {t.note}</span></span>
        </button>)}
        <FollowUps key={entries.length} activity={activity} open={open} />
      </aside>
    </div>
  </div>
}
