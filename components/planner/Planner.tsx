"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Copy, Save, FolderOpen, Upload } from "lucide-react";
import { details, vlsm, binary, parseIPv4, formatIPv4 } from "@/lib/subnet/ipv4";
import { createClient } from "@/utils/supabase/client";
import { useWorkspaceProfile } from "@/components/workspace/UserProfileProvider";

type Requirement={name:string;hosts:number};
type SavedPlan={id:string;name:string;cidr:string;ip_version:number;updated_at:string};

function parseCsvRows(source:string):string[][]{
  const rows:string[][]=[];
  let row:string[]=[],field="",quoted=false;
  for(let i=0;i<source.length;i++){
    const char=source[i];
    if(quoted){
      if(char==='"'&&source[i+1]==='"'){field+='"';i++;}
      else if(char==='"')quoted=false;
      else field+=char;
    }else if(char==='"'&&field.length===0)quoted=true;
    else if(char===","){row.push(field.trim());field="";}
    else if(char==="\n"){row.push(field.trim());if(row.some(value=>value.length))rows.push(row);row=[];field="";}
    else if(char!=="\r")field+=char;
  }
  if(quoted)throw new Error("The CSV contains an unclosed quoted field.");
  row.push(field.trim());if(row.some(value=>value.length))rows.push(row);
  return rows;
}
function csvCell(value:string|number){const text=String(value);return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;}
function inferBaseCidr(networks:string[]):string{
  const ranges=networks.map(value=>details(value));
  const min=ranges.reduce((value,item)=>item.start<value?item.start:value,ranges[0].start);
  const max=ranges.reduce((value,item)=>item.end>value?item.end:value,ranges[0].end);
  for(let prefix=32;prefix>=0;prefix--){
    const candidate=details(formatIPv4(min)+"/"+prefix);
    if(candidate.start<=min&&candidate.end>=max)return candidate.network+"/"+candidate.prefix;
  }
  throw new Error("The uploaded subnet ranges do not fit inside one IPv4 network.");
}

export default function Planner(){
  const profile=useWorkspaceProfile();
  const supabase=useMemo(()=>createClient(),[]);
  const fileInput=useRef<HTMLInputElement>(null);
  const [cidr,setCidr]=useState("192.168.10.0/24");
  const [req,setReq]=useState<Requirement[]>([{name:"Engineering",hosts:100},{name:"Operations",hosts:50},{name:"Guest",hosts:20}]);
  const [name,setName]=useState("Voice");
  const [hosts,setHosts]=useState("12");
  const [planName,setPlanName]=useState("Office network");
  const [show,setShow]=useState(false);
  const [saved,setSaved]=useState<SavedPlan[]>([]);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [importing,setImporting]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");

  const result=useMemo(()=>{
    try{return {base:details(cidr),blocks:vlsm(cidr,req),error:""};}
    catch(e){return {base:null,blocks:[],error:e instanceof Error?e.message:"Invalid CIDR"};}
  },[cidr,req]);

  async function loadSaved(){
    setLoading(true);
    const {data,error:loadError}=await supabase.from("network_plans").select("id,name,cidr,ip_version,updated_at").eq("user_id",profile.id).order("updated_at",{ascending:false});
    if(loadError)setError(loadError.message);else setSaved((data||[]) as SavedPlan[]);
    setLoading(false);
  }
  useEffect(()=>{void loadSaved();},[]);

  function add(){
    const clean=name.trim(),n=Number(hosts);
    if(!clean||clean.length>50||!Number.isSafeInteger(n)||n<1||n>1000000000||req.length>=50)return;
    if(req.some(item=>item.name.toLowerCase()===clean.toLowerCase())){setError("Each segment needs a unique name.");return;}
    setError("");setReq(current=>[...current,{name:clean,hosts:n}]);setName("");
  }
  function removeSegment(segment:string){setReq(current=>current.filter(item=>item.name!==segment));}
  async function copy(){
    if(!result.base)return;
    const header=["Segment","Network","Mask","First","Last","Hosts","Base Network"];
    const csv=[header.join(","),...result.blocks.map(b=>[b.name,b.network+"/"+b.prefix,b.mask,b.first,b.last,b.hosts,result.base!.network+"/"+result.base!.prefix].map(csvCell).join(","))].join("\r\n");
    try{await navigator.clipboard.writeText(csv);setError("");setNotice("CSV copied to clipboard.");}catch{setError("Clipboard access was blocked by your browser.");}
  }
  async function importCsv(file:File){
    setImporting(true);setError("");setNotice("");
    try{
      if(!file.name.toLowerCase().endsWith(".csv"))throw new Error("Choose a .csv file to import.");
      if(file.size>2*1024*1024)throw new Error("The CSV file must be 2 MB or smaller.");
      const rows=parseCsvRows(await file.text());
      if(rows.length<2)throw new Error("The CSV needs a header row and at least one subnet row.");
      const headers=rows[0].map(value=>value.trim().toLowerCase().replace(/\s+/g," "));
      const column=(...names:string[])=>headers.findIndex(value=>names.includes(value));
      const segmentIndex=column("segment","name","subnet name");
      const networkIndex=column("network","subnet","network/cidr","cidr");
      const hostsIndex=column("hosts","required hosts","host requirement");
      const baseIndex=column("base network","parent network","source network");
      if(segmentIndex<0||networkIndex<0||hostsIndex<0)throw new Error("CSV headers must include Segment, Network, and Hosts columns. You can use a SubnetLab Copy CSV export.");
      const imported=rows.slice(1).map((row,index)=>{
        const segment=row[segmentIndex]?.trim();
        const network=row[networkIndex]?.trim();
        const hostCount=Number(row[hostsIndex]);
        if(!segment||segment.length>50)throw new Error("Row "+(index+2)+": enter a segment name up to 50 characters.");
        if(!network)throw new Error("Row "+(index+2)+": the Network/CIDR value is missing.");
        const subnet=details(network);
        if(!Number.isSafeInteger(hostCount)||hostCount<1)throw new Error("Row "+(index+2)+": Hosts must be a positive whole number.");
        if(BigInt(hostCount)>subnet.usable)throw new Error("Row "+(index+2)+": the subnet "+network+" cannot hold "+hostCount+" usable hosts.");
        return {name:segment,hosts:hostCount,network:subnet.network+"/"+subnet.prefix};
      });
      if(imported.length>50)throw new Error("A planner can contain up to 50 segments per import.");
      if(new Set(imported.map(item=>item.name.toLowerCase())).size!==imported.length)throw new Error("Segment names in the CSV must be unique.");
      const baseValues=baseIndex>=0?rows.slice(1).map(row=>row[baseIndex]?.trim()).filter(Boolean):[];
      let baseCidr:string;
      if(baseValues.length){
        const normalized=Array.from(new Set(baseValues.map(value=>{const parsed=details(value);return parsed.network+"/"+parsed.prefix;})));
        if(normalized.length!==1)throw new Error("The CSV contains more than one Base Network value.");
        baseCidr=normalized[0];
      }else{
        baseCidr=inferBaseCidr(imported.map(item=>item.network));
      }
      const base=details(baseCidr);
      const importedRanges=imported.map(item=>details(item.network));
      if(importedRanges.some(item=>item.start<base.start||item.end>base.end))throw new Error("One or more imported subnets fall outside the Base Network.");
      const nextRequirements=imported.map(({name,hosts})=>({name,hosts}));
      setCidr(base.network+"/"+base.prefix);
      setReq(nextRequirements);
      setPlanName(file.name.replace(/\.csv$/i,"").replace(/[_-]+/g," ").trim()||"Imported network");
      setNotice("Imported "+imported.length+" subnet segments from "+file.name+". Review the recalculated subnet allocations below, then save the plan.");
    }catch(e){
      setError(e instanceof Error?e.message:"The CSV could not be imported.");
    }finally{
      setImporting(false);
      if(fileInput.current)fileInput.current.value="";
    }
  }
  async function savePlan(){
    if(!result.base||!planName.trim())return;
    setSaving(true);setError("");setNotice("");
    const {data:plan,error:planError}=await supabase.from("network_plans").insert({user_id:profile.id,name:planName.trim(),cidr:result.base.network+"/"+result.base.prefix,ip_version:4}).select("id,name,cidr,ip_version,updated_at").single();
    if(planError||!plan){setError(planError?.message||"Could not save this plan.");setSaving(false);return;}
    const allocations=result.blocks.map(block=>({plan_id:plan.id,user_id:profile.id,segment:block.name,network:block.network,prefix:block.prefix,hosts:block.hosts,start_num:block.start.toString(),end_num:block.end.toString(),notes:""}));
    if(allocations.length){
      const {error:allocationError}=await supabase.from("allocations").insert(allocations);
      if(allocationError){
        await supabase.from("network_plans").delete().eq("id",plan.id).eq("user_id",profile.id);
        setError("The plan could not save its VLSM allocations: "+allocationError.message);
        setSaving(false);return;
      }
    }
    setSaved(current=>[plan as SavedPlan,...current]);
    setNotice("Plan and "+allocations.length+" segment allocations saved.");
    setSaving(false);
  }
  async function openPlan(plan:SavedPlan){
    const {data,error:loadError}=await supabase.from("allocations").select("segment,hosts").eq("plan_id",plan.id).eq("user_id",profile.id).order("hosts",{ascending:false});
    if(loadError){setError(loadError.message);return;}
    setPlanName(plan.name);setCidr(plan.cidr);
    if(data?.length)setReq(data.map(row=>({name:row.segment,hosts:Number(row.hosts)})));
    setNotice("Loaded saved plan.");
  }
  async function deletePlan(id:string){
    const {error:deleteError}=await supabase.from("network_plans").delete().eq("id",id).eq("user_id",profile.id);
    if(deleteError)setError(deleteError.message);else{setSaved(current=>current.filter(plan=>plan.id!==id));setNotice("Saved plan deleted.");}
  }

  return <div className="panel planner">
    <style jsx global>{`\n      .planner .planner-save-actions{display:grid;grid-template-columns:minmax(180px,1fr) repeat(3,minmax(145px,auto));align-items:stretch;gap:14px;margin-top:22px}\n      .planner .planner-save-actions .input,.planner .planner-save-actions .button{min-width:0;min-height:50px}\n      .planner .planner-save-actions .button{padding:12px 20px;justify-content:center;gap:10px;white-space:nowrap;font-size:15px}\n      .planner .planner-file-input{display:none}\n      .planner .planner-upload-button{background:rgba(183,255,42,.09);border-color:rgba(183,255,42,.42);color:#eaffc2}\n      .planner .planner-upload-button:hover{background:rgba(183,255,42,.16);border-color:#b7ff2a}\n      .planner .planner-import-help{margin:12px 2px 0;max-width:78ch}\n      @media(max-width:900px){.planner .planner-save-actions{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}.planner .planner-save-actions .input{grid-column:1/-1}}\n      @media(max-width:480px){.planner .planner-save-actions{grid-template-columns:1fr;gap:10px}.planner .planner-save-actions .input{grid-column:auto}.planner .planner-save-actions .button{width:100%;min-height:52px}}\n    `}</style>
    <label className="field-label" htmlFor="cidr">IPV4 NETWORK / CIDR</label>
    <input id="cidr" className="input cidr-input" value={cidr} onChange={e=>setCidr(e.target.value)} spellCheck={false}/>
    {result.error&&<p className="error" role="alert">{result.error}</p>}
    {result.base&&<>
      <div className="stats">{[["NETWORK",result.base.network],["SUBNET MASK",result.base.mask],["WILDCARD",result.base.wildcard],["USABLE HOSTS",result.base.usable.toString()]].map(([k,v])=><div className="stat" key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
      <div className="section">
        <div className="toolbar" style={{justifyContent:"space-between"}}><h2>Segment requirements</h2><button className="button" onClick={()=>setShow(v=>!v)}>{show?"Hide":"Show"} binary</button></div>
        <div className="splitrow"><input aria-label="Segment name" className="input" maxLength={50} value={name} onChange={e=>setName(e.target.value)} placeholder="Segment name"/><input aria-label="Required hosts" className="input mono" type="number" min="1" max="1000000000" value={hosts} onChange={e=>setHosts(e.target.value)}/><button className="button primary" onClick={add} aria-label="Add segment" disabled={req.length>=50}><Plus size={16}/></button></div>
        <div className="table-wrap"><table className="table"><thead><tr><th>SEGMENT</th><th>NETWORK</th><th>MASK</th><th>HOSTS</th><th></th></tr></thead><tbody>{result.blocks.map(b=><tr key={b.name}><td>{b.name}</td><td>{b.network}/{b.prefix}</td><td>{b.mask}</td><td>{b.hosts}</td><td><button className="button" aria-label={"Remove "+b.name} onClick={()=>removeSegment(b.name)}><Trash2 size={14}/></button></td></tr>)}</tbody></table></div>
        {show&&<div className="panel planner"><p className="eyebrow">NETWORK ADDRESS / 32-BIT BINARY</p><code className="mono">{binary(result.base.network)}</code><p className="muted">First {result.base.prefix} bits identify the network. Remaining bits identify hosts.</p></div>}
        <div className="planner-save-actions">
          <input className="input" aria-label="Saved plan name" maxLength={100} value={planName} onChange={e=>setPlanName(e.target.value)} placeholder="Plan name"/>
          <button className="button primary" disabled={saving||!planName.trim()} onClick={()=>void savePlan()}><Save size={16}/><span>{saving?"Saving…":"Save plan"}</span></button>
          <input ref={fileInput} className="planner-file-input" type="file" accept=".csv,text/csv" aria-label="Upload planner CSV" onChange={e=>{const file=e.target.files?.[0];if(file)void importCsv(file);}}/>
          <button className="button planner-upload-button" type="button" disabled={importing} onClick={()=>fileInput.current?.click()}><Upload size={16}/><span>{importing?"Importing…":"Upload CSV"}</span></button>
          <button className="button planner-copy-button" type="button" onClick={()=>void copy()}><Copy size={16}/><span>Copy CSV</span></button>
        </div>
        <p className="muted planner-import-help">Upload a SubnetLab CSV with Segment, Network, and Hosts columns. Imported segments are recalculated inside their base network and shown in this planner before you save.</p>
      </div>
    </>}
    {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="auth-notice" role="status">{notice}</p>}
    <div className="section"><div className="toolbar" style={{justifyContent:"space-between"}}><h2><FolderOpen size={16}/> Saved plans</h2><span className="muted">{saved.length}</span></div>
      {loading?<p className="muted">Loading saved plans…</p>:saved.length===0?<p className="muted">Your saved network plans will appear here.</p>:<div className="table-wrap"><table className="table"><thead><tr><th>PLAN</th><th>NETWORK</th><th>UPDATED</th><th></th></tr></thead><tbody>{saved.map(plan=><tr key={plan.id}><td><button className="button" onClick={()=>void openPlan(plan)}>{plan.name}</button></td><td className="mono">{plan.cidr}</td><td>{new Date(plan.updated_at).toLocaleDateString()}</td><td><button className="button" aria-label={"Delete "+plan.name} onClick={()=>void deletePlan(plan.id)}><Trash2 size={14}/></button></td></tr>)}</tbody></table></div>}
    </div>
  </div>;
}
