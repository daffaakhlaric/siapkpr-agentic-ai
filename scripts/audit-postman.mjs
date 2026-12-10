import fs from 'node:fs';
import crypto from 'node:crypto';
const input=process.argv[2];
const raw=fs.readFileSync(input,'utf8');let inside=false,escaped=false,fixed='',repairs=[];
for(let i=0;i<raw.length;i++){const c=raw[i];if(inside&&c.charCodeAt(0)<32){fixed+='\\u'+c.charCodeAt(0).toString(16).padStart(4,'0');repairs.push({offset:i,line:raw.slice(0,i).split('\n').length,code:c.charCodeAt(0)});escaped=false;continue}fixed+=c;if(escaped){escaped=false;continue}if(inside&&c==='\\'){escaped=true;continue}if(c==='"')inside=!inside}
const collection=JSON.parse(fixed);const endpoints=[];function walk(items){for(const i of items||[]){if(i.request)endpoints.push({name:i.name,method:i.request.method,url:typeof i.request.url==='string'?i.request.url:i.request.url.raw,description:i.request.description||'',body:i.request.body||null,tests:(i.event||[]).filter(e=>e.listen==='test').flatMap(e=>e.script.exec),responses:i.response||[]});walk(i.item)}}walk(collection.item);
fs.mkdirSync('references/private',{recursive:true});fs.mkdirSync('docs',{recursive:true});fs.writeFileSync('references/private/SkorPintar_API.repaired.json',fixed);
fs.writeFileSync('references/private/api-contract.json',JSON.stringify(endpoints,null,2));
const audit={original_sha256:crypto.createHash('sha256').update(raw).digest('hex'),repairs,endpoint_count:endpoints.length,source_unchanged:true};fs.writeFileSync('docs/postman-audit.json',JSON.stringify(audit,null,2));
console.log(JSON.stringify(audit));console.log(endpoints.map(e=>`${e.method} ${e.url} | ${e.name}`).join('\n'));
