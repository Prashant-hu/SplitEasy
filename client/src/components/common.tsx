import { useEffect, useRef, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { money } from '../lib/money';

export function useData<T>(path: string) {
  return useQuery({ queryKey: [path], queryFn: () => api<T>(path) });
}

export function useSave<T = void>(onDone: (result: T) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({path, method = 'POST', body}: {path: string; method?: string; body?: unknown}) =>
      api<T>(path, method, body),
    onSuccess: async result => {
      await client.invalidateQueries();
      onDone(result);
    },
  });
}

export function Logo() {
  return <Link className="brand" to="/"><img width="36" alt="" src={import.meta.env.BASE_URL + 'mark.svg'}/>SplitEasy</Link>;
}

export function Notice({ error }: { error?: Error | null }) {
  if (!error) return null;
  return <p className="error" role="alert"><AlertCircle size={17}/>{error.message}</p>;
}

export function Pending({ query }: { query: {error: Error | null; refetch: () => unknown} }) {
  return <div className="empty" role="status">
    {query.error ? <><Notice error={query.error}/><button className="textbtn" onClick={() => query.refetch()}>Try again</button></> : 'Loading…'}
  </div>;
}

export function Avatar({ name }: {name: string}) {
  const words = name.trim().split(/\s+/);
  return <span className={'avatar tone' + name.charCodeAt(0) % 5} aria-hidden>
    {(words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase()}
  </span>;
}

export function Net({ amount }: { amount: number }) {
  return <span className={'net ' + (amount < 0 ? 'debit' : 'credit')}>
    {amount ? <>{amount > 0 ? 'You get back' : 'You owe'} <b>{money(Math.abs(amount))}</b></> : <><Check size={16}/> Settled up</>}
  </span>;
}

export function Modal({title, children, close}: {title: string; children: ReactNode; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog ref={dialog} onCancel={e => {e.preventDefault(); close();}} aria-labelledby="dialog-title">
    <header className="flex items-center justify-between">
      <h2 id="dialog-title">{title}</h2>
      <button type="button" className="icon" aria-label="Close" onClick={close}><X/></button>
    </header>{children}
  </dialog>;
}

export function fields(form: HTMLFormElement) {
  return Object.fromEntries(new FormData(form)) as Record<string, string>;
}
