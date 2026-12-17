import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, ArrowRight, House, Plus, Palmtree, Users, Wallet } from 'lucide-react';
import { useAuth } from '../auth';
import type { Group, Summary } from '../api';
import { Avatar, fields, Modal, Net, Notice, Pending, useData, useSave } from '../components/common';
import { money } from '../lib/money';

export function GroupIcon({ name }: {name: string}) {
  const travel = /trip|goa|travel|vacation|holiday|getaway/i.test(name);
  const home = /rent|flat|apartment|home|house|room/i.test(name);
  return <div className={'groupicon ' + (travel ? 'travel' : home ? 'home' : '')}>{travel ? <Palmtree/> : home ? <House/> : <Users/>}</div>;
}

export default function Dashboard() {
  const {user} = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const create = useSave<Group>(group => navigate('/groups/' + group.id));
  const groups = useData<Group[]>('/groups');
  const summary = useData<Summary>('/me/summary');
  const data = summary.data;
  const net = data && data.totalOwedToYou - data.totalYouOwe;
  return <main className="container">
    <div className="heading">
      <div><h1>Hi, {user!.name.split(' ')[0]}</h1><p className="muted">Here’s where you stand across all your groups.</p></div>
      <button className="primary" onClick={() => { create.reset(); setOpen(true); }}><Plus/>Create group</button>
    </div>
    {data && net !== undefined ? <section className="stats" aria-label="Account totals">
      <article className="total"><div><Wallet/>Net balance</div><strong>{money(net)}</strong><img src={import.meta.env.BASE_URL + 'coins.svg'} alt=""/></article>
      <article><div><span className="credit"><ArrowDownLeft/></span>You get back</div><strong className="credit">{money(data.totalOwedToYou)}</strong></article>
      <article><div><span className="debit"><ArrowUpRight/></span>You owe</div><strong className="debit">{money(data.totalYouOwe)}</strong></article>
    </section> : <Pending query={summary}/>}
    <h2 className="sectiontitle">Your groups {groups.data && <span className="count">{groups.data.length}</span>}</h2>
    {!groups.data ? <Pending query={groups}/> : !groups.data.length ? <div className="panel empty">
      <Users size={32}/><h3>Start with a group</h3><p>Create one for your flatmates, a trip or a shared meal.</p>
      <button className="textbtn" onClick={() => setOpen(true)}>Create your first group <ArrowRight/></button>
    </div> : <div className="groupgrid">{groups.data.map(group => {
      const entry = data?.perGroup.find(row => row.groupId === group.id);
      return <Link className="panel groupcard" key={group.id} to={'/groups/' + group.id}>
        <div className="flex items-center gap-4">
          <GroupIcon name={group.name}/><div className="min-w-0 flex-1"><h3>{group.name}</h3>
            <small>{group.members.length} member{group.members.length === 1 ? '' : 's'}</small></div>
          <ArrowRight size={20} className="muted"/>
        </div>
        <div className="cardfooter">
          <div className="faces">{group.members.slice(0, 4).map(m => <Avatar key={m.id} name={m.name}/>)}
          {group.members.length > 4 && <span>+{group.members.length - 4}</span>}</div>
          {entry && <Net amount={entry.net}/>}
        </div>
      </Link>;
    })}</div>}
    {open && <Modal title="Create group" close={() => setOpen(false)}>
      <form className="stack" onSubmit={e => {e.preventDefault();create.mutate({path:'/groups',body:fields(e.currentTarget)});}}>
        <label>Group name<input required name="name" maxLength={100} placeholder="e.g. Goa getaway"/></label>
        <p className="muted">You can add registered friends in the Members tab.</p>
        <Notice error={create.error}/><button className="primary" disabled={create.isPending}>Create group</button>
      </form>
    </Modal>}
  </main>;
}
