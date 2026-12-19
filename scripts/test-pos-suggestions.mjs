import assert from 'node:assert/strict';
import { createServer } from 'vite';
const server=await createServer({configFile:false,cacheDir:'.test-artifacts/suggestions-cache',server:{middlewareMode:true},appType:'custom'});
let checks=0;const check=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);checks++;};
try{
  const {saleSuggestions,upgradeContents}=await server.ssrLoadModule('/src/quickSaleSuggestions.ts');
  const item=(id,pos_key,category,reference,kind='service')=>({id,pos_key,slug:pos_key,name:pos_key,pos_category:category,
    reference_price:reference,price:kind==='product'?reference:null,price_mode:kind==='product'?'fixed':'manual',active:true,item_kind:kind});
  const items=[item(1,'classic-men','cuts',5),item(2,'corte-premium','combos',8),item(3,'lavado-capilar','extras',1.5),
    item(4,'cafe','drinks',.75,'product'),item(5,'galletas','snacks',.5,'product'),item(6,'depilacion-cejas','beard',1.99),
    item(7,'cejas','beard',1),item(8,'corte-plus','combos',5)];
  items[1].combo_definition={included:[{key:'wash',label:'Lavado',catalog_id:3}],groups:[
    {key:'drink',options:[{key:'coffee',label:'Café',catalog_id:4},{key:'water',label:'Agua'}]},
    {key:'finish',options:[{key:'brows',label:'Cejas',catalog_id:7},{key:'beard',label:'Barba'}]}]};
  const line=(serviceId,amount,extra={})=>({id:`line-${serviceId}`,serviceId,amount:String(amount),quantity:1,barberId:'a',choices:{},note:'',promotionId:'',asExtra:false,...extra});
  const basic=line(1,5),wash=line(3,1.5),coffee=line(4,.75);
  const suggest=rows=>saleSuggestions(rows,items,[],'a');
  const upgrade=rows=>suggest(rows).find(s=>s.kind==='upgrade');
  check(suggest([]),[],'Do not show unrelated suggestions before a sale begins');
  check([upgrade([basic]).cents,upgrade([basic]).reference],[300,true],'Variable references remain explicit');
  check(upgrade([line(1,10)]),undefined,'Do not propose replacing a higher priced service with a lower reference');
  check(upgrade([line(1,4,{promotionId:'authorized'})]),undefined,'Do not silently replace a promotion');
  const smart=upgrade([basic,wash,coffee]);check([smart.cents,smart.choices],[75,{drink:'coffee'}],'Improvement prices include existing complements and keep the chosen drink');
  const plan=upgradeContents([basic,wash,coffee],items,basic,items[1],smart.choices);
  check([plan.remaining.map(l=>l.serviceId),plan.credit],[[1],225],'Included services and products are absorbed only on confirmation');
  const two=upgradeContents([basic,line(3,1.5,{quantity:2})],items,basic,items[1],{});
  check([two.remaining.find(l=>l.serviceId===3).quantity,two.credit],[1,150],'A single combo includes one wash, leaving additional units');
  const multi=upgradeContents([line(1,5,{quantity:2}),line(3,1.5,{quantity:3})],items,line(1,5,{quantity:2}),items[1],{});
  check([multi.remaining.find(l=>l.serviceId===3).quantity,multi.credit],[1,300],'Combo quantities set the allowance for included units');
  check(upgradeContents([basic,line(3,1.5,{asExtra:true})],items,basic,items[1],{}).credit,0,'Preserve an explicitly paid extra');
  check(upgradeContents([basic,line(3,1.5,{barberId:'b'})],items,basic,items[1],{}).credit,0,'Preserve services performed by another professional');
  check(upgradeContents([basic,line(6,1.99)],items,basic,items[1],{finish:'brows'}).credit,0,'Similar names do not merge separate catalog services');
  check([wash.quantity,coffee.amount],[1,'0.75'],'The preview does not change the current cart');
  check(suggest([coffee]).every(s=>s.item.pos_category==='snacks'),true,'A drink suggests a snack instead of a barber service');
  check(suggest([line(5,.5)]).every(s=>s.item.pos_category==='drinks'),true,'A snack suggests a drink');
  check(suggest([coffee,line(5,.5)]),[],'Do not keep recommending a category already in the cart');
  check(suggest([line(2,8,{choices:{drink:'coffee',finish:'brows'}})]).some(s=>[3,4,6,7].includes(s.item.id)),false,'Suppress included washes, drinks and brow complements');
  check(upgrade([line(8,5)])?.item.id,2,'Corte Plus can also improve to Premium');
  check(upgrade([line(8,5,{choices:{drink:'water'}}),coffee]).choices,{drink:'water'},'Keep the drink already chosen for the original combo');
  check(suggest([line(2,8,{choices:{drink:'coffee',finish:'brows'}})]).some(s=>s.item.pos_category==='snacks'),true,'Included coffee can suggest an optional paid snack');
  const byProfessional=saleSuggestions([basic],items,[{id:'a',service_prices:{2:9}},{id:'b',service_prices:{2:12}}],'b');
  check(byProfessional.find(s=>s.kind==='upgrade').cents,400,'Use the professional assigned to the original service');
  check(saleSuggestions([basic],items.map(i=>({...i,active:false})),[],'a'),[],'Inactive catalog items never become suggestions');
  console.log(`POS suggestions: ${checks} checks passed.`);
}finally{await server.close();}
