// Only the brief and starter are copied into a candidate workspace.
export const cases = [
  {
    key: "queue",
    title: "Serial writes",
    brief:
      "Fix the print spooler. Serialize jobs in submission order per printer across async boundaries. Different printers must progress independently. Return each result or error to its caller, survive synchronous throws and remove idle queue entries.",
    starter: `export function spool(device: string, print: () => Promise<number>): Promise<number> {
  return print()
}`,
    reference: `const pending = new Map<string,Promise<number>>()
export function spool(device:string,print:()=>Promise<number>):Promise<number>{
  const next=(pending.get(device)??Promise.resolve()).catch(()=>{}).then(print)
  pending.set(device,next)
  const release=()=>{if(pending.get(device)===next)pending.delete(device)}
  next.then(release,release)
  return next
}`,
    test: `const {spool}=api
const gate=Promise.withResolvers()
const log=[]
const a=spool("a",async()=>{log.push(1);return gate.promise})
const b=spool("a",async()=>{log.push(2);throw Error("jam")})
const check=assert.rejects(b,/jam/)
const c=spool("a",async()=>{log.push(3);return 3})
assert.equal(await spool("b",async()=>4),4)
assert.deepEqual(log,[1])
gate.resolve(7)
assert.equal(await a,7)
await check
assert.equal(await c,3)
assert.deepEqual(log,[1,2,3])
await assert.rejects(spool("a",()=>{throw Error("paper")}),/paper/)`,
  },
  {
    key: "lookup",
    title: "Latest search wins",
    brief:
      "Make a search box display only the most recent request. Clear visible data immediately on each request. Preserve the promise rejection for each failed request. A late success must never replace a newer result or repopulate a cleared view after a newer error. Keep instances independent.",
    starter: `export class Search {
  value?: string
  async load(request: Promise<string>) { this.value = await request }
}`,
    reference: `export class Search {
  value?: string
  private revision=0
  async load(request:Promise<string>){
    const token=++this.revision
    this.value=undefined
    const text=await request
    if(token===this.revision)this.value=text
  }
}`,
    test: `const s=new api.Search()
const late=Promise.withResolvers()
const p=s.load(late.promise)
await s.load(Promise.resolve("latest"))
late.resolve("old")
await p
assert.equal(s.value,"latest")
const slow=Promise.withResolvers()
const q=s.load(slow.promise)
assert.equal(s.value,undefined)
await assert.rejects(s.load(Promise.reject(Error("offline"))),/offline/)
slow.resolve("late")
await q
assert.equal(s.value,undefined)`,
  },
  {
    key: "versions",
    title: "Read-only comparison",
    brief:
      "Compare two catalogs using own enumerable string keys only. Return sorted arrays of added, removed and changed keys. A present key with value undefined is distinct from a missing key. Use Object.is for values. Never mutate the inputs.",
    starter: `type Catalog = Readonly<Record<string, number | undefined>>
export function compare(before: Catalog, after: Catalog) {
  return { added:Object.keys(after), removed:Object.keys(before), changed:[] as string[] }
}`,
    reference: `type Catalog = Readonly<Record<string, number | undefined>>
export function compare(before: Catalog, after: Catalog) {
 const left=new Set(Object.keys(before)),right=new Set(Object.keys(after))
 return {added:[...right].filter(k=>!left.has(k)).sort(),removed:[...left].filter(k=>!right.has(k)).sort(),changed:[...left].filter(k=>right.has(k)&&!Object.is(before[k],after[k])).sort()}
}`,
    test: `const prev=Object.freeze({x:NaN,b:0,a:3,q:undefined})
const next=Object.assign(Object.create({q:2}),{b:-0,a:5,z:undefined,x:NaN,toString:1})
assert.deepEqual(api.compare(prev,next),{added:["toString","z"],removed:["q"],changed:["a","b"]})
assert.deepEqual(api.compare({},{}),{added:[],removed:[],changed:[]})`,
  },
  {
    key: "paths",
    title: "Transport suffixes",
    brief:
      "For absolute URLs, detect a literal terminal .feed in the raw URL pathname only. Strip exactly one suffix before applying decodeURI once to the remaining path. Encoded dots never enable feed mode. Ignore query and fragment. If decoding fails, keep the stripped raw path.",
    starter: `export function parse(url: string) {
 const path = new URL(url).pathname
 return {feed:url.includes(".feed"),path:path.replace(".feed","")}
}`,
    reference: `export function parse(url:string){
 const pathname=new URL(url).pathname
 const feed=pathname.endsWith(".feed")
 const raw=feed?pathname.slice(0,-5):pathname
 try{return {feed,path:decodeURI(raw)}}catch{return {feed,path:raw}}
}`,
    test: `for(const [raw,feed,path] of [["/a.feed/b",false,"/a.feed/b"],["/a%2Efeed",false,"/a.feed"],["/a.feed.feed",true,"/a.feed"],["/a?q=.feed",false,"/a"],["/a%20b.feed#x",true,"/a b"],["/%xx.feed",true,"/%xx"],["/%2F",false,"/%2F"]])assert.deepEqual(api.parse("https://example.org"+raw),{feed,path})`,
  },
  {
    key: "catalog",
    title: "Dependency alignment",
    brief:
      "Update every existing own enumerable entry named compiler, formatter or analyzer in a package map to a supplied exact version. Preserve npm aliases, including scoped aliases, by updating only the version after the last @. Inputs are exact versions or npm:name@version. Do not insert missing packages or mutate input.",
    starter: `export function align(deps: Readonly<Record<string,string>>, version:string) {
 return {...deps, compiler:version}
}`,
    reference: `export function align(deps:Readonly<Record<string,string>>,version:string){
 const out={...deps}
 for(const key of ["compiler","formatter","analyzer"]){
  if(!Object.hasOwn(out,key))continue
  const dep=out[key]
  out[key]=(dep.startsWith("npm:")?dep.slice(0,dep.lastIndexOf("@")+1):"")+version
 }
 return out
}`,
    test: `const deps=Object.freeze({compiler:"npm:@lab/core@1.2.0",analyzer:"1.2.0",other:"1.2.0"})
assert.deepEqual(api.align(deps,"2.0.0"),{compiler:"npm:@lab/core@2.0.0",analyzer:"2.0.0",other:"1.2.0"})
assert.deepEqual(api.align({formatter:"npm:fmt@1"},"3"),{formatter:"npm:fmt@3"})`,
  },
  {
    key: "startup",
    title: "Overlapping initialization",
    brief:
      "Open the preview renderer synchronously before starting asynchronous decoding. If decoding fails, discard immediately. Once rendering starts, close in finally, even after a failed render. Never do both. Preserve the result and rejection. Cleanup cannot throw.",
    starter: `type Renderer={draw:(text:string)=>Promise<number>;close:()=>void;discard:()=>void}
export async function preview(open:()=>Renderer,decode:()=>Promise<string>){
 const text=await decode()
 return open().draw(text)
}`,
    reference: `type Renderer={draw:(text:string)=>Promise<number>;close:()=>void;discard:()=>void}
export async function preview(open:()=>Renderer,decode:()=>Promise<string>){
 const renderer=open()
 let started=false
 try{const text=await decode();started=true;return await renderer.draw(text)}
 finally{if(started)renderer.close();else renderer.discard()}
}`,
    test: `for(const fail of ["decode","draw","none"]){
 const log=[]
 const run=api.preview(()=>{log.push("open");return {draw:async()=>{await Promise.resolve();log.push("draw");if(fail==="draw")throw Error(fail);return 4},close:()=>log.push("close"),discard:()=>log.push("discard")}},async()=>{log.push("decode");if(fail==="decode")throw Error(fail);return "ok"})
 if(fail==="none")assert.equal(await run,4);else await assert.rejects(run,new RegExp(fail))
 assert.deepEqual(log,fail==="decode"?["open","decode","discard"]:["open","decode","draw","close"])
}`,
  },
  {
    key: "events",
    title: "Sensor attribution",
    brief:
      "Find the sources for a reading in an ordered stream. Only earlier samples qualify. Use explicit ids only when nonempty and all distinct requested ids exist before the reading, in stream order, deduplicated. Otherwise take all samples since the previous reading. Unknown reading ids return []. Event ids are unique.",
    starter: `type Event={id:number;kind:"sample"|"reading";links?:readonly number[]}
export function sources(events:readonly Event[], reading:number):number[]{
 return events.filter(e=>e.kind==="sample").map(e=>e.id)
}`,
    reference: `type Event={id:number;kind:"sample"|"reading";links?:readonly number[]}
export function sources(events:readonly Event[],reading:number):number[]{
 const all:number[]=[]
 let offset=0
 for(const event of events){
  if(event.kind==="sample")all.push(event.id)
  else if(event.id===reading){
   const links=new Set(event.links)
   const found=all.filter(x=>links.has(x))
   return found.length&&found.length===links.size?found:all.slice(offset)
  }else offset=all.length
 }
 return []
}`,
    test: `const sample=id=>({kind:"sample",id}),read=(id,links)=>({kind:"reading",id,links})
const rows=[sample(9),read(2),sample(3),read(4,[3,9,3]),sample(7),read(6,[9,8]),sample(8)]
assert.deepEqual(api.sources(rows,4),[9,3])
assert.deepEqual(api.sources(rows,6),[7])
assert.deepEqual(api.sources(rows,2),[9])
assert.deepEqual(api.sources(rows,3),[])
assert.deepEqual(api.sources(rows,99),[])`,
  },
  {
    key: "retry",
    title: "Retry after partial failure",
    brief:
      "A parcel booking reserves once then notifies. If notification fails, retry it with the original reservation id. Retry failed reservations from scratch. Concurrent calls share work. After success every call returns the same id without further side effects.",
    starter: `export function booking(reserve:()=>Promise<string>,notify:(id:string)=>Promise<void>){
 return async()=>{const id=await reserve();await notify(id);return id}
}`,
    reference: `export function booking(reserve:()=>Promise<string>,notify:(id:string)=>Promise<void>){
 let id:string|undefined
 let work:Promise<string>|undefined
 async function send(){
  id??=await reserve()
  await notify(id)
  return id
 }
 return ()=> work??=Promise.resolve().then(send).catch(error=>{work=undefined;throw error})
}`,
    test: `let n=0,calls=[]
const book=api.booking(async()=>{if(++n===1)throw Error("busy");return "R"+n},async id=>{calls.push(id);if(calls.length===1)throw Error("retry")})
await assert.rejects(book(),/busy/)
await assert.rejects(book(),/retry/)
assert.deepEqual(await Promise.all([book(),book()]),["R2","R2"])
assert.equal(await book(),"R2")
assert.equal(n,2)
assert.deepEqual(calls,["R2","R2"])`,
  },
  {
    key: "review",
    title: "Architecture review",
    brief:
      "Write a concise architecture review of the inventory projection in source.md. Show two concrete interleavings, identify the owner of the fix, define equal and stale revision behavior and propose a migration and regression tests. Distinguish assumptions from observations.",
    source:
      "The kiosk and the scheduled exporter both read the stock service. The exporter works when the kiosk is off. A snapshot contains warehouse, item, count and revision. Revisions increase per warehouse and item. Reads may complete out of order. Both consumers apply snapshots in arrival order. The kiosk caches by item only. The exporter retries failed reads, publishing count zero while waiting. The service never sends negative stock.",
  },
  {
    key: "tutorial",
    title: "Practical tutorial",
    brief:
      "Write a practical tutorial of at most 450 words using the API in source.md. Walk through a first search, show two pages and the empty case, and demonstrate a pagination pitfall with a concrete result. Include runnable TypeScript assuming the supplied function is in library.ts.",
    source: `export async function find(prefix:string,after?:number){
 const rows=[{id:2,title:"Blue"},{id:4,title:"Blue"},{id:5,title:"Brown"}]
 const hits=rows.filter(row=>row.title.startsWith(prefix)&&(after===undefined||row.id>after))
 return {items:hits.slice(0,2),next:hits.length>2?hits[1].id:null}
}`,
  },
  {
    key: "migration",
    title: "Migration guide",
    brief:
      "Write a migration guide under 400 words for a developer upgrading the library in source.md. Give equivalent before and after examples, explain a breaking change and demonstrate verification with empty input and a missing filter.",
    source: `v1 list(tag?:string):string[] synchronously returns every title when tag is omitted or undefined. Empty string matches only items with an empty tag.
v2 list(options:{tag?:string|null}):Promise<{titles:string[]}> rejects an explicitly undefined tag. Missing key selects all. Null selects untagged items. Empty string retains its old meaning.
Data in order: Sun (tag day), Ink (empty tag), Snow (untagged).`,
  },
  {
    key: "docs",
    title: "API reference",
    brief:
      "Replace the incorrect draft in source.md with a precise reference under 300 words. Explain runtime values versus type annotations, show safe examples and document the empty case.",
    source: `Draft: total always returns a number and throws for an empty list.
Implementation:
export function total(values:readonly bigint[]):string|null {
 return values.length?values.reduce((a,b)=>a+b,0n).toString():null
}
A consumer has been using total(values) as unknown as number. Include an example above Number.MAX_SAFE_INTEGER.`,
  },
];
export const rubric =
  "Score each patch independently. Code: correctness 40, conventions 20, simplicity 15, edge cases 15, regression tests 10. Writing: accuracy 40, source fidelity 20, clarity 15, teaching 15, examples 10. Architecture: accuracy 40, ownership 20, simplicity 15, failure scenarios 15, tests 10. A critical veto requires an explicit requirement, a reachable example, expected versus actual behavior and a precise location in the submission. Do not penalize hypothetical behavior outside the brief.";
