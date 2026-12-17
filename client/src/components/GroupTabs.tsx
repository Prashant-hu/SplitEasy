import { useState } from 'react';
import { ArrowRight, ArrowUpRight, CircleCheck, HandCoins, UserMinus, UserPlus } from 'lucide-react';
import { demoMode, type Balance, type Debt, type Group, type Member, type Payment } from '../api';
import { useAuth } from '../auth';
import { decimal, hundredths, money, prettyDate } from '../lib/money';
import { Avatar, fields, Modal, Notice, Pending, useData, useSave } from './common';

type GroupProps = {group: Group};
type PayAction = {pay: (debt?: Debt) => void};

function nameOf(group: Group, id: string) {
  return group.members.find(m => m.id === id)?.name ?? 'Former member';
}

export function Balances({group, pay}: GroupProps & PayAction) {
  const {user} = useAuth();
  const path = '/groups/' + group.id;
  const balances = useData<Balance[]>(path + '/balances');
  const debts = useData<Debt[]>(path + '/simplified-debts');
  return <>
    <h3 className="inset">Member balances</h3>
    {!balances.data ? <Pending query={balances}/> : balances.data.map(row =>
      <div className="row" key={row.userId}><Avatar name={row.name}/>
        <h4 className="flex-1">{row.name}{row.userId === user!.id && ' (you)'}</h4>
        <span className={'amount ' + (row.net > 0 ? 'credit' : row.net < 0 ? 'debit' : 'muted')}>
          {row.net === 0 ? 'Settled up' : (row.net < 0 ? 'Owes ' : 'Gets back ') + money(Math.abs(row.net))}
        </span>
      </div>)}
    <div className="inset tint"><h3>Simplified payments</h3>
      <p className="help">A suggested way to settle the group. Record each payment once it’s complete.</p></div>
    {!debts.data ? <Pending query={debts}/> : !debts.data.length ?
      <div className="empty"><CircleCheck className="credit"/>Everyone is settled up.</div> :
      debts.data.map(debt=> <div className="row wrap" key={debt.from+debt.to}>
        <div className="flex-1"><h4>{nameOf(group,debt.from)} <ArrowRight size={16} className="inline"/> {nameOf(group,debt.to)}</h4>
          {!debt.upiLink && <small>No UPI ID on file</small>}
        </div>
        <b>{money(debt.amount)}</b>
        {debt.from === user!.id && <div className="actions">
          {debt.upiLink && <a className="secondary" href={debt.upiLink}>Pay via UPI <ArrowUpRight/></a>}
          <button className="primary" onClick={()=>pay(debt)}>Record payment</button>
        </div>}
      </div>)}
  </>;
}

export function Settlements({group, pay}: GroupProps & PayAction) {
  const list = useData<Payment[]>('/groups/' + group.id + '/settlements');
  return <>
    <div className="row wrap"><h3 className="flex-1">Payment history</h3>
      {group.members.length > 1 && <button className="primary" onClick={()=>pay()}><HandCoins/>Settle up</button>}
    </div>
    {group.members.length < 2 && <p className="inset muted">Add another member to record payments.</p>}
    {!list.data ? <Pending query={list}/> : !list.data.length ? <p className="empty">No payments recorded yet.</p> :
      list.data.map(p=><article className="row" key={p.id}>
        <span className="tile tone3"><HandCoins/></span>
        <div className="flex-1 min-w-0"><h4>{nameOf(group,p.fromUserId)} paid {nameOf(group,p.toUserId)}</h4>
          <small>{prettyDate(p.createdAt)}{p.note && ' · ' + p.note}</small></div><b>{money(p.amount)}</b>
      </article>)}
  </>;
}

export function SettleUpModal({group, debt, close}: GroupProps & {debt?: Debt; close: () => void}) {
  const {user} = useAuth();
  const save = useSave(close);
  const [input,setInput] = useState(debt ? decimal(debt.amount) : '');
  const amount = hundredths(input);
  const invalid = !Number.isInteger(amount) || amount <= 0 || amount > 2147483647;
  return <Modal title="Record a payment" close={close}>
    <form className="stack" onSubmit={e => {
      e.preventDefault();
      if (invalid) return;
      save.mutate({path:'/groups/' + group.id + '/settlements',body:{...fields(e.currentTarget),amount}});
    }}>
      <p className="muted">Only record money you’ve already paid. This updates balances without moving money.</p>
      <label>You paid<select name="toUserId" required defaultValue={debt?.to ?? ''}>
        <option value="" disabled>Select a member</option>
        {group.members.filter(m=>m.id!==user!.id).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select></label>
      <label>Amount (₹)<input inputMode="decimal" required value={input} onChange={e=>setInput(e.target.value)} placeholder="0.00"/></label>
      {invalid && input && <p className="error">Enter ₹0.01 to ₹2,14,74,836.47 with up to two decimals.</p>}
      <label>Note (optional)<input name="note" maxLength={250} placeholder="e.g. Paid in cash"/></label>
      <Notice error={save.error}/><button className="primary" disabled={invalid || save.isPending}>Record payment</button>
    </form>
  </Modal>;
}

export function Members({group}: GroupProps) {
  const {user} = useAuth();
  const admin = group.members.some(m=>m.id===user!.id && m.role==='ADMIN');
  const [selected,setSelected] = useState<Member | 'add'>();
  const save = useSave(()=>setSelected(undefined));
  const path = '/groups/' + group.id + '/members';
  function open(item: Member | 'add') {save.reset();setSelected(item);}
  return <>
    <div className="row wrap"><h3 className="flex-1">Members ({group.members.length})</h3>
      {admin && <button className="primary" onClick={()=>open('add')}><UserPlus/>Add member</button>}
    </div>
    {group.members.map(m=><div className="row" key={m.id}>
      <Avatar name={m.name}/><div className="flex-1 min-w-0"><h4>{m.name}{user!.id===m.id && ' (you)'}</h4><small>{m.email}</small></div>
      {m.role==='ADMIN' ? <span className="tag">Admin</span> :
        admin && <button className="icon danger" aria-label={'Remove '+m.name} onClick={()=>open(m)}><UserMinus/></button>}
    </div>)}
    {selected && <Modal title={selected==='add' ? 'Add member' : 'Remove member?'} close={()=>setSelected(undefined)}>
      <form className="stack" onSubmit={e=>{
        e.preventDefault();
        save.mutate(selected==='add' ? {path,body:fields(e.currentTarget)} : {path:path+'/'+selected.id,method:'DELETE'});
      }}>
        {selected==='add' ? <><label>Email address<input required name="email" type="email" maxLength={254} placeholder="friend@example.com"/></label>
          <p className="muted">{demoMode ? 'Use mira@example.test or kabir@example.test for this demo.' : 'Use the email they registered with on SplitEasy.'}</p></> :
          <p>{selected.name} will lose access to this group. Their balance must be zero first.</p>}
        <Notice error={save.error}/>
        <button className={'primary' + (selected==='add' ? '' : ' destructive')} disabled={save.isPending}>{selected==='add' ? 'Add member' : 'Remove member'}</button>
      </form>
    </Modal>}
  </>;
}
