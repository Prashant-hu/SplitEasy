import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter, Link, NavLink, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { ChevronLeft, LayoutGrid, LogOut, RotateCcw, Settings } from 'lucide-react';
import { api, clearSession, demoMode, type User } from './api';
import { AuthProvider, ProtectedRoute, useAuth } from './auth';
import { Avatar, fields, Logo, Notice, useSave } from './components/common';
import AuthPage from './pages/AuthPage';
import Dashboard from './pages/Dashboard';
import GroupDetail from './pages/GroupDetail';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/manrope';
import './styles.css';

const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15000 } } });
const Router = demoMode ? HashRouter : BrowserRouter;

function Shell() {
  const {user} = useAuth();
  const logout = useMutation({mutationFn: () => api('/auth/logout', 'POST'), onSuccess: clearSession});
  return <>
    <header className="topbar"><nav aria-label="Main" className="barinner">
      <Logo/><NavLink className="navitem" end to="/"><LayoutGrid/>Overview</NavLink>
      {demoMode ? <div className="account"><Avatar name={user!.name}/><span>{user!.name}</span></div> : <>
      <NavLink to="/settings" className="account" aria-label="Account settings">
        <Avatar name={user!.name}/><span>{user!.name}</span><Settings/>
      </NavLink>
      <button className="icon" aria-label="Sign out" title="Sign out" onClick={()=>logout.mutate()} disabled={logout.isPending}><LogOut/></button>
      </>}
    </nav><Notice error={logout.error}/></header>
    {demoMode && <aside className="demobar">
      <p><strong>Interactive demo</strong> · Sample data resets on reload.</p>
      <button className="textbtn" onClick={() => { window.location.hash = '/'; window.location.reload(); }}><RotateCcw/>Reset demo</button>
    </aside>}
    <Outlet/>
  </>;
}

function Profile() {
  const {user, setUser} = useAuth();
  const [saved, setSaved] = useState(false);
  const save = useSave<User>(result => {setUser(result);setSaved(true);});
  return <main className="container narrow">
    <Link className="back" to="/"><ChevronLeft/>Overview</Link>
    <h1>Account settings</h1>
    <form className="panel stack settings" onChange={()=>setSaved(false)} onSubmit={e=>{
      e.preventDefault();save.mutate({path:'/me',method:'PATCH',body:fields(e.currentTarget)});
    }}>
      <div className="flex items-center gap-3"><Avatar name={user!.name}/><p>{user!.email}</p></div>
      <label>Full name<input name="name" defaultValue={user!.name} maxLength={100} required/></label>
      <label>UPI ID (optional)<input name="upiId" defaultValue={user!.upiId ?? ''} placeholder="name@bank" maxLength={100} pattern="[a-zA-Z0-9._\-]+@[a-zA-Z0-9.\-]+"/></label>
      <p className="help">Group members can see your UPI ID and use it to pay you. Leave it blank to skip UPI.</p>
      <Notice error={save.error}/>{saved && <p role="status" className="credit">Changes saved.</p>}
      <button className="primary" disabled={save.isPending}>Save changes</button>
    </form>
  </main>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={client}><Router><AuthProvider>
    <Routes>
      {!demoMode && <Route path="/login" element={<AuthPage/>}/>}
      {!demoMode && <Route path="/register" element={<AuthPage key="register" register/>}/>}
      <Route element={<ProtectedRoute/>}><Route element={<Shell/>}>
        <Route index element={<Dashboard/>}/>
        <Route path="/groups/:id" element={<GroupDetail/>}/>
        {!demoMode && <Route path="/settings" element={<Profile/>}/>}
      </Route></Route>
      <Route path="*" element={<main className="container empty"><h1>Page not found</h1><Link className="textbtn" to="/">Back to SplitEasy</Link></main>}/>
    </Routes>
  </AuthProvider></Router></QueryClientProvider></StrictMode>
);
