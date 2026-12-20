// Imprime exclusivamente la venta confirmada, sin clonar la página ni sus clientes.
export function printSaleReceipt(source:HTMLElement,onError:(message:string)=>void){
  const frame=document.createElement('iframe');frame.title='Ticket NATGOLD';frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');
  Object.assign(frame.style,{position:'fixed',left:'-10000px',top:'0',width:'320px',height:'600px',border:'0'});
  let timer:number;const cleanup=()=>{window.clearTimeout(timer);frame.remove();};
  try{
    const receipt=source.cloneNode(true) as HTMLElement;
    receipt.querySelectorAll('.quick-receipt-actions,.quick-receipt-hint,.quick-success-orbit,.quick-receipt-print-error,.quick-receipt-countdown').forEach(node=>node.remove());
    const doc=document.implementation.createHTMLDocument('Ticket NATGOLD');doc.documentElement.lang='es';
    const meta=doc.createElement('meta');meta.setAttribute('charset','utf-8');doc.head.append(meta);
    const style=doc.createElement('style');style.textContent=`@page{margin:8mm}*{box-sizing:border-box}body{width:72mm;max-width:100%;margin:0;font:12px/1.5 Arial,sans-serif;color:#000;background:#fff}header{text-align:center;margin-bottom:12px}h2,h3,p{margin:6px 0}h2{font-size:15px}h3{font-size:13px}.quick-receipt-badge{font-size:10px}.quick-receipt-status svg{display:none}.quick-receipt-totals{border-block:1px dashed #555;padding:8px 0}.quick-receipt-totals>div{display:flex;justify-content:space-between;gap:8px}dd{margin:0;text-align:right}.quick-receipt-change{display:flex;justify-content:space-between;padding:8px 0;font-weight:bold}.quick-receipt-reference{font-size:10px;overflow-wrap:anywhere}.quick-receipt-print-items{list-style:none;padding:8px 0;border-bottom:1px dashed #555}.quick-receipt-print-items li{display:flex;justify-content:space-between;gap:8px}`;
    doc.head.append(style);const brand=doc.createElement('header');brand.textContent='NATGOLD BARBERSHOP';doc.body.append(brand,receipt);
    frame.addEventListener('load',()=>{try{const target=frame.contentWindow;if(!target)throw Error('Print unavailable');target.addEventListener('afterprint',cleanup,{once:true});target.focus();target.print();}
      catch{cleanup();onError('No se pudo abrir la impresión. Puedes volver a intentarlo.');}},{once:true});
    frame.srcdoc='<!doctype html>'+doc.documentElement.outerHTML;document.body.append(frame);timer=window.setTimeout(cleanup,120000);
  }catch{cleanup();onError('No se pudo preparar el ticket de esta venta.');}
}
