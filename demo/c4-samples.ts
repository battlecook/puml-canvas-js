export interface C4Sample {
  readonly title: string;
  readonly source: string;
}

export const SAMPLES_C4_LIST: ReadonlyArray<C4Sample> = [
  {
    title: '1. System context',
    source: String.raw`@startuml
!include <C4/C4_Context>
title System Context
Person(admin, "Administrator", "Runs the system")
Person_Ext(guest, "Guest")
System_Boundary(c1, "Sample") {
 System(web, "Web App", "Lets people work with things and look at them for a long time")
 SystemDb(db, "Store", "Holds data")
 SystemQueue(q, "Bus")
}
System_Ext(mail, "Mail", "Sends mail")
Rel(admin, web, "Uses", "HTTPS")
Rel_R(guest, web, "Looks")
BiRel(web, db, "Reads")
Rel(web, mail, "Sends", "SMTP", "Descr")
SHOW_LEGEND()
@enduml`,
  },
  {
    title: '2. Containers, left to right',
    source: String.raw`@startuml
!include <C4/C4_Container>
LAYOUT_LEFT_RIGHT()
Person(admin, "Administrator")
System_Boundary(c1, "Sample") {
 Container(web, "Web App", "C#, ASP.NET", "Lets people work")
 ContainerDb(db, "Store", "SQL", "Holds data")
 ContainerQueue(q, "Bus", "Kafka")
 Container_Ext(x, "Ext", "Go")
}
Rel(admin, web, "Uses", "HTTPS")
Rel(web, db, "Reads")
LAYOUT_WITH_LEGEND()
@enduml`,
  },
  {
    title: '3. Components',
    source: String.raw`@startuml
!include <C4/C4_Component>
Container_Boundary(api, "API") {
 Component(sign, "Sign In", "MVC", "Lets users in")
 ComponentDb(cd, "Cache", "Redis")
 ComponentQueue_Ext(cq, "Queue", "SQS")
}
Rel_Back(sign, cd, "Uses", "TCP")
@enduml`,
  },
  {
    title: '4. Deployment with properties',
    source: String.raw`@startuml
!include <C4/C4_Deployment>
AddProperty("Location", "Rome")
AddProperty("Size", "big")
Deployment_Node(n, "Node", "Linux", "Text") {
 SetPropertyHeader("P","V")
 AddProperty("a", "1")
 Container(c, "App", "Java", "Runs")
}
Node_L(m, "Left", "X")
Rel(c, m, "to")
@enduml`,
  },
  {
    title: '5. Dynamic',
    source: String.raw`@startuml
!include <C4/C4_Dynamic>
Container(c1, "SPA", "Angular")
Container(c2, "API", "Java")
ContainerDb(c3, "DB", "SQL")
Rel(c1, c2, "Submits", "JSON")
Rel(c2, c3, "Selects", "JDBC")
@enduml`,
  },
  {
    title: '6. Sequence',
    source: String.raw`@startuml
!include <C4/C4_Sequence>
Person(u, "User")
Container(c1, "SPA", "Angular", "In browser")
Container_Boundary(b, "API")
Component(c2, "Sign in", "Spring")
Boundary_End()
Rel(u, c1, "Opens")
Rel(c1, c2, "Submits", "JSON")
SHOW_LEGEND()
@enduml`,
  },
  {
    title: '7. Tags and legend',
    source: String.raw`@startuml
!include <C4/C4_Container>
AddElementTag("v2", $fontColor="red", $borderColor="red", $bgColor="#FFEEEE", $legendText="new parts")
AddElementTag("round", $shape=RoundedBoxShape(), $bgColor="green")
AddElementTag("eight", $shape=EightSidedShape())
AddRelTag("async", $textColor="orange", $lineColor="orange", $lineStyle=DashedLine())
Person(u, "User", $tags="v2")
Container(a, "Api", "Go", "Does it", $tags="round")
Container(b, "Other", "Go", $tags="eight")
Rel(u, a, "Uses", $tags="async")
Rel_D(a, b, "Calls", "gRPC")
SHOW_LEGEND()
@enduml`,
  },
  {
    title: '8. Boundaries and floating legend',
    source: String.raw`@startuml
!include <C4/C4_Context>
LAYOUT_TOP_DOWN()
SHOW_PERSON_OUTLINE()
HIDE_STEREOTYPE()
Person(a, "Ann", "Reads")
Enterprise_Boundary(e, "Corp") {
 System(s, "Sys", "Main")
 System_Boundary(sb, "Inner") {
  System_Ext(x, "Ext")
 }
}
Rel_D(a, s, "Uses")
Lay_R(s, x)
SHOW_FLOATING_LEGEND()
@enduml`,
  },
];
