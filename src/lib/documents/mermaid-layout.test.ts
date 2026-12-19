import {it, expect} from "vitest";
import {mermaidTemplates} from "./mermaid-templates";
import {documentDiagrams} from "./passages";
import {documentMarkupError} from "./markdown";
import {readLayout, writeLayout} from "./mermaid-layout";
const fence=(s:string)=>"```mermaid\n"+s+"\n```";
it.each(Object.entries(mermaidTemplates).filter(([name])=>name!=="Flowchart"))("%s keeps note targets across layout edits",(_,source)=>{
 const chart=readLayout(source);
 expect(chart.nodes.length).toBeGreaterThan(0);
 const id=chart.nodes[0]!.id;
 const moved=writeLayout(chart,[{id,x:-12,y:32}]);
 expect(documentMarkupError(fence(moved))).toBeNull();
 const saved=documentDiagrams(fence(moved))[0]!;
 expect(saved.key).toBe(documentDiagrams(fence(source))[0]!.key);
 expect(saved.nodes[0]).toMatchObject({id,offset:{x:-12,y:32}});
 expect(writeLayout(readLayout(moved),[{id,x:0,y:0}])).toBe(source);
});
it("rejects stale and invalid layout data",()=>{
 const source=mermaidTemplates.Sequence;
 for(const json of ['{','{"missing":[1,2]}','{"n1":[1e20,0]}','{"n1":[1,"2"]}','{"__proto__":[1,2]}']) expect(documentMarkupError(fence(source+"\n%% tms-layout-v1 "+json))).toContain("layout");
});
