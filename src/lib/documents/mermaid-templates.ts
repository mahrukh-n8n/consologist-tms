// Starter sources double as the catalog of supported native headers.
export const mermaidTemplates = {
  Flowchart:
    "flowchart TD\n  A[Start] --> B{Ready?}\n  B -->|Yes| C[Launch]\n  B -->|No| D[Revise]\n  D --> B",
  Sequence:
    "sequenceDiagram\n  Alice->>Bob: Review request\n  Bob-->>Alice: Approved",
  Class: 'classDiagram\n  Project "1" --> "*" Task',
  State: "stateDiagram-v2\n  [*] --> Draft\n  Draft --> Published",
  "Entity relationship": "erDiagram\n  PROJECT ||--o{ TASK : contains",
  Gantt:
    "gantt\n  dateFormat YYYY-MM-DD\n  section Release\n  Build :a, 2026-01-01, 4d\n  Review :after a, 2d",
  Journey:
    "journey\n  section Order\n    Choose item: 5: Buyer\n    Pay: 4: Buyer",
  "Git graph": "gitGraph\n  commit\n  branch feature\n  commit",
  Pie: 'pie title Tasks\n  "Done" : 7\n  "Open" : 3',
  Quadrant:
    "quadrantChart\n  x-axis Low effort --> High effort\n  y-axis Low value --> High value\n  Launch: [0.3, 0.8]",
  Requirement:
    "requirementDiagram\n  requirement delivery {\n    id: 1\n    text: Track orders\n    risk: low\n    verifymethod: test\n  }",
  Timeline: "timeline\n  January : Plan\n  February : Launch",
  "Mind map": "mindmap\n  root((Release))\n    Plan\n    Build\n    Test",
  Kanban: "kanban\n  todo[To do]\n    a[Plan]\n  done[Done]\n    b[Research]",
  Sankey: "sankey-beta\nRevenue,Expenses,60\nRevenue,Profit,40",
  "XY chart": "xychart-beta\n  x-axis [Jan, Feb, Mar]\n  bar [5, 8, 7]",
  Block: 'block-beta\n  a["Client"] space b["Server"]\n  a --> b',
  Packet: 'packet-beta\n  0-7: "Type"\n  8-31: "Payload"',
  Architecture:
    "architecture-beta\n  service api(server)[API]\n  service db(database)[Data]\n  api:R -- L:db",
  Radar: "radar-beta\n  axis Speed, Cost, Quality\n  curve a{3, 4, 5}",
  Treemap: 'treemap-beta\n"Tasks"\n  "Open": 3\n  "Done": 7',
  "Tree view":
    "treeView-beta\n  project/\n    docs/\n      plan.md\n    README.md",
  Fishbone:
    "ishikawa-beta\n  Delay\n    Staff\n      Absence\n    Supplies\n      Shortage",
  Venn: 'venn-beta\n  set Design\n  set Engineering\n  union Design,Engineering["UI"]',
  "Wardley map":
    "wardley-beta\nanchor Customer [0.95, 0.65]\ncomponent Website [0.75, 0.45]\nCustomer -> Website",
  Cynefin: 'cynefin-beta\ncomplex\n  "Research"\nclear\n  "Checklists"',
  Swimlane:
    "swimlane-beta\n  subgraph Sales\n    A[Request]\n  end\n  subgraph Finance\n    B[Approve]\n  end\n  A --> B",
  "Event modeling":
    "eventmodeling\n  tf 01 ui Cart\n  tf 02 cmd AddItem\n  tf 03 evt ItemAdded",
  Railroad: 'railroad-beta\nword = terminal("hello");',
  "Railroad EBNF": 'railroad-ebnf-beta\ndigit = "0" | "1" ;',
  "Railroad ABNF": 'railroad-abnf-beta\ndigit = "0" / "1" ;',
  "Railroad PEG": 'railroad-peg-beta\nDigit <- "0" / "1" ;',
  "Mermaid version": "info",
  "ELK flowchart": "flowchart-elk LR\n A --> B",
  "C4 Context":
    'C4Context\n  Person(user, "User")\n  System(app, "App")\n  Rel(user, app, "Uses")',
  "C4 Container":
    'C4Container\n  Person(user, "User")\n  System(app, "App")\n  Rel(user, app, "Uses")',
  "C4 Component":
    'C4Component\n  Person(user, "User")\n  System(app, "App")\n  Rel(user, app, "Uses")',
  "C4 Dynamic":
    'C4Dynamic\n  Person(user, "User")\n  System(app, "App")\n  Rel(user, app, "Uses")',
  "C4 Deployment":
    'C4Deployment\n  Person(user, "User")\n  System(app, "App")\n  Rel(user, app, "Uses")',
};
