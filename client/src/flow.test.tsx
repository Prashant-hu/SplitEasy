import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ExpenseForm from './components/ExpenseForm';
import { ProtectedRoute } from './auth';
import type { Group } from './api';
import { api, authenticate, clearSession } from './api';
import { hundredths, money } from './lib/money';

afterEach(() => {
  cleanup();
  clearSession();
  vi.unstubAllGlobals();
});

const group: Group = {
  id:'g', name:'Trip', createdById:'a',
  members:['Asha','Bhav','Chirag'].map(name => ({
    id:name[0].toLowerCase(), name, role:'MEMBER', upiId:null, email:name+'@example.test'
  }))
};

function form() {
  render(<QueryClientProvider client={new QueryClient()}>
    <ExpenseForm group={group} currentId="a" close={()=>{}}/>
  </QueryClientProvider>);
  fireEvent.change(screen.getByLabelText('Amount (₹)'), {target:{value:'100'}});
  return screen.getByRole('button', {name:'Save expense'}) as HTMLButtonElement;
}

describe('Expense form', () => {
  it('previews every paisa and responds to participant changes', () => {
    const button = form();
    expect(screen.getAllByText('₹33.33')).toHaveLength(2);
    expect(screen.getByText('₹33.34')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Chirag'));
    expect(screen.getAllByText('₹50.00')).toHaveLength(2);
    for (const box of screen.getAllByRole('checkbox').slice(0,2)) fireEvent.click(box);
    expect(button.disabled).toBe(true);
  });
  it.each([
    ['Exact', ['50','25','24.99'], '25'],
    ['Percent', ['25','25','50.01'], '50'],
    ['Shares', ['1','1','0'], '2']
  ] as const)('validates %s input before saving', (mode, values, fixed) => {
    const button = form();
    fireEvent.click(screen.getByRole('button', {name:mode}));
    group.members.forEach((m,i)=>fireEvent.change(screen.getByLabelText(m.name+' '+mode),{target:{value:values[i]}}));
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Chirag '+mode),{target:{value:fixed}});
    expect(button.disabled).toBe(false);
    expect(screen.getByText('₹50.00')).toBeTruthy();
  });
  it('keeps decimal text exact and groups Indian rupees', () => {
    expect(hundredths('1.15')).toBe(115);
    expect(hundredths('0.009')).toBeNaN();
    expect(money(10000000)).toBe('₹1,00,000.00');
  });
});

it('redirects signed-out visitors to login', () => {
  render(<MemoryRouter initialEntries={['/']} future={{v7_startTransition:true,v7_relativeSplatPath:true}}>
    <Routes><Route element={<ProtectedRoute/>}><Route index element={<p>Private</p>}/></Route>
      <Route path="/login" element={<p>Sign in</p>}/></Routes>
  </MemoryRouter>);
  expect(screen.getByText('Sign in')).toBeTruthy();
  expect(screen.queryByText('Private')).toBeNull();
});

it('shares a single refresh between simultaneous expired requests and retries once', async () => {
  const session = (accessToken:string) => Response.json({user:{id:'a'},accessToken});
  const mock = vi.fn().mockResolvedValueOnce(session('first'))
    .mockResolvedValueOnce(new Response(null,{status:401})).mockResolvedValueOnce(new Response(null,{status:401}))
    .mockResolvedValueOnce(session('second')).mockResolvedValueOnce(Response.json(1)).mockResolvedValueOnce(Response.json(2));
  vi.stubGlobal('fetch',mock);
  await authenticate('login',{});
  expect(await Promise.all([api('/me'),api('/groups')])).toEqual([1,2]);
  expect(mock.mock.calls.filter(([url])=>url.endsWith('/auth/refresh'))).toHaveLength(1);
  expect(mock.mock.calls[5][1].headers.Authorization).toBe('Bearer second');
});
