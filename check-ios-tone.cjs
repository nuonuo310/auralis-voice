const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {buildWidgetHtml}=require('./src/mcp');
const {makePcmWav}=require('./test-support/wav');
const {validatePcmWav}=require('./src/wav');
const html=buildWidgetHtml(fs.readFileSync('./public/player/cat-ear-player.js','utf8'));
const bridge=html.slice(html.indexOf('const player = document.querySelector'),html.lastIndexOf('</script>'));
function fixture(){
 const listeners={}, clicks={},sent=[],events=[];
 const control={style:{},addEventListener:(n,f)=>clicks[n]=f};
 const status={},subtitle={},time={};
 const player={shadowRoot:{querySelector:s=>s==='.control'?control:time},previewState:s=>events.push(s)};
 const parent={postMessage:m=>sent.push(m)};
 class AudioContext {
  constructor(){this.state='suspended';events.push('context')}
  async resume(){this.state='running';events.push('resume')}
  async decodeAudioData(b){events.push('decode');return {duration:(b.byteLength-44)/32000}}
  createBufferSource(){return {connect(){},start(){events.push('start')},stop(){},disconnect(){}}}
  async close(){events.push('close')}
 }
 const window={parent,AudioContext,addEventListener:(n,f)=>listeners[n]=f};
 const context=vm.createContext({window,document:{querySelector:s=>({'#auralis-player':player,'#auralis-status':status,'#auralis-subtitle':subtitle}[s])},Uint8Array,Map,atob,btoa,setTimeout:()=>1,clearTimeout(){}});
 vm.runInContext(bridge,context);
 return {context,control,status,events,sent,deliver:r=>listeners.message({source:parent,data:{jsonrpc:'2.0',method:'ui/notifications/tool-result',params:r}})};
}
const valid=require('./src/ios-tone').makeIosToneResult();
const record=valid._meta.auralisPrivateAudio.record;
const wav=Buffer.from(record.audioBase64,'base64');
// generated=true is only the existing widget's schema fixture; no provider is loaded or invoked.

(async()=>{
 assert.equal(validatePcmWav(wav).durationSeconds,0.8);
 const a=fixture();assert.equal(a.control.disabled,true);a.deliver(valid);assert.equal(a.control.disabled,false);assert.ok(!a.events.includes('start'));
 await vm.runInContext('startPlayback()',a.context);assert.deepEqual(a.events.slice(-5),['context','resume','decode','start','playing']);
 const b=fixture();b.deliver({structuredContent:{status:'audio_ready'}});assert.equal(b.control.disabled,true);assert.match(b.status.textContent,/没有安全送达/);
 const c=fixture();c.deliver({...valid,_meta:{auralisPrivateAudio:{record:{...record,durationSeconds:2}}}});assert.equal(c.control.disabled,true);
 const d=fixture();d.deliver({...valid,_meta:{auralisPrivateAudio:{record:{...record,audioUrl:'https://example.invalid/a.wav'}}}});assert.equal(d.control.disabled,true);
 for(const f of [a,b,c,d])assert.deepEqual(f.sent.map(x=>x.method),['ui/initialize']);
 console.log(JSON.stringify({checks:6,passed:6,realProviderCalls:0,externalRequests:0,coverage:['PCM WAV validation','private metadata enables manual control, no autoplay','simulated click resume/decode/start order','missing metadata fails closed','duration mismatch rejected','URL substitution rejected; no generation/retry RPC'],limitations:'Fake DOM and AudioContext; not an iOS/WebKit or live MCP transport test'}));
})().catch(e=>{console.error(e);process.exitCode=1});
