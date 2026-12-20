import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const source=await readFile(new URL('../supabase/functions/module-worker/handler.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},reportDiagnostics:true});
assert.equal(js.diagnostics?.length??0,0);
const {createCommercialWorker}=await import('data:text/javascript;base64,'+Buffer.from(js.outputText).toString('base64'));
let checks=0;let processed=0;let received;
const worker=createCommercialWorker({authorize:async token=>token==='platform-test-token',process:async(token,limit)=>{processed++;received={token,limit};return{processed_demos:1,external_messages:0};}});
async function call(method='POST',token='platform-test-token',body={limit:10}){return worker(new Request('https://example.invalid/module-worker',{method,headers:token?{Authorization:`Bearer ${token}`}:{},...(method==='POST'?{body:JSON.stringify(body)}:{})}));}
const check=(actual,expected)=>{assert.deepEqual(actual,expected);checks++;};
check((await call('GET')).status,405);check((await call('OPTIONS',null)).status,200);check((await call('POST',null)).status,401);
check((await call('POST','owner-test-token')).status,403);check(processed,0);
check((await call('POST','platform-test-token',{limit:0})).status,400);check((await call('POST','platform-test-token',{limit:51})).status,400);
check((await call('POST','platform-test-token',{limit:2,module:'invented',skip_expiration:true})).status,400);check(processed,0);
const result=await call();check(result.status,200);check((await result.json()).external_integrations_enabled,false);check(received,{token:'platform-test-token',limit:10});check(processed,1);
const failed=createCommercialWorker({authorize:async()=>true,process:async()=>{throw Error('private internal details');}});
const error=await failed(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer test'},body:'{}'}));check(error.status,503);check(await error.json(),{code:'worker_unavailable'});
console.log(`Commercial worker: ${checks} checks passed.`);
