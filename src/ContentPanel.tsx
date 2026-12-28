import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ArrowUpRight, BarChart3, CircleAlert, Crown, Ellipsis, House, ListChecks,
  LoaderCircle, LockKeyhole, LogOut, Megaphone, Plus, Scissors, Settings, ShoppingCart, UserRound, Users, Wallet,Sparkles,ShieldCheck,
} from 'lucide-react';
import { ContentEditor } from './ContentEditor';
import { AdminSettings } from './AdminSettings';
import { StatisticsPage } from './ControlDashboard';
import { DailyOperation } from './DailyOperation';
import { GoldCampaignPanel } from './GoldCampaign';
import { TeamBarbers } from './CommercialLedger';
import {EmployeePayments} from './EmployeePayments';
import {useWorkspaceRefresh} from './useWorkspaceRefresh';
import { SalesDashboard } from './SalesDashboard';
import { ReceptionPanel } from './ReceptionPanel';
import { ClientsPage } from './ServiceDesk';
import { QuickSalePage } from './QuickSalePage';
import { VisitCampaignPanel } from './Visit';
import { matchesRecoveryLink, supabase } from './content';
import { BasicGoldCampaign, BasicHistory } from './BasicPanel';
import { canUse, readPanelAccess, roleLabels } from './panelAccess';
import type { Module, PanelAccess } from './panelAccess';
import { AuthFeedback, ChangePassword, RecoverPassword, SignIn } from './PanelAuth';
import { EmployeeActivity } from './EmployeeActivity';
import { TeamSettings } from './TeamSettings';
import {CommercialCenter,CommercialNotificationButton} from './CommercialCenter';
import {CommercialPlatform} from './CommercialPlatform';
import {panelServerTime} from './panelAccess';
import './admin.css';

type Access = PanelAccess & { userId: string; failed?: boolean; refreshFailed?:boolean };

const panelPages = [
  { id: 'inicio', label: 'Inicio', short: 'Inicio', icon: House, module: 'daily_operation', description: 'Rendimiento del día, ingresos, comisiones y pagos al equipo.' },
  { id: 'registrar', label: 'Caja rápida', short: 'Caja', icon: ShoppingCart, module: 'visit_registration', description: 'Registra servicios, agrega productos y cobra en una sola pantalla.' },
  { id: 'ventas', label: 'Ventas', short: 'Ventas', icon: ListChecks, module: 'advanced_sales', description: 'Control y análisis comercial de tu negocio.' },
  { id: 'clientes', label: 'Clientes', short: 'Clientes', icon: Users, module: 'basic_customer_history', description: 'Administra los clientes y consulta su historial de servicios.' },
  { id: 'oro', label: 'Cliente de Oro', short: 'Cliente de Oro', icon: Crown, module: 'golden_customer_campaign', description: 'Consulta las participaciones confirmadas y la entrega del premio.' },
  { id: 'equipo', label: 'Equipo', short: null, icon: Users, module: 'configuration', description: 'Consulta el personal del local y administra sus accesos.' },
  { id: 'barberos', label: 'Barberos', short: null, icon: UserRound, module: 'barber_management', description: 'Configura fichas, precios y comisiones de los barberos.' },
  { id: 'comisiones', label: 'Comisiones y pagos', short: null, icon: Wallet, module: 'commission_management', description: 'Consulta comisiones automáticas y registra los pagos entregados al equipo.' },
  { id: 'promociones', label: 'Promociones', short: null, icon: Megaphone, module: 'promotions', description: 'Gestiona las ofertas, los sorteos y las campañas del sitio.' },
  { id: 'estadisticas', label: 'Estadísticas', short: null, icon: BarChart3, module: 'advanced_analytics', description: 'Evalúa la actividad, la captación y la fidelidad de tus clientes.' },
  { id: 'mi-actividad', label: 'Mi actividad', short: 'Actividad', icon: BarChart3, module: 'my_checkout_activity', description: 'Consulta los servicios y cobros que registraste.' },
  { id: 'mis-comisiones', label: 'Mis comisiones', short: 'Comisiones', icon: Wallet, module: 'my_barber_activity', description: 'Consulta tus servicios, comisiones y liquidaciones.' },
  { id: 'configuracion', label: 'Configuración', short: null, icon: Settings, module: 'configuration', description: 'Administra el perfil del negocio, el catálogo y la fidelización.' },
  { id:'impulsa',label:'Impulsa tu negocio',short:null,icon:Sparkles,module:'commercial_center',description:'Herramientas adicionales, pruebas gratuitas y resultados de tu negocio.' },
  { id:'plataforma',label:'Plataforma comercial',short:null,icon:ShieldCheck,module:'commercial_platform',description:'Desarrollo, ofertas, pruebas y contrataciones. Vista privada del desarrollador.' },
] as const;

type PanelPage = typeof panelPages[number]['id'];
type Page = { id: PanelPage; label: string; short: string | null; icon: typeof House; module: Module; description: string };
const legacyPages = new Map<string, PanelPage>([
  ['recepcion', 'registrar'], ['metricas', 'estadisticas'], ['contenido', 'promociones'], ['campana', 'promociones'], ['historial', 'ventas'],
  ['configuracion/usuarios', 'equipo'],
  ['cobrar', 'registrar'],
]);
const commercialPageAliases = new Map<string, string>([
  ['commercial_intelligence', 'impulsa/commercial_intelligence'],
  ['advanced_crm', 'impulsa/advanced_crm'],
  ['advanced_commissions', 'impulsa/advanced_commissions'],
  ['advanced_comissions', 'impulsa/advanced_commissions'],
  ['impulsa/advanced_comissions', 'impulsa/advanced_commissions'],
]);

function PanelBrand() {
  return <div className="admin-brand">
    <span className="admin-brand-mark"><Crown size={27} strokeWidth={1.7} aria-hidden="true"/></span>
    <span><strong>NAT<span>GOLD</span></strong><small>BARBERSHOP / EC</small></span>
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

function PromotionsWorkspace({ revision, onChanged, section }: { revision: number; onChanged: () => void; section?: string }) {
  const tabs = [['ofertas', 'Publicaciones'], ['oro', 'Cliente de Oro'], ['visitanos', 'Asesoría Visítanos']] as const;
  const [tab, setTab] = useState<typeof tabs[number][0]>('ofertas');
  useEffect(() => {
    if (section === 'oro' || section === 'visitanos') setTab(section);
  }, [section]);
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
  return <a href={`#${page.id}`} title={page.label} aria-current={page.id === active ? 'page' : undefined} onClick={onSelect}>
    <Icon size={20} aria-hidden="true"/><span>{mobile ? page.short : page.label}</span>
  </a>;
}

function TeamWorkspace({ currentUser, developer, revision, onChanged, section, extended }: {
  currentUser: string; developer: boolean; revision: number; onChanged: () => void; section?: string; extended: boolean;
}) {
  const [tab, setTab] = useState(section === 'barberos' ? 'barbers' : 'users');
  useEffect(() => { setTab(section === 'barberos' ? 'barbers' : 'users'); }, [section]);
  return <div className="ops ops-stack"><div className="ops-actions" aria-label="Administración del equipo">
    <button className="ops-button" type="button" aria-pressed={tab==='users'} onClick={() => setTab('users')}>Personal y accesos</button>
    <button className="ops-button" type="button" aria-pressed={tab==='barbers'} onClick={() => setTab('barbers')}>Barberos y comisiones</button>
  </div>{tab==='users' ? <TeamSettings currentUser={currentUser} developer={developer} revision={revision}/>
    : <TeamBarbers revision={revision} onChanged={onChanged} canManageTeam extended={extended}/>}</div>;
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
  const {revision,onChanged}=useWorkspaceRefresh();
  const [more, setMore] = useState(false);
  const [archive, setArchive] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const owner = access?.role === 'superadmin' || access?.role === 'admin';
  const superadmin = access?.role === 'superadmin';
  const admin = superadmin || access?.role === 'admin';
  const advancedSales = canUse(access, 'advanced_sales');
  const canRegister = advancedSales || canUse(access, 'staff_checkout');
  const receptionAllowed = superadmin;
  const canonicalPage = commercialPageAliases.get(requestedPage) ?? requestedPage;
  const [requestedId, section] = canonicalPage.split('/', 2);
  const adminPages = ['inicio','registrar','clientes','ventas','equipo','comisiones','configuracion','impulsa'];
  const pages: Page[] = panelPages.filter(page => (page.id==='registrar' ? canRegister : canUse(access, page.module))
    && (access?.role!=='admin' || adminPages.includes(page.id))).map(page => {
    // The advanced workspace keeps its original four mobile shortcuts.
    if (admin && (page.id === 'oro' || page.id === 'mi-actividad')) return { ...page, short: null };
    return page;
  });
  const pageId = access?.role==='admin' && requestedId==='barberos' ? 'equipo'
    : legacyPages.get(canonicalPage) ?? legacyPages.get(requestedId) ?? requestedId;
  const current = pages.find(page => page.id === pageId) ?? pages[0];
  const active = current?.id;
  const accountName = typeof session.user.user_metadata?.display_name === 'string'
    ? session.user.user_metadata.display_name.trim() : '';
  const views = {
    impulsa:<CommercialCenter revision={revision} onChanged={onChanged} section={active==='impulsa'?section:undefined} active={active==='impulsa'}/>,
    plataforma:<CommercialPlatform revision={revision} onChanged={onChanged} active={active==='plataforma'}/>,
    inicio: <DailyOperation revision={revision}/>,
    registrar: <QuickSalePage owner={owner} revision={revision} onChanged={onChanged} active={active==='registrar'} historyAllowed={canUse(access,'basic_customer_history')} currentUser={session.user.id} campaignAllowed={canUse(access, 'golden_customer_campaign')}/>,
    clientes: advancedSales ? <ClientsPage owner={owner} revision={revision} onChanged={onChanged} loyaltyEnabled={canUse(access,'advanced_loyalty')}
      createRequest={active === 'clientes' && section === 'nuevo' ? requestedPage : undefined}/>
      : <BasicHistory revision={revision} onChanged={onChanged} canCorrect={owner && canUse(access, 'visit_registration')}
        canRegister={canUse(access, 'visit_registration')} campaignAllowed={canUse(access, 'golden_customer_campaign')}/>,
    oro: admin ? <GoldCampaignPanel revision={revision} onChanged={onChanged}/>
      : <BasicGoldCampaign revision={revision} onChanged={onChanged} canReward={owner}/>,
    equipo: active === 'equipo' && <TeamWorkspace currentUser={session.user.id} developer={superadmin} revision={revision}
      onChanged={onChanged} extended={canUse(access,'extended_sales_analysis')} section={requestedId==='barberos' ? 'barberos' : section}/>,
    barberos: <TeamBarbers revision={revision} onChanged={onChanged} canManageTeam={admin} extended={canUse(access,'extended_sales_analysis')}/>,
    ventas: <SalesDashboard owner={owner} revision={revision} onChanged={onChanged} extended={canUse(access,'extended_sales_analysis')} quickRange={active === 'ventas' && section === 'hoy' ? 'today' : undefined}
      initialBarber={active === 'ventas' && section?.startsWith('barbero-') ? section.slice(8) : undefined}/>,
    comisiones: <EmployeePayments revision={revision} onChanged={onChanged} currentUser={session.user.id}/>,
    promociones: <PromotionsWorkspace revision={revision} onChanged={onChanged} section={active === 'promociones' ? requestedId === 'campana' ? 'visitanos' : section : undefined}/>,
    estadisticas: <StatisticsPage revision={revision}/>,
    'mi-actividad': <EmployeeActivity revision={revision}/>,
    'mis-comisiones': <EmployeeActivity barber revision={revision}/>,
    configuracion: <AdminSettings revision={revision} developer={superadmin}
      onChanged={onChanged} section={active === 'configuracion' ? section : undefined}
      archive={receptionAllowed && <section className="ops-card ops-stack"><div className="ops-card-heading"><h2>Fichas de recepción anteriores</h2>
        <button type="button" className="ops-button" aria-expanded={archive} onClick={() => setArchive(value => !value)}>{archive ? 'Ocultar' : 'Abrir archivo'}</button>
      </div>{archive && <ReceptionPanel view="metrics"/>}</section>}/>,
  };

  useEffect(() => {
    if (canonicalPage !== requestedPage) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${canonicalPage}`);
      setRequestedPage(canonicalPage);
    }
  }, [canonicalPage, requestedPage]);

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

  return <div className={`admin-workspace${pages.length > 1 ? ' admin-workspace-navigation' : ''}${collapsed ? ' admin-collapsed' : ''}${active === 'ventas' ? ' admin-sales-workspace' : ''}${active === 'registrar' ? ' admin-pos-workspace' : ''}`}>
    <div className={pages.length ? 'admin-layout' : 'admin-layout admin-layout-empty'}>
      {pages.length > 0 && <aside className="admin-sidebar">
        <div className="admin-sidebar-inner">
          <PanelBrand/>
          <button type="button" className="admin-collapse" aria-label={collapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'} aria-expanded={!collapsed}
            title={collapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'} onClick={() => setCollapsed(value => !value)}>{collapsed ? '»' : '«'}<span>Contraer menú</span></button>
          <nav className="admin-nav admin-nav-desktop" aria-label="Secciones del panel">
            {pages.map(page => <PageLink page={page} active={active} key={page.id}/>)}
          </nav>
          <div className="admin-sidebar-footer"><SiteLink newTab/></div>
        </div>
        <nav className="admin-nav admin-nav-mobile" aria-label="Secciones del panel móvil"
          onKeyDown={event => { if (event.key === 'Escape' && more) { setMore(false); document.getElementById('admin-more')?.focus(); } }}>
          {pages.filter(page => page.short).map(page => <PageLink page={page} active={active} key={page.id} mobile onSelect={() => setMore(false)}/>)}
          {pages.some(page => !page.short) && <>
            <button type="button" id="admin-more" className="admin-more-button" aria-expanded={more} aria-controls="admin-secondary"
              data-active={current?.short === null ? '' : undefined} onClick={() => setMore(open => !open)}><Ellipsis size={21} aria-hidden="true"/> Más</button>
            <div id="admin-secondary" className="admin-more-menu" hidden={!more}>
              {pages.filter(page => !page.short).map(page => <PageLink page={page} active={active} key={page.id} onSelect={() => setMore(false)}/>)}
            </div>
          </>}
        </nav>
      </aside>}
      <main className="admin-main">
        <header className="admin-topbar">
          <div className={`admin-workspace-brand${current ? '' : ' admin-workspace-brand-visible'}`}><PanelBrand/></div>
          {current && active!=='registrar' && <div className="admin-page-title" key={active}>
            {active !== 'inicio' && <span className="admin-page-icon"><current.icon size={31} strokeWidth={1.7} aria-hidden="true"/></span>}
            <div><h1>{current.label}</h1><p>{current.description}</p></div>
          </div>}
          <div className="admin-topbar-actions">
            {owner&&canUse(access,'commercial_center')&&<CommercialNotificationButton revision={revision}/>}
            {current && active !== 'registrar' && canRegister && <a className="admin-quick-sale" href="#registrar" aria-label="Registrar servicio">
              <Plus size={19} aria-hidden="true"/><span>Registrar servicio</span>
            </a>}
            {current && <div className="admin-profile">
              <span className="admin-profile-mark">{owner ? <Crown size={22} aria-hidden="true"/> : <UserRound size={20} aria-hidden="true"/>}</span>
              <span className="admin-profile-text">
                <strong>{access?.role ? roleLabels[access.role] : ''}</strong>
                {(accountName || session.user.email) && <small title={session.user.email}>{accountName || session.user.email}</small>}
              </span>
            </div>}
            {!current && <SiteLink newTab/>}
            <button className="admin-sign-out" type="button" onClick={logout} disabled={logoutBusy} aria-label="Cerrar sesión" title="Cerrar sesión">
              <LogOut size={18} aria-hidden="true"/>
            </button>
          </div>
        </header>
        {message && <p className="admin-feedback" role="alert"><CircleAlert size={17} aria-hidden="true"/>{message}</p>}
        {access?.refreshFailed&&<p className="admin-feedback" role="status">No se pudieron actualizar los permisos. La venta en curso se conserva; volveremos a comprobarlos al recuperar la conexión.</p>}
        {current ? <>
          {pages.filter(page => active === page.id || opened.includes(page.id)).map(page =>
            <div key={page.id} className="admin-view" hidden={active !== page.id}>{views[page.id]}</div>)}
        </> : access === null ? <PanelNotice title="Comprobando permisos…" loading/>
          : access.failed
            ? <PanelNotice title="No se pudo comprobar el acceso" description="Recarga el panel para volver a consultar tus permisos."/>
            : <PanelNotice title="Acceso pendiente" description="Pide al administrador que habilite las secciones que necesitas."/>}
      </main>
    </div>
  </div>;
}

export function ContentPanel() {
  const [session, setSession] = useState<Session | null>();
  const [access, setAccess] = useState<Access | null>(null);
  const [authAction, setAuthAction] = useState<'login' | 'logout' | 'recover' | 'change' | null>(null);
  const [authView, setAuthView] = useState<'login' | 'recover' | 'recovery-link'>(() =>
    new URLSearchParams(window.location.search).get('recuperar') === '1' ? 'recovery-link' : 'login');
  const [recoveryUser, setRecoveryUser] = useState<string | null>(() => window.history.state?.natgoldRecoveryUser ?? null);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event, current) => {
      const callback = new URLSearchParams(window.location.search).get('recuperar') === '1';
      if (current && callback && (event === 'PASSWORD_RECOVERY' || matchesRecoveryLink(current.access_token))) {
        setRecoveryUser(current.user.id);
        window.history.replaceState({ ...window.history.state, natgoldRecoveryUser: current.user.id }, '');
      }
      if (!current) setAccess(null);
      setSession(current);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;
  useEffect(() => {
    if (!supabase || !userId) return;
    const currentUserId = userId;
    let active = true;
    let requestId = 0;
    function refresh() {
      const request = ++requestId;
      readPanelAccess().then(value => { if (active && request === requestId) setAccess({ ...value, userId: currentUserId }); })
        .catch(error => { if (active && request === requestId) setAccess(previous=>{
          const denied=error?.code==='42501'||error?.status===401||error?.status===403;
          // A transport failure is not a role change. Successful revocations still
          // replace access above; every protected RPC also checks the current role.
          if(!denied&&previous?.userId===currentUserId&&!previous.failed)return {...previous,refreshFailed:true};
          return {userId:currentUserId,role:null,modules:{},failed:true};
        }); });
    }
    refresh();
    // Permissions may change on another device. Remove mounted restricted views
    // when refreshed; every server call also checks current permissions.
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    const storage=(event:StorageEvent)=>{if(event.key==='natgold-license-changed')refresh();};
    window.addEventListener('natgold-access-changed',refresh);window.addEventListener('storage',storage);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh);window.removeEventListener('online',refresh);window.removeEventListener('natgold-access-changed',refresh);window.removeEventListener('storage',storage); };
  }, [userId]);

  useEffect(()=>{if(!access)return;const now=panelServerTime(access);if(now===null)return;
    const deadlines=Object.values(access.module_expires_at??{}).map(value=>Date.parse(value)).filter(value=>value>now);
    if(!deadlines.length)return;const delay=Math.min(2147480000,Math.max(1,Math.ceil(Math.min(...deadlines)-now)+25));
    const timer=window.setTimeout(()=>setAccess(current=>current?{...current}:current),delay);return()=>clearTimeout(timer);
  },[access]);

  function showAuth(view: 'login' | 'recover', address = email) {
    if (authView === 'recovery-link') window.history.replaceState(null, '', '/?panel=1');
    setRecoveryUser(null);
    setAuthView(view);
    setEmail(address);
    setMessage('');
    setNotice('');
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || authAction) return;
    const form = new FormData(event.currentTarget);
    const address = String(form.get('email')).trim();
    setEmail(address);
    setMessage('');
    setNotice('');
    setAuthAction('login');
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: address, password: String(form.get('password')),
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

  async function recover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || authAction) return;
    const address = String(new FormData(event.currentTarget).get('email')).trim();
    setEmail(address);
    setMessage('');
    setNotice('');
    setAuthAction('recover');
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(address, {
        redirectTo: `${window.location.origin}/?panel=1&recuperar=1`,
      });
      if (error?.status === 429) setMessage('Espera unos minutos antes de solicitar otro enlace.');
      else if (error && error.code !== 'user_not_found' && error.code !== 'email_address_not_authorized') {
        setMessage('No se pudo enviar la solicitud. Inténtalo de nuevo.');
      } else setNotice('Si hay una cuenta con ese correo, recibirás un enlace. Revisa también el correo no deseado.');
    } catch {
      setMessage('Revisa tu conexión e intenta solicitar el enlace de nuevo.');
    } finally {
      setAuthAction(null);
    }
  }

  async function closeSession(changed = false) {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) throw error;
    showAuth('login', session?.user.email ?? email);
    setPasswordChanged(false);
    if (changed) setNotice('Contraseña actualizada. Inicia sesión con tu nueva contraseña.');
  }

  async function logout() {
    if (authAction) return;
    setMessage('');
    setAuthAction('logout');
    try {
      await closeSession(passwordChanged);
    } catch {
      setMessage('No se pudo cerrar sesión. Vuelve a intentarlo.');
    } finally {
      setAuthAction(null);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !session || authAction) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get('new-password'));
    if (password !== form.get('confirm-password')) { setMessage('Las contraseñas deben coincidir.'); return; }
    if (password.length < 12) { setMessage('Usa al menos 12 caracteres.'); return; }
    if (new TextEncoder().encode(password).length > 72) { setMessage('La contraseña es demasiado larga. Acórtala y vuelve a intentar.'); return; }
    setMessage('');
    setAuthAction('change');
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error?.code === 'same_password') setMessage('Elige una contraseña distinta de la anterior.');
      else if (error?.code === 'weak_password') setMessage('Usa una contraseña más segura, con letras, números y símbolos.');
      else if (error) setMessage('No se pudo actualizar la contraseña. Si tu enlace venció, solicita uno nuevo.');
      else {
        setPasswordChanged(true);
        await closeSession(true).catch(() => setMessage('Tu contraseña se guardó. Vuelve a intentar cerrar sesión.'));
      }
    } catch {
      setMessage('No se pudo confirmar el cambio. Revisa tu conexión y vuelve a intentarlo.');
    } finally {
      setAuthAction(null);
    }
  }

  const currentAccess = session && access?.userId === session.user.id ? access : null;
  const temporary = currentAccess?.password_state === 'change_required';
  const signInAgain = currentAccess?.password_state === 'sign_in_again' || passwordChanged;
  const recoveryReady = authView === 'recovery-link' && !!session && recoveryUser === session.user.id;
  if (session && authView === 'login' && !temporary && !signInAgain) {
    return <div className="admin-panel"><AdminWorkspace key={`${session.user.id}:${currentAccess?.role}:${currentAccess?.barber_id}`} session={session}
      access={currentAccess} logout={() => void logout()} logoutBusy={authAction === 'logout'} message={message}/></div>;
  }

  let form;
  if (!supabase) form = <PanelNotice title="Panel NATGOLD" description="Configura Supabase para habilitar el panel."/>;
  else if (session === undefined) form = <PanelNotice title="Abriendo el panel…" loading/>;
  else if ((signInAgain && !recoveryReady) || passwordChanged) form = <>
    <PanelNotice title="Vuelve a iniciar sesión" description="Usa tu nueva contraseña para entrar al panel."/>
    <AuthFeedback message={message}/>
    <button className="admin-auth-link" type="button" disabled={!!authAction} onClick={() => void logout()}>Cerrar sesión</button>
  </>;
  else if (recoveryReady || (temporary && authView === 'login')) form = <ChangePassword onSubmit={changePassword}
    temporary={temporary && !recoveryReady} onLogout={() => void logout()} busy={!!authAction} message={message}/>;
  else if (authView === 'recovery-link') form = <>
    <PanelNotice title="El enlace de recuperación no está disponible" description="Solicita un enlace nuevo para cambiar tu contraseña."/>
    <button className="admin-auth-link" type="button" onClick={() => showAuth('recover')}>Solicitar otro enlace</button>
  </>;
  else if (authView === 'recover') form = <RecoverPassword onSubmit={recover} onReturn={() => showAuth('login')} email={email}
    busy={authAction === 'recover'} message={message} notice={notice}/>;
  else form = <SignIn onSubmit={login} onRecover={value => showAuth('recover', value)} email={email}
    busy={authAction === 'login'} message={message} notice={notice}/>;

  return <div className="admin-panel"><div className="admin-auth">
    <header className="admin-auth-header"><PanelBrand/><SiteLink/></header>
    <main className="admin-auth-main"><div className="admin-auth-card">{form}</div></main>
  </div></div>;
}
