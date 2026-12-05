export type Block={name:string;hosts:number;prefix:number;network:string;mask:string;wildcard:string;first:string;last:string;broadcast:string;total:bigint;start:bigint;end:bigint};
const MAX=0xffffffffn;
export function parseIPv4(s:string):bigint{const p=s.trim().split(".");if(p.length!==4||p.some(x=>!/^\d{1,3}$/.test(x)||Number(x)>255))throw Error("Enter a valid IPv4 address.");return p.reduce((n,x)=>(n<<8n)|BigInt(Number(x)),0n);}
export function formatIPv4(n:bigint):string{if(n<0n||n>MAX)throw Error("IPv4 address out of range.");return [24n,16n,8n,0n].map(s=>Number((n>>s)&255n)).join(".");}
export function details(cidr:string){const m=/^(.*)\/(\d{1,2})$/.exec(cidr.trim());if(!m)throw Error("Use CIDR notation, e.g. 192.168.10.0/24.");const prefix=Number(m[2]);if(prefix>32)throw Error("Prefix must be /0 through /32.");const ip=parseIPv4(m[1]),total=1n<<BigInt(32-prefix),start=ip/total*total,end=start+total-1n,mask=prefix===0?0n:(MAX<<BigInt(32-prefix))&MAX,usable=prefix===32?1n:prefix===31?2n:total-2n;return {network:formatIPv4(start),prefix,mask:formatIPv4(mask),wildcard:formatIPv4(MAX^mask),broadcast:formatIPv4(end),first:formatIPv4(prefix>=31?start:start+1n),last:formatIPv4(prefix>=31?end:end-1n),total,usable,start,end};}
export function binary(ip:string){return ip.split(".").map(v=>Number(v).toString(2).padStart(8,"0")).join(".");}
export function vlsm(cidr:string,requirements:{name:string;hosts:number}[]):Block[]{
  const base=details(cidr);
  if(!Array.isArray(requirements))throw Error("Segment requirements must be a list.");
  const seen=new Set<string>();
  const sorted=requirements.map(r=>{
    const name=typeof r?.name==="string"?r.name.trim():"";
    const hosts=r?.hosts;
    if(!name||!Number.isSafeInteger(hosts)||hosts<1)throw Error("Each segment needs a name and a positive whole-number host count.");
    const key=name.toLocaleLowerCase();
    if(seen.has(key))throw Error("Each segment needs a unique name.");
    seen.add(key);
    // Use integer arithmetic for subnet sizing. Floating-point log2 can round
    // around power-of-two boundaries and produce the wrong prefix.
    const required=BigInt(hosts);
    let bits=0;
    if(required===2n)bits=1;
    else if(required>2n){bits=2;while((1n<<BigInt(bits))-2n<required)bits++;}
    const prefix=32-bits;
    return {name,hosts,prefix,size:1n<<BigInt(bits)};
  }).sort((a,b)=>a.size>b.size?-1:a.size<b.size?1:a.name.localeCompare(b.name));
  let cursor=base.start;
  const blocks:Block[]=[];
  for(const r of sorted){
    const start=((cursor+r.size-1n)/r.size)*r.size;
    const end=start+r.size-1n;
    if(start<base.start||end>base.end){
      const available=start>base.end?0n:base.end-start+1n;
      throw Error("Insufficient IPv4 address space: \"" + r.name + "\" needs a /" + r.prefix + " block (" + r.size.toString() + " addresses), but only " + available.toString() + " aligned addresses remain in " + base.network + "/" + base.prefix + ". Reduce the host requirements or use a larger parent network.");
    }
    const d=details(formatIPv4(start)+"/"+r.prefix);
    blocks.push({name:r.name,hosts:r.hosts,prefix:r.prefix,network:d.network,mask:d.mask,wildcard:d.wildcard,first:d.first,last:d.last,broadcast:d.broadcast,total:d.total,start:d.start,end:d.end});
    cursor=end+1n;
  }
  return blocks;
}
