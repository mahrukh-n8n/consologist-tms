import {MAX_DIAGRAM_LABEL, MAX_DIAGRAM_NODES} from "./diagrams";
import {MAX_MERMAID_SOURCE,mermaidDiagramKey,stripFrontmatter} from "./mermaid-flow";

export type Offset = {x:number;y:number};
export type LayoutNode = {id:string;kind:string;label:string;offset:Offset};
export type Layout = {source:string;key:string;nodes:LayoutNode[];error?:string};
const marker = "%% tms-layout-v1 ";
export const MAX_OFFSET=10000;
function valid(value:unknown):value is number {return typeof value==='number' && Number.isFinite(value) && Math.abs(value)<=MAX_OFFSET;}

// Derive anchors from the saved text, never from Mermaid's generated DOM IDs.
// Distinguish repeated labels but coalesce references to the same named entity.
function entities(source:string){
 const [header='', ...lines]=stripFrontmatter(source).replace(/%%\{[\s\S]*?\}%%/g,'').split(/\r?\n/).map(s=>s.trim()).filter(s=>s && !s.startsWith('%%'));
 const family=header.split(/[\s:;]/)[0]!.toLowerCase().replace(/-beta$/,'');
 const nodes:LayoutNode[]=[];const named=new Map<string,LayoutNode>();
 function add(text:string|undefined,kind='item',ref?:string){
   const label=text?.trim().replace(/^["']|["']$/g,'').replace(/<br\s*\/?>/gi,' ').trim().slice(0,MAX_DIAGRAM_LABEL);
   if(!label || label==='[*]' || nodes.length>MAX_DIAGRAM_NODES)return;
   if(ref && named.has(ref))return;
   const node={id:`n${nodes.length+1}`,kind,label,offset:{x:0,y:0}};
   nodes.push(node);if(ref)named.set(ref,node);
 }
 function endpoint(s:string){const id=s.trim().replace(/^class\s+/, '').split(/[\s[{:(]/)[0];if(id && !/^\d/.test(id))add(id,'entity',id);}
 if(family==='info')add('Mermaid version','version');
 if(family==='gitgraph')add('main','branch','main');
 let commit=0;
 for(const line of lines){
   if(nodes.length>MAX_DIAGRAM_NODES)break;
   if(/^(?:title|accTitle|accDescr|direction|classDef|style|dateFormat|axisFormat|tickInterval|excludes|todayMarker|columns|autonumber|linkStyle)\b/i.test(line)||/^(?:end|[{}])$/.test(line))continue;
   const quoted=[...line.matchAll(/"([^"]+)"/g)].map(m=>m[1]!);
   const boxes=line.includes(']')?[...line.matchAll(/(?<![\w-])([\w-]*)\[([^\]]+)\]/g)]:[];
   if(family.startsWith('c4')) {add(quoted[0],/^Rel/.test(line)?'relation':'component');continue;}
   if(family.startsWith('railroad')){for(const label of quoted)add(label,'terminal');if(!quoted.length)add(line.split(/=|<-/)[0],'rule');continue;}
   switch(family){
    case 'sequencediagram': {
     const actor=/^(?:participant|actor|create participant|create actor)\s+(\S+)(?:\s+as\s+(.+))?/i.exec(line);
     if(actor){add(actor[2]??actor[1],'actor',actor[1]);break;}
     const msg=/^(.+?)\s*(?:<<)?--?(?:>>?|x|\)|\|>)\s*[+-]?([^:]+):\s*(.*)$/.exec(line);
     if(msg){for(const name of msg.slice(1,3))add(name,'actor',name.trim());add(msg[3],'message');}
     else if(line.includes(':'))add(line.slice(line.indexOf(':')+1),'message');break;
    }
    case 'classdiagram':case 'classdiagram-v2':case 'erdiagram':case 'statediagram':case 'statediagram-v2':{
      const relation=line.split(':')[0]!.split(/\s*[<|o*{}.:]+[-.=]{2,}[|o*{}>.:]*\s*|\s*[-.=]{2,}[|o*{}>.:]+\s*/);
      if(relation.length>1){endpoint(relation[0]!);endpoint(relation[1]!.replace(/^"[^"]+"\s*/,''));}
      else if(/^state\s/.test(line))add(quoted[0]??line.split(/\s+/)[1],'entity',line.split(/\s+/).at(-1));
      else if(/^class\s|\{$|^[\w-]+$/.test(line))endpoint(line);break;
    }
    case 'gantt':case 'journey':if(line.startsWith('section '))add(line.slice(8),'section');else if(line.includes(':'))add(line.split(':')[0],'task');break;
    case 'timeline':for(const label of line.replace(/^section\s+/,'').split(/\s*:\s*/))add(label,'event');break;
    case 'gitgraph':if(line.startsWith('branch '))add(line.split(/\s+/)[1],'branch',line.split(/\s+/)[1]);else if(/^(?:commit|merge|cherry-pick)\b/.test(line))add(quoted[0]??`Commit ${++commit}`,'commit');break;
    case 'pie':add(quoted[0],'slice');break;
    case 'quadrantchart':if(line.includes(':'))add(line.split(':')[0],'point');break;
    case 'requirementdiagram':case 'requirement':if(line.endsWith('{'))add(line.split(/\s+/)[1],'requirement');break;
    case 'mindmap':case 'kanban':case 'block':case 'flowchart-elk':case 'swimlane':{
      if(boxes.length){for(const box of boxes)add(box[2],'node',box[1]);break;}
      if(line.startsWith('subgraph ')){add(line.slice(9),'section');break;}
      for(const part of line.split(/\s*(?:-->|==>|-\.->|---)\s*/)){
        const text=part.replace(/@\{.*$/,'').trim();if(!text||text==='space')continue;
        const label=/^[\w-]*[({]+(.*?)[)}]+$/.exec(text)?.[1]??text;
        add(label,'node',family==='mindmap'?undefined:text);
      }break;
    }
    case 'sankey':for(const name of line.split(',').slice(0,2))add(name,'stage',name.trim());break;
    case 'xychart':if(/^(?:bar|line)\b/.test(line))for(const value of boxes[0]?.[2]?.split(',')??[])add(value,line.startsWith('bar')?'bar':'point');break;
    case 'packet':add(quoted[0],'field');break;
    case 'architecture':if(/^(?:service|group|junction)\b/.test(line))add(boxes[0]?.[2]??line.split(/\s+/)[1]?.split('(')[0],'service');break;
    case 'radar':if(line.startsWith('axis '))for(const axis of line.slice(5).split(','))add(axis.match(/\[(.*)\]/)?.[1]??axis,'axis');else if(line.startsWith('curve '))add(quoted[0]??line.slice(6).split('{')[0],'curve');break;
    case 'treemap':add(quoted[0],'tile');break;
    case 'treeview':add(line.replace(/\/$/,''),'entry');break;
    case 'venn':add(boxes[0]?.[2]??line.match(/^set\s+(\S+)/)?.[1],'set');break;
    case 'wardley':add(line.match(/^(?:component|anchor)\s+(.+?)\s*\[/)?.[1],'component');break;
    case 'cynefin':if(!line.includes('-->'))add(quoted[0],'item');break;
    case 'eventmodeling':add(line.split(/\s+/).slice(3).join(' '),'event');break;
    default:add(line);
   }
 }
 if(!nodes.length)add(header,'title');
 return nodes;
}

export function readLayout(raw:string):Layout {
 if(raw.length>MAX_MERMAID_SOURCE)return {source:raw,key:mermaidDiagramKey(raw),nodes:[],error:`Mermaid source exceeds ${MAX_MERMAID_SOURCE} characters.`};
 const lines=raw.trimEnd().split(/\r?\n/);
 const metadata=lines.at(-1)?.trim().startsWith(marker)?lines.pop()!.trim().slice(marker.length):undefined;
 const source=lines.join('\n').trimEnd();const nodes=entities(source);
 const chart={source,key:mermaidDiagramKey(source),nodes};
 if(nodes.length>MAX_DIAGRAM_NODES)return {...chart,error:`Diagram layout supports up to ${MAX_DIAGRAM_NODES} items.`};
 if(lines.some(line=>line.trim().startsWith(marker.trim())))return {...chart,error:'Place a single layout comment at the end.'};
 if(metadata===undefined)return chart;
 try{
   const values:unknown=JSON.parse(metadata);
   if(!values||typeof values!=='object'||Array.isArray(values))throw new Error();
   const byId=new Map(nodes.map(n=>[n.id,n]));
   for(const [id,xy] of Object.entries(values)){
    const node=byId.get(id);
    if(!node||!Array.isArray(xy)||xy.length!==2||!valid(xy[0])||!valid(xy[1]))throw new Error();
    node.offset={x:xy[0],y:xy[1]};
   }
   return chart;
 }catch{return {...chart,error:'Invalid layout coordinates or unknown diagram item.'};}
}

export function writeLayout(chart:Layout,moves:(Offset & {id:string})[]){
 const updates=new Map(moves.map(m=>[m.id,m]));
 const offsets:Record<string,number[]>={};
 for(const {id,offset} of chart.nodes){
  const {x,y}=updates.get(id)??offset;
  if(!valid(x)||!valid(y))throw new Error('Invalid layout coordinates.');
  if(x||y)offsets[id]=[x,y];updates.delete(id);
 }
 if(updates.size)throw new Error('Unknown diagram item.');
 const code=Object.keys(offsets).length?`${chart.source}\n${marker}${JSON.stringify(offsets)}`:chart.source;
 if(code.length>MAX_MERMAID_SOURCE)throw new Error('Diagram source and layout exceed the size limit.');
 return code;
}
