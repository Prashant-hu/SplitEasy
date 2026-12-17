import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, Download, Plus } from 'lucide-react';
import { exportGroup, type Balance, type Debt, type Expense, type Group } from '../api';
import { useAuth } from '../auth';
import { Modal, Net, Notice, Pending, useData } from '../components/common';
import { GroupIcon } from './Dashboard';
import ExpenseForm from '../components/ExpenseForm';
import ExpenseList from '../components/ExpenseList';
import { Balances, Settlements, SettleUpModal, Members } from '../components/GroupTabs';

const tabs = ['Expenses','Balances','Settlements','Members'];
export default function GroupDetail() {
  const {id} = useParams();
  const {user} = useAuth();
  const query = useData<Group>('/groups/' + id);
  const balance = useData<Balance[]>('/groups/' + id + '/balances');
  const csv = useMutation({mutationFn: exportGroup});
  const [params, setParams] = useSearchParams();
  const tab = tabs.find(t=>t.toLowerCase()===params.get('tab')) ?? tabs[0];
  const [expense, setExpense] = useState<Expense | 'new'>();
  const [debt, setDebt] = useState<Debt | 'new'>();
  const pay = (item?: Debt) => setDebt(item ?? 'new');
  const group = query.data;
  const own = balance.data?.find(m=>m.userId===user!.id);
  if (!group) return <main className="container"><Link to="/">← All groups</Link><Pending query={query}/></main>;
  return <main className="container">
    <Link className="back" to="/"><ArrowLeft/>All groups</Link>
    <div className="heading">
      <div className="flex items-center gap-4 min-w-0">
        <GroupIcon name={group.name}/>
        <div className="min-w-0"><h1>{group.name}</h1><div className="subline">
          {group.members.length} member{group.members.length===1 ? '' : 's'} {own && <Net amount={own.net}/>}
        </div></div>
      </div>
      <div className="actions">
        <button className="secondary" disabled={csv.isPending} onClick={()=>csv.mutate(group.id)}><Download/>Export CSV</button>
        <button className="primary" onClick={()=>setExpense('new')}><Plus/>Add expense</button>
      </div>
    </div>
    <Notice error={csv.error || balance.error}/>
    <nav className="tabs" aria-label="Group sections">
      {tabs.map(t=><button key={t} aria-current={tab===t?'page':undefined} onClick={()=>setParams({tab:t.toLowerCase()})}>{t}</button>)}
    </nav>
    <div className="panel section">
      {tab==='Expenses' && <ExpenseList key={group.id} group={group} edit={setExpense} userId={user!.id}/>}
      {tab==='Balances' && <Balances group={group} pay={pay}/>}
      {tab==='Settlements' && <Settlements group={group} pay={pay}/>}
      {tab==='Members' && <Members group={group}/>}
    </div>
    {expense && <Modal title={expense==='new'?'Add expense':'Edit expense'} close={()=>setExpense(undefined)}>
      <ExpenseForm group={group} currentId={user!.id} expense={expense==='new'?undefined:expense} close={()=>{
        setExpense(undefined);
        if (expense==='new') setParams({tab:'expenses'});
      }}/>
    </Modal>}
    {debt && <SettleUpModal group={group} debt={debt==='new'?undefined:debt} close={()=>setDebt(undefined)}/>}
  </main>;
}
