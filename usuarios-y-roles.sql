-- Optional directory for Supabase Table Editor, after panel-administracion.sql.
-- This creates a read-only view; it does not customize Authentication > Users.
begin;

create or replace view public.usuarios_y_roles
with (security_invoker = true) as
select
  u.id as uid,
  u.email as correo,
  case
    when o.user_id is not null then 'superadmin'
    when m.role is not null then m.role
    when r.user_id is not null then 'reception'
    else 'sin_acceso'
  end as rol,
  case when o.user_id is null and m.role='barber' then b.name end as barbero
from auth.users u
left join public.campaign_owners o on o.user_id=u.id
left join public.panel_members m on m.user_id=u.id
left join public.reception_staff r on r.user_id=u.id
left join public.mvp_barbers b on b.id=m.barber_id;

-- Account emails and roles are only available here through privileged database
-- tools. The application continues to use its existing authorized team RPC.
revoke all on public.usuarios_y_roles from public,anon,authenticated;
comment on view public.usuarios_y_roles is
  'Directorio privado para Table Editor: UID, correo, rol asignado en NATGOLD y barbero vinculado.';

commit;
