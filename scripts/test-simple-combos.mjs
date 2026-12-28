import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {commercialFixture,uid} from './helpers/commercial-fixture.mjs';
let checks=0;const check=(a,b,message)=>{assert.deepEqual(a,b,message);checks++;};
const server=await createServer({configFile:false,cacheDir:'.test-artifacts/simple-combos-cache',server:{middlewareMode:true},appType:'custom'});
let fixture;
try{
  fixture=await commercialFixture({progressiveClients:true});const{db,sql,value,as}=fixture;
  const ids=Object.fromEntries((await sql('select pos_key,id from public.mvp_services')).rows.map(r=>[r.pos_key,r.id]));
  const line=(key,amount,choices={},extra=false)=>({service_id:ids[key],barber_id:uid(10),amount,choices,as_extra:extra});
  const sale=(n,lines,tip=0,allocation=[])=>value("select public.complete_sale($1,null,'cash','unknown',false,$2::jsonb,$3,100,null,null,null,null,$4::jsonb) as value",[uid(n),JSON.stringify(lines),tip,JSON.stringify(allocation)]);
  const denied=async(fn,code='22023')=>{await assert.rejects(fn,e=>e.code===code);checks++;};
  const oldLines=[line('corte-plus',5,{cut:'classic',drink:'coffee'})];
  const old=await as(3,()=>sale(100,oldLines));
  await db.exec('reset role');const before=await value('select jsonb_agg(to_jsonb(s) order by id) as value from public.mvp_sales s');
  const migration=await readFile('panel-pos-combos-simples.sql','utf8');
  check(migration,await readFile('supabase/migrations/20261228053558_simple_combo_packages.sql','utf8'),'CLI and SQL Editor copies match');
  await db.exec(migration);
  check(await value('select jsonb_agg(to_jsonb(s) order by id) as value from public.mvp_sales s'),before,'Existing sales remain byte-for-byte unchanged');
  await as(3,async()=>{
    check((await sale(100,oldLines)).lines[0].combo_details,old.lines[0].combo_details,'Retry retains the original snapshot');
    for(const [key,price,n] of [['corte-plus',5,101],['corte-premium',8,102],['corte-vip',15,103]]){
      const result=await sale(n,[line(key,price)]);check(Number(result.amount),price);check(result.lines[0].combo_details.choices,{});
      check(result.lines[0].combo_details.selection_mode,'package');
      check(result.lines[0].combo_details.included.some(p=>p.group_key==='drink'&&p.catalog_ids.includes(ids.cafe)),true,'Unselected drinks describe coverage, not an invented choice');
      check(result.lines[0].combo_details.included.some(p=>p.key==='classic'||p.key==='water'),false);
    }
    await denied(()=>sale(104,[line('corte-plus',6)]));
    await denied(()=>sale(105,[line('corte-plus',5,{drink:'nonexistent'})]));
    await denied(()=>sale(106,[line('corte-plus',5,{unknown:'water'})]));
    check((await sale(107,[line('corte-plus',5,{drink:'tea'})])).lines[0].combo_details.choices,{drink:'tea'},'Prior explicit draft choices remain accepted');
    for(const [extra,price,n] of [['cafe',.75,110],['fade',5,111],['lavado-capilar',1.5,112]]){
      await denied(()=>sale(n,[line('corte-premium',8),line(extra,price)]));
      check(Number((await sale(n+10,[line('corte-premium',8),line(extra,price,{},true)])).amount),8+price,'Additional paid units require explicit consent');
    }
    await denied(()=>sale(130,[line('corte-plus',5)],1));
    const tipped=await sale(131,[line('corte-plus',5)],1,[{barber_id:uid(10),amount:1}]);check(Number(tipped.tip),1);
    await denied(()=>sql("select public.record_pos_checkout($1,null,'cash','unknown',false,$2::jsonb,0,100,null,null)",[uid(140),JSON.stringify([line('corte-plus',5)])]),'42501');
  });
  await as(1,async()=>{const order=await value('select public.find_pos_order($1) as value',[uid(102)]);check(Number(order.commission_amount),4);});
  await as(4,()=>denied(()=>sale(150,[line('corte-plus',5)]),'42501'));
  await as(0,()=>denied(()=>sale(151,[line('corte-plus',5)]),'42501'));
  await db.exec('reset role');await sql("update public.mvp_services set price=6 where pos_key='corte-plus'");await db.exec(migration);
  check(Number(await value("select price as value from public.mvp_services where pos_key='corte-plus'")),6,'Reapplying preserves configured prices');
  await sql("update public.mvp_services set combo_definition=combo_definition-'selection_mode' where pos_key='corte-plus'");
  await as(3,()=>denied(()=>sale(160,[line('corte-plus',6)])));
  const {includedComponents,includesItem}=await server.ssrLoadModule('/src/quickSaleModel.ts');
  const {saleSuggestions,upgradeContents}=await server.ssrLoadModule('/src/quickSaleSuggestions.ts');
  const {checkoutIssues}=await server.ssrLoadModule('/src/quickSaleValidation.ts');
  const catalog=await as(3,()=>value('select public.get_pos_catalog() as value'));const items=catalog.services;
  const premium=items.find(i=>i.pos_key==='corte-premium');
  const cart=(key,amount,patch={})=>({id:key,serviceId:ids[key],amount:String(amount),quantity:1,barberId:uid(10),choices:{},promotionId:'',note:'',asExtra:false,...patch});
  const source=cart('classic-men',5);const coffee=cart('cafe',.75);const water=cart('agua-mineral',.5);
  check(includesItem(premium,{},items.find(i=>i.pos_key==='cafe')),true);
  const plan=upgradeContents([source,coffee,water,cart('fade',5)],items,source,premium,{});
  check(plan.absorbed.map(p=>p.name),[items.find(i=>i.pos_key==='cafe').name],'One drink allowance shared by all drink alternatives');
  check(plan.remaining.map(l=>l.id),['classic-men','agua-mineral','fade'],'An upgrade never swallows a second haircut');
  check(upgradeContents([source,{...coffee,asExtra:true}],items,source,premium,{}).credit,0);
  check(upgradeContents([source,cart('lavado-capilar',1.5,{barberId:uid(99)})],items,source,premium,{}).credit,0);
  check(upgradeContents([{...source,quantity:2},{...coffee,quantity:3},water],items,{...source,quantity:2},premium,{}).remaining.find(l=>l.id==='cafe').quantity,1);
  check(saleSuggestions([source],items,catalog.barbers,uid(10)).find(s=>s.kind==='upgrade').choices,{});
  check(saleSuggestions([cart('corte-premium',8)],items,catalog.barbers,uid(10)).some(s=>[ids.cafe,ids['agua-mineral'],ids['lavado-capilar']].includes(s.item.id)),false);
  const base={lines:[cart('corte-premium',8)],items,barbers:catalog.barbers,owner:false,payment:'cash',methods:['cash'],tip:'0',received:'8',ready:true,loading:false,catalogError:''};
  check(checkoutIssues(base),[],'No required choices block checkout');
  check(checkoutIssues({...base,lines:[cart('corte-premium',8,{choices:{drink:'bad'}})]}).some(i=>i.id.startsWith('choice:')),true);
  const actual=await as(3,()=>value('select public.find_pos_order($1) as value',[uid(102)]));
  check(includedComponents(premium,{}),actual.lines[0].combo_details.included,'UI and PostgreSQL describe identical inclusions');
  console.log(`Simple combos: ${checks} checks passed.`);
}catch(e){console.error(e.stack??e,e.code??'',e.where??'');process.exitCode=1;}finally{await fixture?.db.close();await server.close();}
