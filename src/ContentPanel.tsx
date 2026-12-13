import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ArrowRight, ArrowUpRight, CircleAlert, ClipboardList, Ellipsis, Eye, EyeOff, History, LayoutGrid,
  LoaderCircle, LockKeyhole, LogOut, Megaphone, Scissors, Settings, Users, Wallet,
} from 'lucide-react';
import { ContentEditor } from './ContentEditor';
import { DigitalImpact } from './DigitalImpact';
import { GoldCampaignPanel } from './GoldCampaign';
import { LoyaltySettings } from './Loyalty';
import { BarbersManagement, Commissions, SalesDashboard, SalesHistory } from './OperationsInsights';
import { ReceptionPanel } from './ReceptionPanel';
import { ClientsPage, ServiceDesk } from './ServiceDesk';
import { VisitCampaignPanel } from './Visit';
import { supabase } from './content';
import { canAccessReception } from './reception';
import { canManageVisitCampaign } from './visitCampaign';
import './admin.css';

type Permission = 'allowed' | 'denied' | 'failed';
type Access = {
  userId: string;
  owner: Permission;
  reception: Permission;
};

const panelPages = [
  { id: 'inicio', label: 'Inicio', short: 'Inicio', icon: LayoutGrid, owner: false, description: 'Consulta las ventas y la actividad de la barbería.' },
  { id: 'registrar', label: 'Registrar servicio', short: 'Registrar', icon: ClipboardList, owner: false, description: 'Registra un servicio realizado y su pago.' },
  { id: 'clientes', label: 'Clientes', short: 'Clientes', icon: Users, owner: false, description: 'Encuentra fichas, consulta visitas y activa tarjetas de fidelidad.' },
  { id: 'barberos', label: 'Barberos', short: null, icon: Scissors, owner: true, description: 'Gestiona el equipo y consulta su actividad.' },
  { id: 'historial', label: 'Historial de ventas', short: 'Ventas', icon: History, owner: false, description: 'Consulta servicios cobrados y anulaciones.' },
  { id: 'comisiones', label: 'Comisiones', short: null, icon: Wallet, owner: true, description: 'Consulta la comisión generada por cada barbero.' },
  { id: 'promociones', label: 'Promociones', short: null, icon: Megaphone, owner: true, description: 'Gestiona las ofertas, los sorteos y las campañas del sitio.' },
  { id: 'configuracion', label: 'Configuración', short: null, icon: Settings, owner: true, description: 'Administra la fidelización y los accesos del equipo.' },
] as const;

type PanelPage = typeof panelPages[number]['id'];
type Page = typeof panelPages[number];
const legacyPages = new Map<string, PanelPage>([
  ['recepcion', 'registrar'], ['metricas', 'inicio'], ['contenido', 'promociones'], ['campana', 'promociones'],
]);

function PanelBrand() {
  return <div className="admin-brand">
    <span className="admin-brand-mark"><Scissors size={21} aria-hidden="true"/></span>
    <span><strong>NATGOLD</strong><small>BARBERSHOP</small></span>
  </div>;
}
function SiteLink({ newTab = false }: { newTab?: boolean }) {
  return <a className="admin-site-link" href={window.location.pathname}
    target={newTab ? '_blank' : undefined} rel={newTab ? 'noopener' : undefined}>
    {newTab ? 'Ver sitio' : 'Volver al sitio'}<ArrowUpRight size={16} aria-hidden="true"/>
  </a>;
}

function PanelNotice({ title, description, loading = false }: { title: string; description?: string; loading?: boolean }) {
  return <div className="admin-notice" role={loading ? 'status' : undefined}>
    {loading ? <LoaderCircle className="admin-spinner" size={24} aria-hidden="true"/>
      : <LockKeyhole size={24} aria-hidden="true"/>}
    <h1>{title}</h1>
    {description && <p>{description}</p>}
  </div>;
}

function SignIn({ onSubmit, busy, message }: {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  message: string;
}) {
  const [showPassword, setShowPassword] = useState(false);
  return <>
    <h1 id="admin-sign-in-title">Panel NATGOLD</h1>
    <p className="admin-login-intro">Inicia sesión con tu cuenta de equipo.</p>
    <form className="admin-login-form" onSubmit={onSubmit} aria-labelledby="admin-sign-in-title" aria-busy={busy}>
      <label htmlFor="admin-email">Correo</label>
      <input id="admin-email" name="email" type="email" autoComplete="username" required/>
      <label htmlFor="admin-password">Contraseña</label>
      <div className="admin-password">
        <input id="admin-password" name="password" type={showPassword ? 'text' : 'password'}
          autoComplete="current-password" required/>
        <button className="admin-password-toggle" type="button" aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          onClick={() => setShowPassword(show => !show)}>
          {showPassword ? <EyeOff size={19} aria-hidden="true"/> : <Eye size={19} aria-hidden="true"/>}
        </button>
      </div>
      {message && <p className="admin-feedback" role="alert"><CircleAlert size={17} aria-hidden="true"/>{message}</p>}
      <button className="admin-primary" type="submit" disabled={busy}>
        {busy ? 'Iniciando sesión…' : 'Iniciar sesión'}
        {busy ? <LoaderCircle className="admin-spinner" size={18} aria-hidden="true"/> : <ArrowRight size={18} aria-hidden="true"/>}
      </button>
    </form>
  </>;
}

function PromotionsWorkspace({ revision, onChanged }: { revision: number; onChanged: () => void }) {
  const tabs = [['ofertas', 'Publicaciones'], ['oro', 'Cliente de Oro'], ['visitanos', 'Asesoría Visítanos']] as const;
  const [tab, setTab] = useState<typeof tabs[number][0]>(() => window.location.hash === '#campana' ? 'visitanos' : 'ofertas');
  return <div className="ops ops-stack">
    <div className="ops-actions" aria-label="Gestión de promociones">{tabs.map(([id, label]) =>
      <button key={id} type="button" className="ops-button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
    <div hidden={tab !== 'ofertas'}><ContentEditor initialTab="offers" onPublished={onChanged}/></div>
    {tab === 'oro' && <GoldCampaignPanel revision={revision} onChanged={onChanged}/>}
    {tab === 'visitanos' && <VisitCampaignPanel/>}
  </div>;
}

function PageLink({ page, active, mobile = false, onSelect }: { page: Page; active?: PanelPage; mobile?: boolean; onSelect?: () => void }) {
  const Icon = page.icon;
  return <a href={`#${page.id}`} aria-current={page.id === active ? 'page' : undefined} onClick={onSelect}>
    <Icon size={20} aria-hidden="true"/><span>{mobile ? page.short : page.label}</span>
  </a>;
}

function AdminWorkspace({ session, access, logout, logoutBusy, message }: {
  session: Session;
  access: Access | null;
  logout: () => void;
  logoutBusy: boolean;
  message: string;
}) {
  const [requestedPage, setRequestedPage] = useState(() => window.location.hash.slice(1));
  const [opened, setOpened] = useState<PanelPage[]>([]);
  const [revision, setRevision] = useState(0);
  const [more, setMore] = useState(false);
  const [archive, setArchive] = useState(false);
  const owner = access?.owner === 'allowed';
  const receptionAllowed = access?.reception === 'allowed';
  const pages = panelPages.filter(page => owner || (receptionAllowed && !page.owner));
  const current = pages.find(page => page.id === (legacyPages.get(requestedPage) ?? requestedPage)) ?? pages[0];
  const active = current?.id;
  const onChanged = () => setRevision(previous => previous + 1);
  const views = {
    inicio: <div className="ops-stack"><SalesDashboard owner={owner} revision={revision}/>
      {owner && <section className="ops-stack" aria-labelledby="ops-impact-heading"><h2 className="ops-section-heading" id="ops-impact-heading">Impacto digital</h2>
        <DigitalImpact revision={revision}/></section>}</div>,
    registrar: <ServiceDesk revision={revision} onChanged={onChanged}/>,
    clientes: <ClientsPage revision={revision} onChanged={onChanged}/>,
    barberos: <BarbersManagement revision={revision} onChanged={onChanged}/>,
    historial: <SalesHistory owner={owner} revision={revision} onChanged={onChanged}/>,
    comisiones: <Commissions revision={revision}/>,
    promociones: <PromotionsWorkspace revision={revision} onChanged={onChanged}/>,
    configuracion: <div className="ops ops-stack"><LoyaltySettings/>
      <section className="ops-card ops-stack"><h2>Accesos del equipo</h2>
        <p>Propietario · Administra ventas, publicaciones, equipo, comisiones y configuración.</p>
        <p>Recepción · Registra servicios y pagos, administra fichas y consulta ventas.</p>
        <p>Asigna los roles desde las tablas de permisos del proyecto en Supabase.</p>
      </section>
      {receptionAllowed && <section className="ops-card ops-stack"><div className="ops-card-heading"><h2>Fichas de recepción anteriores</h2>
        <button type="button" className="ops-button" aria-expanded={archive} onClick={() => setArchive(value => !value)}>{archive ? 'Ocultar' : 'Abrir archivo'}</button>
      </div>{archive && <ReceptionPanel view="metrics"/>}</section>}
    </div>,
  };

  useEffect(() => {
    function handleHashChange() {
      setRequestedPage(window.location.hash.slice(1));
      setMore(false);
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    if (active) setOpened(pagesOpened => pagesOpened.includes(active) ? pagesOpened : [...pagesOpened, active]);
  }, [active]);

  return <div className={`admin-workspace${pages.length > 1 ? ' admin-workspace-navigation' : ''}`}>
    <header className="admin-topbar">
      <PanelBrand/>
      <div className="admin-topbar-actions">
        <SiteLink newTab/>
        {access && pages.length > 0 && <span className="admin-role">{owner ? 'Propietario' : 'Recepción'}</span>}
        {session.user.email && <span className="admin-account" title={session.user.email}>{session.user.email}</span>}
        <button className="admin-sign-out" type="button" onClick={logout} disabled={logoutBusy} aria-label="Cerrar sesión">
          <LogOut size={18} aria-hidden="true"/><span>{logoutBusy ? 'Cerrando…' : 'Cerrar sesión'}</span>
        </button>
      </div>
    </header>
    <div className={pages.length ? 'admin-layout' : 'admin-layout admin-layout-empty'}>
      {pages.length > 0 && <aside className="admin-sidebar">
        <nav className="admin-nav admin-nav-desktop" aria-label="Secciones del panel">
          {pages.map(page => <PageLink page={page} active={active} key={page.id}/>)}
        </nav>
        <nav className="admin-nav admin-nav-mobile" aria-label="Secciones del panel móvil"
          onKeyDown={event => { if (event.key === 'Escape' && more) { setMore(false); document.getElementById('admin-more')?.focus(); } }}>
          {pages.filter(page => page.short).map(page => <PageLink page={page} active={active} key={page.id} mobile onSelect={() => setMore(false)}/>)}
          {owner && <>
            <button type="button" id="admin-more" className="admin-more-button" aria-expanded={more} aria-controls="admin-secondary"
              data-active={current?.short === null ? '' : undefined} onClick={() => setMore(open => !open)}><Ellipsis size={21} aria-hidden="true"/> Más</button>
            <div id="admin-secondary" className="admin-more-menu" hidden={!more}>
              {pages.filter(page => !page.short).map(page => <PageLink page={page} active={active} key={page.id} onSelect={() => setMore(false)}/>)}
            </div>
          </>}
        </nav>
      </aside>}
      <main className="admin-main">
        {message && <p className="admin-feedback" role="alert"><CircleAlert size={17} aria-hidden="true"/>{message}</p>}
        {current ? <>
          <div className="admin-page-title" key={active}>
            <span className="admin-page-icon"><current.icon size={24} aria-hidden="true"/></span>
            <div>
              <h1>{current.label}</h1>
              <p>{current.description}</p>
            </div>
          </div>
          {pages.filter(page => active === page.id || opened.includes(page.id)).map(page =>
            <div key={page.id} className="admin-view" hidden={active !== page.id}>{views[page.id]}</div>)}
        </> : access === null ? <PanelNotice title="Comprobando permisos…" loading/>
          : access.owner === 'failed' || access.reception === 'failed'
            ? <PanelNotice title="No se pudo comprobar el acceso" description="Recarga el panel para volver a consultar tus permisos."/>
            : <PanelNotice title="Acceso pendiente" description="Pide al administrador que habilite las secciones que necesitas."/>}
      </main>
    </div>
  </div>;
}

export function ContentPanel() {
  const [session, setSession] = useState<Session | null>();
  const [access, setAccess] = useState<Access | null>(null);
  const [authAction, setAuthAction] = useState<'login' | 'logout' | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, current) => {
      if (!current) setAccess(null);
      setSession(current);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;
  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    Promise.allSettled([
      canManageVisitCampaign(userId),
      canAccessReception(userId),
    ]).then(([owner, staff]) => {
      if (!active) return;
      const reception = staff.status === 'rejected' ? 'failed' : staff.value ? 'allowed' : 'denied';
      setAccess({ userId, reception, owner: owner.status === 'rejected' ? 'failed' : owner.value ? 'allowed' : 'denied' });
    });
    return () => { active = false; };
  }, [userId]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || authAction) return;
    const form = new FormData(event.currentTarget);
    setMessage('');
    setAuthAction('login');
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: String(form.get('email')).trim(), password: String(form.get('password')),
      });
      if (error?.code === 'email_not_confirmed') {
        setMessage('Confirma tu correo para iniciar sesión.');
      } else if (error?.code === 'invalid_credentials') {
        setMessage('Revisa el correo y la contraseña que usaste.');
      } else if (error) {
        setMessage('No se pudo iniciar sesión. Inténtalo de nuevo.');
      }
    } catch {
      setMessage('Revisa tu conexión e intenta iniciar sesión de nuevo.');
    } finally {
      setAuthAction(null);
    }
  }

  async function logout() {
    if (!supabase || authAction) return;
    setMessage('');
    setAuthAction('logout');
    try {
      const { error } = await supabase.auth.signOut();
      if (error) setMessage('No se pudo cerrar sesión. Vuelve a intentarlo.');
    } catch {
      setMessage('No se pudo cerrar sesión. Vuelve a intentarlo.');
    } finally {
      setAuthAction(null);
    }
  }

  return <div className="admin-panel">
    {session ? <AdminWorkspace key={session.user.id} session={session}
      access={access?.userId === session.user.id ? access : null} logout={() => void logout()}
      logoutBusy={authAction === 'logout'} message={message}/>
      : <div className="admin-auth">
        <header className="admin-auth-header"><PanelBrand/><SiteLink/></header>
        <main className="admin-auth-main">
          <div className="admin-auth-card">
            {!supabase ? <PanelNotice title="Panel NATGOLD" description="Configura Supabase para habilitar el panel."/>
              : session === undefined ? <PanelNotice title="Abriendo el panel…" loading/>
              : <SignIn onSubmit={login} busy={authAction === 'login'} message={message}/>}
          </div>
        </main>
      </div>}
  </div>;
}
