// The pages the phone sees (docs/UX.md §3.1): one self-contained mobile page (inline CSS and JS, no external
// resources), Russian, dark, large inputs. Everything echoed into HTML goes through esc().

export function esc(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** a JS string literal that cannot close the <script> element */
function jsString(s: string): string {
  return JSON.stringify(s)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

const CSS = `
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:#000;color:#f2f2f5;font:18px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
main{max-width:30rem;margin:0 auto;padding:28px 20px 40px}
.mark{width:56px;height:56px;margin-bottom:8px}
h1{font-size:28px;line-height:1.2;margin:0 0 8px}
p{margin:0 0 20px;color:#a8a8b3}
label{display:block;color:#a8a8b3;font-size:16px;margin:0 0 6px}
input{width:100%;height:56px;padding:0 16px;margin:0 0 18px;background:#1c1c22;color:#f2f2f5;border:2px solid #3a3a44;border-radius:12px;font:inherit;font-size:18px}
input:focus{outline:none;border-color:#ff6b3d}
.pw{position:relative}
.pw input{padding-right:104px}
.eye{position:absolute;right:6px;top:6px;height:44px;padding:0 14px;background:transparent;color:#ff6b3d;border:0;border-radius:8px;font:inherit;font-size:16px}
.go{width:100%;height:60px;background:#ff6b3d;color:#1a0a04;border:0;border-radius:14px;font:inherit;font-size:19px;font-weight:600}
.go:active{opacity:.85}
.err{color:#ff6b6b;min-height:1.5em;margin:0 0 14px}
.state{text-align:center;padding:40px 0}
.state .big{font-size:22px;color:#f2f2f5;margin:18px 0 0}
.spin{width:44px;height:44px;margin:0 auto;border:4px solid #3a3a44;border-top-color:#ff6b3d;border-radius:50%;animation:r 1s linear infinite}
.tick{font-size:56px;color:#5ad17a;line-height:1}
@keyframes r{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.spin{animation:none}}
[hidden]{display:none!important}
`;

const MARK =
  '<svg class="mark" viewBox="0 0 512 512" aria-hidden="true"><circle cx="256" cy="256" r="150" fill="none" stroke="#FF6B3D" stroke-width="40" stroke-linecap="round" stroke-dasharray="750 193" transform="rotate(-20 256 256)"/><path d="M214 184v144l128-72z" fill="#F2F2F5" stroke="#F2F2F5" stroke-width="20" stroke-linejoin="round"/></svg>';

function shell(title: string, body: string, script?: string): string {
  return (
    '<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="dark"><meta name="robots" content="noindex,nofollow">' +
    "<title>" +
    esc(title) +
    "</title><style>" +
    CSS +
    "</style></head><body><main>" +
    MARK +
    body +
    "</main>" +
    (script ? "<script>" + script + "</script>" : "") +
    "</body></html>"
  );
}

export function expiredPage(): string {
  return shell(
    "Код устарел",
    "<h1>Код устарел</h1><p>Откройте QR-код на телевизоре заново и отсканируйте его ещё раз.</p>",
  );
}

const SCRIPT = `
(function(){
  var code=__CODE__, mode=__MODE__;
  var form=document.getElementById("f"), box=document.getElementById("s");
  var msg=document.getElementById("msg"), spin=document.getElementById("spin"), mark=document.getElementById("mark");
  var err=document.getElementById("err"), pw=document.getElementById("pw"), eye=document.getElementById("eye");
  eye.onclick=function(){var show=pw.type==="password";pw.type=show?"text":"password";eye.textContent=show?"Скрыть":"Показать";};
  function view(kind,text){
    form.hidden=(kind!=="form");
    box.hidden=(kind==="form");
    spin.hidden=(kind!=="wait");
    mark.hidden=(kind!=="ok");
    msg.textContent=text||"";
  }
  function again(next,text){
    code=next||code;
    form.action="/p/"+code;
    pw.value="";
    pw.type="password";eye.textContent="Показать";
    err.textContent=text;
    view("form");
  }
  function poll(){
    var x=new XMLHttpRequest();
    x.open("GET","/p/"+code+"/status");
    x.onload=function(){
      var s;try{s=JSON.parse(x.responseText);}catch(e){return later();}
      if(s.state==="ok"){view("ok","Готово! Можно смотреть на телевизоре");}
      else if(s.state==="failed"){again(s.retry,s.message||"Неверный логин или пароль — попробуйте ещё раз");}
      else if(s.state==="expired"){view("gone","Код устарел, откройте QR на телевизоре заново");}
      else{view("wait","Телевизор входит…");later();}
    };
    x.onerror=later;
    x.send();
  }
  function later(){setTimeout(poll,1500);}
  if(mode==="status"){view("wait","Телевизор входит…");poll();}
})();
`;

/** the phone page: `form` (enter the credentials) or `status` (waiting for the TV's verdict) */
export function phonePage(code: string, mode: "form" | "status", error?: string): string {
  const body =
    "<h1>Вход на телевизоре</h1><p>Введите логин и пароль jut.su. Они передаются только вашему телевизору по домашней сети.</p>" +
    '<form id="f" method="post" action="/p/' +
    esc(code) +
    '" autocomplete="on"' +
    (mode === "status" ? " hidden" : "") +
    ">" +
    '<label for="login">Логин</label>' +
    '<input id="login" name="login" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" required>' +
    '<label for="pw">Пароль</label>' +
    '<div class="pw"><input id="pw" name="password" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" required>' +
    '<button type="button" id="eye" class="eye">Показать</button></div>' +
    '<p class="err" id="err" role="alert">' +
    esc(error || "") +
    "</p>" +
    '<button type="submit" class="go">Войти на телевизоре</button></form>' +
    '<section id="s" class="state"' +
    (mode === "status" ? "" : " hidden") +
    '><div id="mark" class="tick" hidden>&#10003;</div><div id="spin" class="spin"></div><p id="msg" class="big"></p></section>';
  const script = SCRIPT.replace("__CODE__", jsString(code)).replace("__MODE__", jsString(mode));
  return shell("Вход в jut.su на телевизоре", body, script);
}
