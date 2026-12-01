import { useEffect, useState } from 'react';
import {
  Activity, ArrowUpRight, Bell, BrainCircuit, BriefcaseBusiness, ChartNoAxesCombined,
  ChevronDown, CircleHelp, Command, LayoutDashboard, LogOut, Menu, Plus, ShieldCheck,
  SlidersHorizontal, Sparkles, Target, Wallet, X
} from 'lucide-react';
import { api } from './lib/api.js';

const navItems = [
  { label: 'Overview', icon: LayoutDashboard },
  { label: 'Stock Intelligence', icon: BrainCircuit, soon: true },
  { label: 'Trade Planner', icon: Target, soon: true },
  { label: 'Portfolio Risk', icon: ShieldCheck, soon: true },
  { label: 'Behaviour', icon: Activity, soon: true },
  { label: 'Journal', icon: BriefcaseBusiness, soon: true }
];

function Brand({ compact = false }) {
  return <div className="flex items-center gap-3">
    <img src="/tp-mark.svg" className="h-10 w-10 rounded-xl" alt="TradePilot TP logo" />
    {!compact && <div><div className="text-[17px] font-semibold tracking-wide text-tp-white">Trade<span className="text-tp-gold">Pilot</span></div><div className="text-[10px] uppercase tracking-[.22em] text-tp-muted">Trading intelligence</div></div>}
  </div>;
}

function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ username: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const update = (key) => (e) => setForm((v) => ({ ...v, [key]: e.target.value }));
  async function submit(e) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const result = mode === 'login'
        ? await api.post('/auth/login', { email: form.email, password: form.password })
        : await api.post('/auth/register', form);
      onAuth(result.user);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <main className="auth-bg flex min-h-screen items-center justify-center px-5 py-12">
    <div className="w-full max-w-[430px]">
      <div className="mb-9 flex justify-center"><Brand /></div>
      <section className="panel rounded-2xl p-7 sm:p-9">
        <div className="mb-7">
          <p className="eyebrow">YOUR EDGE STARTS HERE</p>
          <h1 className="mt-2 text-2xl font-semibold text-tp-white">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
          <p className="mt-2 text-sm text-tp-muted">A clearer process for every trading decision.</p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          {mode === 'register' && <label className="field-label">Username<input className="field" value={form.username} onChange={update('username')} minLength="2" maxLength="40" required autoComplete="username" /></label>}
          <label className="field-label">Email address<input className="field" type="email" value={form.email} onChange={update('email')} required autoComplete="email" /></label>
          <label className="field-label">Password<input className="field" type="password" value={form.password} onChange={update('password')} minLength={mode === 'register' ? 10 : 1} required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
          {mode === 'register' && <p className="text-xs leading-5 text-tp-muted">Use at least 10 characters. Your password is securely hashed before storage.</p>}
          {error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
          <button disabled={busy} className="gold-button w-full">{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'} <ArrowUpRight size={16} /></button>
        </form>
        <div className="mt-6 text-center text-sm text-tp-muted">
          {mode === 'login' ? "Don't have an account?" : 'Already registered?'}
          <button className="ml-2 font-medium text-tp-gold hover:text-tp-goldLight" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}> {mode === 'login' ? 'Create one' : 'Sign in'}</button>
        </div>
      </section>
      <p className="mt-6 text-center text-xs text-tp-muted">Your trading data is private to your account.</p>
    </div>
  </main>;
}

function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [portfolios, setPortfolios] = useState([]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    api.get('/auth/me')
      .then((r) => setUser(r.user))
      .catch(() => api.post('/auth/refresh', {}).then((r) => setUser(r.user)).catch(() => {}))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    api.get('/portfolios').then((r) => setPortfolios(r.portfolios)).catch((e) => setNotice(e.message));
  }, [user]);

  async function logout() {
    try { await api.post('/auth/logout', {}); } finally { setUser(null); setPortfolios([]); }
  }

  if (loading) return <div className="flex min-h-screen items-center justify-center bg-tp-bg"><div className="text-center"><Brand /><p className="mt-4 text-sm text-tp-muted">Preparing your workspace…</p></div></div>;
  if (!user) return <AuthScreen onAuth={setUser} />;

  return <div className="min-h-screen bg-tp-bg text-tp-white">
    <div className="flex min-h-screen">
      <aside className={`${mobileOpen ? 'translate-x-0' : '-translate-x-full'} fixed inset-y-0 left-0 z-40 flex w-[260px] flex-col border-r border-tp-line bg-[#15181a] p-5 transition-transform lg:static lg:translate-x-0`}>
        <div className="flex items-center justify-between"><Brand /><button className="icon-button lg:hidden" onClick={() => setMobileOpen(false)}><X size={19}/></button></div>
        <div className="mt-10"><p className="eyebrow px-3">WORKSPACE</p><nav className="mt-3 space-y-1">
          {navItems.map(({ label, icon: Icon, soon }, i) => <button key={label} onClick={() => soon && setNotice(`${label} is scheduled for a later development phase.`)} className={`nav-item ${i === 0 ? 'nav-active' : ''}`}><Icon size={18}/><span>{label}</span>{soon && <span className="ml-auto text-[9px] uppercase tracking-wider text-tp-muted">Soon</span>}</button>)}
        </nav></div>
        <div className="mt-auto rounded-xl border border-tp-line bg-tp-panel p-4">
          <div className="flex items-center gap-2 text-sm font-medium"><Sparkles size={16} className="text-tp-gold"/> Built for better decisions</div>
          <p className="mt-2 text-xs leading-5 text-tp-muted">Plan with discipline. Understand your risk. Learn from every trade.</p>
        </div>
        <button className="nav-item mt-4" onClick={logout}><LogOut size={18}/> Sign out</button>
      </aside>
      {mobileOpen && <button aria-label="Close navigation" className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setMobileOpen(false)} />}
      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-tp-line bg-tp-bg/90 px-5 backdrop-blur-xl sm:px-8">
          <div className="flex items-center gap-3"><button className="icon-button lg:hidden" onClick={() => setMobileOpen(true)}><Menu size={20}/></button><div><p className="eyebrow">TRADING WORKSPACE</p><p className="text-sm font-medium">Overview</p></div></div>
          <div className="flex items-center gap-2 sm:gap-4"><span className="hidden text-xs text-tp-muted sm:inline">US · NASDAQ / NYSE &nbsp; • &nbsp; MY · BURSA</span><button className="icon-button" title="Notifications"><Bell size={18}/></button><div className="flex items-center gap-2 rounded-full border border-tp-line bg-tp-panel py-1 pl-1 pr-3"><div className="flex h-8 w-8 items-center justify-center rounded-full bg-tp-gold/15 text-xs font-semibold text-tp-gold">{user.username?.slice(0,1).toUpperCase()}</div><span className="hidden max-w-28 truncate text-xs sm:block">{user.username}</span><ChevronDown size={14} className="text-tp-muted"/></div></div>
        </header>
        <div className="mx-auto max-w-[1440px] p-5 sm:p-8">
          {notice && <div className="mb-5 flex items-center justify-between rounded-lg border border-tp-gold/30 bg-tp-gold/10 px-4 py-3 text-sm text-tp-goldLight">{notice}<button onClick={() => setNotice('')}><X size={16}/></button></div>}
          <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="eyebrow">TUESDAY · YOUR DECISION CENTRE</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Good to see you, {user.username}.</h1><p className="mt-2 text-sm text-tp-muted">Your trading intelligence workspace is ready.</p></div><button className="gold-button" onClick={() => setNotice('Trade Planner will be introduced in Phase 2.')}><Plus size={17}/> New trade plan</button></div>
          <section className="hero-card mb-6 overflow-hidden rounded-2xl p-6 sm:p-8">
            <div className="relative z-10 max-w-2xl"><div className="inline-flex items-center gap-2 rounded-full border border-tp-gold/30 bg-tp-gold/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[.18em] text-tp-goldLight"><Command size={13}/> TradePilot intelligence</div><h2 className="mt-5 text-2xl font-semibold leading-tight sm:text-3xl">Trade with a plan.<br/><span className="gold-gradient">Improve with evidence.</span></h2><p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">TradePilot connects your research, risk decisions, trading journal and behaviour into one continuous learning process.</p></div>
            <div className="hero-orbit" aria-hidden="true"><div className="orbit-ring ring-one"/><div className="orbit-ring ring-two"/><div className="orbit-core">TP</div></div>
          </section>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric icon={Wallet} label="Portfolios" value={portfolios.length} detail="Your private workspaces"/>
            <Metric icon={Target} label="Active trade plans" value="—" detail="Coming in the next phase"/>
            <Metric icon={ShieldCheck} label="Portfolio risk" value="—" detail="Connect or add holdings later"/>
            <Metric icon={ChartNoAxesCombined} label="Trading discipline" value="—" detail="Insights build from your journal"/>
          </div>
          <div className="mt-6 grid gap-5 xl:grid-cols-[1.5fr_1fr]">
            <section className="panel rounded-2xl p-5 sm:p-6"><div className="flex items-center justify-between"><div><h3 className="font-semibold">Your portfolios</h3><p className="mt-1 text-xs text-tp-muted">Private to your account</p></div><span className="rounded-full bg-tp-gold/10 px-3 py-1 text-[10px] text-tp-gold">PHASE 1</span></div>
              {portfolios.length ? <div className="mt-5 space-y-3">{portfolios.map((p) => <div key={p.id} className="flex items-center justify-between rounded-xl border border-tp-line bg-tp-raised/60 p-4"><div><p className="text-sm font-medium">{p.name}</p><p className="mt-1 text-xs text-tp-muted">Base currency · {p.base_currency}</p></div><BriefcaseBusiness size={18} className="text-tp-gold"/></div>)}</div> : <div className="mt-5 rounded-xl border border-dashed border-tp-line p-7 text-center text-sm text-tp-muted">Your portfolio workspace will appear here.</div>}
            </section>
            <section className="panel rounded-2xl p-5 sm:p-6"><h3 className="font-semibold">Phase 1 foundation</h3><p className="mt-1 text-xs text-tp-muted">Your secure workspace checklist</p><div className="mt-5 space-y-4">{[['Account authentication','Password hashing and secure sessions'],['Private account data','User-scoped portfolio access'],['Responsive PWA shell','Installable app foundation'],['Next: Smart Trade Planner','Entry, stop-loss and position sizing']].map(([a,b],i)=><div className="flex gap-3" key={a}><div className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${i<3?'bg-tp-gold/15 text-tp-gold':'bg-tp-raised text-tp-muted'}`}>{i<3?<ShieldCheck size={14}/>:<CircleHelp size={14}/>}</div><div><p className="text-sm font-medium">{a}</p><p className="mt-1 text-xs text-tp-muted">{b}</p></div></div>)}</div></section>
          </div>
          <p className="mt-8 text-center text-[11px] text-tp-muted">TradePilot is a decision-support tool, not a broker or a guarantee of investment performance.</p>
        </div>
      </main>
    </div>
  </div>;
}

function Metric({ icon: Icon, label, value, detail }) {
  return <div className="panel rounded-xl p-5"><div className="flex items-center justify-between"><span className="text-xs text-tp-muted">{label}</span><Icon size={17} className="text-tp-gold"/></div><p className="mt-4 text-3xl font-semibold tabular-nums">{value}</p><p className="mt-1 text-[11px] text-tp-muted">{detail}</p></div>;
}

export default App;
