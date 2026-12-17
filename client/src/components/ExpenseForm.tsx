import { useState } from 'react';
import { splitExpense, type SplitType } from '../../../server/src/lib/splits';
import type { Expense, Group } from '../api';
import { decimal, hundredths, money, today } from '../lib/money';
import { fields, Notice, useSave } from './common';

export const modes = { EQUAL: 'Equal', EXACT: 'Exact', PERCENT: 'Percent', SHARES: 'Shares' };
const units = { EXACT: '₹', PERCENT: '%', SHARES: 'shares' };
const prompts = {
  EQUAL: 'Choose who shares this expense.',
  EXACT: 'Enter each person’s share in rupees.',
  PERCENT: 'Enter percentages that add up to 100%.',
  SHARES: 'Enter positive whole numbers to set the ratio.',
};

type Props = { group: Group; currentId: string; expense?: Expense; close: () => void };
export default function ExpenseForm({group, currentId, expense, close}: Props) {
  const [mode, setMode] = useState<SplitType>(expense?.splitType ?? 'EQUAL');
  const [amountText, setAmount] = useState(expense ? decimal(expense.amount) : '');
  const [people, setPeople] = useState(() => group.members.map(member => {
    const split = expense?.splits.find(row => row.userId === member.id);
    const value = split?.value;
    return { member, selected: !expense || !!split,
      input: value == null ? '' : mode === 'SHARES' ? String(value) : decimal(value) };
  }));
  const save = useSave(close);
  const amount = hundredths(amountText);
  const participants = people.filter(p => p.selected).map(({member, input}) => {
    const userId = member.id;
    if (mode === 'EQUAL') return { userId };
    const value = mode !== 'SHARES' ? hundredths(input) :
      /^\d+$/.test(input) && Number(input) <= 2147483647 ? Number(input) : NaN;
    return { userId, value };
  });
  let error = '';
  const preview = new Map<string, number>();
  try {
    if (!Number.isInteger(amount) || amount < 1) throw new Error('Enter a positive amount with up to two decimals.');
    if (participants.some(p => 'value' in p && !Number.isInteger(p.value))) throw new Error(prompts[mode]);
    for (const share of splitExpense(amount, mode, participants)) preview.set(share.userId, share.owedAmount);
  } catch (e) {
    error = (e as Error).message;
  }
  function update(id: string, changes: {selected?: boolean; input?: string}) {
    setPeople(people.map(p => p.member.id === id ? {...p, ...changes} : p));
  }
  return <form className="stack" onSubmit={e => {
    e.preventDefault();
    if (error || save.isPending) return;
    const { description, paidById, date } = fields(e.currentTarget);
    save.mutate({
      path: expense ? '/expenses/' + expense.id : '/groups/' + group.id + '/expenses',
      method: expense ? 'PATCH' : 'POST',
      body: {description, paidById, date, amount, splitType: mode, participants},
    });
  }}>
    <label>Description<input name="description" required maxLength={250} defaultValue={expense?.description} placeholder="e.g. Dinner at the beach"/></label>
    <div className="twocol">
      <label>Amount (₹)<input inputMode="decimal" placeholder="0.00" value={amountText} onChange={e => setAmount(e.target.value)} required/></label>
      <label>Date<input type="date" name="date" required defaultValue={expense?.date.slice(0, 10) ?? today()}/></label>
    </div>
    <label>Paid by<select name="paidById" defaultValue={expense?.paidById ?? currentId}>
      {group.members.map(m => <option key={m.id} value={m.id}>{m.name}{m.id === currentId ? ' (you)' : ''}</option>)}
    </select></label>
    <fieldset><legend>Split by</legend>
      <div className="segments">{(Object.keys(modes) as SplitType[]).map(type =>
        <button type="button" key={type} aria-pressed={mode === type} onClick={() => {
          if (type === mode) return;
          setMode(type);
          setPeople(people.map(p => ({...p, input: type === 'SHARES' ? '1' : ''})));
        }}>{modes[type]}</button>)}
      </div>
      <p className="help">{prompts[mode]}</p>
      {people.map(({member, selected, input}) => <div className="person" key={member.id}>
        <label className="min-w-0 flex-1"><input type="checkbox" checked={selected} onChange={e => update(member.id,{selected:e.target.checked})}/>{member.name}</label>
        {mode !== 'EQUAL' && selected && <label className="part">
          <input aria-label={member.name + ' ' + modes[mode]} inputMode={mode === 'SHARES' ? 'numeric' : 'decimal'} value={input}
            onChange={e => update(member.id,{input:e.target.value})} placeholder="0"/>{units[mode]}
        </label>}
        <output>{preview.has(member.id) ? money(preview.get(member.id)!) : '—'}</output>
      </div>)}
    </fieldset>
    {amountText && error && <p className="error" role="alert">{error}</p>}
    <Notice error={save.error}/>
    <button className="primary" disabled={!!error || save.isPending}>{save.isPending ? 'Saving…' : expense ? 'Save changes' : 'Save expense'}</button>
  </form>;
}
