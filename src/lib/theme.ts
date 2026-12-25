/**
 * Tema chiaro / scuro / sistema senza provider (come in DBP).
 * La scelta sta in localStorage; THEME_SCRIPT gira in <head> prima del paint,
 * imposta la classe `dark`/`light` su <html> e segue il sistema se la scelta e' "system".
 */
export const THEME_KEY = 'theme';
export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_EVENT = 'rfid-theme-change';

export const THEME_SCRIPT = `(function(){try{
var k=${JSON.stringify(THEME_KEY)},m=window.matchMedia("(prefers-color-scheme: dark)");
function apply(){var t=localStorage.getItem(k)||"system";var d=t==="dark"||(t!=="light"&&m.matches);
var e=document.documentElement;e.classList.toggle("dark",d);e.classList.toggle("light",!d);e.style.colorScheme=d?"dark":"light";}
apply();m.addEventListener("change",apply);window.addEventListener(${JSON.stringify(THEME_EVENT)},apply);
window.addEventListener("storage",function(ev){if(ev.key===k)apply();});
}catch(e){}})();`;
