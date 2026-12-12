import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ArrowRight, ArrowUpRight, ChartColumn, CircleAlert, ClipboardList, Eye, EyeOff, LayoutGrid,
  LoaderCircle, LockKeyhole, LogOut, Megaphone, Scissors,
} from 'lucide-react';
import { ContentEditor } from './ContentEditor';
import { ReceptionPanel } from './ReceptionPanel';
import { VisitCampaignPanel } from './Visit';
import { supabase } from './content';
import { canAccessReception } from './reception';
import { canManageVisitCampaign } from './visitCampaign';
import './admin.css';

type Permission = 'allowed' | 'denied' | 'failed';
type Access = {
  userId: string;
  content: Permission;
  campaignOwner: boolean;
  reception: Permission;
};

const panelPages = [
  {
    id: 'recepcion', label: 'Recepción', icon: ClipboardList,
    description: 'Registra una visita y corrige las fichas recientes.',
  },
  {
    id: 'metricas', label: 'Métricas', icon: ChartColumn,
    description: 'Consulta visitas por fecha, canal, campaña y segmento.',
  },
  {
    id: 'contenido', label: 'Contenido', icon: LayoutGrid,
    description: 'Edita los videos, las promociones y los sorteos del sitio.',
  },
  {
    id: 'campana', label: 'Campaña', icon: Megaphone, heading: 'Campaña Visítanos',
    description: 'Gestiona la publicación y las asesorías realizadas en el local.',
  },
] as const;

type PanelPage = typeof panelPages[number]['id'];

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

function AdminWorkspace({ session, access, logout, logoutBusy, message }: {
  session: Session;
  access: Access | null;
  logout: () => void;
  logoutBusy: boolean;
  message: string;
}) {
  const [requestedPage, setRequestedPage] = useState(() => window.location.hash.slice(1));
  const [opened, setOpened] = useState<PanelPage[]>([]);
  const receptionAllowed = access?.reception === 'allowed';
  const pages = panelPages.filter(page => {
    switch (page.id) {
      case 'recepcion':
      case 'metricas': return receptionAllowed;
      case 'contenido': return access?.content === 'allowed';
      case 'campana': return access?.campaignOwner;
    }
  });
  const current = pages.find(page => page.id === requestedPage) ?? pages[0];
  const active = current?.id;
  const receptionOpen = active === 'recepcion' || active === 'metricas';
  const showReception = receptionAllowed && (receptionOpen || opened.includes('recepcion') || opened.includes('metricas'));
  const showContent = access?.content === 'allowed' && (active === 'contenido' || opened.includes('contenido'));
  const showCampaign = access?.campaignOwner && (active === 'campana' || opened.includes('campana'));

  useEffect(() => {
    function handleHashChange() {
      setRequestedPage(window.location.hash.slice(1));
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
        {session.user.email && <span className="admin-account" title={session.user.email}>{session.user.email}</span>}
        <button className="admin-sign-out" type="button" onClick={logout} disabled={logoutBusy} aria-label="Cerrar sesión">
          <LogOut size={18} aria-hidden="true"/><span>{logoutBusy ? 'Cerrando…' : 'Cerrar sesión'}</span>
        </button>
      </div>
    </header>
    <div className={pages.length ? 'admin-layout' : 'admin-layout admin-layout-empty'}>
      {pages.length > 0 && <aside className="admin-sidebar">
        <nav className={`admin-nav${pages.length === 1 ? ' admin-nav-single' : ''}`} aria-label="Secciones del panel">
          {pages.map(page => {
            const Icon = page.icon;
            return <a key={page.id} href={`#${page.id}`} aria-current={page.id === active ? 'page' : undefined}>
              <Icon size={20} aria-hidden="true"/><span>{page.label}</span>
            </a>;
          })}
        </nav>
      </aside>}
      <main className="admin-main">
        {message && <p className="admin-feedback" role="alert"><CircleAlert size={17} aria-hidden="true"/>{message}</p>}
        {current ? <>
          <div className="admin-page-title" key={active}>
            <span className="admin-page-icon"><current.icon size={24} aria-hidden="true"/></span>
            <div>
              <h1>{'heading' in current ? current.heading : current.label}</h1>
              <p>{current.description}</p>
            </div>
          </div>
          {showReception && <div className="admin-view" hidden={!receptionOpen}>
            <ReceptionPanel view={active === 'metricas' ? 'metrics' : 'visits'}/>
          </div>}
          {showContent && <div className="admin-view" hidden={active !== 'contenido'}><ContentEditor/></div>}
          {showCampaign && <div className="admin-view" hidden={active !== 'campana'}><VisitCampaignPanel/></div>}
        </> : access === null ? <PanelNotice title="Comprobando permisos…" loading/>
          : access.content === 'failed' || access.reception === 'failed'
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
      supabase.from('content_editors').select('user_id').eq('user_id', userId).maybeSingle(),
      canManageVisitCampaign(userId),
      canAccessReception(userId),
    ]).then(([editor, owner, staff]) => {
      if (!active) return;
      const content = editor.status === 'rejected' || editor.value.error ? 'failed'
        : editor.value.data ? 'allowed' : 'denied';
      const reception = staff.status === 'rejected' ? 'failed' : staff.value ? 'allowed' : 'denied';
      setAccess({ userId, content, reception, campaignOwner: owner.status === 'fulfilled' && owner.value });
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
