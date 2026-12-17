import { useState } from 'react';
import { Bus, ChevronLeft, ChevronRight, Coffee, Home, Pencil, ReceiptText, Search, ShoppingBag, SlidersHorizontal, Trash2, Utensils } from 'lucide-react';
import type { Expense, ExpensePage, Group } from '../api';
import { money, prettyDate } from '../lib/money';
import { Notice, Modal, Pending, useData, useSave } from './common';
import { modes } from './ExpenseForm';

function expenseIcon(text: string) {
  if (/flight|taxi|cab|train|bus|auto|fuel|scooter/i.test(text)) return <span className="tile tone1"><Bus/></span>;
  if (/food|meal|dinner|lunch|breakfast|thali|pizza/i.test(text)) return <span className="tile tone2"><Utensils/></span>;
  if (/cafe|coffee|tea|snack|chai/i.test(text)) return <span className="tile tone4"><Coffee/></span>;
  if (/grocer|shopping|supply|supplies/i.test(text)) return <span className="tile tone3"><ShoppingBag/></span>;
  if (/rent|electric|hotel|flat|internet|wifi|villa|stay/i.test(text)) return <span className="tile tone0"><Home/></span>;
  return <span className="tile tone1"><ReceiptText/></span>;
}

const initial = {q:'',paidById:'',from:'',to:''};
export default function ExpenseList({group, edit, userId}: {group:Group; edit:(item:Expense)=>void; userId:string}) {
  const [page,setPage] = useState(1);
  const [filter,setFilter] = useState(initial);
  const [expanded,toggle] = useState(false);
  const [remove,setRemove] = useState<Expense>();
  const params = new URLSearchParams({page:String(page),pageSize:'8'});
  Object.entries(filter).forEach(([key,value]) => { if(value) params.set(key,value); });
  const query = useData<ExpensePage>('/groups/' + group.id + '/expenses?' + params);
  const data = query.data;
  const del = useSave(() => {
    if (page > 1 && data?.items.length === 1) setPage(page - 1);
    setRemove(undefined);
  });
  function change(values: Partial<typeof filter>) {setFilter({...filter,...values});setPage(1);}
  const hasFilters = Object.values(filter).some(Boolean);
  return <>
    <div className="toolbar">
      <div className="inputicon flex-1"><Search/><input aria-label="Search expenses" placeholder="Search expenses" maxLength={250} value={filter.q} onChange={e=>change({q:e.target.value})}/></div>
      <button className="secondary" aria-expanded={expanded} onClick={()=>toggle(!expanded)}><SlidersHorizontal/>Filters</button>
      {hasFilters && <button className="textbtn" onClick={()=>change(initial)}>Reset</button>}
    </div>
    {expanded && <div className="filters">
      <label>Paid by<select value={filter.paidById} onChange={e=>change({paidById:e.target.value})}>
        <option value="">Everyone</option>{group.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select></label>
      <label>From<input type="date" value={filter.from} onChange={e=>change({from:e.target.value})}/></label>
      <label>To<input type="date" value={filter.to} onChange={e=>change({to:e.target.value})}/></label>
    </div>}
    {!data ? <Pending query={query}/> : !data.items.length ? <div className="empty"><ReceiptText/>
      <h3>{hasFilters ? 'No matching expenses' : 'No expenses yet'}</h3>
      <p>{hasFilters ? 'Change the search or reset filters.' : 'Add the first expense to start splitting costs.'}</p>
      {page > 1 && <button className="textbtn" onClick={()=>setPage(1)}>First page</button>}
    </div> : <>
      {data.items.map(item => {
        const payer = group.members.find(m=>m.id===item.paidById);
        const share = item.splits.find(s=>s.userId===userId);
        const editable = payer && item.splits.every(s=>group.members.some(m=>m.id===s.userId));
        return <article className="row expense" key={item.id}>
          {expenseIcon(item.description)}
          <div className="flex-1 min-w-0"><h4>{item.description}</h4>
            <small>{item.paidById === userId ? 'You' : payer?.name ?? 'Former member'} paid · {prettyDate(item.date)} · {modes[item.splitType]}</small>
            {!editable && <small>Read only · includes a former member</small>}
          </div>
          <div className="amount"><b>{money(item.amount)}</b><small>{share ? 'Your share ' + money(share.owedAmount) : 'No share'}</small></div>
          {editable && <div className="actions">
            <button className="icon" aria-label={'Edit ' + item.description} onClick={()=>edit(item)}><Pencil/></button>
            <button className="icon danger" aria-label={'Delete ' + item.description} onClick={()=>{del.reset();setRemove(item);}}><Trash2/></button>
          </div>}
        </article>;
      })}
      {data.total > data.pageSize && <div className="pager">
        <button className="icon" aria-label="Previous page" disabled={page===1} onClick={()=>setPage(page-1)}><ChevronLeft/></button>
        Page {page} of {Math.ceil(data.total/data.pageSize)}
        <button className="icon" aria-label="Next page" disabled={page*data.pageSize>=data.total} onClick={()=>setPage(page+1)}><ChevronRight/></button>
      </div>}
    </>}
    {remove && <Modal title="Delete expense?" close={()=>setRemove(undefined)}>
      <div className="stack"><p>Removing “{remove.description}” ({money(remove.amount)}) will recalculate everyone’s balances.</p>
        <Notice error={del.error}/><button className="primary destructive" disabled={del.isPending} onClick={()=>del.mutate({path:'/expenses/'+remove.id,method:'DELETE'})}>Delete expense</button></div>
    </Modal>}
  </>;
}
