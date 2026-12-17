import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, Play, UserRound } from 'lucide-react';
import { authenticate } from '../api';
import { useAuth } from '../auth';
import { fields, Logo, Notice } from '../components/common';

export default function AuthPage({ register = false }: { register?: boolean }) {
  const {user, setUser} = useAuth();
  const location = useLocation();
  const [visible, setVisible] = useState(false);
  const auth = useMutation({
    mutationFn: (body: Record<string, string>) => authenticate(register ? 'register' : 'login', body),
    onSuccess: setUser,
  });
  if (user) return <Navigate to={location.state?.from || '/'} replace/>;
  return <main className="auth">
    <section className="authpanel">
      <Logo/>
      <div className="authbox">
        <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
        <p className="muted">{register ? 'One place for all your shared expenses.' : 'Sign in to manage your shared expenses.'}</p>
        <form className="stack" onSubmit={e => {e.preventDefault(); auth.mutate(fields(e.currentTarget));}}>
          {register && <label>Full name<span className="inputicon"><UserRound/><input autoComplete="name" name="name" placeholder="Your name" required maxLength={100}/></span></label>}
          <label>Email address<span className="inputicon"><Mail/><input autoComplete="email" name="email" placeholder="you@example.com" type="email" required maxLength={254}/></span></label>
          <label>Password<span className="inputicon"><LockKeyhole/>
            <input type={visible ? 'text' : 'password'} name="password" autoComplete={register ? 'new-password' : 'current-password'} placeholder={register ? 'At least 8 characters' : 'Enter your password'} required minLength={8} maxLength={256}/>
            <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff/> : <Eye/>}</button>
          </span></label>
          <Notice error={auth.error}/>
          <button className="primary" disabled={auth.isPending}>{auth.isPending ? 'Please wait…' : register ? 'Create account' : 'Sign in'}<ArrowRight/></button>
        </form>
        {!register && import.meta.env.DEV && <><div className="or">or</div>
          <button className="secondary w-full" disabled={auth.isPending} onClick={() => auth.mutate({email: 'aarav@example.test', password: 'SplitDemo!42'})}><Play/>Try demo account</button></>}
        <p className="authswap">{register ? 'Already have an account? ' : 'New to SplitEasy? '}
          <Link className="textbtn" to={register ? '/login' : '/register'} state={location.state}>{register ? 'Sign in' : 'Create an account'}</Link>
        </p>
      </div>
      <div/>
    </section>
    <aside className="poster" aria-hidden="true">
      <img src={import.meta.env.BASE_URL + 'split.svg'} alt=""/>
      <h2>Good times.<br/>Fair shares<span>.</span></h2>
      <p>From everyday bills to weekend trips,<br/>keep track of who owes what.</p>
    </aside>
  </main>;
}
