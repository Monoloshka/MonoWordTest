'use strict';
const fs = require('fs');
const VALUE_OPTS = { '--log':'log', '--lang':'lang', '--font':'font', '--open':'open', '--port':'port', '--host':'host', '--interface':'iface', '--allow-host':'allowHost' };
const FLAG_OPTS = { '--help':'help', '-h':'help', '--version':'version', '-V':'version', '--serve':'serve',
  '--noimage':'noimage', '--nosound':'nosound', '--nokeyboard':'nokeyboard', '--nomouse':'nomouse' };
// address family choice of the web server (only one may be given)
const IP_MODES = { '-4':'ipv4-only', '--ipv4-only':'ipv4-only', '-6':'ipv6-only', '--ipv6-only':'ipv6-only',
  '--prefer-ipv4':'prefer-ipv4', '--prefer-ipv6':'prefer-ipv6' };
const REPEATABLE = { '--open':1, '--host':1, '--interface':1, '--allow-host':1 };
function parseArgs(argv) {
  const opts={open:[],log:null,lang:null,font:null,help:false,version:false,noimage:false,nosound:false,nokeyboard:false,nomouse:false,
    serve:false,port:null,host:[],iface:[],allowHost:[],ip:null,unknown:[]};
  const errors=[]; let rest=false;
  for(let i=0;i<argv.length;i++){
    const a=String(argv[i]);
    if(rest){opts.open.push(a);continue;}
    if(a==='--'){rest=true;continue;}
    if(/^%[uUfFdDnNickvm]$/.test(a))continue;   // unexpanded .desktop placeholder (e.g. when a menu launcher command is typed into a terminal)
    if(a.length>1&&a[0]==='-'){
      const eq=a.indexOf('='), name=(a.startsWith('--')&&eq>0)?a.slice(0,eq):a;
      const inline=(a.startsWith('--')&&eq>0)?a.slice(eq+1):null;
      if(VALUE_OPTS[name]){
        let val=inline;
        if(val===null){if(i+1<argv.length&&!String(argv[i+1]).startsWith('--')) val=String(argv[++i]); else {errors.push('option '+name+' needs a value');continue;}}
        if(val===''){errors.push('option '+name+' needs a value');continue;}
        if(REPEATABLE[name])opts[VALUE_OPTS[name]].push(val);else opts[VALUE_OPTS[name]]=val;
      }else if(FLAG_OPTS[name]){
        if(inline!==null)errors.push('option '+name+' takes no value');else opts[FLAG_OPTS[name]]=true;
      }else if(IP_MODES[name]){
        if(inline!==null)errors.push('option '+name+' takes no value');
        else if(opts.ip&&opts.ip!==IP_MODES[name])errors.push('use only one of -4/--ipv4-only, -6/--ipv6-only, --prefer-ipv4, --prefer-ipv6');
        else opts.ip=IP_MODES[name];
      }else opts.unknown.push(a);
      continue;
    }
    opts.open.push(a);
  }
  if(opts.port!==null){
    if(!/^\d{1,5}$/.test(opts.port)||Number(opts.port)>65535)errors.push('--port must be a number from 0 to 65535 (0 = any free port)');
    else opts.port=Number(opts.port);
  }
  if(!opts.serve&&(opts.port!==null||opts.host.length||opts.iface.length||opts.allowHost.length||opts.ip))
    errors.push('--port, --host, --interface, --allow-host, -4, -6, --prefer-ipv4 and --prefer-ipv6 only work together with --serve');
  return {opts,errors};
}
function cleanFontName(name){const s=String(name||'').replace(/["'\\;{}<>\u0000-\u001f]/g,'').trim();return s.length&&s.length<=80?s:'';}
function helpText(version){return `MonoWordTest ${version} - translation guessing game

Usage: monowordtest [OPTIONS] [FILE|FOLDER|URL]...

Options:
  -h, --help            show this help and exit
  -V, --version         show the version and exit
      --open PATH|URL   import a dictionary (.csv .txt .xlsx .xls .ods), related pictures, or a folder;
                        http(s) URLs are downloaded. Repeatable; plain file/folder/URL arguments also work.
      --lang CODE|FILE  select an available language (ru, de, ja ...) or load a language .json for this run
      --log FILE        append diagnostic logs to FILE; also show logs in the terminal
      --font NAME       use an installed font, e.g. --font impact
      --noimage         disable dictionary pictures, ad images and About icons
      --nosound         disable sounds
      --nokeyboard      ignore keyboard input inside the page; system shortcuts and function keys remain
      --nomouse         ignore mouse input inside the page; window controls remain available
  --                    treat all following arguments as file/folder/URL names

Web server (HTTP; no window, works without a graphical session):
      --serve           serve the game to web browsers instead of opening a window
      --port N          TCP port (default 8080; 0 = any free port, printed at start)
      --host ADDR|NAME  listen only on this IP address or host name (repeatable); default: all addresses
      --interface NAME  listen on the addresses of this network interface, e.g. eth0, wlan0, lo (repeatable)
  -4, --ipv4-only       IPv4 only
  -6, --ipv6-only       IPv6 only
      --prefer-ipv4     IPv4 must work, IPv6 is added when available; IPv4 addresses are listed first
      --prefer-ipv6     IPv6 must work, IPv4 is added when available; IPv6 addresses are listed first
                        (default: both, whichever is available)
      --allow-host NAME accept requests for this host name too (repeatable; "*" = any name). By default only
                        IP addresses, localhost, this computer's name (also NAME.local) and the --host names
                        are accepted, which stops DNS rebinding. Needed behind a reverse proxy with its own name.
  With --serve, --open/--lang/--font/--noimage/--nosound/--nokeyboard/--nomouse apply to every visitor:
  the dictionaries given with --open are loaded into each visitor's game. kill -HUP <pid> reloads them.
  Stop the server with Ctrl+C (or SIGTERM). Requests are logged with --log FILE.

Examples:
  monowordtest --open ~/vocab --lang ru --nosound
  monowordtest --open ~/vocab/words.txt --open https://example.com/more.txt
  monowordtest --log ~/monowordtest.log --font impact
  monowordtest --lang ~/lang/ru.json
  monowordtest --serve --port 8080
  monowordtest --serve --port 80 --interface eth0 --prefer-ipv6 --open ~/vocab
  monowordtest --serve --host 127.0.0.1 --port 0

Flatpak:
  flatpak run io.github.Monoloshka.MonoWordTest [OPTIONS]
  Flatpak can only read files explicitly granted to its sandbox:
  flatpak run --filesystem=/home/you/vocab:ro io.github.Monoloshka.MonoWordTest --open /home/you/vocab
`;}
function readLanguage(value){
  if(!value) return {code:null,text:null};
  try{
    const st=fs.statSync(value);
    if(st.isFile()){
      if(st.size>2*1024*1024) throw new Error('language file exceeds 2 MB');
      return {code:null,text:fs.readFileSync(value,'utf8').replace(/^\uFEFF/,'')};
    }
  }catch(e){if(e.code!=='ENOENT'&&e.code!=='ENOTDIR')throw e;}
  return {code:value,text:null};
}
module.exports={parseArgs,cleanFontName,helpText,readLanguage};
