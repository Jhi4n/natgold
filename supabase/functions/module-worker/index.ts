import {createClient} from 'npm:@supabase/supabase-js@2.119.2';
import {createCommercialWorker} from './handler.ts';
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
Deno.serve(async(request:Request)=>{
  const url=Deno.env.get('SUPABASE_URL');const anon=Deno.env.get('SUPABASE_ANON_KEY');const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!url||!anon||!service)return Response.json({code:'configuration_required'},{status:503,headers:{'Cache-Control':'no-store'}});
  const caller=(token:string)=>createClient(url,token===service?service:anon,{...options,global:{headers:{Authorization:`Bearer ${token}`}}});
  return createCommercialWorker({
    authorize:async(token:string)=>{
      if(token===service)return true;
      const client=caller(token);const {data:{user},error}=await client.auth.getUser(token);if(error||!user)return false;
      const {data,error:accessError}=await client.rpc('get_panel_access');return !accessError&&data?.role==='superadmin';
    },
    process:async(token:string,limit:number)=>{
      // PostgreSQL vuelve a comprobar licencia, expiración, cupo reservado y actor.
      // El procesador actual solo completa demostraciones sin llamadas a proveedores.
      const {data,error}=await caller(token).rpc('process_commercial_jobs',{p_limit:limit});if(error)throw error;return data;
    },
  })(request);
});
