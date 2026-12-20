type WorkerDependencies={authorize:(token:string)=>Promise<boolean>;process:(token:string,limit:number)=>Promise<unknown>};
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const reply=(body:object,status=200)=>Response.json(body,{status,headers});
export function createCommercialWorker(dependencies:WorkerDependencies){return async(request:Request):Promise<Response>=>{
  if(request.method==='OPTIONS')return new Response(null,{headers});
  if(request.method!=='POST')return reply({code:'method_not_allowed'},405);
  const authorization=request.headers.get('Authorization');if(!authorization?.startsWith('Bearer '))return reply({code:'sign_in_required'},401);
  const token=authorization.slice(7);if(!token)return reply({code:'sign_in_required'},401);
  try{
    if(!await dependencies.authorize(token))return reply({code:'platform_access_required'},403);
    const body=await request.json().catch(()=>null);
    if(!body||Array.isArray(body)||typeof body!=='object'||Object.keys(body).some(key=>key!=='limit'))return reply({code:'invalid_worker_request'},400);
    const limit=body.limit??20;if(!Number.isInteger(limit)||limit<1||limit>50)return reply({code:'invalid_worker_limit'},400);
    const result=await dependencies.process(token,limit);return reply({result,external_integrations_enabled:false});
  }catch{return reply({code:'worker_unavailable'},503);}
};}
