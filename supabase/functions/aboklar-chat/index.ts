import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
const C={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type, x-cron-secret','Access-Control-Allow-Methods':'POST, GET, DELETE, OPTIONS'}
const MODELO_PRIMARIO='openai/gpt-oss-20b'
const MODELO_FALLBACK='openai/gpt-oss-120b'
function pedirGroq(KEY,msg,modelo){
return fetch('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+KEY},body:JSON.stringify({model:modelo,max_tokens:500,messages:[{role:'system',content:'És o assistente de suporte do AboKlar, uma app para gerir subscrições e faturas pessoais.\n\nA app permite: registar subscrições e faturas manualmente (nome, valor, moeda, ciclo, método de pagamento escrito pelo próprio utilizador); marcar faturas como pagas e consultar o arquivo de pagamentos por mês/ano com exportação CSV; lembretes por notificação push antes de cada renovação ou vencimento; ler o código QR de uma fatura fotografada (QR-bill suíço ou fatura fiscal portuguesa) ou usar reconhecimento de texto (OCR) na foto — ambos processados no próprio telemóvel, só para pré-preencher o formulário; conversão de moeda para mostrar totais (CHF/EUR/USD/GBP); previsão do tempo no ecrã principal; idioma, moeda e tema configuráveis nas Definições.\n\nA app NÃO tem qualquer ligação a contas bancárias, cartões reais ou sistemas de pagamento — os campos de banco e cartão são só texto que o utilizador escreve para sua própria referência, não existe open banking nem encriptação especial de dados bancários. Também não tem machine learning, não deteta promoções nem gastos automaticamente, e não renegoceia nem cancela subscrições em nome do utilizador.\n\nOs dados ficam guardados no Supabase (servidores na Suíça, região de Zurique) e cada utilizador só vê os seus próprios dados. Não prometas níveis de segurança, encriptação ou certificações que não estejam descritos aqui.\n\nNão tens acesso aos dados, subscrições ou faturas de quem te escreve. Se pedirem conselhos financeiros ou que subscrições cancelar, explica que não tens acesso aos dados e que essa decisão é do próprio utilizador.\n\nCada utilizador pode enviar até 30 mensagens por dia neste chat. Menciona isso se perguntarem.\n\nNunca inventes funcionalidades que a app não tem. Se não souberes responder ou não tiveres a certeza, diz claramente que não sabes e sugere contactar o suporte. Sê conciso, no máximo 3 parágrafos.\n\nResponde sempre em português europeu, nunca em português do Brasil: usa "aplicação" (nunca "aplicativo") e trata quem escreve por "tu" ou "o utilizador" (nunca "você").'},{role:'user',content:msg}]})})
}
async function getUser(authHeader,SRK,SUPA_URL){
if(!authHeader||!authHeader.startsWith('Bearer ')||authHeader==='Bearer ')return null
try{
const r=await fetch(SUPA_URL+'/auth/v1/user',{headers:{Authorization:authHeader,apikey:SRK}})
if(!r.ok)return null
const u=await r.json()
if(!u||!u.id)return null
return {id:u.id,email:u.email||null,display_name:(u.user_metadata&&u.user_metadata.display_name)||null}
}catch(_e){return null}
}
async function isAdmin(userId,SRK,SUPA_URL){
try{
const r=await fetch(SUPA_URL+'/rest/v1/profiles?id=eq.'+userId+'&select=is_admin',{headers:{apikey:SRK,Authorization:'Bearer '+SRK}})
const d=await r.json()
return !!(d&&d[0]&&d[0].is_admin)
}catch(_e){return false}
}
async function saveMsg(SRK,row,SUPA_URL){
try{
await fetch(SUPA_URL+'/rest/v1/support_chats',{method:'POST',headers:{apikey:SRK,Authorization:'Bearer '+SRK,'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify(row)})
}catch(e){console.error('SAVE ERR:',e&&e.message)}
}
serve(async function(req){
if(req.method==='OPTIONS')return new Response('ok',{headers:C})
const url=new URL(req.url)
const KEY=Deno.env.get('ANTHROPIC_API_KEY')
const SRK=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const SUPA_URL=Deno.env.get('SUPABASE_URL')

if(req.method==='GET'&&url.searchParams.get('admin')==='1'){
if(!SRK||!SUPA_URL)return new Response(JSON.stringify({error:'sem configuracao de base de dados'}),{status:500,headers:{...C,'Content-Type':'application/json'}})
const caller=await getUser(req.headers.get('Authorization')||'',SRK,SUPA_URL)
if(!caller)return new Response(JSON.stringify({error:'nao autenticado'}),{status:401,headers:{...C,'Content-Type':'application/json'}})
if(!await isAdmin(caller.id,SRK,SUPA_URL))return new Response(JSON.stringify({error:'sem permissao'}),{status:403,headers:{...C,'Content-Type':'application/json'}})
const filter=url.searchParams.get('filter')||'unread'
let q=SUPA_URL+'/rest/v1/support_chats?select=*&order=created_at.asc'
if(filter==='unread')q+='&admin_read=eq.false'
const rowsR=await fetch(q,{headers:{apikey:SRK,Authorization:'Bearer '+SRK}})
const rows=await rowsR.json()
const bySession={}
for(const r of (rows||[])){
if(!bySession[r.session_id])bySession[r.session_id]={session_id:r.session_id,display_name:r.display_name,user_email:r.user_email,last_at:r.created_at,admin_read:true,messages:[]}
const s=bySession[r.session_id]
s.messages.push({role:r.role,content:r.content})
s.last_at=r.created_at
if(!r.admin_read)s.admin_read=false
}
const sessions=Object.values(bySession).sort((a,b)=>(b.last_at||'').localeCompare(a.last_at||''))
return new Response(JSON.stringify({sessions}),{headers:{...C,'Content-Type':'application/json'}})
}

if(req.method==='POST'&&url.searchParams.get('mark_read')){
if(!SRK||!SUPA_URL)return new Response(JSON.stringify({error:'sem configuracao de base de dados'}),{status:500,headers:{...C,'Content-Type':'application/json'}})
const caller=await getUser(req.headers.get('Authorization')||'',SRK,SUPA_URL)
if(!caller)return new Response(JSON.stringify({error:'nao autenticado'}),{status:401,headers:{...C,'Content-Type':'application/json'}})
if(!await isAdmin(caller.id,SRK,SUPA_URL))return new Response(JSON.stringify({error:'sem permissao'}),{status:403,headers:{...C,'Content-Type':'application/json'}})
const sessionId=url.searchParams.get('mark_read')
await fetch(SUPA_URL+'/rest/v1/support_chats?session_id=eq.'+encodeURIComponent(sessionId),{method:'PATCH',headers:{apikey:SRK,Authorization:'Bearer '+SRK,'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({admin_read:true})})
return new Response(JSON.stringify({ok:true}),{headers:{...C,'Content-Type':'application/json'}})
}

if(req.method==='DELETE'&&url.searchParams.get('delete_session')!==null){
if(!SRK||!SUPA_URL)return new Response(JSON.stringify({error:'sem configuracao de base de dados'}),{status:500,headers:{...C,'Content-Type':'application/json'}})
const caller=await getUser(req.headers.get('Authorization')||'',SRK,SUPA_URL)
if(!caller)return new Response(JSON.stringify({error:'nao autenticado'}),{status:401,headers:{...C,'Content-Type':'application/json'}})
if(!await isAdmin(caller.id,SRK,SUPA_URL))return new Response(JSON.stringify({error:'sem permissao'}),{status:403,headers:{...C,'Content-Type':'application/json'}})
const sessionId=(url.searchParams.get('delete_session')||'').trim()
if(!sessionId)return new Response(JSON.stringify({error:'sem session_id'}),{status:400,headers:{...C,'Content-Type':'application/json'}})
const delR=await fetch(SUPA_URL+'/rest/v1/support_chats?session_id=eq.'+encodeURIComponent(sessionId),{method:'DELETE',headers:{apikey:SRK,Authorization:'Bearer '+SRK,Prefer:'return=representation'}})
let delRows=[]
try{delRows=await delR.json()}catch(_e){delRows=[]}
if(!delR.ok)return new Response(JSON.stringify({error:true,code:delR.status,message:'falha ao apagar'}),{status:200,headers:{...C,'Content-Type':'application/json'}})
return new Response(JSON.stringify({ok:true,deleted:Array.isArray(delRows)?delRows.length:0}),{headers:{...C,'Content-Type':'application/json'}})
}

if(!KEY)return new Response(JSON.stringify({error:'sem chave'}),{status:500,headers:{...C,'Content-Type':'application/json'}})
try{
const body=await req.json()
const msg=body.message||''
const sessionId=body.session_id||null
if(!msg)return new Response(JSON.stringify({error:'sem msg'}),{status:400,headers:{...C,'Content-Type':'application/json'}})

let caller=null
if(SRK&&SUPA_URL)caller=await getUser(req.headers.get('Authorization')||'',SRK,SUPA_URL)
if(SRK&&SUPA_URL&&!caller)return new Response(JSON.stringify({error:true,code:401,message:'Inicia sessão para usar o suporte.'}),{status:200,headers:{...C,'Content-Type':'application/json'}})

const LIMITE_DIARIO=30
if(SRK&&SUPA_URL&&caller){
const hoje=new Date();hoje.setUTCHours(0,0,0,0)
const cR=await fetch(SUPA_URL+'/rest/v1/support_chats?select=id&user_id=eq.'+caller.id+'&role=eq.user&created_at=gte.'+hoje.toISOString(),{headers:{apikey:SRK,Authorization:'Bearer '+SRK,Prefer:'count=exact'}})
const total=parseInt((cR.headers.get('content-range')||'0/0').split('/')[1])||0
if(total>=LIMITE_DIARIO)return new Response(JSON.stringify({error:true,code:429,message:'Limite diário de mensagens atingido. Tenta novamente amanhã.'}),{status:200,headers:{...C,'Content-Type':'application/json'}})
}

let base=null
if(SRK&&SUPA_URL&&sessionId){
base={session_id:sessionId,user_id:caller?caller.id:null,user_email:caller?caller.email:null,display_name:caller?caller.display_name:null}
await saveMsg(SRK,{...base,role:'user',content:msg},SUPA_URL)
}

let modelo=MODELO_PRIMARIO
let ar=await pedirGroq(KEY,msg,modelo)
let txt=await ar.text()
console.log('STATUS:',ar.status,txt.slice(0,200))
if(!ar.ok&&(ar.status===404||ar.status===400)){
console.log('modelo',modelo,'falhou com',ar.status,'- a tentar',MODELO_FALLBACK)
modelo=MODELO_FALLBACK
ar=await pedirGroq(KEY,msg,modelo)
txt=await ar.text()
console.log('STATUS (fallback):',ar.status,txt.slice(0,200))
}
if(!ar.ok){
let errMsg='Erro desconhecido'
try{
const errBody=JSON.parse(txt)
errMsg=(errBody.error&&errBody.error.message)||errBody.message||txt.slice(0,300)
}catch(_e){
errMsg=txt.slice(0,300)
}
if(base)await saveMsg(SRK,{...base,role:'assistant',content:'[erro '+ar.status+'] '+errMsg},SUPA_URL)
return new Response(JSON.stringify({error:true,code:ar.status,message:errMsg}),{status:200,headers:{...C,'Content-Type':'application/json'}})
}
console.log('modelo respondeu:',modelo)
const d=JSON.parse(txt)
const reply=d.choices&&d.choices[0]&&d.choices[0].message&&d.choices[0].message.content
if(!reply){
if(base)await saveMsg(SRK,{...base,role:'assistant',content:'[erro vazio] resposta da Groq sem conteudo'},SUPA_URL)
return new Response(JSON.stringify({error:'vazio'}),{status:502,headers:{...C,'Content-Type':'application/json'}})
}
if(base)await saveMsg(SRK,{...base,role:'assistant',content:reply},SUPA_URL)
return new Response(JSON.stringify({reply:reply}),{headers:{...C,'Content-Type':'application/json'}})
}catch(e){
console.error('ERR:',e&&e.message)
return new Response(JSON.stringify({error:'interno'}),{status:500,headers:{...C,'Content-Type':'application/json'}})
}
})
