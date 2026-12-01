'use strict';
const {app,BrowserWindow,Menu,ipcMain,shell,nativeTheme}=require('electron');
const path=require('path'),fs=require('fs');
const {execFileSync}=require('child_process');
const {loadLangs}=require('./mo');
const {parseArgs,cleanFontName,helpText,readLanguage}=require('./cli');
const {createLogger}=require('./logger');
const {loadTargets}=require('./loader');

function underWine(){
 if(process.platform!=='win32')return false;
 const e=process.env;
 if(e.WINEPREFIX||e.WINELOADER||e.WINEDLLPATH||e.STEAM_COMPAT_DATA_PATH||e.PROTON_VERSION)return true;
 try{execFileSync('reg',['query','HKCU\\Software\\Wine'],{stdio:'ignore',timeout:3000,windowsHide:true});return true;}catch(_){return false;}
}
const wine=underWine();
app.disableHardwareAcceleration();
if(wine){app.commandLine.appendSwitch('no-sandbox');app.commandLine.appendSwitch('disable-gpu');}
if(process.platform==='linux'){
 // The sandbox is decided before Chromium starts: by the launcher written by tools/after-pack.js (MWT_SANDBOX=1 when it
 // can work) or by zypak in the Flatpak builds. Only an unwrapped start ("npm start") turns it off here.
 if(!process.env.ZYPAK_BIN&&process.env.MWT_SANDBOX!=='1'&&process.env.MWT_SANDBOX!=='0')app.commandLine.appendSwitch('no-sandbox');
 // The game needs no GPU. Run without the SwiftShader/Vulkan GPU process (it crashes on some systems/VMs/live sessions)
 // and without /dev/shm for shared memory (unusable on some systems).
 app.commandLine.appendSwitch('disable-gpu');
 app.commandLine.appendSwitch('disable-software-rasterizer');
 app.commandLine.appendSwitch('disable-dev-shm-usage');
}

const version=require('../package.json').version;
function argsFromProcess(){return process.argv.slice(app.isPackaged?1:2);}
let parsed=parseArgs(argsFromProcess());
if(parsed.opts.help){fs.writeSync(1,helpText(version));process.exit(0);}
if(parsed.opts.version){fs.writeSync(1,'MonoWordTest '+version+'\n');process.exit(0);}
if(parsed.errors.length){fs.writeSync(2,parsed.errors.map(x=>'monowordtest: '+x).join('\n')+'\nTry --help for usage.\n');process.exit(2);}
// Web server mode: no window. (The Linux builds run desktop/serve.js with ELECTRON_RUN_AS_NODE=1 before Electron starts,
// so it also works without a graphical session; this path is for Windows, macOS and "npm start -- --serve".)
const serveMode=parsed.opts.serve;
if(serveMode){
 if(app.dock)app.dock.hide();
 require('./serve').start(argsFromProcess(),{exit:code=>app.exit(code)}).catch(e=>{try{fs.writeSync(2,'monowordtest: '+e.message+'\n');}catch(_){}app.exit(e.exitCode||1);});
}
function installNoImage(){   // session.defaultSession exists only after the app is ready
 if(!parsed.opts.noimage)return;
 require('electron').session.defaultSession.webRequest.onBeforeRequest({urls:['*://*/*','file://*/*']},(details,callback)=>{callback({cancel:details.resourceType==='image'});});
}
const t0=Date.now();
const lock=serveMode?false:app.requestSingleInstanceLock();   // a server may run next to the windowed game
if(!lock&&!serveMode){app.quit();}
const log=createLogger({file:parsed.opts.log,tty:!!process.stderr.isTTY});
let nativeLangs=null,language={code:parsed.opts.lang,text:null},openedFiles=[],mainWindow=null;
try{const dir=process.env.MWT_LOCALE_DIR||(process.env.FLATPAK_ID?'/app/share/locale':path.join(app.getAppPath(),'build','locale'));if(dir)nativeLangs=loadLangs(dir);}catch(e){log.warn('locale load failed:',e.message);}
try{language=readLanguage(parsed.opts.lang);}catch(e){log.warn('--lang:',e.message);language={code:null,text:null};}
ipcMain.on('mwt-langs',event=>{event.returnValue=nativeLangs;});
ipcMain.on('mwt-cli-options',event=>{event.returnValue={noimage:parsed.opts.noimage,nosound:parsed.opts.nosound,nokeyboard:parsed.opts.nokeyboard,nomouse:parsed.opts.nomouse,font:cleanFontName(parsed.opts.font),lang:language.code,langText:language.text,initialOpen:parsed.opts.open.length>0};});
ipcMain.handle('mwt-open-files',()=>{
 const out=openedFiles;openedFiles=[];
 return out.map(f=>({name:f.name,rel:f.rel,data:Uint8Array.from(f.data)}));
});
async function collectTargets(targets){
 if(!targets||!targets.length)return;
 const result=await loadTargets(targets,{noimage:parsed.opts.noimage});
 openedFiles=openedFiles.concat(result.files);
 for(const p of result.problems)log.warn('--open:',p);
 log.info('loaded',result.files.length,'file(s) for the page');
 if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('mwt-files-ready');
}
function isWeb(url){return /^https?:\/\//i.test(url);}
function createWindow(){
 const win=new BrowserWindow({
  width:960,height:680,minWidth:360,minHeight:480,show:false,autoHideMenuBar:true,title:'MonoWordTest',backgroundColor:nativeTheme.shouldUseDarkColors?'#1f1e1d':'#f4f3ee',
  icon:path.join(__dirname,'..','build','icon.png'),
  webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,devTools:false,preload:path.join(__dirname,'preload.js')}
 });
 mainWindow=win;
 win.once('ready-to-show',()=>{log.info('first paint after',Date.now()-t0,'ms');win.show();});
 // never leave an invisible window if 'ready-to-show' does not arrive (the window is already painted in the theme colour, not white)
 setTimeout(()=>{if(!win.isDestroyed()&&!win.isVisible())win.show();},15000);
 win.loadFile(path.join(__dirname,'..','index.html'));
 win.webContents.setWindowOpenHandler(({url})=>{
  if(isWeb(url))shell.openExternal(url);else log.warn('blocked window.open to',url);
  return {action:'deny'};
 });
 win.webContents.on('will-navigate',(event,url)=>{
  if(isWeb(url)){event.preventDefault();shell.openExternal(url);return;}
  if(url!==win.webContents.getURL()){event.preventDefault();log.warn('blocked navigation to',url);}
 });
 win.webContents.on('will-attach-webview',event=>event.preventDefault());
 win.webContents.on('before-input-event',(event,input)=>{
  const key=String(input.key||'').toLowerCase();
  const devtools=(input.control||input.meta)&&(input.shift)&&['i','j','c'].includes(key)||key==='f12';
  if(devtools){event.preventDefault();log.debug('blocked developer-tools shortcut');return;}
  const reload=(key==='f5'||((input.control||input.meta)&&key==='r'))&&input.type==='keyDown';
  if(reload){
   event.preventDefault();
   const now=Date.now();
   if(input.isAutoRepeat||now-(win.__mwtLastReload||0)<700){log.debug('ignored repeated reload key');return;}
   win.__mwtLastReload=now;log.info('reload');win.webContents.reload();
  }
 });
 win.webContents.on('console-message',(_e,...args)=>{
  const d=args[0];
  const level=(d&&typeof d==='object')?d.level:args[0];
  const message=(d&&typeof d==='object')?d.message:args[1];
  const line=(d&&typeof d==='object')?d.lineNumber:args[2];
  const source=(d&&typeof d==='object')?d.sourceId:args[3];
  if(level>=2)log.warn('page:',message,'('+source+':'+line+')');
  else if(level===1)log.debug('page:',message);
 });
 win.webContents.on('render-process-gone',(_e,details)=>{
  log.error('renderer process gone:',details.reason,details.exitCode);
  if(details.reason!=='clean-exit'&&!win.__mwtCrashReload&&!win.isDestroyed()){win.__mwtCrashReload=true;win.webContents.reload();}
 });
 win.webContents.on('unresponsive',()=>log.warn('window is not responding'));
 win.on('closed',()=>{if(mainWindow===win)mainWindow=null;});
 win.webContents.on('context-menu',(_event,params)=>{
  const items=[];
  if(params.isEditable)items.push({role:'cut'},{role:'copy'},{role:'paste'},{type:'separator'},{role:'selectAll'});
  else if(params.selectionText)items.push({role:'copy'});
  if(items.length)Menu.buildFromTemplate(items).popup({window:win});
 });
}
if(lock){
 app.on('second-instance',async(_event,argv)=>{
  const extra=parseArgs(argv.slice(app.isPackaged?1:2));
  if(extra.errors.length){log.warn('second launch:',extra.errors.join('; '));return;}
  await collectTargets(extra.opts.open);
  if(mainWindow){if(mainWindow.isMinimized())mainWindow.restore();mainWindow.focus();}
 });
 app.whenReady().then(async()=>{
  // Do not expose a DevTools menu or accelerator in release builds.
  Menu.setApplicationMenu(null);
  installNoImage();
  log.info('app ready after',Date.now()-t0,'ms');
  if(parsed.opts.open.length)await collectTargets(parsed.opts.open);
  createWindow();
  app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)createWindow();});
 });
}
app.on('window-all-closed',()=>app.quit());
let closing=false;
// Ctrl+C in a terminal delivers SIGINT to the foreground process group. Route it through
// Electron's normal quit path so the window and diagnostic log are closed cleanly.
process.on('SIGINT',()=>{if(!closing)app.quit();});
process.on('SIGTERM',()=>{if(!closing)app.quit();});
app.on('before-quit',event=>{
 if(closing)return;
 event.preventDefault();closing=true;
 log.info('application exit');
 log.close().then(()=>app.exit(0));
});
