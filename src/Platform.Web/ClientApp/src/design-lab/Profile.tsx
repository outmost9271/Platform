import { mdiArrowTopRight, mdiChevronRight, mdiEmailOutline, mdiPhoneOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { account, contacts, money, projects, tickets, type SketchProps } from './brief'
import s from './Profile.module.css'

// In this fixed cast each person has a unique name. No inferred employer, priority or project ownership.
export default function Profile({ entries, open }: SketchProps) {
  const [selection, setSelection] = useState<{ person: number; latest: number }>()
  const latest = entries[0]
  const active = selection?.latest === latest.id ? selection.person : contacts.findIndex(c => c.name === latest.contact)
  const person = contacts[active]
  const related = (item: { contact: string }) => item.contact === person.name
  const notes = entries.map((item, index) => ({ item, index })).filter(({ item }) => related(item))
  const [recent, ...older] = notes

  return <main className={s.book}>
    <aside className={s.directory}>
      <button className={s.company} type="button" onClick={() => open('profile')}>
        <span>{account.alias}<Icon path={mdiArrowTopRight} size="19px" /></span>
        {account.name}
      </button>
      <div className={s.sectionTitle}>
        <h2>联系人</h2>
        <button type="button" onClick={() => open('contacts')}>通讯录<Icon path={mdiChevronRight} size="16px" /></button>
      </div>
      <div role="group" aria-label="按联系人查看" className={s.people}>
        {contacts.map((contact, index) => <button key={contact.phone} type="button" aria-pressed={index === active}
          onClick={() => setSelection({ person: index, latest: latest.id })}>
          <span className={s.monogram} aria-hidden="true">{contact.name[0]}</span>
          <span><strong>{contact.name}</strong>{contact.role}</span>
          {index === active && <Icon path={mdiChevronRight} size="22px" />}
        </button>)}
      </div>
      <div className={s.facts}>
        <div className={s.sectionTitle}>
          <h2>企业资料</h2><button type="button" onClick={() => open('profile')}>查看档案<Icon path={mdiChevronRight} size="16px" /></button>
        </div>
        <p>{account.industry} · {account.status}<br />{account.address}</p>
        <p>{account.note}</p>
      </div>
    </aside>
    <div className={s.sheet}>
      <header className={s.identity}>
        <div>
          <h1>{person.name}<span>{person.role}</span></h1>
          <button type="button" className={s.businessCard} onClick={() => open('contacts', active)}>
            <Icon path={mdiPhoneOutline} size="18px" />{person.phone}
            <Icon path={mdiEmailOutline} size="18px" />{person.email}
          </button>
        </div>
        <button className={s.action} type="button" onClick={() => open('compose', active)}>
          <Icon path={mdiPlus} size="20px" />记录跟进
        </button>
      </header>
      <section className={s.conversation}>
        <div className={s.sectionTitle}>
          <h2>上次聊到</h2>
          <button type="button" onClick={() => open('history')}>全部跟进记录<Icon path={mdiChevronRight} size="17px" /></button>
        </div>
        {recent ? <button type="button" className={s.latest} onClick={() => open('history', recent.index)}>
          <span className={s.message}>{recent.item.content}</span>
          <span className={s.author}>{recent.item.date}　{recent.item.author} 记录　·　{recent.item.type}
            {recent.item.achieved !== undefined && (recent.item.achieved ? ' · 已达成' : ' · 未达成')}
          </span>
          {recent.item.next && <span className={s.plan}><strong>下一步</strong><span>{recent.item.next}</span></span>}
        </button> : <p>还没有与{person.name}的沟通记录</p>}
      </section>
      <div className={s.business}>
        {(['projects', 'tickets'] as const).map(panel => {
          const items = panel === 'projects' ? projects : tickets
          const kind = panel === 'projects' ? '项目' : '工单'
          return <section key={panel}>
            <div className={s.sectionTitle}>
              <h2>相关{kind}</h2>
              <button type="button" onClick={() => open(panel)}>全部{kind}<Icon path={mdiChevronRight} size="17px" /></button>
            </div>
            {!items.some(related) && <p>暂无与{person.name}相关的{kind}</p>}
            {items.map((item, index) => related(item) && <button type="button" key={item.name} className={s.work} onClick={() => open(panel, index)}>
              <span><strong>{item.name}</strong><em>{'stage' in item ? item.stage : item.status}</em></span>
              {'amount' in item && <b>¥ {money(item.amount)}</b>}
              {item.note}
            </button>)}
          </section>
        })}
      </div>
      {older.length > 0 && <section className={s.previous}>
        <h2>过往沟通</h2>
        {older.map(({ item, index }) => <button type="button" key={item.id} onClick={() => open('history', index)}>
          <time>{item.date}</time><span>{item.content}</span><Icon path={mdiChevronRight} size="18px" />
        </button>)}
      </section>}
    </div>
  </main>
}
