import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import { existsSync } from 'node:fs';

const server=await createServer({mode:'test',server:{host:'127.0.0.1',port:4192,strictPort:true}});
let browser;
try {
  await server.listen();
  browser=await chromium.launch({headless:true,executablePath:existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':undefined});
  const origin='http://127.0.0.1:4192';
  const desktop=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  await desktop.goto(origin);
  const desktopNav=desktop.getByRole('navigation',{name:'Navegación principal'});
  await expect(desktopNav.getByRole('link',{name:'Cortes',exact:true})).toBeVisible();
  await expect(desktop.locator('.site-header')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(desktop.locator('.site-bottom-nav')).toBeHidden();
  await expect(desktopNav.getByRole('link',{name:'Fidelidad',exact:true})).toHaveAttribute('href','/fidelidad');
  await expect(desktop.locator('.hero-actions').getByRole('link',{name:'Ver combos y precios'})).toHaveAttribute('href','#combos');
  await expect(desktop.locator('.hero-advice')).toHaveAttribute('href','#asesor');
  await desktop.evaluate(()=>window.scrollTo(0,600));
  await expect(desktop.locator('.site-header')).toHaveAttribute('data-scrolled','');
  await expect(desktop.locator('.site-header')).toHaveCSS('position','fixed');
  await desktopNav.getByRole('link',{name:'Cortes',exact:true}).click();
  await expect(desktop).toHaveURL(/\/servicios$/);
  await expect(desktop.locator('.site-header')).toHaveCSS('position','fixed');
  await desktop.close();
  for (const width of [320,390]) {
    const page=await browser.newPage({viewport:{width,height:844},reducedMotion:'reduce'});
    await page.goto(origin);
    await expect(page.getByRole('button',{name:'Abrir menú'})).toBeHidden();
    await expect(page.locator('.site-desktop-nav')).toBeHidden();
    await expect(page.locator('.site-phone-actions').getByRole('link',{name:'Mi tarjeta'})).toHaveAttribute('href','/fidelidad');
    const bottom=page.getByRole('navigation',{name:'Navegación inferior'});
    await expect(bottom).toBeVisible();
    await expect(bottom).toHaveCSS('position','fixed');
    await expect(bottom.getByRole('link',{name:'Inicio',exact:true})).toHaveAttribute('aria-current','page');
    await bottom.getByRole('link',{name:'Mi estilo',exact:true}).click();
    await expect(page).toHaveURL(/#estilos$/);
    await expect(bottom.getByRole('link',{name:'Mi estilo',exact:true})).toHaveAttribute('aria-current','location');
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await bottom.getByRole('link',{name:'Cortes',exact:true}).click();
    await expect(page).toHaveURL(/\/servicios$/);
    await expect(page.getByRole('navigation',{name:'Navegación inferior'}).getByRole('link',{name:'Cortes',exact:true})).toHaveAttribute('aria-current','page');
    await page.close();
  }
  for (const width of [820]) {
    const page=await browser.newPage({viewport:{width,height:844},reducedMotion:'reduce'});
    await page.goto(origin);
    const toggle=page.getByRole('button',{name:'Abrir menú'});
    await expect(toggle).toBeVisible();
    await expect(page.locator('.site-desktop-nav')).toBeHidden();
    await toggle.click();
    const menu=page.getByRole('navigation',{name:'Navegación móvil'});
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(toggle).toBeFocused();
    await toggle.click();
    await menu.getByRole('link',{name:'Mi estilo',exact:true}).click();
    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(/#estilos$/);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await page.close();
  }
  console.log('Navegación pública y responsive: comprobaciones completadas.');
} finally {
  await browser?.close();
  await server.close();
}
