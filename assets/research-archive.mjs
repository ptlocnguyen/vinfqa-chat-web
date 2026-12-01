import {MODEL_REGISTRY} from './model-registry.mjs';
import {safeProvenance} from './conversation-export.mjs';

const HEX=/^[a-f0-9]{64}$/;
const clean=(value,max=1000)=>String(value??'').replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,'[REDACTED]')
  .replace(/\b(?:hf_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9_-]{20,})\b/g,'[REDACTED]').slice(0,max);

export function parseResearchArchive(raw){
  if(typeof raw!=='string'||raw.length>512_000)throw Error('Tệp JSON vượt quá 512 KB.');
  let input;try{input=JSON.parse(raw);}catch{throw Error('JSON không hợp lệ.');}
  if(input?.format!=='vinfqa-research-workspace-v1'||!Array.isArray(input.images)||!Array.isArray(input.trials)||
      input.images.length>4||input.trials.length>100)throw Error('Định dạng phiên Lab không được hỗ trợ.');
  const images=input.images.map((image,index)=>{
    if(image?.order!==index+1||!HEX.test(image.sha256||'')||
        image.size_bytes!==null&&(!Number.isSafeInteger(image.size_bytes)||image.size_bytes<0||image.size_bytes>8*1024*1024))
      throw Error('Manifest ảnh không hợp lệ.');
    return {order:index+1,sha256:image.sha256,size_bytes:image.size_bytes};
  });
  const ids=new Set();
  const trials=input.trials.map(trial=>{
    if(typeof trial?.id!=='string'||!/^[a-f0-9-]{1,64}$/i.test(trial.id)||ids.has(trial.id)||
        !MODEL_REGISTRY[trial.model_id]||!MODEL_REGISTRY[trial.model_id].tokenLimits.includes(trial.max_new_tokens)||
        !['NOT_RUN','RUNNING','PASS','ERROR'].includes(trial.status)||
        !['NOT_ASSESSED','CORRECT','INCORRECT','PARTIAL'].includes(trial.assessment))
      throw Error('Lượt thử trong bản nhập không hợp lệ.');
    ids.add(trial.id);
    return {id:trial.id,model_id:trial.model_id,max_new_tokens:trial.max_new_tokens,
      comparison_type:clean(trial.comparison_type,64),question:clean(trial.question),reference_answer:clean(trial.reference_answer,300),
      answer:clean(trial.answer,4000),status:trial.status,assessment:trial.assessment,
      notes:clean(trial.notes),wall_seconds:Number.isFinite(trial.wall_seconds)&&trial.wall_seconds>=0&&trial.wall_seconds<86400?trial.wall_seconds:null,
      error_code:/^[A-Z0-9_]{2,64}$/.test(trial.error_code||'')?trial.error_code:null,
      http_status:Number.isInteger(trial.http_status)&&trial.http_status>=100&&trial.http_status<=599?trial.http_status:null,
      request_id:clean(trial.request_id,160),started_at:clean(trial.started_at,40),completed_at:clean(trial.completed_at,40),
      provenance:safeProvenance(trial.provenance),
      output_tokens:Number.isSafeInteger(trial.provenance?.output_tokens)&&trial.provenance.output_tokens>=0?trial.provenance.output_tokens:null};
  });
  return {format:'vinfqa-lab-archive-v1',imported_at:new Date().toISOString(),source_exported_at:clean(input.exported_at,40),
    images,trials,trust:'CLIENT_EDITABLE_NOT_BENCHMARK'};
}

export function summarizeResearchArchive(archive){
  const trials=archive.trials||[];
  const completed=trials.filter(trial=>trial.status==='PASS');
  const assessed=completed.filter(trial=>trial.assessment!=='NOT_ASSESSED');
  const latencies=completed.map(trial=>trial.wall_seconds).filter(Number.isFinite).sort((a,b)=>a-b);
  const median=latencies.length?(latencies[Math.floor((latencies.length-1)/2)]+latencies[Math.floor(latencies.length/2)])/2:null;
  return {total:trials.length,completed:completed.length,errors:trials.filter(trial=>trial.status==='ERROR').length,
    assessed:assessed.length,correct:assessed.filter(trial=>trial.assessment==='CORRECT').length,
    incorrect:assessed.filter(trial=>trial.assessment==='INCORRECT').length,
    partial:assessed.filter(trial=>trial.assessment==='PARTIAL').length,median_wall_seconds:median};
}
