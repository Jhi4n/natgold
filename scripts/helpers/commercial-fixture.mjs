import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
export const uid=n=>`60000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export async function commercialFixture({legacyExtended=false,progressiveClients=false}={}){
  const db=new PGlite();const sql=(s,args=[])=>db.query(s,args);const value=async(s,args)=>(await sql(s,args)).rows[0]?.value;
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
    create table auth.users(id uuid primary key,email text unique,raw_app_meta_data jsonb,encrypted_password text,recovery_token text);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),created_at timestamptz not null);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
    grant usage on schema auth to anon,authenticated,service_role;grant execute on function auth.uid(),auth.jwt() to anon,authenticated,service_role;`);
  const files=['content.sql','visit.sql','reception.sql','mvp.sql','fidelidad.sql','cliente-oro.sql','panel-operaciones.sql','panel-configuracion.sql','panel-fidelidad.sql',
    'panel-campanas.sql','panel-reportes.sql','panel-basico.sql','panel-oro-canales.sql','panel-equipo.sql','panel-administracion.sql','panel-ventas.sql','panel-caja-rapida.sql',
    'panel-operacion-avanzada.sql','panel-pagos-avanzados.sql','panel-clientes-avanzados.sql','panel-pos-combos.sql','panel-modulos-comerciales.sql'];
  if(progressiveClients)files.push('panel-clientes-progresivos.sql');
  for(const file of files)try{
    if(file==='panel-modulos-comerciales.sql'&&legacyExtended)await db.exec("update public.panel_modules set enabled=true where key='extended_sales_analysis'");
    await db.exec(await readFile(new URL('../../'+file,import.meta.url),'utf8'));
  }catch(error){await db.close();throw new Error(file+': '+error.message,{cause:error});}
  for(const n of [1,2,3,4,5,6])await sql('insert into auth.users(id,email) values($1,$2)',[uid(n),`module${n}@test.invalid`]);
  await sql('insert into public.campaign_owners values($1)',[uid(1)]);
  await sql("insert into public.mvp_barbers(id,name,commission_percent) values($1,'Darling',50)",[uid(10)]);
  await sql("insert into public.panel_members(user_id,role,barber_id) values($1,'admin',null),($2,'admin',null),($3,'barber',$4)",[uid(2),uid(5),uid(4),uid(10)]);
  await sql('insert into public.reception_staff values($1)',[uid(3)]);
  const as=async(n,fn)=>{await db.exec('reset role');await sql("select set_config('request.jwt.claim.sub',$1,false)",[n?uid(n):'']);await sql("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({role:n?'authenticated':'anon',sub:n?uid(n):null})]);await db.exec('set role '+(n?'authenticated':'anon'));return fn();};
  const configure=(code,patch,id=100)=>as(1,async()=>{const current=await value('select public.get_commercial_platform() as value');const module=current.modules.find(m=>m.code===code);
    return value('select public.configure_commercial_module($1,$2,$3::jsonb,$4,$5) as value',[code,module.revision,JSON.stringify(patch),'Configuracion de prueba',uid(id)]);});
  return {db,sql,value,as,configure,files};
}
